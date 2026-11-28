// 公開するファイルだけを dist/ にまとめる(node_modules などを上げないため)。
// サーバー関数は functions/ から wrangler がまとめる。
import { cpSync, mkdirSync, rmSync } from "node:fs";

const FILES = ["index.html", "shared.js", "_headers", "icon.svg", "apple-touch-icon.png", "og.png", "robots.txt", "sitemap.xml"];
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist");
for (const f of FILES) cpSync(f, `dist/${f}`);
console.log("dist:", FILES.join(", "));
