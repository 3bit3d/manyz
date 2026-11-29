// Chạy trong mỗi khung Zalo Web (thế giới cô lập, không lộ API ra trang).
//
// Cách bắt tin mới: Zalo Web gọi `new Notification(tênNgườiGửi, { body: nộiDung })` khi có tin.
// Ta bọc Notification để biết tin mới (thông báo thật vẫn hiện bình thường), và giữ lại
// đối tượng thông báo để "bấm" vào nó -> Zalo tự mở đúng hội thoại.
//
// Cách gửi: kiểm tra đúng hội thoại đã mở -> gõ chữ vào ô chat -> nhấn Enter.
// Không dựa vào tên class CSS của Zalo (hay thay đổi) mà dựa vào vị trí và nội dung hiển thị.
const { ipcRenderer } = require('electron');

const MAIN_WORLD = `(() => {
  const Orig = window.Notification;
  if (!Orig || window.__manyzHooked) return;
  window.__manyzHooked = true;
  const live = new Map();
  let seq = 0;
  class ManyZNotification extends Orig {
    constructor(title, opts) {
      super(title, opts);
      opts = opts || {};
      const id = ++seq;
      live.set(id, this);
      if (live.size > 300) live.delete(live.keys().next().value);
      window.postMessage({ __manyz: 'notify', id, title: String(title || ''), body: String(opts.body || ''), tag: String(opts.tag || '') }, '*');
    }
  }
  window.Notification = ManyZNotification;
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.__manyz !== 'click') return;
    const n = live.get(e.data.id);
    if (n) { try { n.dispatchEvent(new Event('click')); } catch (_) {} }
  });
})();`;

function injectMainWorld() {
  const s = document.createElement('script');
  s.textContent = MAIN_WORLD;
  (document.head || document.documentElement).appendChild(s);
  s.remove();
}
if (document.documentElement) injectMainWorld();
else {
  new MutationObserver((_m, obs) => {
    if (document.documentElement) {
      obs.disconnect();
      injectMainWorld();
    }
  }).observe(document, { childList: true });
}

// Tin nhóm thường có nội dung dạng "Tên người gửi: nội dung".
const GROUP_BODY = /^[^:\n]{1,40}:\s/;

window.addEventListener('message', (e) => {
  if (e.source !== window || !e.data || e.data.__manyz !== 'notify') return;
  const { id, title, body } = e.data;
  ipcRenderer.send('ai:incoming', { ref: id, title, body, isGroup: GROUP_BODY.test(body) });
});

// ------------------------------------------------------------------ tiện ích DOM

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (t) => (t || '').replace(/\s+/g, ' ').trim();

function visible(el) {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const st = getComputedStyle(el);
  return st.visibility !== 'hidden' && st.display !== 'none' && st.opacity !== '0';
}

/** Các phần tử hiển thị đúng chữ `text`. */
function elementsWithText(text) {
  const want = norm(text);
  const out = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    if (norm(n.nodeValue) === want && n.parentElement && visible(n.parentElement)) out.push(n.parentElement);
  }
  return out;
}

/** Ô danh sách hội thoại chiếm phần bên trái; tiêu đề hội thoại nằm ở đầu khung chat bên phải. */
function listRightEdge() {
  return Math.min(480, window.innerWidth * 0.45);
}

function isConversationOpen(contact) {
  const want = norm(contact);
  // 1) Ô nhập tin của Zalo ghi tên người đang chat ở thuộc tính data-trailer (chắc chắn nhất).
  const input = document.getElementById('richInput');
  const trailer = input && input.getAttribute('data-trailer');
  if (trailer) return norm(trailer) === want;
  // 2) Tiêu đề hội thoại.
  const title = document.querySelector('.header-title');
  if (title && visible(title)) return norm(title.textContent) === want;
  // 3) Dự phòng: chữ ở đầu khung chat bên phải.
  return elementsWithText(contact).some((el) => {
    const r = el.getBoundingClientRect();
    return r.top < 130 && r.left > listRightEdge() - 100;
  });
}

function findEditor() {
  const byId = document.getElementById('richInput');
  if (byId && visible(byId)) return byId;
  const cands = [...document.querySelectorAll('[contenteditable="true"], textarea')]
    .filter(visible)
    .filter((el) => {
      const r = el.getBoundingClientRect();
      return r.top > window.innerHeight * 0.45 && r.left > listRightEdge() - 100;
    })
    .sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
  return cands[0] || null;
}

const editorText = (el) => norm(el.value !== undefined ? el.value : el.innerText);

function realClick(el) {
  const r = el.getBoundingClientRect();
  const opts = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
    const Ev = type.startsWith('pointer') ? PointerEvent : MouseEvent;
    el.dispatchEvent(new Ev(type, opts));
  }
}

