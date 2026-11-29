const $ = (s) => document.querySelector(s);
const { call } = window.api;

let settings = {};
let scripts = [];
let currentScript = null;
let dirty = false;
let testHistory = [];
let testBusy = false;

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const icon = (id) => `<svg><use href="#${id}"/></svg>`;

function toast(msg, err = false) {
  const t = $('#toast');
  t.querySelector('span').textContent = msg;
  t.className = 'show' + (err ? ' is-err' : '');
  clearTimeout(t._h);
  t._h = setTimeout(() => (t.className = ''), err ? 6000 : 3000);
}


async function safe(fn) {
  try {
    return await fn();
  } catch (e) {
    toast(e.message, true);
    return undefined;
  }
}

function fmtTime(iso) {
  const d = new Date(iso);
  return {
    time: d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
    date: d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }),
  };
}

// Màu ảnh đại diện giống thanh bên của cửa sổ chính.
const AVATAR_TONES = [
  ['#ededf7', '#0b0b6b'], ['#e4f9f1', '#0f8a61'], ['#fff1db', '#a35f00'], ['#fdeaf0', '#b4234f'],
  ['#e7f0ff', '#2453b8'], ['#f1ebfd', '#6436c2'], ['#e6f6f9', '#0d7488'],
];
const AVATAR_TONES_DARK = [
  ['#252866', '#c4c4ff'], ['#123a33', '#6ff0c2'], ['#3a2b0e', '#f5c46a'], ['#3d1a2a', '#ff9ab8'],
  ['#172a55', '#8fb6ff'], ['#2c1f55', '#c3a8ff'], ['#0f3340', '#7fdcef'],
];
function tone(id) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const set = document.documentElement.dataset.theme === 'dark' ? AVATAR_TONES_DARK : AVATAR_TONES;
  return set[h % set.length];
}
const initials = (name) => {
  const p = name.trim().split(/\s+/);
  return ((p[0]?.[0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() || 'Z';
};

// ---------------------------------------------------------------- tabs
function openTab(name) {
  if (!document.getElementById('tab-' + name)) name = 'ai';
  document.querySelectorAll('.side nav button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + name));
  if (name === 'log') loadLog();
  if (name === 'stats') window.loadStats?.();
  if (name === 'accounts') loadAccounts();
}
document.querySelectorAll('.side nav button').forEach((b) => (b.onclick = () => openTab(b.dataset.tab)));
window.api.onOpenTab(openTab);

// ---------------------------------------------------------------- công tắc tổng
function renderEnabled() {
  $('#enabled').checked = !!settings.enabled;
  $('#enabledText').textContent = settings.enabled ? 'Đang bật' : 'Đang tạm dừng';
}
$('#enabled').onchange = async (e) => {
  settings = await call('save', { enabled: e.target.checked });
  renderEnabled();
};
document.documentElement.dataset.theme = new URLSearchParams(location.search).get('theme') === 'dark' ? 'dark' : 'light';

window.api.onState((s) => {
  const theme = s.theme === 'dark' ? 'dark' : 'light';
  if (document.documentElement.dataset.theme !== theme) {
    document.documentElement.dataset.theme = theme;
    if ($('#tab-stats').classList.contains('active')) window.redrawStats?.();
  }
  if (settings.enabled !== s.aiEnabled) {
    settings.enabled = s.aiEnabled;
    renderEnabled();
  }
  if ($('#tab-accounts').classList.contains('active')) loadAccounts();
});

// ---------------------------------------------------------------- Kết nối AI
const provMeta = () => settings.catalog.find((p) => p.id === settings.provider) || settings.catalog[0];
const provState = (id) => settings.providerState[id] || {};

function renderProviders() {
  $('#providerGrid').innerHTML = settings.catalog
    .map((p) => {
      const st = provState(p.id);
      const tagCls = p.tag === 'Miễn phí' ? 'free' : p.tag === 'Trả phí' ? 'paid' : '';
      return `<button class="provider${p.id === settings.provider ? ' selected' : ''}" data-id="${esc(p.id)}">
        <span class="radio"></span>
        <div class="p-top"><b>${esc(p.name)}</b><span class="tag ${tagCls}">${esc(p.tag)}</span></div>
        <div class="p-state${st.hasKey ? ' on' : ''}">${st.hasKey ? 'Đã nhập key' : 'Chưa nhập key'}</div>
      </button>`;
    })
    .join('');
  document.querySelectorAll('.provider').forEach((b) => {
    b.onclick = async () => {
      if (b.dataset.id === settings.provider) return;
      settings = await call('save', { provider: b.dataset.id });
      $('#modelList').innerHTML = '';
      renderAi();
    };
  });
}

function renderAi() {
  const p = provMeta();
  const st = provState(p.id);
  renderProviders();
  $('#provTitle').textContent = `${p.name} · ${p.tag}`;
  const badge = $('#keyBadge');
  badge.className = 'badge ' + (st.hasKey ? 'badge-success' : 'badge-muted');
  badge.textContent = st.hasKey ? `Đã lưu key ${st.keyMask}` : 'Chưa kết nối';
  $('#keyLink').hidden = !p.keyUrl;
  $('#keyLink').href = p.keyUrl || '#';
  $('#provNote').textContent = p.note;
  $('#baseUrlRow').hidden = !p.needsBaseUrl;
  $('#baseUrl').value = st.baseUrl || '';
  $('#presetChips').innerHTML = (p.baseUrlPresets || [])
    .map((x) => `<button class="chip" data-url="${esc(x.url)}">${esc(x.name)}</button>`)
    .join('');
  document.querySelectorAll('#presetChips .chip').forEach((c) => {
    c.onclick = async () => {
      $('#baseUrl').value = c.dataset.url;
      settings = await call('setProvider', p.id, { baseUrl: c.dataset.url });
    };
  });
  $('#apiKey').value = '';
  $('#apiKey').placeholder = st.hasKey ? `Đã lưu key ${st.keyMask} — dán key mới nếu muốn thay` : p.keyHint;
  $('#model').value = st.model || '';
  $('#model').placeholder = p.defaultModel || 'Nhập hoặc tải danh sách model';
  $('#modelHint').innerHTML =
    p.id === 'claude'
      ? 'Mặc định <b>claude-opus-5-5</b>. Có thể chọn model nhỏ hơn để tiết kiệm chi phí.'
      : p.id.startsWith('gemini')
        ? 'Nên chọn bản <b>flash</b>: phản hồi nhanh, chi phí thấp.'
        : p.id === 'openai'
          ? 'Các bản <b>mini</b> rẻ và đủ tốt cho trả lời tin nhắn.'
          : 'Nhập tên model theo tài liệu của dịch vụ.';
  // Claude đời mới không nhận mức linh hoạt (temperature).
  $('#tempBox').style.visibility = p.id === 'claude' ? 'hidden' : 'visible';
  $('#temperature').value = settings.temperature;
  $('#tempVal').textContent = settings.temperature;
  $('#freeNotice').hidden = p.id !== 'gemini-free';
  $('#paidNotice').hidden = p.id === 'gemini-free';
  if (typeof renderTest === 'function' && scripts) renderTest(); // mở khoá Chat thử khi vừa có key
}

function fillModels(models) {
  $('#modelList').innerHTML = models.map((m) => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('');
}

$('#saveKey').onclick = async () => {
  const p = provMeta();
  const key = $('#apiKey').value.trim();
  if (!key && !provState(p.id).hasKey) return toast('Hãy dán API key trước.', true);
  if (p.needsBaseUrl && !$('#baseUrl').value.trim()) return toast('Hãy nhập địa chỉ API (Base URL).', true);
  const btn = $('#saveKey');
  btn.disabled = true;
  btn.textContent = 'Đang kiểm tra…';
  const patch = {};
  if (key) patch.apiKey = key;
  if (p.needsBaseUrl) patch.baseUrl = $('#baseUrl').value.trim();
  // Lưu key trước, rồi gọi AI thật một lần để chắc chắn key + model dùng được.
  settings = await call('setProvider', p.id, patch);
  renderAi();
  if (key) toast(`Đã lưu key ${provState(p.id).keyMask}. Đang kiểm tra…`);
  try {
    const r = await call('testProvider', p.id);
    settings = r.settings;
    toast(`Kết nối ${p.name} thành công (model ${provState(p.id).model}).`);
  } catch (e) {
    toast(`Đã lưu key nhưng gọi AI bị lỗi: ${e.message}`, true);
  }
  btn.disabled = false;
  btn.textContent = 'Lưu & kiểm tra';
  renderAi();
  safe(() => call('listModels', p.id)).then((m) => m && fillModels(m));
};
$('#apiKey').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') $('#saveKey').click();
});
$('#loadModels').onclick = async () => {
  const p = provMeta();
  const models = await safe(() => call('listModels', p.id));
  if (models) {
    fillModels(models);
    toast(`Tìm thấy ${models.length} model. Bấm vào ô Model để chọn.`);
    $('#model').focus();
  }
};
$('#model').onchange = async (e) => {
  settings = await call('setProvider', provMeta().id, { model: e.target.value.trim() });
  toast('Đã lưu model.');
};
$('#baseUrl').onchange = async (e) => {
  settings = await call('setProvider', provMeta().id, { baseUrl: e.target.value.trim() });
};
$('#temperature').oninput = (e) => ($('#tempVal').textContent = e.target.value);
$('#temperature').onchange = async (e) => {
  settings = await call('save', { temperature: parseFloat(e.target.value) });
};

// ---------------------------------------------------------------- Tài khoản
async function loadAccounts() {
  const tbody = $('#accRows');
  if (tbody.contains(document.activeElement) && document.activeElement.tagName === 'SELECT') return;
  const [accs, list] = await Promise.all([call('accounts'), call('scripts')]);
  scripts = list;
  if (!accs.length) {
    tbody.innerHTML = '<tr><td colspan="3" class="empty">Chưa có tài khoản Zalo nào. Thêm tài khoản ở cửa sổ chính trước.</td></tr>';
    return;
  }
  const def = scripts.find((s) => s.id === settings.defaultScriptId);
  const label = (s) => esc(s.title) + (s.kind === 'link' ? (s.source === 'sheets' ? ' (Sheets)' : ' (Docs)') : '');
  tbody.innerHTML = accs
    .map((a) => {
      const [bg, fg] = tone(a.id);
      return `<tr data-id="${esc(a.id)}">
      <td><div class="who"><span class="avatar" style="background:${bg};color:${fg}">${a.avatar ? `<img src="${esc(a.avatar)}" alt="">` : esc(initials(a.name))}</span><div><b>${esc(a.name)}</b>${a.mode !== 'off' && !a.hasScript && settings.requireScript !== false ? '<span class="sub warn-line">Chưa có kịch bản — AI sẽ không trả lời</span>' : ''}</div></div></td>
      <td><select class="mode">
        <option value="off" ${a.mode === 'off' ? 'selected' : ''}>Tắt</option>
        <option value="suggest" ${a.mode === 'suggest' ? 'selected' : ''}>Gợi ý — tôi tự gửi</option>
        <option value="auto" ${a.mode === 'auto' ? 'selected' : ''}>Tự động gửi</option>
      </select></td>
      <td><select class="script">
        <option value="">Mặc định${def ? ` — ${label(def)}` : ''}</option>
        ${scripts.map((s) => `<option value="${esc(s.id)}" ${a.scriptId === s.id ? 'selected' : ''}>${label(s)}</option>`).join('')}
      </select></td></tr>`;
    })
    .join('');
  tbody.querySelectorAll('tr').forEach((tr) => {
    const id = tr.dataset.id;
    tr.querySelector('.mode').onchange = async (e) => {
      if (
        e.target.value === 'auto' &&
        !confirm('Bật TỰ ĐỘNG GỬI cho tài khoản này?\n\nTự động trả lời trên tài khoản Zalo cá nhân có thể khiến tài khoản bị khoá. Nên dùng chế độ "Gợi ý" trước.')
      ) {
        e.target.value = 'off';
      }
      await call('setAccount', id, { mode: e.target.value });
      if (e.target.value !== 'off' && !provState(settings.provider).hasKey) toast('Nhớ nhập API key ở mục "Kết nối AI".', true);
    };
    tr.querySelector('.script').onchange = (e) => call('setAccount', id, { scriptId: e.target.value });
  });
}

// ---------------------------------------------------------------- Kịch bản
function setSaveState(text, cls = '') {
  const el = $('#saveState');
  el.textContent = text;
  el.className = 'save-state ' + cls;
}

async function loadScripts(selectId) {
  scripts = await call('scripts');
  const ul = $('#scriptList');
  ul.innerHTML = scripts
    .map((s) => {
      const src =
        s.kind === 'link'
          ? `<span class="src">${icon('i-link')}${s.source === 'sheets' ? 'Google Sheets' : 'Google Docs'}</span>`
          : `<small>${esc(s.file)} · ${(s.size / 1024).toFixed(1)} KB</small>`;
      return `<li data-id="${esc(s.id)}" class="${s.id === (selectId || currentScript) ? 'active' : ''}">
        <b>${s.id === settings.defaultScriptId ? icon('i-star') : ''}<span>${esc(s.title)}</span></b>${src}</li>`;
    })
    .join('');
  ul.querySelectorAll('li').forEach((li) => (li.onclick = () => selectScript(li.dataset.id)));

  // Kịch bản mặc định đã bị xoá -> lấy kịch bản đầu tiên làm mặc định.
  if (scripts.length && !scripts.some((x) => x.id === settings.defaultScriptId)) {
    settings = await call('save', { defaultScriptId: scripts[0].id });
  }
  // Ô chọn kịch bản của Chat thử
  $('#testScript').innerHTML = scripts.map((x) => `<option value="${esc(x.id)}">${esc(x.title)}</option>`).join('');

  const empty = !scripts.length;
  $('#scriptEmpty').hidden = !empty;
  $('#editorHead').hidden = empty;
  $('#scriptBody').hidden = empty;
  $('#testScript').hidden = empty;
  const target = selectId || currentScript || settings.defaultScriptId;
  if (target && scripts.some((x) => x.id === target)) await selectScript(target, true);
  else if (scripts[0]) await selectScript(scripts[0].id, true);
  else {
    currentScript = null;
    $('#scriptBody').value = '';
    $('#linkBar').hidden = true;
    testHistory = [];
    renderTest();
  }
}

function renderLinkBar(s) {
  const bar = $('#linkBar');
  bar.hidden = s.kind !== 'link';
  if (s.kind !== 'link') return;
  $('#linkSource').textContent = s.source === 'sheets' ? 'Đồng bộ từ Google Sheets' : 'Đồng bộ từ Google Docs';
  const meta = $('#linkMeta');
  if (s.error) {
    meta.className = 'err';
    meta.textContent = `Lần tải gần nhất bị lỗi: ${s.error} Đang dùng bản đã lưu.`;
  } else {
    const t = s.fetchedAt ? fmtTime(s.fetchedAt) : null;
    meta.className = '';
    meta.textContent = `${t ? `Cập nhật lúc ${t.time} ${t.date}` : 'Chưa tải'} · Tự tải lại mỗi ${settings.linkRefreshMin} phút khi có tin nhắn. Sửa nội dung trực tiếp trên Google.`;
  }
}

async function selectScript(id, force) {
  if (!force && id === currentScript) return;
  if (dirty && !confirm('Kịch bản hiện tại chưa lưu. Bỏ thay đổi?')) return;
  currentScript = id;
  const s = scripts.find((x) => x.id === id) || { kind: 'file' };
  $('#scriptTitle').textContent = s.title || id;
  $('#scriptBody').value = await call('readScript', id);
  $('#scriptBody').readOnly = s.kind === 'link';
  $('#saveScript').hidden = s.kind === 'link';
  renderLinkBar(s);
  dirty = false;
  setSaveState('');
  document.querySelectorAll('#scriptList li').forEach((li) => li.classList.toggle('active', li.dataset.id === id));
  $('#setDefault').disabled = id === settings.defaultScriptId;
  $('#testScript').value = id;
  testHistory = [];
  renderTest();
}

$('#scriptBody').oninput = () => {
  dirty = true;
  setSaveState('Chưa lưu', 'dirty');
};
async function saveScript() {
  if (!currentScript || $('#scriptBody').readOnly) return;
  await safe(() => call('writeScript', currentScript, $('#scriptBody').value));
  dirty = false;
  await loadScripts(currentScript);
  setSaveState('Đã lưu', 'saved');
}
$('#saveScript').onclick = saveScript;
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key.toLowerCase() === 's' && $('#tab-scripts').classList.contains('active')) {
    e.preventDefault();
    saveScript();
  }
});
$('#importScript').onclick = async () => {
  const ids = await safe(() => call('importScript'));
  if (ids && ids.length) {
    dirty = false;
    await loadScripts(ids[0]);
    toast(`Đã tải lên ${ids.length} kịch bản.`);
  }
};
$('#newScript').onclick = async () => {
  if (dirty && !confirm('Kịch bản hiện tại chưa lưu. Bỏ thay đổi?')) return;
  const id = await call('createScript', 'Kịch bản mới');
  dirty = false;
  await loadScripts(id);
  const body = $('#scriptBody');
  body.value =
    '# Kịch bản mới\n\n## Vai trò & cách xưng hô\n\n## Sản phẩm & giá\n\n## Giao hàng, thanh toán, đổi trả\n\n## Câu hỏi thường gặp\n\n## Những điều KHÔNG được làm\n';
  dirty = true;
  setSaveState('Chưa lưu — sửa dòng "# …" đầu tiên để đặt tên', 'dirty');
  body.focus();
  body.setSelectionRange(2, 14);
};
$('#deleteScript').onclick = async () => {
  if (!currentScript || !confirm('Xoá kịch bản này? Không thể hoàn tác.')) return;
  await call('deleteScript', currentScript);
  dirty = false;
  currentScript = null;
  await loadScripts();
};
$('#setDefault').onclick = async () => {
  settings = await call('save', { defaultScriptId: currentScript });
  await loadScripts(currentScript);
  toast('Đã đặt làm kịch bản mặc định.');
};
$('#openFolder').onclick = () => call('openScriptsFolder');

