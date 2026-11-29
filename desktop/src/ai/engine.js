// Bộ xử lý tự động trả lời: nhận tin mới -> chờ (gom tin) -> hỏi AI theo kịch bản -> gửi.
const store = require('../store');
const providers = require('./providers');

const HOUR = 60 * 60 * 1000;

function buildSystemPrompt(script, contact, strict = true) {
  const strictRules = strict
    ? `
CHẾ ĐỘ CHỈ TRẢ LỜI THEO KỊCH BẢN (bắt buộc):
- Chỉ được trả lời bằng thông tin CÓ TRONG KỊCH BẢN. Không dùng kiến thức bên ngoài, không suy đoán, không tư vấn chung chung.
- Nếu tin của khách hỏi điều kịch bản không đề cập (kể cả câu hỏi đời thường, kiến thức chung, sản phẩm/dịch vụ không có trong kịch bản): đặt needs_human = true, reason nêu ngắn điều khách hỏi, "reply" chỉ là một câu lịch sự báo khách chờ nhân viên – không trả lời nội dung.
- Được phép: chào hỏi ngắn và hỏi khách cần hỗ trợ gì (theo cách xưng hô trong kịch bản), hỏi lại khi khách viết chưa rõ.
`
    : '';
  return `Bạn đang trả lời tin nhắn Zalo thay cho người bán hàng. Hãy tuân thủ tuyệt đối KỊCH BẢN bên dưới.

QUY TẮC CHUNG:
- Chỉ dùng thông tin có trong kịch bản. Tuyệt đối không bịa giá, chương trình, chính sách, tình trạng hàng.
- Viết tiếng Việt tự nhiên như người thật nhắn tin: ngắn gọn, không dùng markdown (không **, #, bảng, gạch đầu dòng dài).
- Trả lời tin nhắn MỚI NHẤT của khách, có xét ngữ cảnh các tin trước.
- Nếu khách hỏi thẳng có phải bot/AI không: không được phủ nhận; nói đây là trợ lý tự động của shop và nhân viên sẽ hỗ trợ thêm.
- Đặt needs_human = true khi: câu hỏi nằm ngoài kịch bản, khách phàn nàn/bức xúc/đòi hoàn tiền, kịch bản yêu cầu chuyển cho người xử lý, khách đã gửi đủ thông tin chốt đơn, hoặc bạn không chắc chắn. Khi đó "reply" là một câu lịch sự báo khách chờ (không hứa điều gì cụ thể).
- Tin dạng "[Hình ảnh]", "[Sticker]", "[File]"... là khách gửi ảnh/sticker/tệp: nếu không hiểu được nội dung thì hỏi lại lịch sự hoặc chuyển người xử lý.
- "topic" là chủ đề chính của tin MỚI NHẤT của khách, chọn một trong:
  hoi_gia (hỏi giá, khuyến mãi), san_pham (mẫu mã, size, màu, chất liệu, còn hàng), giao_hang (phí ship, thời gian giao, địa chỉ),
  doi_tra (đổi, trả, bảo hành, hoàn tiền), chot_don (muốn mua, đặt hàng, gửi thông tin nhận hàng), khieu_nai (phàn nàn, bức xúc, hàng lỗi), khac (chào hỏi, khác).
- Trả về JSON đúng dạng: {"reply": "...", "needs_human": true|false, "reason": "...", "topic": "..."}
${strictRules}
Tên Zalo của khách: ${contact}

=== KỊCH BẢN ===
${script || '(Chưa có kịch bản. Chỉ chào hỏi lịch sự và đặt needs_human = true.)'}
=== HẾT KỊCH BẢN ===`;
}

