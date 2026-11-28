// window.claude が無い(単体で開いた)ときの練習モード。判定はルールベース。
const { test, expect, openApp, openDetails, start, answer, lastVerdict, mockClaude, mockRecognition } = require("./helpers");

const AMBIG_QS = ["チームでの役割について教えてください。", "大変だったことはありますか？", "強みを教えてください。", "最近気になっていることはありますか？"];
const LONG = "とても長い説明をずっと続けてしまいます。".repeat(9); // 約36秒(5字/秒)

test.beforeEach(async ({ page }) => { await openApp(page); });

test("練習モードで始まり、最初は自己紹介を求める", async ({ page }) => {
  await start(page);
  await expect(page.locator(".notice")).toContainText("用意した質問で練習します");
  await expect(page.locator(".msg.iv").first()).toContainText("自己紹介をお願いします");
  // 音声入力が無いので文字欄が開いている
  await expect(page.locator("#typebox")).toBeVisible();
});

test("自己紹介は60秒が目安", async ({ page }) => {
  await start(page);
  await answer(page, "あ".repeat(100)); // 約20秒: 15秒は超えるが60秒以内
  const v = await lastVerdict(page);
  expect(v.chips[0]).toBe("約20秒");
  expect(v.note).toBe("自己紹介は良い長さです。");
});

test("短く言って返すと「返し ✓」になり、面接官が返しに答える", async ({ page }) => {
  await start(page);
  await answer(page, "営業を5年しています。");
  await answer(page, "売上を2割伸ばしました。もう少し詳しく話しましょうか。");
  const v = await lastVerdict(page);
  expect(v.chips).toEqual(["約5秒", "返し ✓"]);
  expect(v.note).toBe("一言で止めて返せています。");
  await expect(page.locator(".msg.iv").last()).toContainText("はい、その方向で大丈夫です。");
});

test("返さずに止めても責めない(返しは場面しだい)", async ({ page }) => {
  await start(page);
  await answer(page, "営業を5年しています。");
  await answer(page, "売上を2割伸ばしました。");
  const v = await lastVerdict(page);
  expect(v.chips).toEqual(["約2秒"]);
  expect(v.note).toBe("一言で止められています。");
});

test("長さの判定: 目安以内・長め・長すぎ", async ({ page }) => {
  await start(page);
  await answer(page, "営業を5年しています。");
  await answer(page, "あ".repeat(100)); // 20秒: 15〜30秒は長め
  expect((await lastVerdict(page)).chips[0]).toBe("約20秒・長め");
  expect((await lastVerdict(page)).note).toBe("少し長めです。結論の一文で切ってみましょう。");
  await answer(page, LONG);
  expect((await lastVerdict(page)).chips[0]).toBe("約36秒・長すぎ");
  expect((await lastVerdict(page)).note).toBe("最初の一文で止めて、続きは聞かれてからで十分です。");
});

test("目安秒数の設定が判定に効く", async ({ page }) => {
  await openDetails(page);
  await page.selectOption("#goal", "30");
  await start(page);
  await expect(page.locator("#secs")).toHaveText("0秒 / 60秒"); // 自己紹介中は60秒
  await answer(page, "営業を5年しています。");
  await expect(page.locator("#secs")).toHaveText("0秒 / 30秒");
  await answer(page, "あ".repeat(100));
  expect((await lastVerdict(page)).chips[0]).toBe("約20秒");
});

// 意図確認: 抽象的な質問は5問目(自己紹介 → 深掘り3問 → 抽象的な質問)
async function toAmbiguous(page) {
  await start(page);
  for (let i = 0; i < 4; i++) await answer(page, "はい、そうです。");
  const q = await page.locator(".msg.iv").last().textContent();
  expect(AMBIG_QS.some(a => q.includes(a)), `抽象的な質問が出ること: ${q}`).toBe(true);
}

test("抽象的な質問で確認すると「意図確認 ✓」、面接官は意味だけ答える", async ({ page }) => {
  await toAmbiguous(page);
  await answer(page, "今の職場でのこと、という意味でよろしいでしょうか。");
  expect((await lastVerdict(page)).chips).toContain("意図確認 ✓");
  await expect(page.locator(".msg.iv").last()).toContainText("でお願いします。");
});

test("抽象的な質問に確認せず答えると「意図確認なし」", async ({ page }) => {
  await toAmbiguous(page);
  await answer(page, "リーダーをしています。");
  const v = await lastVerdict(page);
  expect(v.chips).toContain("意図確認なし");
  expect(v.note).toBe("抽象的な質問でした。「〜の話でしょうか」と確認を。");
});