async function waitFor(fn, timeout = 4000, step = 150) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const v = fn();
    if (v) return v;
    await sleep(step);
  }
  return fn();
}

async function openConversation(contact, ref) {
  if (isConversationOpen(contact)) return true;
  // 1) "Bấm" vào thông báo -> Zalo mở hội thoại tương ứng.
  if (ref) {
    window.postMessage({ __manyz: 'click', id: ref }, '*');
    if (await waitFor(() => isConversationOpen(contact), 3000)) return true;
  }
  // 2) Tìm tên khách trong danh sách hội thoại bên trái.
  const item = convItems().find((c) => c.name === norm(contact));
  const el = item ? item.el.querySelector('.conv-item') || item.el : elementsWithText(contact).find((e) => e.getBoundingClientRect().left < listRightEdge() - 100);
  if (el) {
    realClick(el);
    if (await waitFor(() => isConversationOpen(contact), 3000)) return true;
  }
  // 3) Khách chưa kết bạn: tìm trong mục "Tin nhắn từ người lạ".
  if (await openStrangerBox()) {
    const s = convItems().find((c) => c.name === norm(contact));
    if (s) {
      realClick(s.el.querySelector('.conv-item') || s.el);
      const ok = await waitFor(() => isConversationOpen(contact), 3000);
      closeStrangerBox();
      if (ok) return true;
    } else closeStrangerBox();
  }
  return false;
}

// ------------------------------------------------------------------ tin nhắn từ người lạ
// Zalo Web KHÔNG phát thông báo cho tin từ người chưa kết bạn; tin nằm trong mục
// "Tin nhắn từ người lạ" (dòng có anim-data-id="stranger_box"). Ta theo dõi dòng này,
// khi có thay đổi thì mở mục, đọc tin mới của từng hội thoại chưa đọc rồi đóng mục lại.

/** Các dòng hội thoại đang hiển thị trong danh sách: { el, id, name, unread }. */
function convItems() {
  return [...document.querySelectorAll('#conversationList [anim-data-id]')].map((el) => ({
    el,
    id: el.getAttribute('anim-data-id'),
    name: norm(el.querySelector('.conv-item-title__name')?.textContent),
    unread: !!el.querySelector('[class*="unread"], [class*="badge"]'),
  }));
}

const strangerRow = () => document.querySelector('#conversationList [anim-data-id="stranger_box"]');
// Dải lọc "Người lạ" phía trên danh sách (có nút đóng riêng). Không dùng nhãn "NGƯỜI LẠ" ở tiêu đề hội thoại.
const strangerFilterOn = () =>
  !!document.querySelector('[data-id="div_MiniLabel_OpenLabelList"] [data-translate-inner="STR_STRANGERS"]') ||
  !!document.querySelector('[data-id="btn_MiniLabel_CloseSelectLab"]');

async function openStrangerBox() {
  if (strangerFilterOn()) return true;
  const row = strangerRow();
  if (!row) return false;
  realClick(row.querySelector('.conv-item') || row);
  return !!(await waitFor(strangerFilterOn, 2500));
}

function closeStrangerBox() {
  const btn = document.querySelector('[data-id="btn_MiniLabel_CloseSelectLab"]');
  if (btn && strangerFilterOn()) realClick(btn);
}

/** Dấu hiệu "có gì mới" của mục người lạ (bỏ phần thời gian tương đối như "3 phút"). */
function strangerSignature() {
  const row = strangerRow();
  if (!row) return '';
  const text = norm(row.textContent).replace(/(\d+\s*(giây|phút|giờ|ngày|tuần|tháng|năm))|vài giây|hôm qua/gi, '');
  return `${text}|${!!row.querySelector('[class*="unread"], [class*="badge"]')}`;
}

// Mã các tin đã xử lý – lưu trong localStorage của chính tài khoản để khởi động lại không đọc lại tin cũ.
const SEEN_KEY = '__manyz_seen_msgs';
const seenMsgIds = new Set((() => {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) || '[]');
  } catch {
    return [];
  }
})());
function markSeen(id) {
  seenMsgIds.add(id);
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seenMsgIds].slice(-500)));
  } catch {}
}
const strangerPreviews = new Map(); // id hội thoại -> dòng xem trước lần quét trước
let strangerPreviewsReady = false;
const previewOf = (el) => norm(el.textContent).replace(/(\d+\s*(giây|phút|giờ|ngày|tuần|tháng|năm))|vài giây|hôm qua/gi, '');

