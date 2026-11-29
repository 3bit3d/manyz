// Tự cập nhật qua GitHub Releases (electron-updater).
// Bộ cài (NSIS): tự tải ngầm, hỏi khởi động lại để cài; nếu để sau thì cài khi tắt ứng dụng.
// Bản portable: không tự cài được -> chỉ báo có bản mới và mở trang tải về.
const { app, dialog, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const store = require('./store');

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;
const IS_PORTABLE = !!process.env.PORTABLE_EXECUTABLE_FILE;

let getWindow = () => null;
let onChange = () => {};
let timer = null;
let prompted = '';

const state = {
  version: app.getVersion(),
  status: app.isPackaged ? 'idle' : 'dev', // idle | checking | downloading | ready | latest | available-portable | error | dev
  newVersion: '',
  notes: '',
  progress: 0,
  error: '',
  checkedAt: null,
  portable: IS_PORTABLE,
};

function set(patch) {
  Object.assign(state, patch);
  onChange({ ...state });
}

/** Ghi chú phát hành có thể là HTML hoặc mảng -> chữ thường. */
function notesText(info) {
  const n = info?.releaseNotes;
  const raw = Array.isArray(n) ? n.map((x) => x.note || '').join('\n') : String(n || '');
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|h\d)>/gi, '\n')
    .replace(/<li>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function explain(err) {
  const m = String(err?.message || err || '');
  if (/YOUR_GITHUB_USERNAME/.test(m)) return 'Chưa cấu hình repo GitHub để cập nhật.';
  if (/404|Cannot find latest|No published versions|HttpError: 404/i.test(m)) {
    return 'Chưa tìm thấy bản phát hành nào trên GitHub (hoặc repo đang để riêng tư).';
  }
  if (/net::|ENOTFOUND|ECONNRESET|ETIMEDOUT|getaddrinfo|socket/i.test(m)) return 'Không kết nối được tới GitHub. Kiểm tra mạng.';
  if (/sha512|checksum/i.test(m)) return 'File tải về bị lỗi, sẽ thử lại lần sau.';
  return m.split('\n')[0].slice(0, 200) || 'Lỗi không rõ khi cập nhật.';
}

autoUpdater.autoDownload = !IS_PORTABLE;
autoUpdater.autoInstallOnAppQuit = true;
autoUpdater.allowPrerelease = false;
autoUpdater.logger = null;

autoUpdater.on('checking-for-update', () => set({ status: 'checking', error: '' }));
autoUpdater.on('update-not-available', () => set({ status: 'latest', checkedAt: new Date().toISOString() }));
autoUpdater.on('update-available', (info) => {
  set({
    status: IS_PORTABLE ? 'available-portable' : 'downloading',
    newVersion: info.version,
    notes: notesText(info),
    progress: 0,
    checkedAt: new Date().toISOString(),
  });
});
autoUpdater.on('download-progress', (p) => set({ progress: Math.round(p.percent || 0) }));
autoUpdater.on('update-downloaded', async (info) => {
  set({ status: 'ready', newVersion: info.version, notes: notesText(info) || state.notes, progress: 100 });
  if (prompted === info.version) return;
  prompted = info.version;
  const win = getWindow();
  const { response } = await dialog.showMessageBox(win && !win.isDestroyed() ? win : undefined, {
    type: 'info',
    title: 'Cập nhật ManyZ',
    message: `Đã tải xong ManyZ ${info.version}`,
    detail: `${state.notes ? state.notes.slice(0, 800) + '\n\n' : ''}Khởi động lại để cập nhật ngay, hoặc để sau – bản mới sẽ tự cài khi bạn tắt ManyZ.\nTài khoản Zalo, kịch bản và cài đặt được giữ nguyên.`,
    buttons: ['Khởi động lại & cập nhật', 'Để sau'],
    defaultId: 0,
    cancelId: 1,
  });
  if (response === 0) installNow();
});
autoUpdater.on('error', (err) => set({ status: 'error', error: explain(err), checkedAt: new Date().toISOString() }));

async function check() {
  if (!app.isPackaged) {
    set({ status: 'dev', error: '' });
    return { ...state };
  }
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    set({ status: 'error', error: explain(err) });
  }
  return { ...state };
}

function schedule() {
  clearInterval(timer);
  timer = null;
  if (!app.isPackaged || store.load().autoUpdate === false) return;
  setTimeout(check, 10_000);
  timer = setInterval(check, CHECK_EVERY_MS);
}

function installNow() {
  if (state.status !== 'ready') return false;
  setImmediate(() => autoUpdater.quitAndInstall(false, true));
  return true;
}

function openReleases() {
  const pub = require('../package.json').build?.publish?.[0] || {};
  if (pub.owner && pub.repo) shell.openExternal(`https://github.com/${pub.owner}/${pub.repo}/releases/latest`);
}

/** @param {{ window: () => Electron.BrowserWindow, onChange: (state) => void }} opts */
function init(opts) {
  getWindow = opts.window;
  onChange = opts.onChange;
  schedule();
}

module.exports = { init, check, installNow, openReleases, schedule, getState: () => ({ ...state }) };