/** Gộp các lượt liên tiếp cùng vai trò (các API yêu cầu user/assistant xen kẽ, bắt đầu bằng user). */
function toMessages(history) {
  const out = [];
  for (const h of history) {
    const role = h.role === 'model' || h.role === 'assistant' ? 'assistant' : 'user';
    const last = out[out.length - 1];
    if (last && last.role === role) last.text += '\n' + h.text;
    else out.push({ role, text: h.text });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

/** Gọi nhà cung cấp AI đang được chọn trong Cài đặt. */
async function askAI(scriptText, contact, history) {
  const strict = store.load().strictScript !== false;
  const s = store.load();
  const p = providers.byId(s.provider);
  const r = await providers.generateReply(p.id, store.providerConf(p.id, p), {
    system: buildSystemPrompt(scriptText, contact, strict),
    messages: toMessages(history),
    temperature: s.temperature,
  });
  // Model cũ bị ngừng và đã tự chuyển sang bản mới -> nhớ luôn để lần sau không phải gọi 2 lần.
  if (r.persistModel && r.usedModel) store.setProviderConf(p.id, { model: r.usedModel });
  return r;
}

class Engine {
  /**
   * @param {object} host
   * @param {(accId:string)=>Promise<object>} host.deliver  gửi câu trả lời vào Zalo Web của tài khoản
   * @param {(accId:string)=>boolean} host.isViewing         người dùng đang mở tài khoản đó?
   * @param {(accId:string)=>string} host.accountName
   * @param {(accId:string, title:string, body:string)=>void} host.notify
   * @param {()=>void} host.onActivity                       có nhật ký mới
   */
  constructor(host) {
    this.host = host;
    this.convs = new Map(); // `${acc}|${contact}` -> { history, pending, timer }
    this.queues = new Map(); // acc -> Promise (xử lý tuần tự từng hội thoại)
    this.sent = new Map(); // acc -> [timestamps]
    this.sentContact = new Map(); // key -> [timestamps]
    this.warnedNoKey = false;
  }

  log(entry) {
    store.log(entry);
    this.host.onActivity?.();
  }

  conv(acc, contact) {
    const key = `${acc}|${contact}`;
    if (!this.convs.has(key)) this.convs.set(key, { key, history: [], pending: [], timer: null });
    return this.convs.get(key);
  }

  /** Gọi khi tài khoản `acc` nhận thông báo tin nhắn mới. */
  onIncoming(acc, msg) {
    const s = store.load();
    const cfg = store.accountConfig(acc);
    const contact = (msg.title || '').trim();
    const text = (msg.body || '').trim();
    if (!contact || !text) return;

    const base = { accountId: acc, account: this.host.accountName(acc), contact, text };
    // Ghi mọi tin đến (kể cả khi AI tắt) để làm thống kê.
    store.logIncoming({ accountId: acc, account: base.account, contact, isGroup: !!msg.isGroup, stranger: !!msg.stranger });
    this.host.onActivity?.();
    if (!s.enabled || cfg.mode === 'off') return;
    if (!this.hasScript(acc)) {
      this.warnNoScript(acc);
      this.log({ ...base, status: 'skip', note: 'Tài khoản chưa có kịch bản nên AI không trả lời (Cài đặt → Tài khoản).' });
      return;
    }
    if (msg.isGroup && !s.replyInGroups) {
      this.log({ ...base, status: 'skip', note: 'Tin nhóm (đang tắt trả lời nhóm)' });
      return;
    }

    const c = this.conv(acc, contact);
    c.history.push({ role: 'user', text });
    if (c.history.length > 60) c.history.splice(0, c.history.length - 60);
    c.pending.push({ ref: msg.ref, text, at: Date.now() });

    // Chờ ngẫu nhiên; nếu khách nhắn tiếp thì đếm lại -> trả lời gộp một lần.
    clearTimeout(c.timer);
    const min = Math.max(1, s.minDelaySec);
    const max = Math.max(min, s.maxDelaySec);
    const delay = (min + Math.random() * (max - min)) * 1000;
    c.timer = setTimeout(() => this.enqueue(acc, () => this.process(acc, contact)), delay);
  }

  /**
   * Có tin mới trong mục "Tin nhắn từ người lạ" (Zalo không phát thông báo cho loại tin này).
   * Quét theo hàng đợi của tài khoản để không chen ngang lúc đang gửi tin khác.
   */
  /** Tài khoản có kịch bản dùng được không (khi bật "Chỉ trả lời khi có kịch bản"). */
  hasScript(acc) {
    const s = store.load();
    if (s.requireScript === false) return true;
    const id = store.accountConfig(acc).scriptId || s.defaultScriptId;
    return !!store.readScript(id).trim();
  }

  /** Báo một lần cho mỗi tài khoản (mỗi lần mở ManyZ). */
  warnNoScript(acc) {
    this.warnedNoScript = this.warnedNoScript || new Set();
    if (this.warnedNoScript.has(acc)) return;
    this.warnedNoScript.add(acc);
    this.host.notify(acc, `${this.host.accountName(acc)}: AI không trả lời`, 'Tài khoản này chưa có kịch bản. Mở Cài đặt → Tài khoản để chọn kịch bản.');
  }

  onStrangerActivity(acc) {
    const s = store.load();
    if (!s.enabled || store.accountConfig(acc).mode === 'off') return;
    if (!this.hasScript(acc)) return; // không mở hội thoại người lạ khi không thể trả lời
    this.enqueue(acc, async () => {
      if (s.pauseWhenViewing && this.host.isViewing(acc)) {
        // Bạn đang mở tài khoản này: hoãn, thử lại sau 60 giây.
        clearTimeout(this.strangerRetry?.[acc]);
        this.strangerRetry = { ...this.strangerRetry, [acc]: setTimeout(() => this.onStrangerActivity(acc), 60000) };
        return;
      }
      let items = [];
      try {
        items = await this.host.scanStrangers(acc);
      } catch (e) {
        console.error('[ai] scan strangers', e);
      }
      for (const m of items) {
        this.onIncoming(acc, { title: m.contact, body: m.text, isGroup: false, ref: null, stranger: true });
      }
    });
  }

  enqueue(acc, job) {
    const prev = this.queues.get(acc) || Promise.resolve();
    const next = prev.then(job).catch((e) => console.error('[ai]', e));
    this.queues.set(acc, next);
  }

  countRecent(map, key) {
    const now = Date.now();
    const arr = (map.get(key) || []).filter((t) => now - t < HOUR);
    map.set(key, arr);
    return arr.length;
  }

  async process(acc, contact) {
    const s = store.load();
    const cfg = store.accountConfig(acc);
    const c = this.conv(acc, contact);
    const pending = c.pending.splice(0);
    if (!pending.length) return;
    const lastRef = pending[pending.length - 1].ref;
    const accName = this.host.accountName(acc);
    const base = {
      accountId: acc,
      account: accName,
      contact,
      text: pending.map((p) => p.text).join(' | '),
      receivedAt: new Date(pending[0].at || Date.now()).toISOString(),
      msgCount: pending.length,
    };

    if (!s.enabled || cfg.mode === 'off') return;
    if (s.pauseWhenViewing && this.host.isViewing(acc)) {
      this.log({ ...base, status: 'skip', note: 'Bạn đang mở tài khoản này nên AI nhường bạn trả lời' });
      return;
    }
    if (this.countRecent(this.sent, acc) >= s.maxRepliesPerHour) {
      this.log({ ...base, status: 'skip', note: `Vượt giới hạn ${s.maxRepliesPerHour} tin/giờ của tài khoản` });
      this.host.notify(acc, `${accName}: AI tạm dừng`, `Đã đạt giới hạn ${s.maxRepliesPerHour} tin/giờ. ${contact} đang chờ trả lời.`);
      return;
    }
    if (this.countRecent(this.sentContact, c.key) >= s.maxRepliesPerContactPerHour) {
      this.log({ ...base, status: 'skip', note: 'Vượt giới hạn số tin trả lời cho khách này trong 1 giờ' });
      this.host.notify(acc, `${accName}: ${contact} cần bạn trả lời`, 'AI đã trả lời khách này nhiều lần trong 1 giờ.');
      return;
    }

    const prov = providers.byId(s.provider);
    if (!store.providerConf(prov.id, prov).apiKey) {
      if (!this.warnedNoKey) {
        this.warnedNoKey = true;
        this.host.notify(acc, 'ManyZ chưa kết nối AI', `Mở Cài đặt → Kết nối AI và nhập API key ${prov.name} để bật trả lời tự động.`);
      }
      this.log({ ...base, status: 'error', note: `Chưa có API key ${prov.name}` });
      return;
    }

    const scriptId = cfg.scriptId || s.defaultScriptId;
    let result;
    try {
      const script = await store.getScriptText(scriptId);
      if (s.requireScript !== false && !script.trim()) {
        this.warnNoScript(acc);
        this.log({ ...base, status: 'skip', note: 'Kịch bản trống hoặc đã bị xoá nên AI không trả lời.' });
        return;
      }
      result = await askAI(script, contact, c.history.slice(-Math.max(2, s.historyTurns)));
    } catch (e) {
      // Lỗi tạm thời (quá tải, giới hạn số lượt/phút): thử lại sau 30 giây, tối đa 1 lần.
      if (e.transient && !pending[0].retried && !c.pending.length) {
        pending.forEach((p) => (p.retried = true));
        c.pending.unshift(...pending);
        clearTimeout(c.timer);
        c.timer = setTimeout(() => this.enqueue(acc, () => this.process(acc, contact)), 30000);
        this.log({ ...base, status: 'skip', note: `${prov.name}: ${e.message} Sẽ thử lại sau 30 giây.` });
        return;
      }
      this.log({ ...base, status: 'error', note: `${prov.name}: ${e.message}` });
      this.host.notify(acc, `${accName}: AI lỗi`, `${contact} đang chờ trả lời. ${e.message}`);
      return;
    }

    let reply = result.reply;
    if (result.needs_human) {
      this.host.notify(acc, `${accName}: ${contact} cần bạn trả lời`, result.reason || base.text);
      if (!s.sendHandoffMessage) reply = '';
      else if (!reply) reply = s.handoffMessage;
    }
    if (!reply) {
      this.log({ ...base, topic: result.topic, status: 'handoff', note: result.reason || 'Cần người xử lý (không gửi tin chờ)' });
      return;
    }

    const typingMs = Math.min(15000, (reply.length / Math.max(3, s.typingCharsPerSec)) * 1000);
    const send = cfg.mode === 'auto';
    let r;
    try {
      r = await this.host.deliver(acc, { contact, ref: lastRef, text: reply, typingMs, send });
    } catch (e) {
      r = { ok: false, reason: e.message };
    }

    if (r.ok) {
      c.history.push({ role: 'model', text: reply });
      if (send) {
        const now = Date.now();
        this.sent.get(acc).push(now);
        this.sentContact.get(c.key).push(now);
      }
    } else {
      this.host.notify(acc, `${accName}: không gửi được trả lời cho ${contact}`, r.reason || '');
    }
    this.log({
      ...base,
      topic: result.topic,
      responseMs: r.ok ? Date.now() - new Date(base.receivedAt).getTime() : undefined,
      reply,
      status: !r.ok ? 'error' : result.needs_human ? 'handoff' : send ? 'sent' : 'suggested',
      note: !r.ok ? r.reason : result.needs_human ? result.reason || 'Cần người xử lý' : '',
    });
  }

  /** Thử kịch bản trong Cài đặt (không đụng tới Zalo). */
  async test(scriptId, history) {
    const s = store.load();
    const script = await store.getScriptText(scriptId || s.defaultScriptId);
    return askAI(script, 'Khách thử nghiệm', history);
  }

  forgetAccount(acc) {
    for (const [key, c] of this.convs) {
      if (key.startsWith(acc + '|')) {
        clearTimeout(c.timer);
        this.convs.delete(key);
      }
    }
  }
}

module.exports = { Engine, buildSystemPrompt };
