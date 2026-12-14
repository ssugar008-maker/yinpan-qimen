import { timingSafeEqual } from 'node:crypto';

export const ASTRA = 'gpt-6.3-astra';
const digits = /^[0-9]{4,12}$/;
// Per-instance limit; use Vercel Firewall for a shared limit.
const failures = new Map();
export function authorizeAstra(req, res) {
  const pin = process.env.DEEPCLUB_PIN?.trim();
  if (!process.env.DEEPCLUB_API_KEY?.trim() || !pin || !digits.test(pin)) {
    res.status(503).json({ error: '最強推理尚未設定，請管理員設定 DeepClub 金鑰及數字密碼。' });
    return false;
  }
  const ip = req.headers?.['x-vercel-forwarded-for'] || req.socket?.remoteAddress || 'local';
  const now = Date.now();
  const last = failures.get(ip);
  const entry = last && last.until > now ? last : { count: 0, until: now + 60000 };
  if (entry.count >= 5) {
    res.status(429).json({ error: '嘗試次數過多，請一分鐘後再試。' });
    return false;
  }
  const value = req.headers?.['x-astra-pin'];
  if (typeof value !== 'string' || !digits.test(value) || value.length !== pin.length ||
      !timingSafeEqual(Buffer.from(value), Buffer.from(pin))) {
    if (failures.size >= 5000) failures.delete(failures.keys().next().value);
    entry.count++;
    failures.set(ip, entry);
    res.status(403).json({ error: '最強推理密碼錯誤，請重新輸入。' });
    return false;
  }
  failures.delete(ip);
  return true;
}

export async function askAstra([system, ...input], quick) {
  const r = await fetch('https://deepclub.net/v1/responses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.DEEPCLUB_API_KEY.trim()}` },
    body: JSON.stringify({ model: ASTRA, instructions: system.content, input,
      reasoning: { effort: quick ? 'low' : 'max' }, store: false, stream: true }),
  });
  if (!r.ok) throw new Error(`DeepClub ${r.status}`);
  // The app consumes one answer; only return final text, never reasoning events.
  const raw = await r.text();
  let result, deltas = '';
  if (raw.trimStart().startsWith('{')) result = JSON.parse(raw);
  else for (const line of raw.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') continue;
    const event = JSON.parse(data);
    if (event.type === 'response.output_text.delta') deltas += event.delta;
    if (event.type === 'response.completed') result = event.response;
  }
  if (!result || (result.status && result.status !== 'completed')) throw new Error('Incomplete response');
  const text = (result.output?.flatMap(item => item.content || [])
    .filter(part => part.type === 'output_text').map(part => part.text).join('\n') || result.output_text || deltas).trim();
  if (!text) throw new Error('Empty response');
  const u = result.usage;
  return { text, usage: u ? { pt: u.input_tokens || 0, ct: u.output_tokens || 0 } : null };
}