// Kịch bản từ Google Docs / Sheets
const linkDlg = $('#linkDialog');
$('#linkScript').onclick = () => {
  if (dirty && !confirm('Kịch bản hiện tại chưa lưu. Bỏ thay đổi?')) return;
  $('#linkUrl').value = '';
  $('#linkTitle').value = '';
  $('#linkError').textContent = '';
  linkDlg.showModal();
  $('#linkUrl').focus();
};
linkDlg.querySelector('form').addEventListener('submit', async (e) => {
  if (e.submitter && e.submitter.value !== 'ok') return; // Enter hoặc nút Thêm
  e.preventDefault();
  const url = $('#linkUrl').value.trim();
  if (!url) {
    $('#linkError').textContent = 'Hãy dán link tài liệu.';
    return;
  }
  const btn = $('#linkSave');
  btn.disabled = true;
  btn.textContent = 'Đang tải…';
  $('#linkError').textContent = '';
  try {
    const id = await call('addLinkScript', url, $('#linkTitle').value.trim());
    linkDlg.close();
    dirty = false;
    await loadScripts(id);
    toast('Đã thêm kịch bản từ Google.');
  } catch (err) {
    $('#linkError').textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Thêm kịch bản';
  }
});
$('#openLink').onclick = () => {
  const s = scripts.find((x) => x.id === currentScript);
  if (s?.url) call('openExternal', s.url);
};
$('#refreshLink').onclick = async () => {
  const btn = $('#refreshLink');
  btn.disabled = true;
  const ok = await safe(() => call('refreshLinkScript', currentScript));
  btn.disabled = false;
  await loadScripts(currentScript);
  if (ok !== undefined) toast('Đã tải lại nội dung mới nhất.');
};

