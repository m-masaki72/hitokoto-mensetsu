// AI面接官のサーバー側。Cloudflare Pages Functions(functions/api/*.js)から呼ぶ。
// フロントからは設定のキーと会話だけを受け取り、プロンプトはここ(shared.js)で組み立てる。
// 受け取った経歴・回答は Claude API に渡すだけで、保存もログ出力もしない。
import Anthropic from "@anthropic-ai/sdk";
import HK from "../shared.js";

export const MODEL = "claude-sonnet-5-5";
// 本文の上限(バイト)。normalize() の LIMITS いっぱい(日本語で約200KB)が入る大きさにする
const MAX_BODY = 256 * 1024;
// 回数制限: IP ごとに1分あたり。Workers のインスタンスごとの目安なので、本命は Cloudflare の Rate limiting rule。
const RATE = { windowMs: 60_000, max: 20, keep: 5000 };
const hits = new Map(); // ip → { start, n }(固定窓)

// 呼び方の違いはこの表だけ。1問ごとは速さ優先、振り返りは質を優先して混雑時は別モデルへ(server-side fallback)。
const KINDS = {
  turn: {
    timeout: 25_000, prompt: HK.turnPrompt, check: HK.checkTurn,
    body: { max_tokens: 1024, thinking: { type: "between_tools" }, output_config: { effort: "low", format: { type: "json_schema", schema: HK.TURN_SCHEMA } } },
  },
  review: {
    timeout: 60_000, prompt: HK.reviewPrompt, check: HK.checkReview, beta: true,
    body: {
      max_tokens: 16000, thinking: { type: "adaptive" },
      output_config: { effort: "medium", format: { type: "json_schema", schema: HK.REVIEW_SCHEMA } },
      fallbacks: "default", betas: ["server-side-fallback-2026-07-01"],
    },
  },
};

const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
});
const rateLimited = () => json({ error: "rate_limited" }, 429, { "retry-after": "30" });

export function originOk(request, env){
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const allowed = [new URL(request.url).origin, ...String(env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean)];
  return allowed.includes(origin);
}

export function limited(ip, now = Date.now()){
  if (hits.size >= RATE.keep) for (const [k, h] of hits) if (now - h.start >= RATE.windowMs) hits.delete(k);
  let h = hits.get(ip);
  if (!h || now - h.start >= RATE.windowMs) hits.set(ip, h = { start: now, n: 0 });
  return ++h.n > RATE.max;
}

// キーが同じあいだはクライアントを使い回す
let client, clientKey;
function claude(apiKey){
  if (clientKey !== apiKey) { client = new Anthropic({ apiKey, maxRetries: 1 }); clientKey = apiKey; }
  return client;
}

// 本文を読みながらバイト数を数え、上限を超えたらそこで止める(content-length 無しの送り方でも全部は読まない)
async function readBody(request){
  if (!request.body) return "";
  const reader = request.body.getReader(), chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY) { reader.cancel().catch(() => {}); return null; }
    chunks.push(value);
  }
  const buf = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { buf.set(c, at); at += c.byteLength; }
  return new TextDecoder().decode(buf);
}

function parse(msg){
  if (msg.stop_reason === "refusal") throw { code: "refusal" };
  if (msg.stop_reason === "max_tokens") throw { code: "invalid_json" };
  const text = msg.content.filter(b => b.type === "text").map(b => b.text).join("");
  try { return JSON.parse(text); } catch { throw { code: "invalid_json" }; }
}

export async function handle({ request, env }, kind){
  if (kind === "health") return json({ ok: !!env.ANTHROPIC_API_KEY });
  const k = KINDS[kind];
  if (request.method !== "POST") return json({ error: "method" }, 405, { allow: "POST" });
  if (!originOk(request, env)) return json({ error: "forbidden" }, 403);
  if (!(request.headers.get("content-type") || "").startsWith("application/json")) return json({ error: "bad_request" }, 415);
  if (!env.ANTHROPIC_API_KEY) return json({ error: "unavailable" }, 503);
  if (limited(request.headers.get("cf-connecting-ip") || "-")) return rateLimited();

  if (Number(request.headers.get("content-length") || 0) > MAX_BODY) return json({ error: "too_large" }, 413);
  const raw = await readBody(request);
  if (raw === null) return json({ error: "too_large" }, 413);
  let data;
  try { data = HK.normalize(JSON.parse(raw)); } catch { return json({ error: "bad_request" }, 400); }
  if (kind === "review" && !data.turns.some(t => t.role === "me")) return json({ error: "bad_request" }, 400);

  const c = claude(env.ANTHROPIC_API_KEY);
  try {
    const params = { model: MODEL, ...k.body, messages: [{ role: "user", content: k.prompt(data) }] };
    const msg = await (k.beta ? c.beta.messages : c.messages).create(params, { timeout: k.timeout });
    return json(k.check(parse(msg)));
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return rateLimited();
    if (e && (e.code === "invalid_json" || e.code === "refusal")) return json({ error: e.code }, 502);
    // 中身(経歴・回答)はログに出さない。状態コードと種類だけ。
    console.error("claude api error", e instanceof Anthropic.APIError ? e.status : (e && e.name));
    return json({ error: "upstream" }, 502);
  }
}
