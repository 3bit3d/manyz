// Định dạng câu trả lời chung + tiện ích dùng chung cho mọi nhà cung cấp AI.
const { net } = require('electron');

/** Chủ đề tin nhắn của khách – dùng cho trang Thống kê. */
const TOPICS = ['hoi_gia', 'san_pham', 'giao_hang', 'doi_tra', 'chot_don', 'khieu_nai', 'khac'];

const REPLY_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string', description: 'Tin nhắn gửi cho khách' },
    needs_human: { type: 'boolean', description: 'true nếu cần người thật xử lý' },
    reason: { type: 'string', description: 'Lý do ngắn nếu needs_human = true, ngược lại để trống' },
    topic: { type: 'string', enum: TOPICS, description: 'Chủ đề chính của tin nhắn mới nhất của khách' },
  },
  required: ['reply', 'needs_human', 'reason', 'topic'],
  additionalProperties: false,
};

/**
 * Lỗi AI đã được phân loại:
 *  kind: 'auth' | 'model' | 'param' | 'rate' | 'server' | 'network' | 'timeout' | 'quota' | 'refusal' | 'other'
 *  retryAfterMs: gợi ý thời gian chờ (từ header Retry-After)
 */
class AIError extends Error {
  constructor(message, status = 0, kind = 'other', extra = {}) {
    super(message);
    this.status = status;
    this.kind = kind;
    Object.assign(this, extra);
  }
  get transient() {
    return ['rate', 'server', 'network', 'timeout'].includes(this.kind);
  }
}

/** Đọc JSON câu trả lời; nếu model trả chữ thường thì coi như câu trả lời. */
function parseReply(text) {
  let raw = String(text || '').trim();
  if (!raw) throw new AIError('AI không trả về nội dung.', 0, 'server');
  raw = raw.replace(/^```(?:json)?\s*|\s*```$/g, '');
  let out;
  try {
    out = JSON.parse(raw);
  } catch {
    // Một số model kèm chữ trước/sau JSON -> lấy khối {...} đầu tiên.
    const m = /\{[\s\S]*\}/.exec(raw);
    try {
      out = m ? JSON.parse(m[0]) : null;
    } catch {
      out = null;
    }
    if (!out || typeof out !== 'object') out = { reply: raw, needs_human: false };
  }
  return {
    reply: String(out.reply || '').trim(),
    needs_human: !!out.needs_human,
    reason: out.reason ? String(out.reason) : '',
    topic: TOPICS.includes(out.topic) ? out.topic : 'khac',
  };
}

/** Phân loại lỗi HTTP thành AIError với thông báo tiếng Việt. */
function httpError(status, msg, headers, code = '') {
  const m = String(msg || '');
  // Thời gian chờ: header Retry-After, hoặc "retry in 32.5s" / "retryDelay: 32s" trong thông báo (Gemini).
  const header = Number(headers?.get?.('retry-after'));
  const inMsg = /retry(?:\s+in|Delay"?:?\s*"?)\s*([\d.]+)\s*s/i.exec(m);
  const wait = Number.isFinite(header) && header > 0 ? header * 1000 : inMsg ? Number(inMsg[1]) * 1000 : undefined;
  const extra = { retryAfterMs: wait, raw: m, code };
  if (status === 401 || (status === 400 && /api.?key|invalid.*key|authenticat/i.test(m))) {
    return new AIError('API key không hợp lệ hoặc đã bị thu hồi.', status, 'auth', extra);
  }
  // Hết tiền: chỉ khi nhà cung cấp nói rõ (402, mã insufficient_quota của OpenAI, credit của Anthropic).
  if (status === 402 || code === 'insufficient_quota' || /insufficient_quota|credit balance|billing_hard_limit/i.test(m)) {
    return new AIError('Tài khoản AI hết tiền hoặc hết hạn mức. Kiểm tra thanh toán ở trang nhà cung cấp.', status, 'quota', extra);
  }
  if (status === 403) return new AIError(`API key không có quyền dùng dịch vụ/model này. ${m}`.trim(), status, 'auth', extra);
  if (status === 404 || /model.*(not.?found|does not exist|no longer available|deprecated|decommission)/i.test(m)) {
    return new AIError(`Model không tồn tại hoặc đã ngừng. ${m}`.trim(), status, 'model', extra);
  }
  if (status === 429) {
    if (/per.?day|PerDay|daily/i.test(m)) {
      return new AIError('Đã hết lượt sử dụng trong ngày của gói hiện tại. Thử lại ngày mai hoặc dùng gói trả phí.', status, 'quota', extra);
    }
    return new AIError('Đang gửi quá nhanh, nhà cung cấp tạm giới hạn số lượt mỗi phút.', status, 'rate', extra);
  }
  if (status === 408 || status === 409 || status >= 500) {
    return new AIError('Máy chủ AI đang quá tải hoặc lỗi tạm thời.', status, 'server', extra);
  }
  if (status === 400 || status === 422) return new AIError(`Yêu cầu không hợp lệ: ${m}`, status, 'param', extra);
  return new AIError(m || `Lỗi HTTP ${status}`, status, 'other', extra);
}

/** fetch qua mạng của Electron, có giới hạn thời gian và báo lỗi mạng rõ ràng. */
async function fetchJson(url, init = {}, timeoutMs = 45000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await net.fetch(url, { ...init, signal: ctrl.signal });
  } catch (e) {
    if (ctrl.signal.aborted) throw new AIError(`AI phản hồi quá lâu (quá ${Math.round(timeoutMs / 1000)} giây).`, 0, 'timeout');
    throw new AIError(`Không kết nối được tới máy chủ AI (${e.message}). Kiểm tra mạng.`, 0, 'network');
  } finally {
    clearTimeout(timer);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || data?.message || (typeof data?.error === 'string' ? data.error : '');
    const code = data?.error?.code || data?.error?.type || '';
    throw httpError(res.status, msg, res.headers, String(code));
  }
  return data;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Thử lại lỗi tạm thời (quá tải, giới hạn tốc độ, mạng, quá thời gian) với thời gian chờ tăng dần. */
async function withRetry(fn, { attempts = 3, baseMs = 1500, maxWaitMs = 20000 } = {}) {
  for (let i = 0; ; i++) {
    try {
      return await fn(i);
    } catch (e) {
      if (!(e instanceof AIError) || !e.transient || i >= attempts - 1) throw e;
      // Nhà cung cấp yêu cầu chờ lâu hơn mức cho phép -> báo lỗi ngay để bên gọi đổi phương án.
      if (e.retryAfterMs && e.retryAfterMs > maxWaitMs) throw e;
      await sleep(e.retryAfterMs || baseMs * 2 ** i);
    }
  }
}

module.exports = { REPLY_SCHEMA, TOPICS, AIError, parseReply, httpError, fetchJson, withRetry, sleep };
