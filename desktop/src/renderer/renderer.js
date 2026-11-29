const $ = (s) => document.querySelector(s);
const listEl = $('#accounts');
const emptyEl = $('#empty');
const dlg = $('#nameDialog');
const nameInput = $('#nameInput');

let state = { accounts: [], activeId: null, aiEnabled: true };

// Bảng màu ảnh đại diện: nền nhạt + chữ đậm, hài hoà với navy/mint của logo.
const AVATAR_TONES = [
  ['#ededf7', '#0b0b6b'], // navy
  ['#e4f9f1', '#0f8a61'], // mint
  ['#fff1db', '#a35f00'], // amber
  ['#fdeaf0', '#b4234f'], // rose
  ['#e7f0ff', '#2453b8'], // blue
  ['#f1ebfd', '#6436c2'], // violet
  ['#e6f6f9', '#0d7488'], // teal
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

function initials(name) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || 'Z';
}

const MODE_LABEL = { auto: 'Trả lời tự động', suggest: 'Gợi ý trả lời' };

function render() {
  listEl.innerHTML = '';
  for (const acc of state.accounts) {
    const wrap = document.createElement('div');
    wrap.className = 'acc-wrap' + (acc.id === state.activeId ? ' active' : '');

    const b = document.createElement('button');
    const [bg, fg] = tone(acc.id);
    b.className = 'acc' + (acc.id === state.activeId ? ' active' : '');
    b.style.background = bg;
    b.style.color = fg;
    b.textContent = initials(acc.name);
    if (acc.avatar) {
      // Ảnh đại diện Zalo (lấy sau khi đăng nhập); lỗi ảnh thì quay về chữ viết tắt.
      const img = document.createElement('img');
      img.className = 'acc-img';
      img.alt = '';
      img.src = acc.avatar;
      img.onerror = () => img.remove();
      b.appendChild(img);
    }

    const tip = [acc.name];
    if (acc.unread > 0) {
      const badge = document.createElement('span');
      badge.className = 'count';
      badge.textContent = acc.unread > 99 ? '99+' : acc.unread;
      b.appendChild(badge);
      tip.push(`${acc.unread} tin chưa đọc`);
    }
    if (acc.aiMode && acc.aiMode !== 'off') {
      const dot = document.createElement('span');
      dot.className = `ai-dot ${state.aiEnabled ? acc.aiMode : 'paused'}`;
      b.appendChild(dot);
      tip.push(MODE_LABEL[acc.aiMode] + (state.aiEnabled ? '' : ' (đang tạm dừng)'));
    }
    b.title = tip.join(' · ');
    b.onclick = () => window.manyz.switchTo(acc.id);
    b.oncontextmenu = (e) => {
      e.preventDefault();
      window.manyz.menu(acc.id);
    };
    wrap.appendChild(b);
    listEl.appendChild(wrap);
  }
  emptyEl.style.display = state.accounts.length ? 'none' : 'flex';

  const st = $('#settings');
  st.classList.toggle('has-update', !!state.updateReady);
  st.title = state.updateReady ? 'Cài đặt · Có bản cập nhật, khởi động lại để cài' : 'Cài đặt';
  const ai = $('#aiToggle');
  ai.classList.toggle('on', !!state.aiEnabled);
  ai.title = state.aiEnabled
    ? 'Trả lời tự động: đang bật — bấm để tạm dừng ở mọi tài khoản'
    : 'Trả lời tự động: đang tạm dừng — bấm để bật lại';
}

function askName({ title, label, value, ok }) {
  return new Promise((resolve) => {
    $('#dlgTitle').textContent = title;
    $('#nameLabel').textContent = label;
    $('#dlgOk').textContent = ok;
    nameInput.value = value || '';
    dlg.returnValue = '';
    dlg.onclose = () => {
      window.manyz.overlay(false);
      const v = nameInput.value.trim();
      resolve(dlg.returnValue === 'ok' && v ? v : null);
    };
    window.manyz.overlay(true);
    dlg.showModal();
    nameInput.select();
  });
}

async function addAccount() {
  const name = await askName({
    title: 'Thêm tài khoản',
    label: 'Tên tài khoản',
    value: `Tài khoản ${state.accounts.length + 1}`,
    ok: 'Thêm',
  });
  if (name) window.manyz.add(name);
}
$('#add').onclick = addAccount;
$('#addFirst').onclick = addAccount;
$('#aiToggle').onclick = () => window.manyz.toggleAi();
$('#settings').onclick = () => window.manyz.openSettings('ai');
$('#statsBtn').onclick = () => window.manyz.openSettings('stats');
$('#themeBtn').onclick = () => window.manyz.toggleTheme();

function applyTheme(theme) {
  const dark = theme === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('#themeBtn use').setAttribute('href', dark ? '#i-sun' : '#i-moon');
  $('#themeBtn').title = dark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối';
}
applyTheme(new URLSearchParams(location.search).get('theme'));

window.manyz.onAskRename(async (id) => {
  const acc = state.accounts.find((a) => a.id === id);
  if (!acc) return;
  const name = await askName({ title: 'Đổi tên tài khoản', label: 'Tên mới', value: acc.name, ok: 'Lưu' });
  if (name) window.manyz.rename(id, name);
});

// Phím tắt Ctrl+1..9 để chuyển nhanh giữa các tài khoản.
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key >= '1' && e.key <= '9') {
    const acc = state.accounts[parseInt(e.key, 10) - 1];
    if (acc) window.manyz.switchTo(acc.id);
  }
});

window.manyz.onState((s) => {
  state = s;
  applyTheme(s.theme);
  render();
});

// Nút X / Huỷ trong hộp thoại: đóng mà không lưu. Nút chính là nút submit duy nhất nên Enter = Lưu/Thêm.
document.querySelectorAll('dialog [data-close]').forEach((b) => {
  b.addEventListener('click', () => b.closest('dialog').close('cancel'));
});
