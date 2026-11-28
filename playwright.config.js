// 画面のテスト。index.html を file:// で直接開く(サーバー経由の画面は架空のオリジンから配る)。ビルドもサーバーも不要。
// PW_CHANNEL=chrome などを付けると、入れてあるブラウザで動かせる(ブラウザのダウンロード不要)。
const { defineConfig } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "tests",
  testMatch: "*.spec.js", // tests/api.test.mjs(サーバー)は node --test で動かす
  timeout: 30000,
  fullyParallel: true,
  reporter: process.env.CI ? "github" : "list",
  use: {
    channel: process.env.PW_CHANNEL || undefined,
    viewport: { width: 390, height: 844 },
    locale: "ja-JP",
  },
});
