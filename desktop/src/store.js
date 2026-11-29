// Lưu cài đặt AI, kịch bản và nhật ký trong thư mục dữ liệu của ứng dụng.
const { app, safeStorage, net } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const dir = () => app.getPath('userData');
const settingsFile = () => path.join(dir(), 'ai-settings.json');
const scriptsDir = () => path.join(dir(), 'scripts');
const logFile = () => path.join(dir(), 'ai-log.jsonl');

const DEFAULTS = {
  enabled: true, // công tắc tổng
  theme: 'light', // giao diện: 'light' | 'dark'
  autoUpdate: true, // tự kiểm tra & tải bản cập nhật từ GitHub
  provider: 'gemini-free', // nhà cung cấp AI đang dùng
  providers: {}, // providerId -> { keyEnc, model, baseUrl }
  temperature: 0.4,
  defaultScriptId: 'mau-shop-thoi-trang',
  accounts: {}, // accountId -> { mode: 'off'|'suggest'|'auto', scriptId: '' }
  minDelaySec: 8, // chờ ngẫu nhiên trước khi trả lời (gom nhiều tin liên tiếp)
  maxDelaySec: 20,
  typingCharsPerSec: 12, // tốc độ "gõ" giả lập
  maxRepliesPerHour: 40, // mỗi tài khoản
  maxRepliesPerContactPerHour: 8,
  replyInGroups: false,
  pauseWhenViewing: true, // không tự xử lý khi bạn đang mở đúng tài khoản đó
  historyTurns: 12, // số lượt hội thoại gần nhất gửi cho AI
  handoffMessage: 'Dạ câu này em cần kiểm tra lại, em báo lại anh/chị ngay ạ!',
  sendHandoffMessage: true,
  requireScript: true, // tài khoản không có kịch bản -> AI không trả lời
  strictScript: true, // chỉ trả lời nội dung có trong kịch bản, ngoài kịch bản -> chuyển cho người
  linkRefreshMin: 10, // kịch bản từ Google Docs/Sheets: tải lại sau mỗi N phút
};

let cache = null;

function load() {
  if (cache) return cache;
  try {
    cache = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) };
  } catch {
    cache = { ...DEFAULTS };
  }
  // Chuyển cấu hình Gemini của bản cũ (apiKeyEnc/model ở gốc) sang providers.
  if (cache.apiKeyEnc !== undefined || cache.model !== undefined) {
    const old = cache.providers['gemini-free'] || {};
    cache.providers = {
      ...cache.providers,
      'gemini-free': { keyEnc: old.keyEnc || cache.apiKeyEnc || '', model: old.model || cache.model || '' },
    };
    delete cache.apiKeyEnc;
    delete cache.model;
    fs.writeFileSync(settingsFile(), JSON.stringify(cache, null, 2), 'utf8');
  }
  for (const id of ['gemini-free', 'gemini-paid']) {
    const c = cache.providers[id];
    if (c && (!c.model || c.model === 'gemini-2.5-flash')) c.model = 'gemini-flash-latest';
  }
  ensureSampleScript();
  return cache;
}

function save(patch) {
  cache = { ...load(), ...patch };
  fs.writeFileSync(settingsFile(), JSON.stringify(cache, null, 2), 'utf8');
  return cache;
}

// ---------- Nhà cung cấp AI ----------

function encrypt(text) {
  if (!text) return '';
  return safeStorage.isEncryptionAvailable()
    ? 'enc:' + safeStorage.encryptString(text).toString('base64')
    : 'raw:' + Buffer.from(text).toString('base64');
}

function decrypt(v) {
  try {
    if (v?.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(v.slice(4), 'base64'));
    if (v?.startsWith('raw:')) return Buffer.from(v.slice(4), 'base64').toString('utf8');
  } catch {}
  return '';
}