test("抽象的な質問をオフにすると出ない", async ({ page }) => {
  await openDetails(page);
  await page.uncheck("#ambig");
  await start(page);
  for (let i = 0; i < 6; i++) await answer(page, "はい、そうです。");
  for (const q of await page.locator(".msg.iv").allTextContents())
    expect(AMBIG_QS.some(a => q.includes(a))).toBe(false);
});

test("フィードバックで付け足しを求めない", async ({ page }) => {
  await start(page);
  await answer(page, "営業を5年しています。");
  for (const t of ["はい。", "あ".repeat(100), LONG, "売上を2割伸ばしました。もう少し詳しく話しましょうか。"]) await answer(page, t);
  await page.click("#endBtn");
  await expect(page.locator(".review.change")).toBeVisible();
  const all = (await page.locator(".note, .review").allTextContents()).join("\n");
  for (const ng of ["もっと詳しく", "結果も", "言い切って", "結論まで"]) expect(all).not.toContain(ng);
});

test("終了すると振り返りが出て、履歴が次の画面に出る", async ({ page }) => {
  await start(page);
  await answer(page, "営業を5年しています。");
  await answer(page, LONG);
  await answer(page, "売上を2割伸ばしました。もう少し詳しく話しましょうか。");
  await page.click("#endBtn");
  const s = page.locator(".summary");
  await expect(s.locator("h2")).toHaveText("振り返り");
  await expect(s.locator(".stat")).toHaveCount(4);
  await expect(s.locator(".stat").first()).toContainText("平均の長さ(自己紹介除く)");
  // 一番長かった回答の最初の一文を引用する
  await expect(s.locator(".review.change")).toContainText("「とても長い説明をずっと続けてしまいます。」で止めれば十分でした");
  await expect(s.locator(".review.keep")).toContainText("伝えたい中身が多い");
  await expect(page.locator("#dock")).toBeHidden();

  const hist = await page.evaluate(() => JSON.parse(localStorage.getItem("hk-history")));
  expect(hist).toHaveLength(1);
  expect(hist[0]).toMatchObject({ turns: 3, hb: 100 }); // 返さなくてよい場面で返さないのも「合っていた」に入る

  await s.getByRole("button", { name: "もう一度練習する" }).click();
  await expect(page.locator("#lastRun")).toBeVisible();
  await expect(page.locator("#lastRun")).toContainText("前回: 平均");
});

test("判定は面接中は隠れていて、振り返りでまとめて出る", async ({ page }) => {
  await start(page);
  await answer(page, "営業を5年しています。");
  await answer(page, LONG);
  await expect(page.locator(".msg.me .chip")).toHaveCount(2);
  await expect(page.locator(".msg.me .verdict").first()).toBeHidden();
  await page.click("#endBtn");
  await expect(page.locator(".msg.me .verdict").last()).toBeVisible();
  await expect(page.locator(".msg.me").last().locator(".chip").first()).toHaveText("約36秒・長すぎ");
});

test("振り返りから同じ質問で言い直せて、その続きから進む", async ({ page }) => {
  await start(page);
  await answer(page, "営業を5年しています。");
  const q = (await page.locator(".msg.iv").last().textContent()).replace(/^(ありがとうございます。|なるほど。|承知しました。)/, "");
  await answer(page, LONG);
  const next = await page.locator(".msg.iv").last().textContent();
  await page.click("#endBtn");
  await page.locator(".msg.me").last().getByRole("button", { name: "この質問で言い直す" }).click();
  await expect(page.locator(".summary")).toHaveCount(0);
  await expect(page.locator(".msg")).toHaveCount(1);
  await expect(page.locator(".msg.iv")).toHaveText(q);
  await expect(page.locator("#dock")).toBeVisible();
  await answer(page, "売上を2割伸ばしました。");
  expect(next.endsWith(await page.locator(".msg.iv").last().textContent().then(t => t.replace(/^(ありがとうございます。|なるほど。|承知しました。)/, "")))).toBe(true);
  await page.click("#endBtn");
  await expect(page.locator(".msg.me .chip").first()).toHaveText("約2秒");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("hk-history")).length)).toBe(2);
});

test("前回の表示に平均秒数の推移が出る", async ({ page }) => {
  await page.evaluate(() => localStorage.setItem("hk-history", JSON.stringify([30, 22, 15].map(avg => ({ avg, hb: 50, turns: 4 })))));
  await page.reload();
  await expect(page.locator("#lastRun")).toHaveText("前回: 平均15秒(30→22→15)・返し方50%・4往復");
});