/** Tin khách gửi trong hội thoại đang mở, kể từ tin cuối của mình. */
function readIncomingMessages() {
  const frames = [...document.querySelectorAll('[id^="message-frame_"]')];
  const out = [];
  for (const f of frames) {
    const holder = f.closest('.chat-item') || f.parentElement;
    const r = f.getBoundingClientRect();
    const mine = /\bme\b/.test(String(holder.className)) || (r.width > 0 && innerWidth - r.right < r.left - listRightEdge());
    if (mine) {
      out.length = 0; // chỉ lấy tin khách gửi SAU tin cuối của mình
      continue;
    }
    const tc = f.querySelector('[data-component="text-container"]');
    const id = (tc && tc.id) || f.id;
    let text = tc ? norm([...tc.querySelectorAll('.text')].map((x) => x.textContent).join(' ') || tc.textContent) : '';
    if (!text) text = f.querySelector('img') ? '[Hình ảnh]' : f.querySelector('video') ? '[Video]' : '[Tin không phải chữ]';
    out.push({ id, text });
  }
  return out;
}

/** Quét mục người lạ: trả về [{ contact, text, msgId }] các tin chưa xử lý. */
async function scanStrangers() {
  const results = [];
  if (!(await openStrangerBox())) return results;
  await sleep(600);
  // Hội thoại cần đọc: đang có dấu chưa đọc, hoặc dòng xem trước đã đổi so với lần quét trước
  // (trường hợp hội thoại đang mở sẵn nên Zalo tự đánh dấu đã đọc).
  const items = convItems().filter((c) => c.name);
  const candidates = items
    .filter((c) => {
      const prev = strangerPreviews.get(c.id);
      return c.unread || (strangerPreviewsReady && prev !== previewOf(c.el));
    })
    .slice(0, 5);
  items.forEach((c) => strangerPreviews.set(c.id, previewOf(c.el)));
  strangerPreviewsReady = true;
  for (const c of candidates) {
    realClick(c.el.querySelector('.conv-item') || c.el);
    if (!(await waitFor(() => isConversationOpen(c.name), 3000))) continue;
    await sleep(800); // chờ tin nhắn hiện đủ
    for (const m of readIncomingMessages()) {
      if (seenMsgIds.has(m.id)) continue;
      markSeen(m.id);
      results.push({ contact: c.name, text: m.text, msgId: m.id });
    }
  }
  closeStrangerBox();
  return results;
}

let lastStrangerSig = null;
function checkStrangers() {
  const sig = strangerSignature();
  if (!sig) return;
  const changed = lastStrangerSig !== null && sig !== lastStrangerSig;
  const firstWithUnread = lastStrangerSig === null && /\|true$/.test(sig);
  lastStrangerSig = sig;
  if (changed || firstWithUnread) ipcRenderer.send('stranger:activity');
}
window.addEventListener('load', () => setInterval(checkStrangers, 5000));

ipcRenderer.on('stranger:scan', async (_e, { reqId }) => {
  let items = [];
  try {
    items = await scanStrangers();
  } catch (err) {
    console.error('[manyz] scan', err);
  }
  lastStrangerSig = strangerSignature();
  ipcRenderer.send('stranger:scanned', { reqId, items });
});

async function typeText(editor, text, typingMs) {
  editor.focus();
  const lines = text.split(/\r?\n/);
  const chunks = [];
  lines.forEach((line, i) => {
    line.split(/(?<=\s)/).forEach((w) => chunks.push(w));
    if (i < lines.length - 1) chunks.push('\n');
  });
  const per = chunks.length ? typingMs / chunks.length : 0;
  for (const c of chunks) {
    if (c === '\n') {
      if (!document.execCommand('insertLineBreak')) document.execCommand('insertText', false, ' ');
    } else {
      document.execCommand('insertText', false, c);
    }
    if (per > 0) await sleep(per * (0.6 + Math.random() * 0.8));
  }
}

function findSendButton(editor) {
  const er = editor.getBoundingClientRect();
  return [...document.querySelectorAll('[title], [aria-label], button, div[role="button"]')]
    .filter(visible)
    .find((el) => {
      const label = `${el.getAttribute('title') || ''} ${el.getAttribute('aria-label') || ''} ${el.innerText || ''}`;
      const r = el.getBoundingClientRect();
      return /^\s*gửi\b|send/i.test(label.trim()) && Math.abs(r.top - er.top) < 120 && r.left >= er.left;
    });
}

