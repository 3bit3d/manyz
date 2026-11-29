// OpenAI và các dịch vụ tương thích OpenAI (DeepSeek, Groq, OpenRouter, xAI…) – Chat Completions API.
const { REPLY_SCHEMA, AIError, parseReply, fetchJson, withRetry } = require('./schema');

function endpoint(baseUrl) {
  return String(baseUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
}

// Những gì một model/dịch vụ đã báo không hỗ trợ -> lần sau không gửi nữa (nhớ trong phiên chạy).
const unsupported = new Map(); // `${base}|${model}` -> Set('schema'|'json'|'temperature'|'max_tokens')
const flags = (key) => {
  if (!unsupported.has(key)) unsupported.set(key, new Set());
  return unsupported.get(key);
};

// Model suy luận (o-series, gpt-5…) không nhận temperature tuỳ chỉnh.
const isReasoning = (model) => /(^|\/)(o\d|gpt-5)/i.test(model);

async function generateOnce({ apiKey, baseUrl, model, system, messages, temperature, strictSchema }) {
  const base = endpoint(baseUrl);
  const f = flags(`${base}|${model}`);
  const body = {
    model,
    messages: [
      { role: 'system', content: system },
      ...messages.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.text })),
    ],
  };
  if (strictSchema && !f.has('schema')) {
    body.response_format = { type: 'json_schema', json_schema: { name: 'zalo_reply', strict: true, schema: REPLY_SCHEMA } };
  } else if (!f.has('json')) {
    body.response_format = { type: 'json_object' };
  }
  if (!isReasoning(model) && !f.has('temperature')) body.temperature = temperature;
  if (isReasoning(model) && !f.has('reasoning')) body.reasoning_effort = 'low';

  let data;
  try {
    data = await fetchJson(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
    });
  } catch (e) {
    // Tự bỏ tham số mà model/dịch vụ không nhận rồi gọi lại.
    if (e.kind === 'param') {
      const m = e.raw || e.message;
      if (/json_schema|response_format.*schema|structured/i.test(m) && body.response_format?.type === 'json_schema') f.add('schema');
      else if (/response_format|json_object|json mode/i.test(m) && body.response_format) f.add('json');
      else if (/temperature/i.test(m) && 'temperature' in body) f.add('temperature');
      else if (/reasoning_effort/i.test(m)) f.add('reasoning');
      else throw e;
      return generateOnce({ apiKey, baseUrl, model, system, messages, temperature, strictSchema });
    }
    throw e;
  }
  const choice = data.choices?.[0];
  if (choice?.message?.refusal) throw new AIError(`AI từ chối trả lời: ${choice.message.refusal}`, 200, 'refusal');
  const content = choice?.message?.content;
  const text = Array.isArray(content) ? content.map((c) => c.text || '').join('') : content;
  return parseReply(text);
}

async function listModels({ apiKey, baseUrl }) {
  const data = await withRetry(() =>
    fetchJson(`${endpoint(baseUrl)}/models`, { headers: { Authorization: `Bearer ${apiKey}` } }, 20000),
  );
  return (data.data || data.models || [])
    .map((m) => ({ id: m.id, name: m.name || m.id }))
    .filter((m) => m.id && !/embed|whisper|tts|dall-e|image|audio|moderation|transcribe|realtime|search|davinci|babbage|guard/i.test(m.id))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** Chọn model thay thế hợp lý từ danh sách khi model đang dùng không còn. */
function pickFallback(models, current) {
  const ids = models.map((m) => m.id).filter((id) => id !== current);
  const prefer = [/^gpt-.*mini$/i, /^gpt-4o-mini/i, /mini/i, /flash/i, /chat/i, /^gpt-/i, /llama.*(70b|8b)/i, /deepseek-chat/i];
  for (const re of prefer) {
    const hit = ids.filter((id) => re.test(id)).sort().reverse()[0];
    if (hit) return hit;
  }
  return ids[0];
}

async function generate(opts) {
  const run = (model) => withRetry(() => generateOnce({ ...opts, model }));
  try {
    return await run(opts.model);
  } catch (e) {
    if (e.kind !== 'model') throw e;
    // Model không tồn tại / đã ngừng -> lấy danh sách model của tài khoản và chọn model thay thế.
    const models = await listModels(opts).catch(() => []);
    const alt = pickFallback(models, opts.model);
    if (!alt) throw e;
    const r = await run(alt);
    return { ...r, usedModel: alt, persistModel: true };
  }
}

module.exports = { generate, listModels };
