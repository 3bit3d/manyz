// Tính số liệu cho trang Thống kê từ incoming.jsonl (tin đến) và ai-log.jsonl (kết quả xử lý).
const store = require('./store');

const DAY = 24 * 60 * 60 * 1000;
const STATUSES = ['sent', 'suggested', 'handoff', 'error', 'skip'];
const TOPIC_LABELS = {
  hoi_gia: 'Hỏi giá',
  san_pham: 'Sản phẩm, mẫu, size',
  giao_hang: 'Giao hàng',
  doi_tra: 'Đổi trả, bảo hành',
  chot_don: 'Muốn mua, chốt đơn',
  khieu_nai: 'Khiếu nại',
  khac: 'Khác',
};
const STATUS_LABELS = {
  sent: 'Đã gửi tự động',
  suggested: 'Đã soạn sẵn',
  handoff: 'Chuyển cho người',
  error: 'Lỗi',
  skip: 'Bỏ qua',
};

const t = (iso) => new Date(iso).getTime();
const dayKey = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Bản ghi cũ không có accountId: suy ra từ tên tài khoản. */
function withAccountId(rows, accounts) {
  const byName = new Map(accounts.map((a) => [a.name, a.id]));
  return rows.map((r) => (r.accountId ? r : { ...r, accountId: byName.get(r.account) || `name:${r.account}` }));
}

function load(accounts) {
  return {
    incoming: withAccountId(store.readIncoming(), accounts),
    outcomes: withAccountId(store.readAllLog(), accounts),
  };
}

function inRange(rows, from, to, accountId, field = 'time') {
  return rows.filter((r) => {
    const x = t(r[field] || r.time);
    return x >= from && x < to && (!accountId || r.accountId === accountId);
  });
}

function kpis(incoming, outcomes) {
  const msgs = incoming.length;
  const customers = new Set(incoming.filter((r) => !r.isGroup).map((r) => `${r.accountId}|${r.contact}`)).size;
  const c = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const o of outcomes) if (c[o.status] !== undefined) c[o.status]++;
  const handled = c.sent + c.suggested + c.handoff + c.error;
  const autoRate = handled ? (c.sent + c.suggested) / handled : null;
  const times = outcomes.filter((o) => (o.status === 'sent' || o.status === 'suggested') && o.responseMs > 0).map((o) => o.responseMs);
  const avgResponseMs = times.length ? times.reduce((a, b) => a + b, 0) / times.length : null;
  return { messages: msgs, customers, autoRate, avgResponseMs, outcomeCounts: c, handled };
}

/**
 * @param {{from:string, to:string, accountId?:string}} q   khoảng [from, to)
 * @param {Array<{id:string,name:string}>} accounts
 */
