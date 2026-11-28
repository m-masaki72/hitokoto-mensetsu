// 公開するファイルだけを dist/ にまとめる(node_modules などを上げないため)。
// サーバー関数は functions/ から wrangler がまとめる。
import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

const FILES = ["index.html", "shared.js", "_headers", "icon.svg", "apple-touch-icon.png", "og.png", "robots.txt", "sitemap.xml"];
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist");
for (const f of FILES) cpSync(f, `dist/${f}`);

// 公開版の CSP は 'unsafe-inline' をやめ、index.html の中のスクリプトだけをハッシュで許す
const html = readFileSync("index.html", "utf8");
const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${createHash("sha256").update(m[1], "utf8").digest("base64")}'`);
if (!hashes.length) throw new Error("index.html にインラインのスクリプトが見つかりません");
const headers = readFileSync("_headers", "utf8");
const csp = headers.replace("script-src 'self' 'unsafe-inline'", `script-src 'self' ${hashes.join(" ")}`);
if (csp === headers) throw new Error("_headers の script-src を書き換えられませんでした");
writeFileSync("dist/_headers", csp);
console.log("dist:", FILES.join(", "), "/ script hashes:", hashes.length);