// Chat thử
/** Lý do chưa chat thử được (null = sẵn sàng). */
function testBlocker() {
  if (!scripts.length || !currentScript) return { text: 'Thêm một kịch bản trước để chat thử.', action: null };
  const p = settings.catalog?.find((x) => x.id === settings.provider);
  if (!provState(settings.provider).hasKey) {
    return { text: `Chưa nhập API key cho ${p ? p.name : 'AI'}.`, action: ['Mở Kết nối AI', () => openTab('ai')] };
  }
  return null;
}

function renderTest() {
  const box = $('#testChat');
  const block = testBlocker();
  $('#testInput').disabled = !!block;
  $('#testSend').disabled = !!block;
  if (block && !testHistory.length) {
    box.innerHTML = `<div class="chat-empty">${esc(block.text)}${block.action ? `<br><button class="btn btn-sm btn-primary" id="testAction">${esc(block.action[0])}</button>` : ''}</div>`;
    if (block.action) $('#testAction').onclick = block.action[1];
    return;
  }
  if (!testHistory.length && !testBusy) {
    const title = scripts.find((x) => x.id === currentScript)?.title || '';
    box.innerHTML = `<div class="chat-empty">Nhập tin nhắn như một khách hàng để xem AI trả lời theo kịch bản <b>${esc(title)}</b>.</div>`;
    return;
  }
  box.innerHTML =
    testHistory
      .map(
        (h) => `<div class="msg ${h.role}">
        <span class="who-line">${h.role === 'user' ? 'Khách' : 'Trả lời'}</span>
        <div class="bubble">${esc(h.text)}</div>
        ${h.flag ? `<span class="flag badge badge-warning" title="${esc(h.flag)}">Cần người xử lý</span>` : ''}
      </div>`,
      )
      .join('') + (testBusy ? '<div class="typing"><i></i><i></i><i></i></div>' : '');
  box.scrollTop = box.scrollHeight;
}
async function sendTest() {
  const text = $('#testInput').value.trim();
  const block = testBlocker();
  if (block) {
    toast(block.text, true);
    return;
  }
  if (!text || testBusy) return;
  if (dirty) await saveScript();
  $('#testInput').value = '';
  testHistory.push({ role: 'user', text });
  testBusy = true;
  renderTest();
  const r = await safe(() => call('test', currentScript, testHistory.map(({ role, text: t }) => ({ role, text: t }))));
  testBusy = false;
  if (r) testHistory.push({ role: 'model', text: r.reply || '(không có câu trả lời)', flag: r.needs_human ? r.reason || 'Có' : '' });
  renderTest();
  $('#testInput').focus();
}
$('#testSend').onclick = sendTest;
$('#testScript').onchange = (e) => selectScript(e.target.value);
$('#restoreSample').onclick = async () => {
  const id = await safe(() => call('restoreSample'));
  if (id) {
    settings = await call('get');
    await loadScripts(id);
    toast('Đã khôi phục kịch bản mẫu "Mây Store". Hãy sửa lại cho đúng cửa hàng của bạn.');
  }
};
$('#emptyNew').onclick = () => $('#newScript').click();
$('#emptyUpload').onclick = () => $('#importScript').click();
$('#emptyLink').onclick = () => $('#linkScript').click();
// Chỉ bắt phím Enter (không trả về false cho phím khác, vì như vậy sẽ chặn luôn việc gõ chữ).
// Bỏ qua Enter khi bộ gõ tiếng Việt đang ghép chữ (isComposing).
$('#testInput').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing || e.shiftKey) return;
  e.preventDefault();
  sendTest();
});
$('#testReset').onclick = () => {
  testHistory = [];
  renderTest();
};

