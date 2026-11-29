// Trang Thống kê: bộ lọc, ô số liệu, biểu đồ, bảng.
(function () {
  const $ = (s) => document.querySelector(s);
  const { call } = window.api;
  const C = window.Charts;
  const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const color = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  let range = '7';
  let accountId = '';
  let data = null;

  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const isoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const viDate = (d) => d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });

  function query() {
    const today = startOfDay(new Date());
    let from;
    let to = addDays(today, 1);
    if (range === 'today') from = today;
    else if (range === 'custom') {
      const f = $('#fromDate').value ? new Date($('#fromDate').value + 'T00:00') : addDays(today, -6);
      const t = $('#toDate').value ? new Date($('#toDate').value + 'T00:00') : today;
      from = f <= t ? f : t;
      to = addDays(f <= t ? t : f, 1);
    } else from = addDays(today, -(parseInt(range, 10) - 1));
    return { from: from.toISOString(), to: to.toISOString(), accountId };
  }

  function duration(ms) {
    if (ms === null || ms === undefined) return 'Chưa có';
    const s = Math.round(ms / 1000);
    if (s < 60) return `${s} giây`;
    const m = Math.floor(s / 60);
    return s % 60 ? `${m} phút ${s % 60} giây` : `${m} phút`;
  }
  const percent = (r) => (r === null || r === undefined ? 'Chưa có' : `${Math.round(r * 100)}%`);

  /** Mũi tên tăng/giảm so với kỳ trước. lowerIsBetter: thời gian phản hồi. */
  function delta(el, cur, prev, { lowerIsBetter = false, ratio = false } = {}) {
    if (cur === null || prev === null || prev === undefined || (!ratio && !prev)) {
      el.className = 'delta';
      el.textContent = 'Chưa có dữ liệu kỳ trước';
      return;
    }
    const diff = ratio ? Math.round((cur - prev) * 100) : Math.round(((cur - prev) / prev) * 100);
    if (diff === 0) {
      el.className = 'delta';
      el.textContent = 'Không đổi so với kỳ trước';
      return;
    }
    const up = diff > 0;
    const good = lowerIsBetter ? !up : up;
    el.className = `delta ${good ? 'good' : 'bad'}`;
    el.innerHTML = `<svg><use href="#i-${up ? 'up' : 'down'}"/></svg>${Math.abs(diff)}${ratio ? ' điểm %' : '%'} so với kỳ trước`;
  }

  async function fillAccounts() {
    const accs = await call('accounts');
    const sel = $('#accFilter');
    sel.innerHTML = `<option value="">Tất cả tài khoản</option>${accs.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}`;
    sel.value = accs.some((a) => a.id === accountId) ? accountId : '';
  }

  function render() {
    if (!data) return;
    const q = query();
    const to = addDays(new Date(q.to), -1);
    $('#rangeText').textContent =
      range === 'today' ? `Hôm nay, ${viDate(new Date())}` : `Từ ${viDate(new Date(q.from))} đến ${viDate(to)}`;
    $('#statsEmpty').hidden = data.hasData;
    $('#statsBody').hidden = !data.hasData;
    if (!data.hasData) return;

    const { cur, prev } = data.kpis;
    $('#kMsgs').textContent = C.fmt(cur.messages);
    $('#kCust').textContent = C.fmt(cur.customers);
    $('#kAuto').textContent = percent(cur.autoRate);
    $('#kResp').textContent = duration(cur.avgResponseMs);
    delta($('#dMsgs'), cur.messages, prev.messages);
    delta($('#dCust'), cur.customers, prev.customers);
    delta($('#dAuto'), cur.autoRate, prev.autoRate, { ratio: true });
    delta($('#dResp'), cur.avgResponseMs, prev.avgResponseMs, { lowerIsBetter: true });

    // Kết quả xử lý
    const oc = { sent: '--c-sent', suggested: '--c-suggested', handoff: '--c-handoff', error: '--c-error', skip: '--c-skip' };
    const segs = data.outcomes.map((o) => ({ label: o.label, value: o.count, color: color(oc[o.id]) }));
    const totalOut = segs.reduce((a, b) => a + b.value, 0);
    C.donut($('#cOutcome'), { segments: segs, centerValue: C.fmt(totalOut), centerLabel: 'lượt xử lý' });
    C.legend($('#lOutcome'), segs);

    // Khách nhắn tiếp
    const fl = [
      { label: 'Nhắn tiếp', value: data.follow.continued, color: color('--c-continued') },
      { label: 'Im lặng', value: data.follow.silent, color: color('--c-silent') },
      { label: 'Đang chờ', value: data.follow.waiting, color: color('--c-skip') },
    ];
    C.segmented($('#cFollow'), fl);
    C.legend($('#lFollow'), fl);

    // Theo ngày (ẩn khi chỉ có 1 ngày)
    $('#dailyCard').hidden = data.days.length <= 1;
    if (data.days.length > 1) {
      C.columns($('#cDaily'), {
        color: color('--c-primary'),
        unit: 'Tin nhắn',
        data: data.days.map((d) => {
          const dt = new Date(d.date);
          return {
            label: dt.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' }),
            tip: dt.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }),
            value: d.count,
          };
        }),
      });
    }

    // Theo giờ
    C.columns($('#cHourly'), {
      color: color('--c-primary'),
      unit: 'Tin nhắn',
      height: 200,
      labelEvery: 3,
      data: data.hours.map((h) => ({ label: `${h.hour}h`, tip: `${h.hour}:00 đến ${h.hour}:59`, value: h.count })),
    });
    const peak = data.hours.reduce((a, b) => (b.count > a.count ? b : a), data.hours[0]);
    $('#peakText').textContent = peak.count ? `Cao điểm: ${peak.hour}h-${peak.hour + 1}h` : '';

    // Theo tài khoản
    C.hbars($('#cAccounts'), {
      color: color('--c-primary'),
      unit: 'Tin nhắn',
      rows: data.byAccount.map((a) => ({
        label: esc(a.name),
        sub: `${C.fmt(a.customers)} khách · AI tự xử lý ${percent(a.autoRate)}`,
        value: a.messages,
      })),
    });

    // Chủ đề
    $('#kBuy').textContent = C.fmt(data.intents.buy);
    $('#kComplain').textContent = data.topicTotal ? `${Math.round((data.intents.complaints / data.topicTotal) * 100)}%` : 'Chưa có';
    C.hbars($('#cTopics'), {
      color: color('--c-primary'),
      unit: 'Lượt hỏi',
      rows: data.topics.map((t) => ({ label: esc(t.label), value: t.count })),
    });

    // Bảng
    $('#tCustomers').innerHTML = data.topCustomers.length
      ? data.topCustomers
          .map(
            (c) => `<tr><td><b class="strong">${esc(c.contact)}</b></td><td>${esc(c.account)}</td><td>${C.fmt(c.count)}</td>
              <td class="time">${esc(new Date(c.last).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }))}</td>
              <td>${esc(c.topic || '')}</td></tr>`,
          )
          .join('')
      : '<tr><td colspan="5" class="empty">Chưa có dữ liệu.</td></tr>';
    $('#tUnanswered').innerHTML = data.unanswered.length
      ? data.unanswered
          .map(
            (u) => `<tr><td><span class="badge ${u.status === 'error' ? 'badge-danger' : 'badge-warning'}">${u.status === 'error' ? 'Lỗi' : 'Cần người'}</span>
              <div class="reason">${esc(u.reason)}</div></td><td>${C.fmt(u.count)}</td>
              <td><span class="sub">${esc(u.contact)}:</span> ${esc(u.example)}</td></tr>`,
          )
          .join('')
      : '<tr><td colspan="3" class="empty">AI đã xử lý được mọi câu hỏi trong khoảng thời gian này.</td></tr>';
  }

  async function load() {
    const r = await call('stats', query()).catch(() => null);
    if (r) data = r;
    render();
  }

  // Bộ lọc
  document.querySelectorAll('#rangeCtl button').forEach((b) => {
    b.onclick = () => {
      range = b.dataset.range;
      document.querySelectorAll('#rangeCtl button').forEach((x) => x.classList.toggle('on', x === b));
      $('#customRange').hidden = range !== 'custom';
      if (range === 'custom' && !$('#fromDate').value) {
        const today = startOfDay(new Date());
        $('#fromDate').value = isoDate(addDays(today, -13));
        $('#toDate').value = isoDate(today);
      }
      load();
    };
  });
  $('#fromDate').onchange = load;
  $('#toDate').onchange = load;
  $('#accFilter').onchange = (e) => {
    accountId = e.target.value;
    load();
  };
  $('#exportCsv').onclick = async () => {
    const q = query();
    const name = `manyz-bao-cao-${isoDate(new Date(q.from))}-den-${isoDate(addDays(new Date(q.to), -1))}.csv`;
    try {
      const path = await call('exportCsv', q, name);
      if (path) window.toast?.(`Đã lưu báo cáo: ${path}`);
    } catch (e) {
      window.toast?.(e.message, true);
    }
  };

  const active = () => $('#tab-stats').classList.contains('active');
  let timer;
  window.api.onLogUpdated(() => {
    if (!active()) return;
    clearTimeout(timer);
    timer = setTimeout(load, 800);
  });
  let rz;
  window.addEventListener('resize', () => {
    clearTimeout(rz);
    rz = setTimeout(() => active() && render(), 150);
  });

  window.loadStats = async () => {
    await fillAccounts();
    await load();
  };
  window.redrawStats = render;
})();
