// ManyZ Desktop - mỗi tài khoản Zalo chạy trong một "partition" (phiên lưu trữ) riêng,
// nên cookie / localStorage / IndexedDB của các tài khoản hoàn toàn tách biệt.
const {
  app, BrowserWindow, WebContentsView, ipcMain, session, shell, Menu, dialog, Notification, nativeTheme,
} = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const store = require('./store');
const { Engine } = require('./ai/engine');
const providers = require('./ai/providers');
const stats = require('./stats');
const updater = require('./updater');

const ZALO_URL = 'https://chat.zalo.me/';
const SIDEBAR_WIDTH = 76;
const APP_ICON = path.join(__dirname, 'assets', 'icon.ico');
// User-Agent Chrome thông thường (bỏ chữ "Electron") để Zalo Web nhận diện là trình duyệt máy tính.
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

// Thư mục dữ liệu cố định cho cả bản chạy thử (npm start) lẫn bản cài đặt (tên ứng dụng khác nhau),
// để chuyển sang bản cài đặt vẫn giữ nguyên tài khoản đã đăng nhập, key AI, kịch bản.
// (Chỉ đổi khi đang là thư mục mặc định – giữ nguyên nếu đã được đặt trước, ví dụ khi kiểm thử.)
if (app.getPath('userData') === path.join(app.getPath('appData'), app.getName())) {
  app.setPath('userData', path.join(app.getPath('appData'), 'manyz-desktop'));
}

const storeFile = () => path.join(app.getPath('userData'), 'accounts.json');

function loadAccounts() {
  try {
    return JSON.parse(fs.readFileSync(storeFile(), 'utf8'));
  } catch {
    return [];
  }
}

function saveAccounts() {
  fs.writeFileSync(storeFile(), JSON.stringify(accounts, null, 2), 'utf8');
}

let win;
let accounts = [];
let activeId = null;
let overlay = false; // true khi hộp thoại của sidebar đang mở -> tạm ẩn khung Zalo
const views = new Map(); // id -> WebContentsView
const unread = new Map(); // id -> số tin chưa đọc

function partitionOf(id) {
  return `persist:zalo-${id}`;
}

function setupSession(id) {
  const ses = session.fromPartition(partitionOf(id));
  ses.setUserAgent(USER_AGENT);
  // Cho phép thông báo, micro, camera, clipboard... để gọi điện / gửi file hoạt động.
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(true));
  return ses;
}