// ---------------------------------------------------------------- An toàn
const NUM = ['minDelaySec', 'maxDelaySec', 'typingCharsPerSec', 'maxRepliesPerHour', 'maxRepliesPerContactPerHour', 'historyTurns'];
const BOOL = ['requireScript', 'strictScript', 'pauseWhenViewing', 'replyInGroups', 'sendHandoffMessage'];
function renderSafety() {
  NUM.forEach((k) => ($('#' + k).value = settings[k]));
  BOOL.forEach((k) => ($('#' + k).checked = !!settings[k]));
  $('#handoffMessage').value = settings.handoffMessage;
}
$('#saveSafety').onclick = async () => {
  const patch = { handoffMessage: $('#handoffMessage').value.trim() };
  NUM.forEach((k) => (patch[k] = Math.max(1, parseInt($('#' + k).value, 10) || settings[k])));
  BOOL.forEach((k) => (patch[k] = $('#' + k).checked));
  if (patch.maxDelaySec < patch.minDelaySec) patch.maxDelaySec = patch.minDelaySec;
  settings = await call('save', patch);
  renderSafety();
  const el = $('#safetySaved');
  el.textContent = 'Đã lưu thay đổi';
  el.className = 'save-state saved';
  setTimeout(() => (el.textContent = ''), 2500);
};

