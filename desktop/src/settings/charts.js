// Biểu đồ SVG nhỏ gọn cho trang Thống kê (không phụ thuộc thư viện ngoài).
// Quy ước: cột ≤ 24px, đầu cột bo 4px, khe 2px giữa các phần, lưới mờ, có chú thích khi rê chuột.
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const fmt = (n) => Number(n || 0).toLocaleString('vi-VN');
  const pct = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : '0%');

  // ---------- Chú thích khi rê chuột ----------
  let tip;
  function tooltip() {
    if (!tip) {
      tip = document.createElement('div');
      tip.className = 'viz-tip';
      document.body.appendChild(tip);
    }
    return tip;
  }
  function showTip(e, html) {
    const el = tooltip();
    el.innerHTML = html;
    el.style.opacity = '1';
    const r = el.getBoundingClientRect();
    let x = e.clientX + 14;
    let y = e.clientY - r.height - 10;
    if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14;
    if (y < 8) y = e.clientY + 16;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
  }
  function hideTip() {
    if (tip) tip.style.opacity = '0';
  }
  const tipRow = (color, label, value) =>
    `<div class="viz-tip-row"><i style="background:${color}"></i><span>${label}</span><b>${value}</b></div>`;

  function svg(tag, attrs = {}, parent) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (parent) parent.appendChild(el);
    return el;
  }

  function niceMax(v) {
    if (v <= 4) return 4;
    const p = 10 ** Math.floor(Math.log10(v));
    const n = v / p;
    const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
    return step * p;
  }

  /** Đường cột: bo 4px ở đầu dữ liệu, vuông ở đáy. */
  function barPath(x, y, w, h) {
    const r = Math.min(4, h, w / 2);
    return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
  }

  /**
   * Biểu đồ cột dọc một chuỗi.
   * @param {HTMLElement} el
   * @param {{data:Array<{label:string, value:number, tip?:string}>, color:string, unit:string, height?:number, labelEvery?:number}} o
   */
  function columns(el, o) {
    el.innerHTML = '';
    const W = Math.max(280, el.clientWidth);
    const H = o.height || 220;
    const m = { t: 12, r: 8, b: 26, l: 36 };
    const iw = W - m.l - m.r;
    const ih = H - m.t - m.b;
    const max = niceMax(Math.max(1, ...o.data.map((d) => d.value)));
    const s = svg('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'viz', style: `width:${W}px;height:${H}px` }, el);

    for (let i = 0; i <= 4; i++) {
      const v = (max / 4) * i;
      const y = m.t + ih - (v / max) * ih;
      svg('line', { x1: m.l, x2: W - m.r, y1: y, y2: y, class: i === 0 ? 'viz-base' : 'viz-grid' }, s);
      svg('text', { x: m.l - 8, y: y + 4, 'text-anchor': 'end', class: 'viz-axis' }, s).textContent = fmt(Math.round(v * 10) / 10);
    }

    const band = iw / o.data.length;
    const bw = Math.min(24, Math.max(3, band * 0.62));
    const every = o.labelEvery || Math.ceil(o.data.length / Math.max(1, Math.floor(iw / 46)));
    o.data.forEach((d, i) => {
      const x = m.l + band * i + (band - bw) / 2;
      const h = (d.value / max) * ih;
      if (d.value > 0) svg('path', { d: barPath(x, m.t + ih - h, bw, h), fill: o.color, class: 'viz-bar' }, s);
      if (i % every === 0) {
        svg('text', { x: m.l + band * i + band / 2, y: H - 8, 'text-anchor': 'middle', class: 'viz-axis' }, s).textContent = d.label;
      }
      const hit = svg('rect', { x: m.l + band * i, y: m.t, width: band, height: ih, class: 'viz-hit' }, s);
      hit.addEventListener('mousemove', (e) => showTip(e, `<div class="viz-tip-h">${d.tip || d.label}</div>${tipRow(o.color, o.unit, fmt(d.value))}`));
      hit.addEventListener('mouseleave', hideTip);
    });
  }

  /**
   * Biểu đồ tròn (vành khuyên) – các phần cách nhau 2px.
   * @param {{segments:Array<{label:string,value:number,color:string}>, centerValue:string, centerLabel:string}} o
   */
  function donut(el, o) {
    el.innerHTML = '';
    const size = 188;
    const r = 80;
    const thick = 24;
    const total = o.segments.reduce((a, b) => a + b.value, 0);
    const s = svg('svg', { width: size, height: size, viewBox: `0 0 ${size} ${size}`, class: 'viz', style: `width:${size}px;height:${size}px` }, el);
    const cx = size / 2;
    const cy = size / 2;
    if (!total) {
      svg('circle', { cx, cy, r: r - thick / 2, fill: 'none', 'stroke-width': thick, class: 'viz-empty-ring' }, s);
    } else {
      let a0 = -Math.PI / 2;
      const live = o.segments.filter((x) => x.value > 0);
      for (const seg of live) {
        const a1 = a0 + (seg.value / total) * Math.PI * 2;
        const large = a1 - a0 > Math.PI ? 1 : 0;
        const ro = r;
        const ri = r - thick;
        const p = (rad, a) => `${cx + rad * Math.cos(a)},${cy + rad * Math.sin(a)}`;
        const d =
          live.length === 1
            ? `M${cx},${cy - ro}A${ro},${ro} 0 1 1 ${cx - 0.01},${cy - ro}L${cx - 0.01},${cy - ri}A${ri},${ri} 0 1 0 ${cx},${cy - ri}Z`
            : `M${p(ro, a0)}A${ro},${ro} 0 ${large} 1 ${p(ro, a1)}L${p(ri, a1)}A${ri},${ri} 0 ${large} 0 ${p(ri, a0)}Z`;
        const path = svg('path', { d, fill: seg.color, class: 'viz-arc' }, s);
        path.addEventListener('mousemove', (e) => showTip(e, tipRow(seg.color, seg.label, `${fmt(seg.value)} · ${pct(seg.value, total)}`)));
        path.addEventListener('mouseleave', hideTip);
        a0 = a1;
      }
    }
    svg('text', { x: cx, y: cy + 2, 'text-anchor': 'middle', class: 'viz-center-v' }, s).textContent = o.centerValue;
    svg('text', { x: cx, y: cy + 22, 'text-anchor': 'middle', class: 'viz-center-l' }, s).textContent = o.centerLabel;
  }

  /** Chú thích dạng danh sách: chấm màu · tên · số · %. */
  function legend(el, segments) {
    const total = segments.reduce((a, b) => a + b.value, 0);
    el.innerHTML = segments
      .map(
        (s) => `<li><i style="background:${s.color}"></i><span>${s.label}</span><b>${fmt(s.value)}</b><em>${pct(s.value, total)}</em></li>`,
      )
      .join('');
  }

  /** Thanh phân đoạn cao 28px (một tổng thể chia ≤ 6 phần). */
  function segmented(el, segments) {
    el.innerHTML = '';
    const total = segments.reduce((a, b) => a + b.value, 0);
    const bar = document.createElement('div');
    bar.className = 'viz-seg';
    if (!total) bar.classList.add('empty');
    for (const s of segments) {
      if (!s.value) continue;
      const part = document.createElement('div');
      part.style.flex = `${s.value} 1 0`;
      part.style.background = s.color;
      part.textContent = s.value / total >= 0.12 ? pct(s.value, total) : '';
      part.addEventListener('mousemove', (e) => showTip(e, tipRow(s.color, s.label, `${fmt(s.value)} · ${pct(s.value, total)}`)));
      part.addEventListener('mouseleave', hideTip);
      bar.appendChild(part);
    }
    el.appendChild(bar);
  }

  /**
   * Thanh ngang xếp hạng: tên · thanh · số.
   * @param {{rows:Array<{label:string,value:number,sub?:string,tip?:string}>, color:string, unit:string}} o
   */
  function hbars(el, o) {
    const max = Math.max(1, ...o.rows.map((r) => r.value));
    el.innerHTML = '';
    for (const r of o.rows) {
      const row = document.createElement('div');
      row.className = 'viz-hrow';
      row.innerHTML = `<span class="viz-hl">${r.label}${r.sub ? `<small>${r.sub}</small>` : ''}</span>
        <span class="viz-htrack"><i style="width:${(r.value / max) * 100}%;background:${o.color}"></i></span>
        <b>${fmt(r.value)}</b>`;
      row.addEventListener('mousemove', (e) => showTip(e, `<div class="viz-tip-h">${r.tip || r.label}</div>${tipRow(o.color, o.unit, fmt(r.value))}`));
      row.addEventListener('mouseleave', hideTip);
      el.appendChild(row);
    }
  }

  window.Charts = { columns, donut, legend, segmented, hbars, fmt, pct };
})();