function createView(acc) {
  if (views.has(acc.id)) return views.get(acc.id);
  setupSession(acc.id);
  const view = new WebContentsView({
    webPreferences: {
      partition: partitionOf(acc.id),
      preload: path.join(__dirname, 'zalo-preload.js'),
      // Không giảm tốc khung chạy nền: tài khoản ẩn vẫn nhận tin và trả lời kịp thời.
      backgroundThrottling: false,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  const wc = view.webContents;
  wc.setUserAgent(USER_AGENT);

  // Đếm tin chưa đọc từ tiêu đề trang, ví dụ "(3) Zalo".
  wc.on('page-title-updated', (_e, title) => {
    const m = /^\((\d+)\+?\)/.exec(title);
    unread.set(acc.id, m ? parseInt(m[1], 10) : 0);
    pushState();
  });

  // Ctrl+1..9 chuyển tài khoản ngay cả khi đang ở trong khung Zalo.
  wc.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.control && /^[1-9]$/.test(input.key)) {
      const target = accounts[parseInt(input.key, 10) - 1];
      if (target) {
        e.preventDefault();
        switchTo(target.id);
      }
    }
  });

  // Link ngoài mở bằng trình duyệt mặc định.
  wc.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://chat.zalo.me') || url.startsWith('https://id.zalo.me')) {
      return { action: 'allow' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  wc.on('context-menu', (_e, params) => {
    const items = [];
    if (params.isEditable) {
      items.push({ role: 'cut', label: 'Cắt' }, { role: 'copy', label: 'Sao chép' },
        { role: 'paste', label: 'Dán' }, { type: 'separator' });
    } else if (params.selectionText) {
      items.push({ role: 'copy', label: 'Sao chép' }, { type: 'separator' });
    }
    items.push({ label: 'Tải lại', click: () => wc.reload() });
    Menu.buildFromTemplate(items).popup();
  });

  wc.loadURL(ZALO_URL);
  views.set(acc.id, view);
  return view;
}

function layout() {
  if (!win) return;
  const [w, h] = win.getContentSize();
  // Mọi tài khoản luôn giữ đúng kích thước (kể cả khi ẩn) để trang Zalo có bố cục thật:
  // trả lời tự động ở tài khoản đang ẩn cần đo được vị trí ô chat, tiêu đề hội thoại.
  const bounds = { x: SIDEBAR_WIDTH, y: 0, width: Math.max(0, w - SIDEBAR_WIDTH), height: h };
  // Không ẩn tài khoản nào (Chromium bỏ qua thao tác bàn phím ở trang bị ẩn, nên AI không bấm gửi
  // được ở tài khoản nền). Thay vào đó xếp chồng: tài khoản đang xem nằm trên cùng, che các tài khoản khác.
  for (const view of views.values()) {
    view.setBounds(bounds);
    view.setVisible(!overlay);
  }
  const active = views.get(activeId);
  if (active && !overlay) win.contentView.addChildView(active); // thêm lại = đưa lên trên cùng
}

function switchTo(id) {
  const acc = accounts.find((a) => a.id === id);
  if (!acc) return;
  activeId = id;
  const view = createView(acc);
  if (!win.contentView.children.includes(view)) win.contentView.addChildView(view);
  layout();
  view.webContents.focus();
  pushState();
}

function pushState() {
  if (!win || win.isDestroyed()) return;
  const total = [...unread.values()].reduce((s, n) => s + n, 0);
  win.setTitle(total > 0 ? `(${total}) ManyZ` : 'ManyZ');
  if (process.platform === 'win32') win.flashFrame(total > 0 && !win.isFocused());
  const ai = store.load();
  const state = {
    accounts: accounts.map((a) => ({
      ...a,
      unread: unread.get(a.id) || 0,
      aiMode: store.accountConfig(a.id).mode,
    })),
    activeId,
    aiEnabled: ai.enabled,
    theme: ai.theme,
    updateReady: updater.getState().status === 'ready',
  };
  win.webContents.send('state', state);
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send('state', state);
}

function addAccount(name) {
  const acc = {
    id: crypto.randomBytes(6).toString('hex'),
    name: (name || '').trim() || `Tài khoản ${accounts.length + 1}`,
    color: `hsl(${Math.floor(Math.random() * 360)}, 60%, 50%)`,
  };
  accounts.push(acc);
  saveAccounts();
  switchTo(acc.id);
}

async function removeAccount(id) {
  const acc = accounts.find((a) => a.id === id);
  if (!acc) return;
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    buttons: ['Huỷ', 'Xoá'],
    defaultId: 0,
    cancelId: 0,
    message: `Xoá "${acc.name}"?`,
    detail: 'Phiên đăng nhập của tài khoản này trên ManyZ sẽ bị xoá. Bạn sẽ phải quét mã QR lại nếu thêm lại.',
  });
  if (response !== 1) return;

  const view = views.get(id);
  if (view) {
    win.contentView.removeChildView(view);
    view.webContents.close();
    views.delete(id);
  }
  unread.delete(id);
  engine.forgetAccount(id);
  const ai = store.load();
  const rest = { ...ai.accounts };
  delete rest[id];
  store.save({ accounts: rest });
  await session.fromPartition(partitionOf(id)).clearStorageData();
  accounts = accounts.filter((a) => a.id !== id);
  saveAccounts();
  if (activeId === id) {
    activeId = null;
    if (accounts[0]) switchTo(accounts[0].id);
  }
  pushState();
}