test("履歴は直近20回だけ残す", async ({ page }) => {
  await page.evaluate(() => localStorage.setItem("hk-history", JSON.stringify(Array.from({ length: 20 }, (_, i) => ({ avg: i, hb: 0, turns: 1 })))));
  await page.reload();
  await start(page);
  await answer(page, "営業を5年しています。");
  await page.click("#endBtn");
  await expect(page.locator(".summary")).toBeVisible();
  const hist = await page.evaluate(() => JSON.parse(localStorage.getItem("hk-history")));
  expect(hist).toHaveLength(20);
  expect(hist[0].avg).toBe(1);
});

test("回答前に終了すると「まだ回答がありません」、投げ銭は出さない", async ({ page }) => {
  await start(page);
  await page.click("#endBtn");
  await expect(page.locator(".summary")).toContainText("まだ回答がありません。");
  await expect(page.locator(".support")).toHaveCount(0);
});

test("振り返りの下に投げ銭のリンクを出す", async ({ page }) => {
  await start(page);
  await answer(page, "営業を5年しています。");
  await page.click("#endBtn");
  const s = page.locator(".support");
  await expect(s).toContainText("役に立ったら応援");
  const a = s.locator("a");
  await expect(a).toHaveText("https://ofuse.me/801de8c8");
  await expect(a).toHaveAttribute("href", "https://ofuse.me/801de8c8");
  await expect(a).toHaveAttribute("target", "_blank");
  await expect(a).toHaveAttribute("rel", "noopener noreferrer");
  // 振り返りの後、「もう一度練習する」の前
  const order = await page.evaluate(() => [...document.querySelector(".summary").children].map(e => e.className || e.tagName));
  expect(order.slice(-3)).toEqual(["review change", "support", "primary"]);
});

test("質問を最後まで進めると逆質問で締めて自動で振り返りになる", async ({ page }) => {
  await openDetails(page);
  await page.uncheck("#ambig");
  await page.selectOption("#theme", "why"); // 5問だけ
  await start(page);
  for (let i = 0; i < 6; i++) await answer(page, "はい、そうです。");
  await expect(page.locator(".msg.iv").last()).toContainText("最後に、何かご質問はありますか");
  await page.fill("#answer", "入社後に期待される役割を伺えますか。");
  await page.click("#sendBtn");
  await expect(page.locator(".msg.iv").last()).toContainText("本日の面接は以上です");
  await expect(page.locator(".summary")).toBeVisible();
  // 逆質問は振り返りの集計に入れない
  expect((await page.evaluate(() => JSON.parse(localStorage.getItem("hk-history"))))[0].turns).toBe(6);
});

test.describe("音声入力", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install();
    await mockClaude(page, { dictation: true });
    await openApp(page);
  });

  test("話し終えると話した秒数で判定して自動で送る", async ({ page }) => {
    await start(page);
    await expect(page.locator("#typebox")).toBeHidden();
    await page.click("#micBtn");
    await expect(page.locator("#micBtn")).toHaveClass(/live/);
    await page.evaluate(() => window.__say("営業を5年しています。"));
    await page.clock.runFor(8000);
    await expect(page.locator("#secs")).toHaveText("8秒 / 60秒");
    await page.click("#micBtn");
    await expect(page.locator(".msg.me")).toHaveCount(1);
    expect((await lastVerdict(page)).chips[0]).toBe("約8秒");
  });

  test("長すぎると面接官が遮る(目安の2倍)", async ({ page }) => {
    await start(page);
    await answer(page, "営業を5年しています。");
    await page.click("#micBtn");
    await page.evaluate(() => window.__say("ずっと話し続けています。"));
    await page.clock.runFor(31000);
    await expect(page.locator(".msg.iv").filter({ hasText: "いったん、そこまでで大丈夫です。" })).toHaveCount(1);
    const v = await lastVerdict(page);
    expect(v.chips[0]).toBe("約31秒・長すぎ");
    expect(v.note).toBe("面接官に遮られました。最初の一文で止めて、相手の顔を見ましょう。");
  });

  test("遮りをオフにすると遮らない", async ({ page }) => {
    await openDetails(page);
    await page.uncheck("#cutIn");
    await start(page);
    await answer(page, "営業を5年しています。");
    await page.click("#micBtn");
    await page.evaluate(() => window.__say("ずっと話し続けています。"));
    await page.clock.runFor(40000);
    await expect(page.locator("#micBtn")).toHaveClass(/live/);
    await expect(page.locator(".msg.me")).toHaveCount(1);
  });
});

