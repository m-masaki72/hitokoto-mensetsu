// 通しの流れ・読み上げ・操作まわり。練習モードは単体で開いたとき、AI は mockClaude か下の holdClaude で差し替える。
const { test, expect, openApp, openDetails, start, answer, mockClaude } = require("./helpers");
const HK = require("../shared.js");

const GREET = { reply: "本日はよろしくお願いします。まず自己紹介をお願いします。", ambiguous: false, reverse: false, closing: false, eval: null };
const turn = (reply, ev = {}) => ({ reply, ambiguous: false, reverse: false, closing: false, eval: { long: false, handback: "na", clarify: "na", note: "短くまとまっています", ...ev } });
const ACKS = ["はい、その方向で大丈夫です。", "ありがとうございます。", "なるほど。", "承知しました。"];
const stripAck = s => { for (const a of ACKS) if (s.startsWith(a) && s.length > a.length) return s.slice(a.length); return s; };

// 練習モードで最後まで答え、面接官の質問(あいづちを除く)を返す
async function runToEnd(page) {
  for (let i = 0; i < 40; i++) {
    await answer(page, "はい、そうです。");
    if ((await page.locator(".msg.iv").last().textContent()).includes("本日の面接は以上です")) break;
  }
  await expect(page.locator(".summary")).toBeVisible();
  return (await page.locator(".msg.iv").allTextContents()).map(stripAck);
}

// ブラウザの読み上げ(speechSynthesis)の代わり。読んだ文を window.__spoken に貯める。fail なら話し始めずに失敗する
async function mockSpeech(page, { fail = false, settings = {} } = {}) {
  await page.addInitScript(({ fail, settings }) => {
    localStorage.setItem("hk-settings", JSON.stringify({ ttsOn: true, ...settings }));
    window.__spoken = [];
    const synth = {
      getVoices: () => [],
      cancel() {},
      speak(u) {
        if (u.text.trim()) window.__spoken.push(u.text);
        setTimeout(() => {
          if (fail) return u.onerror && u.onerror({});
          u.onstart && u.onstart();
          setTimeout(() => u.onend && u.onend(), 10);
        }, 0);
      },
    };
    Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
  }, { fail, settings });
}

// 2回目の返答だけ window.__release() まで待たせる window.claude
async function holdClaude(page, replies) {
  await page.addInitScript(replies => {
    window.__prompts = [];
    let n = 0, release = null;
    window.__release = () => release && release();
    const sample = { json: async prompt => {
      window.__prompts.push(prompt);
      if (++n === 2) await new Promise(r => (release = r));
      if (!replies.length) throw { code: "invalid_json" };
      return replies.shift();
    } };
    window.claude = { use: name => Promise.resolve(name === "sample" ? sample : null) };
  }, replies);
}

test.describe("全部の選び方で最後まで練習できる(練習モード)", () => {
  const levels = Object.keys(HK.LEVELS), stages = Object.keys(HK.STAGES);
  Object.keys(HK.JOBS).forEach((job, i) => {
    const level = levels[i % levels.length], stage = stages[i % stages.length];
    test(`${HK.JOBS[job].label}・${HK.LEVELS[level].label}・${HK.STAGES[stage].label}`, async ({ page }) => {
      await openApp(page);
      await page.selectOption("#job", job);
      await page.selectOption("#level", level);
      await page.selectOption("#stage", stage);
      await start(page);
      await expect(page.locator("#ivName")).toHaveText(`面接官(${HK.STAGES[stage].label})`);
      const qs = await runToEnd(page);
      expect(qs[0]).toContain("自己紹介");
      expect(qs.at(-2)).toBe("最後に、何かご質問はありますか？");
      expect(qs.length).toBeGreaterThan(8);
      expect(qs.filter((q, k) => qs.indexOf(q) !== k), "同じ質問を2回しない").toEqual([]);
    });
  });

  for (const theme of ["job", "level", "exp", "why", "motive"]) {
    test(`質問のテーマ: ${theme}`, async ({ page }) => {
      await openApp(page);
      await openDetails(page);
      await page.selectOption("#theme", theme);
      await start(page);
      const qs = await runToEnd(page);
      expect(qs.filter((q, k) => qs.indexOf(q) !== k)).toEqual([]);
    });
  }
});