/** Cấu hình đã giải mã của một nhà cung cấp: { apiKey, model, baseUrl }. */
/** Key che bớt để hiển thị: AQ.…abcd */
function maskKey(k) {
  if (!k) return '';
  return k.length <= 10 ? '••••' : `${k.slice(0, 3)}…${k.slice(-4)}`;
}

function providerConf(id, defaults = {}) {
  const c = load().providers[id] || {};
  return { apiKey: decrypt(c.keyEnc), model: c.model || defaults.defaultModel || '', baseUrl: c.baseUrl || '' };
}

function setProviderConf(id, patch) {
  const s = load();
  const cur = s.providers[id] || {};
  const next = { ...cur };
  if (patch.apiKey !== undefined) next.keyEnc = encrypt(String(patch.apiKey).trim());
  if (patch.model !== undefined) next.model = String(patch.model).trim();
  if (patch.baseUrl !== undefined) next.baseUrl = String(patch.baseUrl).trim();
  save({ providers: { ...s.providers, [id]: next } });
}

// ---------- Tài khoản ----------

function accountConfig(id) {
  const s = load();
  return { mode: 'off', scriptId: '', ...(s.accounts[id] || {}) };
}

function setAccountConfig(id, patch) {
  const s = load();
  save({ accounts: { ...s.accounts, [id]: { ...accountConfig(id), ...patch } } });
}

// ---------- Kịch bản ----------
// Hai loại: file văn bản (<id>.md / .txt) và liên kết Google (<id>.link.json, có bản sao nội dung).

function slug(name) {
  return (
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/đ/gi, 'd')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 50) || 'kich-ban'
  );
}

function uniqueId(base) {
  let id = slug(base);
  const existing = new Set(listScripts().map((s) => s.id));
  if (existing.has(id)) id = `${id}-${crypto.randomBytes(2).toString('hex')}`;
  return id;
}

function ensureSampleScript() {
  fs.mkdirSync(scriptsDir(), { recursive: true });
  const target = path.join(scriptsDir(), 'mau-shop-thoi-trang.md');
  if (!fs.existsSync(target) && !cache?.sampleRemoved) {
    fs.copyFileSync(path.join(__dirname, 'sample-script.md'), target);
  }
}

const isLink = (f) => /\.link\.json$/i.test(f);

function readLinkFile(file) {
  try {
    return JSON.parse(fs.readFileSync(path.join(scriptsDir(), file), 'utf8'));
  } catch {
    return null;
  }
}

