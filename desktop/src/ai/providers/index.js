// Danh sách nhà cung cấp AI mà người dùng chọn được trong Cài đặt.
const gemini = require('./gemini');
const openai = require('./openai');
const claude = require('./claude');
const { AIError } = require('./schema');

const PROVIDERS = [
  {
    id: 'gemini-free',
    name: 'Google Gemini',
    tag: 'Miễn phí',
    note: 'Gói miễn phí, giới hạn số lượt mỗi phút và mỗi ngày.',
    keyUrl: 'https://aistudio.google.com/apikey',
    keyHint: 'Dán API key từ Google AI Studio',
    defaultModel: 'gemini-flash-latest',
    impl: gemini,
  },
  {
    id: 'gemini-paid',
    name: 'Google Gemini',
    tag: 'Trả phí',
    note: 'Dùng key của dự án Google Cloud đã bật thanh toán: không bị giới hạn như gói miễn phí và Google không dùng dữ liệu để huấn luyện.',
    keyUrl: 'https://aistudio.google.com/apikey',
    keyHint: 'Dán API key từ Google AI Studio',
    defaultModel: 'gemini-flash-latest',
    impl: gemini,
  },
  {
    id: 'openai',
    name: 'OpenAI',
    tag: 'Trả phí',
    note: 'ChatGPT API. Tính phí theo lượng dùng, cần nạp tiền trước.',
    keyUrl: 'https://platform.openai.com/api-keys',
    keyHint: 'sk-…',
    defaultModel: 'gpt-4o-mini',
    impl: openai,
    extra: { strictSchema: true },
  },
  {
    id: 'claude',
    name: 'Anthropic Claude',
    tag: 'Trả phí',
    note: 'Claude API. Tính phí theo lượng dùng, cần nạp credit trước.',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    keyHint: 'sk-ant-…',
    defaultModel: 'claude-opus-5-5',
    impl: claude,
  },
  {
    id: 'compatible',
    name: 'Dịch vụ tương thích OpenAI',
    tag: 'Tuỳ chọn',
    note: 'DeepSeek, Groq, OpenRouter, xAI… Nhập địa chỉ API (Base URL) và key của dịch vụ đó.',
    keyUrl: '',
    keyHint: 'API key của dịch vụ',
    defaultModel: '',
    needsBaseUrl: true,
    baseUrlPresets: [
      { name: 'DeepSeek', url: 'https://api.deepseek.com/v1' },
      { name: 'Groq', url: 'https://api.groq.com/openai/v1' },
      { name: 'OpenRouter', url: 'https://openrouter.ai/api/v1' },
      { name: 'xAI (Grok)', url: 'https://api.x.ai/v1' },
    ],
    impl: openai,
    extra: { strictSchema: false },
  },
];

const byId = (id) => PROVIDERS.find((p) => p.id === id) || PROVIDERS[0];

/** Thông tin hiển thị (không gồm hàm). */
function catalog() {
  return PROVIDERS.map(({ impl, extra, ...meta }) => meta);
}

/**
 * @param {string} providerId
 * @param {{apiKey:string, model:string, baseUrl?:string}} conf
 * @param {{system:string, messages:Array<{role:'user'|'assistant', text:string}>, temperature:number}} req
 */
async function generateReply(providerId, conf, req) {
  const p = byId(providerId);
  if (!conf.apiKey) throw new AIError(`Chưa nhập API key cho ${p.name}.`);
  if (!conf.model) throw new AIError(`Chưa chọn model cho ${p.name}.`);
  if (p.needsBaseUrl && !conf.baseUrl) throw new AIError('Chưa nhập địa chỉ API (Base URL).');
  return p.impl.generate({ ...req, ...p.extra, apiKey: conf.apiKey, model: conf.model, baseUrl: conf.baseUrl });
}

async function listModels(providerId, conf) {
  const p = byId(providerId);
  if (!conf.apiKey) throw new AIError(`Chưa nhập API key cho ${p.name}.`);
  return p.impl.listModels({ apiKey: conf.apiKey, baseUrl: conf.baseUrl });
}

/** Gọi thử một câu ngắn để chắc chắn key + model dùng được. */
async function testConnection(providerId, conf) {
  const r = await generateReply(providerId, conf, {
    system: 'Bạn là trợ lý kiểm tra kết nối. Trả lời đúng JSON được yêu cầu, reply là "OK".',
    messages: [{ role: 'user', text: 'Kiểm tra kết nối' }],
    temperature: 0,
  });
  return { ok: true, usedModel: r.usedModel || conf.model, persistModel: !!r.persistModel };
}

module.exports = { PROVIDERS, byId, catalog, generateReply, listModels, testConnection, AIError };