async function deliver(job) {
  const { contact, ref, text, typingMs, send } = job;

  if (!(await openConversation(contact, ref))) {
    return { ok: false, reason: `Không mở/xác minh được hội thoại "${contact}" nên không gửi (để tránh gửi nhầm người).` };
  }
  await sleep(400);
  const editor = await waitFor(findEditor, 3000);
  if (!editor) return { ok: false, reason: 'Không tìm thấy ô nhập tin nhắn.' };
  if (editorText(editor)) {
    return { ok: false, reason: 'Ô chat đang có tin nháp, AI không ghi đè.' };
  }

  await typeText(editor, text, typingMs);
  // Kiểm tra lại: vẫn đúng hội thoại và ô chat có đúng nội dung.
  if (!isConversationOpen(contact)) {
    return { ok: false, reason: 'Hội thoại bị chuyển trong lúc gõ, đã dừng.' };
  }
  const typed = editorText(editor);
  if (!typed || !norm(text).startsWith(typed.slice(0, 20))) {
    return { ok: false, reason: 'Gõ chữ vào ô chat không thành công.' };
  }
  if (!send) return { ok: true, suggested: true };

  // Nhấn Enter thật (từ tiến trình chính), rồi xác nhận đã gửi.
  // Zalo thay ô nhập bằng phần tử mới sau khi gửi -> luôn tìm lại ô nhập, và xác nhận thêm bằng
  // việc câu trả lời đã xuất hiện là tin cuối của mình trong khung chat.
  const sentOk = () => {
    const cur = findEditor();
    return (cur && !editorText(cur)) || lastOwnMessageMatches(text);
  };
  editor.focus();
  await ipcRenderer.invoke('ai:press-enter');
  if (await waitFor(sentOk, 2500)) return { ok: true };

  const cur = findEditor() || editor;
  cur.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
  if (await waitFor(sentOk, 1200)) return { ok: true };

  const btn = findSendButton(cur);
  if (btn) {
    realClick(btn);
    if (await waitFor(sentOk, 1500)) return { ok: true };
  }
  return { ok: false, reason: 'Đã gõ câu trả lời nhưng không bấm gửi được (tin vẫn nằm trong ô chat).' };
}

/** Tin cuối cùng mình gửi trong khung chat có trùng (phần đầu) với câu trả lời không. */
function lastOwnMessageMatches(text) {
  const frames = [...document.querySelectorAll('[id^="message-frame_"]')];
  for (let i = frames.length - 1; i >= 0; i--) {
    const holder = frames[i].closest('.chat-item');
    if (!holder || !/\bme\b/.test(String(holder.className))) continue;
    const tc = frames[i].querySelector('[data-component="text-container"]');
    const got = norm(tc ? tc.textContent : '');
    return !!got && norm(text).startsWith(got.slice(0, 30));
  }
  return false;
}

// ------------------------------------------------------------------ ảnh đại diện của tài khoản
// Sau khi đăng nhập, Zalo Web hiển thị ảnh đại diện của chính bạn ở góc trên cùng của thanh điều hướng
// bên trái. Tìm ảnh tròn nhỏ ở vùng đó (không dựa vào tên class của Zalo) và báo cho ManyZ.
let lastAvatar = '';

function findOwnAvatar() {
  const imgs = [...document.querySelectorAll('img')].filter((img) => {
    if (!img.complete || !img.naturalWidth || !visible(img)) return false;
    const r = img.getBoundingClientRect();
    return r.left < 80 && r.top < 140 && r.width >= 24 && r.width <= 72 && Math.abs(r.width - r.height) < 4;
  });
  imgs.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
  const img = imgs.find((i) => /^(https?:|data:image)/.test(i.currentSrc || i.src));
  return img ? img.currentSrc || img.src : '';
}

let lastName = '';

function checkAvatar() {
  // Tiêu đề trang khi đã đăng nhập: "Zalo - Tên tài khoản" (có thể kèm "(3) " số tin chưa đọc phía trước).
  const m = /Zalo\s*[-–]\s*(.+)$/.exec(document.title.replace(/^\(\d+\+?\)\s*/, ''));
  if (m && !/đăng nhập/i.test(m[1]) && m[1] !== lastName) {
    lastName = m[1];
    ipcRenderer.send('account:name', lastName);
  }
  const url = findOwnAvatar();
  if (url && url !== lastAvatar) {
    lastAvatar = url;
    ipcRenderer.send('account:avatar', url);
  }
}
window.addEventListener('load', () => {
  // Kiểm tra dày lúc mới mở (đang đăng nhập), sau đó thưa hơn để bắt khi đổi ảnh.
  let n = 0;
  const fast = setInterval(() => {
    checkAvatar();
    if (++n > 60 || lastAvatar) clearInterval(fast);
  }, 3000);
  setInterval(checkAvatar, 60000);
});

ipcRenderer.on('ai:deliver', async (_e, job) => {
  let result;
  try {
    result = await deliver(job);
  } catch (err) {
    result = { ok: false, reason: String(err && err.message ? err.message : err) };
  }
  ipcRenderer.send('ai:delivered', { reqId: job.reqId, ...result });
});