function renameAccount(id, name) {
  const acc = accounts.find((a) => a.id === id);
  if (!acc || !name || !name.trim()) return;
  acc.name = name.trim();
  saveAccounts();
  pushState();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 800,
    minHeight: 560,
    title: 'ManyZ',
    backgroundColor: BG[store.load().theme] || BG.light,
    icon: APP_ICON,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'), { query: { theme: store.load().theme } });
  win.on('resize', layout);
  win.on('focus', () => win.flashFrame(false));
  win.webContents.on('did-finish-load', () => {
    // Nạp sẵn mọi tài khoản (ẩn) để tất cả đều nhận tin và AI trả lời được.
    for (const acc of accounts) {
      const view = createView(acc);
      if (!win.contentView.children.includes(view)) win.contentView.addChildView(view);
    }
    if (accounts[0]) switchTo(accounts[0].id);
    else pushState();
  });
  win.on('closed', () => {
    if (settingsWin && !settingsWin.isDestroyed()) settingsWin.close();
  });
}

// ------------------------------------------------------------------ AI tự động trả lời

const pendingDeliveries = new Map(); // reqId -> resolve

function accountIdOf(wc) {
  for (const [id, view] of views) if (view.webContents === wc) return id;
  return null;
}

function showAccount(id) {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  switchTo(id);
}

const engine = new Engine({
  accountName: (id) => accounts.find((a) => a.id === id)?.name || 'Tài khoản',
  isViewing: (id) => !!win && id === activeId && win.isFocused() && !win.isMinimized() && !overlay,
  notify: (id, title, body) => {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title, body: body || '', silent: false });
    n.on('click', () => showAccount(id));
    n.show();
  },
  onActivity: () => {
    if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send('log-updated');
  },
  scanStrangers: (id) =>
    new Promise((resolve) => {
      const view = views.get(id);
      if (!view) return resolve([]);
      const reqId = crypto.randomBytes(6).toString('hex');
      const timer = setTimeout(() => {
        pendingScans.delete(reqId);
        resolve([]);
      }, 60000);
      pendingScans.set(reqId, (items) => {
        clearTimeout(timer);
        resolve(items);
      });
      view.webContents.send('stranger:scan', { reqId });
    }),
  deliver: (id, job) =>
    new Promise((resolve) => {
      const view = views.get(id);
      if (!view) return resolve({ ok: false, reason: 'Tài khoản chưa được mở.' });
      const reqId = crypto.randomBytes(6).toString('hex');
      const timer = setTimeout(() => {
        pendingDeliveries.delete(reqId);
        resolve({ ok: false, reason: 'Hết thời gian chờ gửi tin.' });
      }, 60000 + job.typingMs);
      pendingDeliveries.set(reqId, (r) => {
        clearTimeout(timer);
        resolve(r);
      });
      view.webContents.send('ai:deliver', { ...job, reqId });
    }),
});

ipcMain.on('ai:incoming', (e, msg) => {
  const id = accountIdOf(e.sender);
  if (id) engine.onIncoming(id, msg);
});
// Ảnh đại diện Zalo của tài khoản: tải qua phiên của chính tài khoản đó rồi lưu dạng data URL,
// để thanh bên hiển thị được cả khi chưa tải xong Zalo Web hoặc mất mạng.
// Tên Zalo của tài khoản (từ tiêu đề trang "Zalo - Tên"): tự đặt cho tài khoản còn tên mặc định.
ipcMain.on('account:name', (e, zaloName) => {
  const acc = accounts.find((a) => a.id === accountIdOf(e.sender));
  if (!acc || typeof zaloName !== 'string') return;
  zaloName = zaloName.trim().slice(0, 40);
  if (!zaloName || acc.zaloName === zaloName) return;
  acc.zaloName = zaloName;
  if (/^Tài khoản \d+$/.test(acc.name)) acc.name = zaloName;
  saveAccounts();
  pushState();
});