// ---------------------------------------------------------------- Nhật ký
const STATUS = {
  sent: ['Đã gửi', 'badge-success'],
  suggested: ['Đã soạn sẵn', 'badge-info'],
  handoff: ['Cần người', 'badge-warning'],
  skip: ['Bỏ qua', 'badge-muted'],
  error: ['Lỗi', 'badge-danger'],
};
async function loadLog() {
  const rows = await call('log');
  $('#logRows').innerHTML = rows.length
    ? rows
        .map((r) => {
          const t = fmtTime(r.time);
          const [label, cls] = STATUS[r.status] || [r.status, 'badge-muted'];
          return `<tr>
        <td><div class="time">${esc(t.time)}<br>${esc(t.date)}</div></td>
        <td><b style="color:var(--heading);font-weight:600">${esc(r.contact)}</b><div class="sub">${esc(r.account)}</div></td>
        <td>${esc(r.text)}</td>
        <td>${esc(r.reply || '—')}</td>
        <td><span class="badge ${cls}">${esc(label)}</span>${r.note ? `<span class="note">${esc(r.note)}</span>` : ''}</td>
      </tr>`;
        })
        .join('')
    : '<tr><td colspan="5" class="empty">Chưa có tin nhắn nào được xử lý.</td></tr>';
}
$('#refreshLog').onclick = loadLog;
$('#clearLog').onclick = async () => {
  if (confirm('Xoá toàn bộ nhật ký?')) {
    await call('clearLog');
    loadLog();
  }
};
window.api.onLogUpdated(() => {
  if ($('#tab-log').classList.contains('active')) loadLog();
});

