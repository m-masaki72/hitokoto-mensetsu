// 保存・消去・画面まわり。
const { test, expect, openApp, openDetails, start, answer } = require("./helpers");

test.beforeEach(async ({ page }) => { await openApp(page); });

const settings = page => page.evaluate(() => JSON.parse(localStorage.getItem("hk-settings")));

test("設定は開始時に保存され、開き直すと戻る", async ({ page }) => {
  await page.selectOption("#job", "eng");
  await page.selectOption("#level", "lead");
  await page.selectOption("#stage", "exec");
  await openDetails(page);
  await page.fill("#resume", "経歴メモ");
  await page.selectOption("#goal", "20");
  await page.uncheck("#autoSend");
  await start(page);
  expect(await settings(page)).toMatchObject({ job: "eng", level: "lead", stage: "exec", resume: "経歴メモ", goal: "20", autoSend: false });
  await page.reload();
  await expect(page.locator("#job")).toHaveValue("eng");
  await expect(page.locator("#stage")).toHaveValue("exec");
  await expect(page.locator("#resume")).toHaveValue("経歴メモ");
  await expect(page.locator("#autoSend")).not.toBeChecked();
});

test("面接官の選択が画面に反映される", async ({ page }) => {
  await page.selectOption("#stage", "hr");
  await start(page);
  await expect(page.locator("#ivName")).toHaveText("面接官(人事)");
});

test("壊れた設定でも開ける", async ({ page }) => {
  await page.evaluate(() => {
    localStorage.setItem("hk-settings", JSON.stringify({ job: "<x>", level: "nope", stage: "???", ttsOn: false }));
    localStorage.setItem("hk-history", "{not json");
  });
  await page.reload();
  await start(page);
  await expect(page.locator("#lastRun")).toBeHidden();
});

test("面接メモは準備画面と面接中で同じものを編集できる", async ({ page }) => {
  await openDetails(page);
  await page.fill("#memoSetup", "強み: 数字");
  await start(page);
  await expect(page.locator("#memoPanel")).toBeVisible();
  await expect(page.locator("#memo")).toHaveValue("強み: 数字");
  await page.fill("#memo", "強み: 数字\n逆質問: 役割");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("hk-memo")))).toBe("強み: 数字\n逆質問: 役割");
  await page.click("#memoClose");
  await expect(page.locator("#memoPanel")).toBeHidden();
});

test("「経歴・メモ・履歴を消す」で全部消える", async ({ page }) => {
  await page.evaluate(() => {
    localStorage.setItem("hk-memo", JSON.stringify("メモ"));
    localStorage.setItem("hk-history", JSON.stringify([{ avg: 10, hb: 50, turns: 3 }]));
    localStorage.setItem("hk-settings", JSON.stringify({ resume: "経歴", role: "職種詳細", job: "eng", ttsOn: false }));
  });
  await page.reload();
  await expect(page.locator("#lastRun")).toBeVisible();
  await openDetails(page);
  await page.click("#clearAll");
  await expect(page.locator("#clearAll")).toHaveText("消しました");
  await expect(page.locator("#lastRun")).toBeHidden();
  await expect(page.locator("#resume")).toHaveValue("");
  await expect(page.locator("#memoSetup")).toHaveValue("");
  const ls = await page.evaluate(() => ({ memo: localStorage.getItem("hk-memo"), hist: localStorage.getItem("hk-history"), s: JSON.parse(localStorage.getItem("hk-settings")) }));
  expect(ls.memo).toBe('""');
  expect(ls.hist).toBeNull();
  expect(ls.s).toMatchObject({ resume: "", role: "", job: "eng" }); // 職種などの選択は残す
  await page.reload();
  await expect(page.locator("#resume")).toHaveValue("");
  await expect(page.locator("#lastRun")).toBeHidden();
});

test("面接のコツを開いて閉じられる", async ({ page }) => {
  await page.click("#guideBtn");
  await expect(page.locator("#guide")).toBeVisible();
  await expect(page.locator("#profileList li").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#guide")).toBeHidden();
});

test("title と meta が head の中にある", async ({ page }) => {
  expect(await page.evaluate(() => ({
    title: document.head.querySelector("title")?.textContent,
    csp: document.head.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content,
    bodyHasHeadTags: !!document.body.querySelector("title, meta, link[rel=stylesheet]"),
  }))).toEqual({ title: "ひとこと面接 | 一言で止めて相手に返す、AI面接官との面接練習", csp: "object-src 'none'; base-uri 'none'; form-action 'none'", bodyHasHeadTags: false });
});

test("検索・共有向けの情報(説明・OGP・JSON-LD)がそろっている", async ({ page }) => {
  const h = await page.evaluate(() => ({
    desc: document.querySelector('meta[name="description"]')?.content,
    canonical: document.querySelector('link[rel="canonical"]')?.href,
    og: document.querySelector('meta[property="og:image"]')?.content,
    ld: JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent),
  }));
  expect(h.desc).toBeTruthy();
  expect(h.canonical).toBe("https://hitokoto.morilab-garage.com/");
  expect(h.og).toBe("https://hitokoto.morilab-garage.com/og.png");
  expect(h.ld).toMatchObject({ "@type": "WebApplication", name: "ひとこと面接", url: h.canonical });
});

// 幅 390px で横にはみ出さないこと
async function noOverflow(page, where) {
  const w = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(w.sw, `${where}で横にはみ出さない`).toBeLessThanOrEqual(w.cw);
}

test("スマホ幅で横にはみ出さない", async ({ page }) => {
  await noOverflow(page, "準備画面");
  await openDetails(page);
  await noOverflow(page, "詳しい設定");
  await page.click("#guideBtn");
  await page.evaluate(() => document.querySelectorAll("#guide details").forEach(d => (d.open = true)));
  await noOverflow(page, "面接のコツ");
  await page.click("#guideClose");
  await start(page);
  await answer(page, "とても長い説明をずっと続けてしまいます。".repeat(20));
  await noOverflow(page, "面接中");
  await page.click("#endBtn");
  await expect(page.locator(".summary")).toBeVisible();
  await noOverflow(page, "振り返り");
});

// 背景と文字のコントラスト比(WCAG)。ライト・ダークとも 4.5 以上
function contrastScript() {
  const rgb = c => c.match(/[\d.]+/g).slice(0, 3).map(Number);
  const lum = c => { const [r, g, b] = rgb(c).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const cs = getComputedStyle(document.body);
  const v = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const probe = c => { const d = document.createElement("div"); d.style.color = c; document.body.append(d); const r = getComputedStyle(d).color; d.remove(); return r; };
  return { bg: cs.backgroundColor, ink: ratio(cs.color, cs.backgroundColor), muted: ratio(probe(v("--muted")), cs.backgroundColor), lumBg: lum(cs.backgroundColor) };
}

for (const scheme of ["light", "dark"]) {
  test(`${scheme} で読める`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await page.evaluate(contrastScript);
    expect(r.ink).toBeGreaterThanOrEqual(4.5);
    expect(r.muted).toBeGreaterThanOrEqual(4.5);
    if (scheme === "dark") expect(r.lumBg).toBeLessThan(0.1);
    else expect(r.lumBg).toBeGreaterThan(0.5);
  });
}

// iPhone は 16px 未満の入力欄を触ると画面が拡大される
test("入力欄の文字は 16px 以上", async ({ page }) => {
  const sizes = await page.evaluate(() => [...document.querySelectorAll("textarea, input[type=text], select")].map(e => [e.id, parseFloat(getComputedStyle(e).fontSize)]));
  expect(sizes.filter(([, s]) => s < 16)).toEqual([]);
});