ipcMain.on('account:avatar', async (e, url) => {
  const id = accountIdOf(e.sender);
  const acc = accounts.find((a) => a.id === id);
  if (!acc || typeof url !== 'string' || acc.avatarSrc === url) return;
  try {
    let dataUrl;
    if (url.startsWith('data:image/')) {
      dataUrl = url;
    } else {
      if (!/^https:\/\//.test(url)) return;
      const res = await session.fromPartition(partitionOf(id)).fetch(url);
      const type = res.headers.get('content-type') || '';
      if (!res.ok || !type.startsWith('image/')) return;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > 1.5 * 1024 * 1024) return;
      dataUrl = `data:${type.split(';')[0]};base64,${buf.toString('base64')}`;
    }
    if (dataUrl.length > 2 * 1024 * 1024) return;
    acc.avatar = dataUrl;
    acc.avatarSrc = url;
    saveAccounts();
    pushState();
  } catch (err) {
    console.error('[avatar]', err.message);
  }
});

// Tin từ người lạ: trang Zalo báo có thay đổi -> bộ xử lý quét theo hàng đợi.
ipcMain.on('stranger:activity', (e) => {
  const id = accountIdOf(e.sender);
  if (id) engine.onStrangerActivity(id);
});
const pendingScans = new Map(); // reqId -> resolve
ipcMain.on('stranger:scanned', (_e, r) => {
  const done = pendingScans.get(r.reqId);
  if (done) {
    pendingScans.delete(r.reqId);
    done(Array.isArray(r.items) ? r.items : []);
  }
});