// ---------------------------------------------------------------- khởi động
(async () => {
  settings = await call('get');
  renderEnabled();
  renderAi();
  renderSafety();
  await loadScripts();
  openTab(new URLSearchParams(location.search).get('tab') || 'stats');
})();

// Nút X / Huỷ trong hộp thoại: đóng mà không lưu. Nút chính là nút submit duy nhất nên Enter = Lưu/Thêm.
document.querySelectorAll('dialog [data-close]').forEach((b) => {
  b.addEventListener('click', () => b.closest('dialog').close('cancel'));
});


// ---------------------------------------------------------------- Cập nhật
const UPD_TEXT = {
  dev: 'Bản đang chạy từ mã nguồn (npm start) – chỉ bản cài đặt mới tự cập nhật.',
  idle: 'Chưa kiểm tra.',
  checking: 'Đang kiểm tra bản mới…',
  latest: 'Bạn đang dùng bản mới nhất.',
  downloading: 'Đang tải bản mới…',
  ready: 'Đã tải xong bản mới. Khởi động lại để cài.',
  'available-portable': 'Có bản mới. Bản chạy ngay (portable) không tự cài được – hãy tải bản mới về.',
  error: '',
};
function renderUpdate(st) {
  if (!st) return;
  $('#updVersion').textContent = st.version;
  let text = st.status === 'error' ? `Lỗi: ${st.error}` : UPD_TEXT[st.status] || '';
  if (st.checkedAt && ['latest', 'error'].includes(st.status)) {
    text += ` (lúc ${new Date(st.checkedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })})`;
  }
  $('#updStatus').textContent = text;
  $('#updStatus').className = 'hint' + (st.status === 'error' ? ' upd-err' : '');
  $('#updCheck').disabled = ['checking', 'downloading', 'dev'].includes(st.status);
  $('#updInstall').hidden = st.status !== 'ready';
  $('#updOpen').hidden = st.status !== 'available-portable';
  $('#updProgressBox').hidden = st.status !== 'downloading';
  $('#updBar').style.width = `${st.progress || 0}%`;
  $('#updProgressText').textContent = `Đang tải ManyZ ${st.newVersion}: ${st.progress || 0}%`;
  const hasNotes = ['downloading', 'ready', 'available-portable'].includes(st.status) && st.newVersion;
  $('#updNotesBox').hidden = !hasNotes;
  $('#updNewVersion').textContent = st.newVersion || '';
  $('#updNotes').textContent = st.notes || 'Không có ghi chú.';
  $('#updDot').hidden = !['ready', 'available-portable'].includes(st.status);
}
$('#updCheck').onclick = async () => renderUpdate(await safe(() => call('checkUpdate')));
$('#updInstall').onclick = () => call('installUpdate');
$('#updOpen').onclick = () => call('openReleases');
$('#autoUpdate').onchange = async (e) => {
  settings = await call('save', { autoUpdate: e.target.checked });
  toast(e.target.checked ? 'Đã bật tự động cập nhật.' : 'Đã tắt tự động cập nhật.');
};
window.api.onUpdateState(renderUpdate);
(async () => {
  renderUpdate(await call('updateState'));
  const s = await call('get');
  $('#autoUpdate').checked = s.autoUpdate !== false;
})();