test.describe("読み上げ", () => {
  test("質問を読み上げ、本番モードでは答えるまで質問の文字を隠す", async ({ page }) => {
    await mockSpeech(page);
    await openApp(page);
    await start(page);
    const first = page.locator(".msg.iv .bubble").first();
    await expect(first).toContainText("(質問は音声で流れています)");
    await expect.poll(() => page.evaluate(() => window.__spoken)).toEqual(["本日はよろしくお願いします。まず、簡単に自己紹介をお願いします。"]);
    await answer(page, "営業を5年しています。");
    await expect(first).toHaveText("本日はよろしくお願いします。まず、簡単に自己紹介をお願いします。");
    await expect.poll(() => page.evaluate(() => window.__spoken.length)).toBe(2);
  });

  test("「もう一度聞く」で同じ質問をもう一度読む", async ({ page }) => {
    await mockSpeech(page);
    await openApp(page);
    await start(page);
    await expect.poll(() => page.evaluate(() => window.__spoken.length)).toBe(1);
    await page.getByRole("button", { name: "もう一度聞く" }).click();
    await expect.poll(() => page.evaluate(() => window.__spoken)).toEqual(Array(2).fill("本日はよろしくお願いします。まず、簡単に自己紹介をお願いします。"));
  });

  test("本番モードをオフにすると、読み上げながら文字も出す", async ({ page }) => {
    await mockSpeech(page, { settings: { realMode: false } });
    await openApp(page);
    await start(page);
    await expect(page.locator(".msg.iv").first()).toHaveText("本日はよろしくお願いします。まず、簡単に自己紹介をお願いします。");
    await expect.poll(() => page.evaluate(() => window.__spoken.length)).toBe(1);
  });

  test("読み上げをオフにすると読まず、質問は文字で出す", async ({ page }) => {
    await mockSpeech(page, { settings: { ttsOn: false } });
    await openApp(page);
    await start(page);
    await expect(page.locator(".msg.iv").first()).toHaveText("本日はよろしくお願いします。まず、簡単に自己紹介をお願いします。");
    await answer(page, "営業を5年しています。");
    expect(await page.evaluate(() => window.__spoken)).toEqual([]);
  });

  test("読み上げが始まらない端末では、隠した質問を文字で出して知らせる", async ({ page }) => {
    await mockSpeech(page, { fail: true });
    await openApp(page);
    await start(page);
    await expect(page.locator(".msg.iv").first()).toHaveText("本日はよろしくお願いします。まず、簡単に自己紹介をお願いします。");
    await expect(page.locator("#hint")).toHaveText("この画面では読み上げが使えないため、質問を文字で表示します。");
    await answer(page, "営業を5年しています。");
    await expect(page.locator(".msg.iv .qhidden")).toHaveCount(0);
  });
});

test.describe("操作", () => {
  test("Ctrl+Enter で送れる", async ({ page }) => {
    await openApp(page);
    await start(page);
    await page.fill("#answer", "営業を5年しています。");
    await page.press("#answer", "Control+Enter");
    await expect(page.locator(".msg.me .bubble")).toHaveText(["営業を5年しています。"]);
    await expect(page.locator(".msg.iv")).toHaveCount(2);
    await expect(page.locator("#answer")).toHaveValue("");
  });

  test("空の回答は送らない", async ({ page }) => {
    await openApp(page);
    await start(page);
    await page.fill("#answer", "   ");
    await page.click("#sendBtn");
    await expect(page.locator(".msg.me")).toHaveCount(0);
  });

  test("AI の返答を待つ間は、二重に送れず終了もしない", async ({ page }) => {
    await holdClaude(page, [GREET, turn("一番の成果は何ですか?")]);
    await openApp(page);
    await start(page);
    await page.fill("#answer", "営業を5年しています。");
    await page.click("#sendBtn");
    await expect(page.locator("#sendBtn")).toBeDisabled();
    await page.fill("#answer", "もう一度");
    await page.press("#answer", "Control+Enter");
    await page.click("#endBtn");
    await expect(page.locator(".summary")).toHaveCount(0);
    expect(await page.evaluate(() => window.__prompts.length)).toBe(2);
    await page.evaluate(() => window.__release());
    await expect(page.locator(".msg.iv").last()).toHaveText("一番の成果は何ですか?");
    await expect(page.locator(".msg.me")).toHaveCount(1);
    await expect(page.locator("#sendBtn")).toBeEnabled();
  });

  test("面接の途中で AI が使えなくなっても、自己紹介からやり直さずに続ける", async ({ page }) => {
    await mockClaude(page, { replies: [GREET, turn("一番の成果は何ですか?")] });
    await openApp(page);
    await start(page);
    await answer(page, "営業を5年しています。");
    await answer(page, "売上を2割伸ばしました。"); // 3回目の返答は無いので壊れた扱い
    await expect(page.locator(".notice")).toContainText("用意した質問で続けます");
    await expect(page.locator(".msg.iv").last()).not.toContainText("自己紹介");
    const qs = await runToEnd(page);
    expect(qs.filter(q => q.includes("自己紹介"))).toHaveLength(1);
  });

  test("自己紹介を言い直すと、目安は60秒のまま", async ({ page }) => {
    await openApp(page);
    await start(page);
    await answer(page, "営業を5年しています。");
    await page.click("#endBtn");
    await page.locator(".msg.me").first().getByRole("button", { name: "この質問で言い直す" }).click();
    await expect(page.locator(".msg.iv")).toHaveText(["本日はよろしくお願いします。まず、簡単に自己紹介をお願いします。"]);
    await expect(page.locator("#secs")).toHaveText("0秒 / 60秒");
    await answer(page, "営業を5年しています。");
    await expect(page.locator(".msg.iv").last()).not.toContainText("自己紹介");
  });

  test("面接のコツは Esc で閉じる", async ({ page }) => {
    await openApp(page);
    await page.click("#guideBtn");
    await expect(page.locator("#guide")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#guide")).toBeHidden();
  });
});

test.describe("スマホ(タッチ)", () => {
  test.use({ hasTouch: true, isMobile: true, userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36" });

  test("タップだけで始めて答え、振り返りまで進める", async ({ page }) => {
    await openApp(page);
    await page.tap("#startBtn");
    await expect(page.locator(".msg.iv").first()).toBeVisible();
    for (const text of ["営業を5年しています。", "売上を2割伸ばしました。詳しくお話ししましょうか。"]) {
      await page.fill("#answer", text);
      await page.tap("#sendBtn");
    }
    await expect(page.locator(".msg.me")).toHaveCount(2);
    await page.tap("#endBtn");
    await expect(page.locator(".summary")).toBeVisible();
    await expect(page.locator(".msg.me .verdict").first()).toBeVisible();
  });
});