ipcMain.on('ai:delivered', (_e, r) => {
  const done = pendingDeliveries.get(r.reqId);
  if (done) {
    pendingDeliveries.delete(r.reqId);
    done(r);
  }
});
// Nhấn Enter "thật" trong khung Zalo của tài khoản gửi yêu cầu.
// Dùng giao thức gỡ lỗi nội bộ của Chromium (không mở cổng nào ra ngoài): phím được đưa thẳng vào trang
// kể cả khi tài khoản đó không có tiêu điểm bàn phím (sendInputEvent bị bỏ qua trong trường hợp này).
ipcMain.handle('ai:press-enter', async (e) => {
  if (!accountIdOf(e.sender)) return false;
  const dbg = e.sender.debugger;
  let attachedHere = false;
  try {
    if (!dbg.isAttached()) {
      dbg.attach('1.3');
      attachedHere = true;
    }
    await dbg.sendCommand('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await dbg.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  } catch {
    // Dự phòng (ví dụ DevTools đang mở và chiếm trình gỡ lỗi).
    e.sender.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
    e.sender.sendInputEvent({ type: 'char', keyCode: '\r' });
    e.sender.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
  } finally {
    if (attachedHere) {
      try {
        dbg.detach();
      } catch {}
    }
  }
  return true;
});

function setAiMode(id, mode) {
  store.setAccountConfig(id, { mode });
  pushState();
}

const BG = { light: '#f5f7fb', dark: '#0c0d24' };

function applyTheme(theme) {
  nativeTheme.themeSource = theme; // menu chuột phải, hộp thoại hệ thống theo cùng giao diện
  for (const w of [win, settingsWin]) if (w && !w.isDestroyed()) w.setBackgroundColor(BG[theme]);
}

function toggleTheme() {
  const theme = store.load().theme === 'dark' ? 'light' : 'dark';
  store.save({ theme });
  applyTheme(theme);
  pushState();
}

function toggleAi() {
  store.save({ enabled: !store.load().enabled });
  pushState();
}

// ------------------------------------------------------------------ Cửa sổ Cài đặt AI

let settingsWin = null;

function openSettings(tab) {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.focus();
    if (tab) settingsWin.webContents.send('open-tab', tab);
    return;
  }
  settingsWin = new BrowserWindow({
    width: 1000,
    height: 740,
    minWidth: 760,
    minHeight: 520,
    title: 'Cài đặt AI – ManyZ',
    parent: win,
    backgroundColor: BG[store.load().theme] || BG.light,
    icon: APP_ICON,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'settings', 'settings-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  settingsWin.loadFile(path.join(__dirname, 'settings', 'settings.html'), { query: { tab: tab || '', theme: store.load().theme } });
  settingsWin.webContents.on('did-finish-load', pushState);
  settingsWin.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

const settingsApi = {
  get: () => {
    const { providers: _secret, ...s } = store.load();
    // Không gửi key ra giao diện, chỉ báo đã có key hay chưa.
    const providerState = Object.fromEntries(
      providers.PROVIDERS.map((p) => {
        const c = store.providerConf(p.id, p);
        return [p.id, { hasKey: !!c.apiKey, keyMask: store.maskKey(c.apiKey), model: c.model, baseUrl: c.baseUrl }];
      }),
    );
    return { ...s, catalog: providers.catalog(), providerState };
  },
  save: (patch) => {
    const allowed = [
      'enabled', 'provider', 'temperature', 'defaultScriptId', 'minDelaySec', 'maxDelaySec',
      'typingCharsPerSec', 'maxRepliesPerHour', 'maxRepliesPerContactPerHour', 'replyInGroups',
      'pauseWhenViewing', 'historyTurns', 'handoffMessage', 'sendHandoffMessage', 'linkRefreshMin',
      'requireScript', 'strictScript', 'autoUpdate',
    ];
    const clean = Object.fromEntries(Object.entries(patch || {}).filter(([k]) => allowed.includes(k)));
    if (clean.provider && !providers.PROVIDERS.some((p) => p.id === clean.provider)) delete clean.provider;
    store.save(clean);
    if ('autoUpdate' in clean) updater.schedule();
    engine.warnedNoKey = false;
    pushState();
    return settingsApi.get();
  },
  setProvider: (id, patch) => {
    if (!providers.PROVIDERS.some((p) => p.id === id)) throw new Error('Nhà cung cấp không hợp lệ.');
    const clean = {};
    for (const k of ['apiKey', 'model', 'baseUrl']) if (typeof patch?.[k] === 'string') clean[k] = patch[k];
    store.setProviderConf(id, clean);
    engine.warnedNoKey = false;
    return settingsApi.get();
  },
  testProvider: async (id) => {
    const p = providers.byId(id);
    const r = await providers.testConnection(p.id, store.providerConf(p.id, p));
    // Model cũ bị ngừng và đã tự chuyển sang bản mới -> lưu luôn model mới.
    if (r.persistModel && r.usedModel) store.setProviderConf(p.id, { model: r.usedModel });
    return { ...r, settings: settingsApi.get() };
  },
  listModels: (id) => {
    const p = providers.byId(id);
    return providers.listModels(p.id, store.providerConf(p.id, p));
  },
  stats: (q) => stats.compute(q, accounts),
  exportCsv: async (q, suggestedName) => {
    const r = await dialog.showSaveDialog(settingsWin, {
      title: 'Xuất báo cáo',
      defaultPath: suggestedName || 'manyz-bao-cao.csv',
      filters: [{ name: 'CSV (mở bằng Excel)', extensions: ['csv'] }],
    });
    if (r.canceled || !r.filePath) return false;
    fs.writeFileSync(r.filePath, stats.toCsv(q, accounts), 'utf8');
    return r.filePath;
  },
  updateState: () => updater.getState(),
  checkUpdate: () => updater.check(),
  installUpdate: () => updater.installNow(),
  openReleases: () => updater.openReleases(),
  addLinkScript: (url, title) => store.addLinkScript(url, title),
  refreshLinkScript: (id) => store.refreshLinkScript(id),
  renameLinkScript: (id, title) => store.renameLinkScript(id, title),
  openExternal: (url) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
  },
  setAccount: (id, patch) => {
    const clean = {};
    if (['off', 'suggest', 'auto'].includes(patch?.mode)) clean.mode = patch.mode;
    if (typeof patch?.scriptId === 'string') clean.scriptId = patch.scriptId;
    store.setAccountConfig(id, clean);
    pushState();
  },
  accounts: () =>
    accounts.map((a) => {
      const cfg = store.accountConfig(a.id);
      const sid = cfg.scriptId || store.load().defaultScriptId;
      return { id: a.id, name: a.name, avatar: a.avatar || '', ...cfg, hasScript: !!store.readScript(sid).trim() };
    }),
  scripts: () => store.listScripts(),
  readScript: (id) => store.readScript(id),
  writeScript: (id, content) => store.writeScript(id, content),
  createScript: (title) => store.createScript(title),
  deleteScript: (id) => store.deleteScript(id),
  importScript: async () => {
    const r = await dialog.showOpenDialog(settingsWin, {
      title: 'Chọn file kịch bản',
      filters: [{ name: 'Kịch bản (văn bản)', extensions: ['txt', 'md'] }],
      properties: ['openFile', 'multiSelections'],
    });
    if (r.canceled) return [];
    return r.filePaths.map((p) => store.importScript(p));
  },
  openScriptsFolder: () => shell.openPath(store.scriptsFolder()),
  restoreSample: () => store.restoreSample(),
  test: (scriptId, history) => engine.test(scriptId, history),
  log: () => store.readLog(300),
  clearLog: () => store.clearLog(),
};

ipcMain.handle('settings', async (e, method, ...args) => {
  if (!settingsWin || settingsWin.isDestroyed() || e.sender !== settingsWin.webContents) throw new Error('forbidden');
  if (!Object.hasOwn(settingsApi, method)) throw new Error('unknown method');
  try {
    return { ok: true, data: await settingsApi[method](...args) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.on('add', (_e, name) => addAccount(name));
ipcMain.on('switch', (_e, id) => switchTo(id));
ipcMain.on('remove', (_e, id) => removeAccount(id));
ipcMain.on('rename', (_e, id, name) => renameAccount(id, name));
ipcMain.on('reload', (_e, id) => views.get(id)?.webContents.reload());
ipcMain.on('overlay', (_e, on) => { overlay = !!on; layout(); });
ipcMain.on('settings:open', (_e, tab) => openSettings(tab));
ipcMain.on('ai:toggle', toggleAi);
ipcMain.on('theme:toggle', toggleTheme);
ipcMain.on('menu', (e, id) => {
  const acc = accounts.find((a) => a.id === id);
  if (!acc) return;
  const mode = store.accountConfig(id).mode;
  Menu.buildFromTemplate([
    { label: acc.name, enabled: false },
    { type: 'separator' },
    {
      label: 'AI trả lời tin nhắn',
      submenu: [
        { label: 'Tắt', type: 'radio', checked: mode === 'off', click: () => setAiMode(id, 'off') },
        { label: 'Gợi ý (AI soạn sẵn, bạn tự bấm gửi)', type: 'radio', checked: mode === 'suggest', click: () => setAiMode(id, 'suggest') },
        { label: 'Tự động gửi', type: 'radio', checked: mode === 'auto', click: () => setAiMode(id, 'auto') },
        { type: 'separator' },
        { label: 'Cài đặt AI…', click: () => openSettings('accounts') },
      ],
    },
    { type: 'separator' },
    { label: 'Đổi tên', click: () => e.sender.send('ask-rename', id) },
    { label: 'Tải lại', click: () => views.get(id)?.webContents.reload() },
    { label: 'DevTools', click: () => views.get(id)?.webContents.openDevTools({ mode: 'detach' }) },
    { type: 'separator' },
    { label: 'Xoá tài khoản', click: () => removeAccount(id) },
  ]).popup({ window: win });
});
ipcMain.on('devtools', (_e, id) => views.get(id)?.webContents.openDevTools({ mode: 'detach' }));

// Chỉ cho phép một cửa sổ ManyZ.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.whenReady().then(() => {
    accounts = loadAccounts();
    nativeTheme.themeSource = store.load().theme;
    createWindow();
    updater.init({
      window: () => win,
      onChange: (st) => {
        if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send('update-state', st);
        pushState();
      },
    });
  });
  app.on('window-all-closed', () => app.quit());
}