function listScripts() {
  fs.mkdirSync(scriptsDir(), { recursive: true });
  return fs
    .readdirSync(scriptsDir())
    .filter((f) => /\.(md|txt)$/i.test(f) || isLink(f))
    .map((f) => {
      if (isLink(f)) {
        const l = readLinkFile(f) || {};
        return {
          id: f.replace(/\.link\.json$/i, ''),
          file: f,
          kind: 'link',
          source: l.source,
          url: l.url,
          title: l.title || 'Kịch bản từ link',
          size: (l.content || '').length,
          fetchedAt: l.fetchedAt || null,
          error: l.error || '',
        };
      }
      const content = fs.readFileSync(path.join(scriptsDir(), f), 'utf8');
      const title = (/^#\s+(.+)$/m.exec(content) || [])[1] || f.replace(/\.(md|txt)$/i, '');
      return { id: f.replace(/\.(md|txt)$/i, ''), file: f, kind: 'file', title, size: content.length };
    });
}

function findScript(id) {
  return listScripts().find((x) => x.id === id);
}

/** Nội dung kịch bản (với link: bản sao đã tải gần nhất). */
function readScript(id) {
  const s = findScript(id);
  if (!s) return '';
  if (s.kind === 'link') return readLinkFile(s.file)?.content || '';
  return fs.readFileSync(path.join(scriptsDir(), s.file), 'utf8');
}

/** Dùng khi AI trả lời: kịch bản từ link được tải lại nếu đã cũ. */
async function getScriptText(id) {
  const s = findScript(id);
  if (!s) return '';
  if (s.kind === 'link') {
    const age = s.fetchedAt ? Date.now() - new Date(s.fetchedAt).getTime() : Infinity;
    if (age > load().linkRefreshMin * 60_000) {
      try {
        await refreshLinkScript(id);
      } catch {
        /* giữ bản sao cũ */
      }
    }
  }
  return readScript(id);
}

function writeScript(id, content) {
  const s = findScript(id);
  if (s?.kind === 'link') throw new Error('Kịch bản từ link chỉ sửa được trên Google Docs/Sheets.');
  const file = s ? s.file : `${id}.md`;
  fs.writeFileSync(path.join(scriptsDir(), file), content, 'utf8');
}

function importScript(srcPath) {
  const content = fs.readFileSync(srcPath, 'utf8');
  const id = uniqueId(path.basename(srcPath).replace(/\.(md|txt)$/i, ''));
  fs.writeFileSync(path.join(scriptsDir(), `${id}.md`), content, 'utf8');
  return id;
}

function createScript(title) {
  const id = uniqueId(title);
  fs.writeFileSync(path.join(scriptsDir(), `${id}.md`), `# ${title}\n\n`, 'utf8');
  return id;
}

function deleteScript(id) {
  const s = findScript(id);
  if (!s) return;
  fs.unlinkSync(path.join(scriptsDir(), s.file));
  if (id === 'mau-shop-thoi-trang') save({ sampleRemoved: true });
}

/** Khôi phục kịch bản mẫu (và đặt làm mặc định nếu chưa có kịch bản mặc định hợp lệ). */
function restoreSample() {
  fs.mkdirSync(scriptsDir(), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'sample-script.md'), path.join(scriptsDir(), 'mau-shop-thoi-trang.md'));
  const s = load();
  const patch = { sampleRemoved: false };
  if (!findScript(s.defaultScriptId)) patch.defaultScriptId = 'mau-shop-thoi-trang';
  save(patch);
  return 'mau-shop-thoi-trang';
}

function scriptsFolder() {
  load();
  return scriptsDir();
}

// ---------- Google Docs / Sheets ----------

/**
 * Từ link người dùng dán -> danh sách link tải nội dung dạng văn bản (thử lần lượt).
 * Hỗ trợ: /document/d/ID, /spreadsheets/d/ID (kể cả /u/0/, /u/1/ khi đăng nhập nhiều tài khoản Google),
 * link "Xuất bản lên web" (/d/e/2PACX…/pub, /pubhtml), drive.google.com/file/d/ID và drive.google.com/open?id=ID.
 */