function compute(q, accounts) {
  const from = t(q.from);
  const to = t(q.to);
  const span = to - from;
  const acc = q.accountId || '';
  const all = load(accounts);

  const inc = inRange(all.incoming, from, to, acc);
  const out = inRange(all.outcomes, from, to, acc);
  const cur = kpis(inc, out);
  const prev = kpis(inRange(all.incoming, from - span, from, acc), inRange(all.outcomes, from - span, from, acc));

  // Tin theo ngày
  const days = [];
  for (let d = new Date(from); d.getTime() < to; d.setDate(d.getDate() + 1)) {
    days.push({ key: dayKey(d.getTime()), date: new Date(d).toISOString(), count: 0 });
  }
  const dayIdx = new Map(days.map((d, i) => [d.key, i]));
  for (const r of inc) {
    const i = dayIdx.get(dayKey(t(r.time)));
    if (i !== undefined) days[i].count++;
  }

  // Tin theo giờ trong ngày
  const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, count: 0 }));
  for (const r of inc) hours[new Date(t(r.time)).getHours()].count++;

  // Theo tài khoản
  const names = new Map(accounts.map((a) => [a.id, a.name]));
  const accMap = new Map();
  const accRow = (id, name) => {
    if (!accMap.has(id)) accMap.set(id, { id, name: names.get(id) || name || 'Tài khoản đã xoá', incoming: [], outcomes: [] });
    return accMap.get(id);
  };
  if (!acc) for (const a of accounts) accRow(a.id, a.name);
  for (const r of inc) accRow(r.accountId, r.account).incoming.push(r);
  for (const o of out) accRow(o.accountId, o.account).outcomes.push(o);
  const byAccount = [...accMap.values()]
    .map((a) => {
      const k = kpis(a.incoming, a.outcomes);
      return { id: a.id, name: a.name, messages: k.messages, customers: k.customers, autoRate: k.autoRate, handled: k.handled };
    })
    .sort((a, b) => b.messages - a.messages);

  // Khách có nhắn tiếp trong 24 giờ sau câu trả lời?
  const follow = { continued: 0, silent: 0, waiting: 0 };
  const incByConv = new Map();
  for (const r of all.incoming) {
    const k = `${r.accountId}|${r.contact}`;
    if (!incByConv.has(k)) incByConv.set(k, []);
    incByConv.get(k).push(t(r.time));
  }
  const now = Date.now();
  for (const o of out) {
    if (o.status !== 'sent' && o.status !== 'suggested') continue;
    const at = t(o.time);
    const next = (incByConv.get(`${o.accountId}|${o.contact}`) || []).find((x) => x > at);
    if (next !== undefined && next - at <= DAY) follow.continued++;
    else if (now - at < DAY) follow.waiting++;
    else follow.silent++;
  }

  // Chủ đề
  const topicCount = Object.fromEntries(Object.keys(TOPIC_LABELS).map((k) => [k, 0]));
  for (const o of out) if (o.topic && topicCount[o.topic] !== undefined) topicCount[o.topic]++;
  const topicTotal = Object.values(topicCount).reduce((a, b) => a + b, 0);
  const topics = Object.entries(topicCount)
    .map(([id, count]) => ({ id, label: TOPIC_LABELS[id], count }))
    .sort((a, b) => b.count - a.count);

  // Khách nhắn nhiều nhất
  const cust = new Map();
  for (const r of inc) {
    if (r.isGroup) continue;
    const k = `${r.accountId}|${r.contact}`;
    if (!cust.has(k)) cust.set(k, { contact: r.contact, account: names.get(r.accountId) || r.account, count: 0, last: 0, topics: {} });
    const c = cust.get(k);
    c.count++;
    c.last = Math.max(c.last, t(r.time));
  }
  for (const o of out) {
    const c = cust.get(`${o.accountId}|${o.contact}`);
    if (c && o.topic) c.topics[o.topic] = (c.topics[o.topic] || 0) + 1;
  }
  const topCustomers = [...cust.values()]
    .sort((a, b) => b.count - a.count || b.last - a.last)
    .slice(0, 10)
    .map((c) => {
      const top = Object.entries(c.topics).sort((a, b) => b[1] - a[1])[0];
      return { contact: c.contact, account: c.account, count: c.count, last: new Date(c.last).toISOString(), topic: top ? TOPIC_LABELS[top[0]] : '' };
    });

  // Câu hỏi AI chưa xử lý được
  const reasons = new Map();
  for (const o of out) {
    if (o.status !== 'handoff' && o.status !== 'error') continue;
    const reason = String(o.note || (o.status === 'error' ? 'Lỗi không rõ' : 'Cần người xử lý')).trim();
    const key = reason.toLowerCase().replace(/\s+/g, ' ').slice(0, 120);
    if (!reasons.has(key)) reasons.set(key, { reason, status: o.status, count: 0, example: '', contact: '', last: 0 });
    const r = reasons.get(key);
    r.count++;
    if (t(o.time) > r.last) Object.assign(r, { last: t(o.time), example: o.text, contact: o.contact });
  }
  const unanswered = [...reasons.values()].sort((a, b) => b.count - a.count).slice(0, 10)
    .map((r) => ({ ...r, last: new Date(r.last).toISOString() }));

  return {
    range: { from: q.from, to: q.to },
    kpis: { cur, prev },
    outcomes: STATUSES.map((s) => ({ id: s, label: STATUS_LABELS[s], count: cur.outcomeCounts[s] })),
    days,
    hours,
    byAccount,
    follow,
    topics,
    topicTotal,
    intents: { buy: topicCount.chot_don, complaints: topicCount.khieu_nai },
    topCustomers,
    unanswered,
    hasData: inc.length > 0 || out.length > 0,
  };
}

/** CSV (UTF-8 có BOM để Excel đọc đúng tiếng Việt). */
function toCsv(q, accounts) {
  const from = t(q.from);
  const to = t(q.to);
  const out = inRange(load(accounts).outcomes, from, to, q.accountId || '');
  const cols = ['Thời gian', 'Tài khoản', 'Khách hàng', 'Tin nhắn của khách', 'Câu trả lời', 'Kết quả', 'Chủ đề', 'Thời gian phản hồi (giây)', 'Ghi chú'];
  const cell = (v) => {
    const s = v === undefined || v === null ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [cols.join(',')];
  for (const o of out) {
    lines.push([
      new Date(o.time).toLocaleString('vi-VN'),
      o.account,
      o.contact,
      o.text,
      o.reply || '',
      STATUS_LABELS[o.status] || o.status,
      TOPIC_LABELS[o.topic] || '',
      o.responseMs ? Math.round(o.responseMs / 1000) : '',
      o.note || '',
    ].map(cell).join(','));
  }
  return '﻿' + lines.join('\r\n');
}

module.exports = { compute, toCsv, TOPIC_LABELS, STATUS_LABELS };
