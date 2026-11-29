// Anthropic Claude – dùng SDK chính thức @anthropic-ai/sdk.
const Anthropic = require('@anthropic-ai/sdk').default || require('@anthropic-ai/sdk');
const { REPLY_SCHEMA, AIError, parseReply } = require('./schema');

// Các model Claude đời cũ không hỗ trợ tham số effort.
const NO_EFFORT = /haiku-4|sonnet-4-5|claude-3/;
// Server-side fallback (khi bộ lọc an toàn từ chối) có trên các model đời mới.
const FALLBACK_MODELS = /^claude-(fable-5|opus-5|sonnet-5-5)/;

// Tham số mà model đã báo không nhận -> lần sau không gửi (nhớ trong phiên chạy).
const unsupported = new Map(); // model -> Set('effort'|'format'|'fallbacks')
const flags = (m) => {
  if (!unsupported.has(m)) unsupported.set(m, new Set());
  return unsupported.get(m);
};

function client(apiKey) {
  // SDK tự thử lại lỗi tạm thời (429, 5xx, mạng) 2 lần, có tôn trọng retry-after.
  // Địa chỉ cố định: không để biến môi trường ANTHROPIC_BASE_URL trên máy người dùng làm đổi hướng.
  // (MANYZ_ANTHROPIC_BASE_URL chỉ dùng khi kiểm thử với máy chủ giả lập.)
  const baseURL = process.env.MANYZ_ANTHROPIC_BASE_URL || 'https://api.anthropic.com';
  return new Anthropic({ apiKey, baseURL, maxRetries: 2, timeout: 60_000 });
}

/** Lỗi SDK -> AIError đã phân loại (kiểm tra từ cụ thể tới chung). */
function explain(err) {
  if (err instanceof AIError) return err;
  const raw = err?.message || '';
  const extra = { raw };
  if (err instanceof Anthropic.AuthenticationError) return new AIError('API key Claude không hợp lệ hoặc đã bị thu hồi.', 401, 'auth', extra);
  if (err instanceof Anthropic.PermissionDeniedError) return new AIError('API key không có quyền dùng model Claude này.', 403, 'auth', extra);
  if (err instanceof Anthropic.NotFoundError) return new AIError('Model Claude không tồn tại hoặc đã ngừng.', 404, 'model', extra);
  if (err instanceof Anthropic.RateLimitError) return new AIError('Claude đang giới hạn tốc độ. Thử lại sau ít phút.', 429, 'rate', extra);
  if (err instanceof Anthropic.BadRequestError) {
    if (/credit|balance|billing/i.test(raw)) return new AIError('Tài khoản Claude hết credit. Nạp thêm ở console.anthropic.com.', 400, 'quota', extra);
    if (/model/i.test(raw) && /not.?found|invalid|does not exist/i.test(raw)) return new AIError('Model Claude không hợp lệ.', 400, 'model', extra);
    return new AIError(`Claude từ chối yêu cầu: ${raw}`, 400, 'param', extra);
  }
  if (err instanceof Anthropic.APIConnectionTimeoutError) return new AIError('Claude phản hồi quá lâu.', 0, 'timeout', extra);
  if (err instanceof Anthropic.APIConnectionError) return new AIError('Không kết nối được tới Claude. Kiểm tra mạng.', 0, 'network', extra);
  if (err instanceof Anthropic.InternalServerError) return new AIError('Máy chủ Claude đang quá tải hoặc lỗi tạm thời.', err.status || 500, 'server', extra);
  if (err instanceof Anthropic.APIError) return new AIError(`Lỗi Claude (${err.status}): ${raw}`, err.status || 0, err.status >= 500 ? 'server' : 'other', extra);
  return new AIError(raw || 'Lỗi không rõ khi gọi Claude.', 0, 'other', extra);
}

async function generateOnce({ apiKey, model, system, messages }) {
  const f = flags(model);
  const params = {
    model,
    max_tokens: 16000,
    system,
    messages: messages.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.text })),
  };
  const output = {};
  if (!f.has('format')) output.format = { type: 'json_schema', schema: REPLY_SCHEMA };
  // Trả lời chat ngắn: effort thấp cho nhanh.
  if (!NO_EFFORT.test(model) && !f.has('effort')) output.effort = 'low';
  if (Object.keys(output).length) params.output_config = output;
  const useFallbacks = FALLBACK_MODELS.test(model) && !f.has('fallbacks');
  if (useFallbacks) {
    params.betas = ['server-side-fallback-2026-07-01'];
    params.fallbacks = 'default';
  }

  let res;
  try {
    const c = client(apiKey);
    res = useFallbacks ? await c.beta.messages.create(params) : await c.messages.create(params);
  } catch (err) {
    const e = explain(err);
    // Tự bỏ tham số model không nhận rồi gọi lại.
    if (e.kind === 'param') {
      const m = e.raw;
      if (/fallback/i.test(m) && useFallbacks) f.add('fallbacks');
      else if (/effort/i.test(m) && output.effort) f.add('effort');
      else if (/output_config|format|json_schema|structured/i.test(m) && output.format) f.add('format');
      else throw e;
      return generateOnce({ apiKey, model, system, messages });
    }
    throw e;
  }
  if (res.stop_reason === 'refusal') {
    throw new AIError('Claude từ chối trả lời tin nhắn này. Hãy tự trả lời khách.', 200, 'refusal');
  }
  const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return parseReply(text);
}

async function listModels({ apiKey }) {
  try {
    const out = [];
    for await (const m of client(apiKey).models.list()) out.push({ id: m.id, name: m.display_name || m.id });
    return out; // API trả mới nhất trước
  } catch (err) {
    throw explain(err);
  }
}

async function generate(opts) {
  try {
    return await generateOnce(opts);
  } catch (e) {
    if (e.kind !== 'model') throw e;
    // Model không còn -> chọn model mới nhất cùng dòng (Opus/Sonnet/Haiku), không có thì model mới nhất.
    const models = await listModels(opts).catch(() => []);
    const family = (/(opus|sonnet|haiku|fable)/.exec(opts.model) || [])[1];
    const alt = (family && models.find((m) => m.id.includes(family) && m.id !== opts.model)) || models.find((m) => m.id !== opts.model);
    if (!alt) throw e;
    const r = await generateOnce({ ...opts, model: alt.id });
    return { ...r, usedModel: alt.id, persistModel: true };
  }
}

module.exports = { generate, listModels };
