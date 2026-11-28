const path = require("path");
const { pathToFileURL } = require("url");
const { test: base, expect } = require("@playwright/test");

const APP_URL = pathToFileURL(path.resolve(__dirname, "..", "index.html")).href;

// すべてのテストで、file:// 以外への通信を記録して止める(外部通信が無いことの確認を兼ねる)。
// 画面のエラーも集め、テストの最後に空であることを確かめる。
const test = base.extend({
  external: async ({ context }, use) => {
    const hits = [];
    await context.route("**/*", route => {
      const url = route.request().url();
      if (url.startsWith("file:") || url.startsWith("data:") || url.startsWith("blob:")) return route.continue();
      hits.push(url);
      return route.abort();
    });
    await use(hits);
    expect(hits, "外部への通信が無いこと").toEqual([]);
  },
  // 読み上げは無効にしておく(ヘッドレスで音声待ちにならないように)。
  page: async ({ page, external }, use) => {
    const errs = [];
    page.on("pageerror", e => errs.push(e.message));
    await page.addInitScript(() => {
      try {
        const s = JSON.parse(localStorage.getItem("hk-settings") || "null");
        if (!s) localStorage.setItem("hk-settings", JSON.stringify({ ttsOn: false }));
      } catch {}
      // ブラウザの音声認識は既定で無し(使うテストは mockRecognition で入れる)
      delete window.SpeechRecognition; delete window.webkitSpeechRecognition;
    });
    await use(page);
    expect(errs, "画面でエラーが出ていないこと").toEqual([]);
  },
});

// window.claude の代わり。sample は渡した返答を順に返し、受け取ったプロンプトを window.__prompts に貯める。
// dictation は start/stop と、テストから話した文字を入れる window.__say(text) を持つ。
async function mockClaude(page, { replies = null, failSample = null, dictation = false } = {}) {
  await page.addInitScript(({ replies, failSample, dictation }) => {
    window.__prompts = [];
    const queue = replies ? [...replies] : null;
    const sample = queue || failSample ? {
      json: async (prompt, opts) => {
        window.__prompts.push({ prompt, opts });
        if (failSample) throw { code: failSample };
        if (!queue.length) throw { code: "invalid_json" };
        const r = queue.shift();
        if (r && r.__throw) throw { code: r.__throw };
        return r;
      },
    } : null;
    let dict = null;
    if (dictation) {
      const h = {};
      dict = {
        onPartial: f => (h.partial = f),
        onFinal: f => (h.final = f),
        onState: f => (h.state = f),
        start: async () => { h.state({ state: "listening" }); },
        stop: async () => { h.state({ state: "idle" }); },
      };
      window.__say = text => h.final({ text });
    }
    const caps = { sample, dictation: dict, tts: null };
    window.claude = { use: n => Promise.resolve(caps[n] || null) };
  }, { replies, failSample, dictation });
}

// ブラウザの音声認識(webkitSpeechRecognition)とマイクの許可(getUserMedia)の代わり。
// window.__hear(...texts) で聞き取った文字(区切りごと)を入れる。
// perm: マイクの許可の状態 / deny: 許可を求められて断る / error: 聞き始めずにそのエラーで終わる / hang: 聞き始めずに何も起きない
async function mockRecognition(page, { deny = false, perm = deny ? "prompt" : "granted", error = null, hang = false } = {}) {
  await page.addInitScript(({ deny, perm, error, hang }) => {
    navigator.permissions.query = async () => ({ state: perm, onchange: null });
    navigator.mediaDevices.getUserMedia = async () => {
      if (deny) throw Object.assign(new Error("denied"), { name: "NotAllowedError" });
      return { getTracks: () => [{ stop() {} }] };
    };
    window.webkitSpeechRecognition = class {
      start() {
        window.__rec = this;
        if (hang) return;
        queueMicrotask(() => {
          if (error) { this.onerror({ error }); this.onend(); }
          else this.onstart();
        });
      }
      stop() { queueMicrotask(() => this.onend()); }
      abort() {}
    };
    window.__hear = (...texts) => window.__rec.onresult({ results: texts.map(t => [{ transcript: t }]) });
  }, { deny, perm, error, hang });
}

async function openApp(page) {
  await page.goto(APP_URL);
}

async function openDetails(page) {
  await page.evaluate(() => document.querySelectorAll("#setup details").forEach(d => (d.open = true)));
}

async function start(page) {
  await page.click("#startBtn");
  await expect(page.locator("#dock")).toBeVisible();
  await expect(page.locator(".msg.iv").first()).toBeVisible();
}

async function answer(page, text) {
  const before = await page.locator(".msg.iv").count();
  if (await page.locator("#typebox").isHidden()) await page.click("#kbBtn");
  await page.fill("#answer", text);
  await page.click("#sendBtn");
  await expect(page.locator(".msg.iv")).toHaveCount(before + 1);
}

// 最後の自分の回答に付いた判定(チップと一言)を取る。
async function lastVerdict(page) {
  const me = page.locator(".msg.me").last();
  return {
    chips: await me.locator(".chip").allTextContents(),
    note: (await me.locator(".note").textContent().catch(() => "")) || "",
  };
}

module.exports = { test, expect, APP_URL, mockClaude, mockRecognition, openApp, openDetails, start, answer, lastVerdict };
