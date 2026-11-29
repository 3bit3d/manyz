// Google Gemini API – dùng chung cho gói miễn phí và trả phí (khác nhau ở key/thanh toán).
const { REPLY_SCHEMA, TOPICS, AIError, parseReply, fetchJson, withRetry } = require('./schema');

const BASE = 'https://generativelanguage.googleapis.com/v1beta';
// Tên chung Google luôn trỏ tới bản mới nhất – không bị "ngừng" như tên có số phiên bản.
const LATEST = 'gemini-flash-latest';
const LITE = 'gemini-flash-lite-latest';

// Gemini dùng một tập con OpenAPI: không có additionalProperties.
const GEMINI_SCHEMA = {
  type: 'OBJECT',
  properties: {
    reply: { type: 'STRING' },
    needs_human: { type: 'BOOLEAN' },
    reason: { type: 'STRING' },
    topic: { type: 'STRING', format: 'enum', enum: TOPICS },
  },
  required: REPLY_SCHEMA.required,
};

/** Giảm "suy nghĩ" để trả lời tin nhắn nhanh (tin chat ngắn không cần suy luận sâu). */
function thinkingFor(model) {
  if (/2\.5-pro/.test(model)) return { thinkingBudget: 128 };
  if (/2\.5/.test(model)) return { thinkingBudget: 0 };
  if (/gemini-(?:[3-9]|flash-latest|flash-lite-latest|pro-latest)/.test(model)) return { thinkingLevel: 'low' };
  return null;
}

// Model đã báo không nhận tham số thinking -> không gửi nữa (nhớ trong phiên chạy).
const noThinking = new Set();

async function generateOnce({ apiKey, model, system, messages, temperature }) {
  const generationConfig = {
    temperature,
    maxOutputTokens: 4096,
    responseMimeType: 'application/json',
    responseSchema: GEMINI_SCHEMA,
  };
  const thinking = noThinking.has(model) ? null : thinkingFor(model);
  if (thinking) generationConfig.thinkingConfig = thinking;
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.text }] })),
    generationConfig,
  };
  let data;
  try {
    data = await fetchJson(`${BASE}/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(body),
    });
  } catch (e) {
    if (thinking && e.kind === 'param' && /thinking/i.test(e.raw || e.message)) {
      noThinking.add(model);
      return generateOnce({ apiKey, model, system, messages, temperature });
    }
    throw e;
  }
  const cand = data.candidates?.[0];
  const text = (cand?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
  if (!text.trim()) {
    const why = cand?.finishReason || data.promptFeedback?.blockReason || 'không rõ';
    if (/SAFETY|BLOCK|PROHIBITED/i.test(why)) throw new AIError('Gemini từ chối trả lời tin nhắn này. Hãy tự trả lời khách.', 200, 'refusal');
    throw new AIError(`Gemini không trả về nội dung (${why}).`, 200, 'server');
  }
  return parseReply(text);
}

async function generate(opts) {
  // Chờ tối đa 6 giây cho mỗi lần thử; Google bắt chờ lâu hơn thì đổi sang model khác ngay.
  const tryModel = async (model, persist) => {
    const r = await withRetry(() => generateOnce({ ...opts, model }), { attempts: 2, maxWaitMs: 6000 });
    // persistModel: chỉ ghi nhớ model mới khi model cũ bị ngừng hẳn (không phải quá tải tạm thời).
    return model === opts.model ? r : { ...r, usedModel: model, persistModel: persist };
  };
  try {
    return await tryModel(opts.model);
  } catch (e) {
    // Model bị ngừng/không tồn tại -> bản Flash mới nhất. Quá tải kéo dài -> bản Flash-Lite (nhẹ, ít quá tải hơn).
    // Hết lượt trong ngày của một model: Flash-Lite có hạn mức riêng nên vẫn thử.
    const chain = e.kind === 'model' ? [LATEST, LITE] : e.transient || e.kind === 'quota' ? [LITE] : [];
    let last = e;
    for (const m of chain.filter((x) => x !== opts.model)) {
      try {
        return await tryModel(m, e.kind === 'model');
      } catch (e2) {
        last = e2;
      }
    }
    throw last;
  }
}

async function listModels({ apiKey }) {
  const data = await withRetry(() => fetchJson(`${BASE}/models?pageSize=200`, { headers: { 'x-goog-api-key': apiKey } }, 20000));
  return (data.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => ({ id: m.name.replace(/^models\//, ''), name: m.displayName || m.name }))
    .filter((m) => /^gemini/i.test(m.id))
    .filter((m) => !/tts|image|embedding|live|audio|robotics|computer-use/i.test(m.id))
    .sort((a, b) => Number(b.id === LATEST) - Number(a.id === LATEST) || Number(/flash/.test(b.id)) - Number(/flash/.test(a.id)));
}

module.exports = { generate, listModels, DEFAULT: LATEST };