test.describe("ブラウザの音声認識(公開サイトのスマホなど)", () => {
  test("Claude の音声入力が無くても、ブラウザの音声認識で話して送れる", async ({ page }) => {
    await page.clock.install();
    await mockRecognition(page);
    await openApp(page);
    await start(page);
    await expect(page.locator("#typebox")).toBeHidden();
    await page.click("#micBtn");
    await expect(page.locator("#micBtn")).toHaveClass(/live/);
    await page.evaluate(() => window.__hear("営業を5年しています。"));
    await expect(page.locator("#answer")).toHaveValue("営業を5年しています。");
    await page.clock.runFor(6000);
    await page.click("#micBtn");
    await expect(page.locator(".msg.me")).toHaveCount(1);
    await expect(page.locator(".msg.me").last()).toContainText("営業を5年しています。");
    expect((await lastVerdict(page)).chips[0]).toBe("約6秒");
  });

  test("マイクを許可されなければ文字入力に切り替える", async ({ page }) => {
    await mockRecognition(page, { deny: true });
    await openApp(page);
    await start(page);
    await page.click("#micBtn");
    await expect(page.locator("#hint")).toContainText("マイクが許可されていません");
    await expect(page.locator("#typebox")).toBeVisible();
  });
});

test("前の分を含めて返す音声認識(iPhone・Android)でも文字が二重にならない", async ({ page }) => {
  await mockRecognition(page);
  await openApp(page);
  await start(page);
  await page.click("#micBtn");
  await page.evaluate(() => window.__hear("営業を", "営業を5年しています。", "よろしいですか"));
  await expect(page.locator("#answer")).toHaveValue("営業を5年しています。よろしいですか");
});

test("音声認識が聞き始めずにエラーで終わったら、理由を出して文字欄を開く", async ({ page }) => {
  await mockRecognition(page, { error: "network" });
  await openApp(page);
  await start(page);
  await page.click("#micBtn");
  await expect(page.locator("#hint")).toHaveText("音声入力を始められませんでした(network)。文字欄でも答えられます。");
  await expect(page.locator("#typebox")).toBeVisible();
});

test("音声認識が聞き始めないまま固まっても、8秒で打ち切って文字欄を開く", async ({ page }) => {
  await page.clock.install();
  await mockRecognition(page, { hang: true });
  await openApp(page);
  await start(page);
  await page.click("#micBtn");
  await expect(page.locator("#hint")).toHaveText("マイクを準備しています…");
  await page.clock.runFor(8500);
  await expect(page.locator("#hint")).toHaveText("音声入力を始められませんでした(timeout)。文字欄でも答えられます。");
  await expect(page.locator("#typebox")).toBeVisible();
});

test("マイクがまだ許可されていなければ、1回目で許可を取り、2回目で聞き始める", async ({ page }) => {
  await mockRecognition(page, { perm: "prompt" });
  await openApp(page);
  await start(page);
  await page.click("#micBtn");
  await expect(page.locator("#hint")).toHaveText("マイクを許可しました。もう一度押して話してください。");
  await expect(page.locator("#micBtn")).not.toHaveClass(/live/);
  await page.click("#micBtn");
  await expect(page.locator("#micBtn")).toHaveClass(/live/);
});

test("続けて返すと「返しは不要」になり、振り返りでも毎回返さなくてよいと伝える", async ({ page }) => {
  await start(page);
  await answer(page, "営業を5年しています。");
  await answer(page, "売上を2割伸ばしました。詳しくお話ししましょうか。");
  await answer(page, "顧客の声を聞きました。詳しくお話ししましょうか。");
  const v = await lastVerdict(page);
  expect(v.chips).toEqual(["約5秒", "返しは不要"]);
  expect(v.note).toBe("ここは返さず、答えて止めるだけで十分です。");
  await answer(page, "チームで分担しました。詳しくお話ししましょうか。");
  await page.click("#endBtn");
  await expect(page.locator(".review.change")).toContainText("返しは必要なときだけ");
});

test("意図を確認したあとの回答を言い直すと、元の抽象的な質問から始まる", async ({ page }) => {
  await toAmbiguous(page);
  const asked = (await page.locator(".msg.iv").last().textContent());
  await answer(page, "今の職場でのこと、という意味でよろしいでしょうか。");
  await answer(page, "リーダーをしています。");
  await page.click("#endBtn");
  await page.locator(".msg.me").last().getByRole("button", { name: "この質問で言い直す" }).click();
  const first = await page.locator(".msg.iv").first().textContent();
  expect(AMBIG_QS.includes(first) && asked.endsWith(first), `元の質問: ${first}`).toBe(true);
  await answer(page, "今の職場のことでよろしいですか。");
  await expect(page.locator(".msg.iv").last()).toContainText("でお願いします。");
});