function googleExportUrl(input) {
  let u;
  try {
    u = new URL(String(input).trim());
  } catch {
    throw new Error('Link không hợp lệ. Hãy dán nguyên link sao chép từ Google Docs/Sheets.');
  }
  const gid = (/[#&?]gid=(\d+)/.exec(u.href) || [])[1];
  const sheetUrls = (id) => [
    ...(gid ? [`https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${gid}`] : []),
    `https://docs.google.com/spreadsheets/d/${id}/export?format=csv`, // trang tính đầu tiên
  ];
  const docUrls = (id) => [`https://docs.google.com/document/d/${id}/export?format=txt`];

  if (u.hostname === 'drive.google.com') {
    const id = (/\/(?:file\/)?d\/([\w-]+)/.exec(u.pathname) || [])[1] || u.searchParams.get('id');
    if (!id) throw new Error('Không nhận ra link Google Drive.');
    // Không biết là Docs hay Sheets -> thử cả hai.
    return { source: 'auto', candidates: [...docUrls(id).map((x) => ['docs', x]), ...sheetUrls(id).map((x) => ['sheets', x])] };
  }
  if (u.hostname !== 'docs.google.com') {
    throw new Error('Chỉ hỗ trợ link Google Docs hoặc Google Sheets (docs.google.com).');
  }
  // Bỏ phần /u/0/, /u/1/… (xuất hiện khi trình duyệt đăng nhập nhiều tài khoản Google).
  const p = u.pathname.replace(/\/u\/\d+(?=\/)/, ''); // /spreadsheets/u/1/d/ID -> /spreadsheets/d/ID

  // Link "Xuất bản lên web"
  let m = /^\/(document|spreadsheets)\/d\/e\/([\w-]+)/.exec(p);
  if (m) {
    const base = `https://docs.google.com/${m[1]}/d/e/${m[2]}/pub`;
    if (m[1] === 'document') return { source: 'docs', candidates: [['docs', `${base}?output=txt`]] };
    const urls = [...(gid ? [`${base}?output=csv&gid=${gid}`] : []), `${base}?output=csv`];
    return { source: 'sheets', candidates: urls.map((x) => ['sheets', x]) };
  }
  m = /^\/document\/d\/([\w-]+)/.exec(p);
  if (m) return { source: 'docs', candidates: docUrls(m[1]).map((x) => ['docs', x]) };
  m = /^\/spreadsheets\/d\/([\w-]+)/.exec(p);
  if (m) return { source: 'sheets', candidates: sheetUrls(m[1]).map((x) => ['sheets', x]) };
  if (/^\/presentation\//.test(p)) throw new Error('Google Slides chưa được hỗ trợ. Hãy dùng Google Docs hoặc Google Sheets.');
  if (/^\/forms\//.test(p)) throw new Error('Google Forms chưa được hỗ trợ. Hãy dùng Google Docs hoặc Google Sheets.');
  throw new Error('Không nhận ra link. Hãy mở tài liệu rồi sao chép link trên thanh địa chỉ hoặc từ nút Chia sẻ.');
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** Bảng tính -> bảng Markdown để AI đọc dễ. */
function csvToText(csv, title) {
  const rows = parseCsv(csv);
  if (!rows.length) return '';
  const width = Math.max(...rows.map((r) => r.length));
  const esc = (c) => String(c || '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ').trim();
  const lines = rows.map((r) => `| ${Array.from({ length: width }, (_, i) => esc(r[i])).join(' | ')} |`);
  lines.splice(1, 0, `|${' --- |'.repeat(width)}`);
  return `# ${title}\n\n${lines.join('\n')}\n`;
}

/** Tải một link xuất của Google; trả về { ok, text } hoặc { ok:false, why }. */
async function fetchExport(url) {
  let res;
  try {
    res = await net.fetch(url, { redirect: 'follow', headers: { 'Accept-Language': 'vi,en' } });
  } catch (e) {
    return { ok: false, why: 'network', detail: e.message };
  }
  const type = res.headers.get('content-type') || '';
  const body = await res.text().catch(() => '');
  if (res.ok && !/text\/html/i.test(type)) return { ok: true, text: body.replace(/^﻿/, '') };
  // Trang đăng nhập/xin quyền của Google = tài liệu chưa chia sẻ công khai.
  if (res.status === 401 || res.status === 403 || /accounts\.google\.com|ServiceLogin|request access|Yêu cầu quyền truy cập/i.test(body)) {
    return { ok: false, why: 'private' };
  }
  if (res.status === 404) return { ok: false, why: 'notfound' };
  return { ok: false, why: 'other', status: res.status };
}

async function fetchGoogle(url, title) {
  const { candidates } = googleExportUrl(url);
  const fails = [];
  for (const [source, exportUrl] of candidates) {
    const r = await fetchExport(exportUrl);
    if (r.ok) {
      const content = source === 'sheets' ? csvToText(r.text, title) : r.text;
      if (!content.trim()) throw new Error('Tài liệu đang trống.');
      return { source, content };
    }
    fails.push(r);
  }
  const why = (k) => fails.some((f) => f.why === k);
  if (why('network')) throw new Error('Không kết nối được tới Google. Kiểm tra mạng rồi thử lại.');
  if (why('private')) {
    throw new Error('Tài liệu chưa được chia sẻ công khai. Trong Google Docs/Sheets bấm Chia sẻ → "Quyền truy cập chung" → "Bất kỳ ai có đường liên kết" → vai trò "Người xem". (Tài liệu của Google Workspace công ty có thể bị chặn chia sẻ ra ngoài.)');
  }
  if (why('notfound')) throw new Error('Không tìm thấy tài liệu: link sai, tài liệu đã bị xoá, hoặc là file Word/Excel tải lên Drive (hãy mở bằng Google Docs/Sheets rồi chọn Tệp → Lưu dưới dạng Google Docs/Sheets).');
  const st = fails.map((f) => f.status).filter(Boolean)[0];
  throw new Error(`Google không xuất được nội dung tài liệu (mã ${st || '?'}). Nếu là file Word/Excel tải lên Drive, hãy chuyển thành Google Docs/Sheets trước.`);
}

async function addLinkScript(url, title) {
  title = String(title || '').trim() || 'Kịch bản từ Google';
  const { source, content } = await fetchGoogle(url, title);
  const id = uniqueId(title);
  const data = { title, url: String(url).trim(), source, content, fetchedAt: new Date().toISOString(), error: '' };
  fs.writeFileSync(path.join(scriptsDir(), `${id}.link.json`), JSON.stringify(data, null, 2), 'utf8');
  return id;
}

async function refreshLinkScript(id) {
  const s = findScript(id);
  if (!s || s.kind !== 'link') throw new Error('Không phải kịch bản từ link.');
  const file = path.join(scriptsDir(), s.file);
  const data = readLinkFile(s.file);
  try {
    const { source, content } = await fetchGoogle(data.url, data.title);
    Object.assign(data, { source, content, fetchedAt: new Date().toISOString(), error: '' });
    fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
  } catch (e) {
    data.error = e.message;
    fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
    throw e;
  }
}

function renameLinkScript(id, title) {
  const s = findScript(id);
  if (!s || s.kind !== 'link') return;
  const data = readLinkFile(s.file);
  data.title = String(title || '').trim() || data.title;
  fs.writeFileSync(path.join(scriptsDir(), s.file), JSON.stringify(data, null, 2), 'utf8');
}

// ---------- Nhật ký ----------

function log(entry) {
  const line = JSON.stringify({ time: new Date().toISOString(), ...entry });
  fs.appendFileSync(logFile(), line + '\n', 'utf8');
}

function readLog(limit = 200) {
  try {
    const lines = fs.readFileSync(logFile(), 'utf8').trim().split('\n');
    return lines.slice(-limit).reverse().map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

function clearLog() {
  try {
    fs.unlinkSync(logFile());
  } catch {}
}

// ---------- Dữ liệu thống kê ----------
// incoming.jsonl: mỗi tin khách gửi đến (chỉ thông tin cơ bản, không lưu nội dung).

const incomingFile = () => path.join(dir(), 'incoming.jsonl');

function logIncoming(e) {
  fs.appendFileSync(incomingFile(), JSON.stringify({ time: new Date().toISOString(), ...e }) + '\n', 'utf8');
}

function readJsonl(file) {
  try {
    return fs
      .readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

const readIncoming = () => readJsonl(incomingFile());
const readAllLog = () => readJsonl(logFile());

function clearStats() {
  try {
    fs.unlinkSync(incomingFile());
  } catch {}
}

module.exports = {
  load, save, providerConf, maskKey, setProviderConf, accountConfig, setAccountConfig,
  listScripts, readScript, getScriptText, writeScript, importScript, createScript, deleteScript, scriptsFolder, restoreSample,
  addLinkScript, refreshLinkScript, renameLinkScript, googleExportUrl, csvToText,
  log, readLog, clearLog, logIncoming, readIncoming, readAllLog, clearStats,
};
