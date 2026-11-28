# ひとこと面接

声で答える、AI面接官との対話型の面接練習アプリです。
「結論を一言で止める」「大きな話をまとめたときだけ相手へ返す」「抽象的な質問だけ意図を確認する」の3つを判定し、面接が終わってから1問ずつ振り返れます。

- スマホ前提の Zoom 風画面(面接官タイルが話すと光る、自分の小窓、下に操作バー)
- 職種17種類 × 役職5段階 × 面接官4タイプ(人事・現場・部長・役員)で質問が変わる
- 自己紹介から始まり、深掘り(どうやった → 他の方法 → 立て直し → 予防)を経て、逆質問で締める
- 話が長すぎると面接官が途中で遮る
- 終了後に「変えなくていい強み」と「変えたほうがいいテクニック」に分けて解説
- 面接のコツ(7分野)、手元の面接メモ

## ファイル

| ファイル | 中身 |
|---|---|
| `index.html` | アプリ本体。HTML・CSS・JS がこの1ファイルに入っています(フォントは端末のもの) |
| `shared.js` | 画面とサーバーの両方で使う定義: 職種・役職・面接官、プロンプト、入力の整え方(`normalize`)、返答の検証、構造化出力のスキーマ |
| `server/api.mjs` | サーバー側の本体。Origin の確認・回数制限・上限のチェックをして Claude API を呼ぶ |
| `functions/api/*.js` | Cloudflare Pages Functions の入口(`/api/health` `/api/turn` `/api/review`)。中身は `server/api.mjs` |
| `_headers` | 公開時のセキュリティヘッダー(CSP など) |
| `icon.svg` `apple-touch-icon.png` `og.png` | ファビコン・ホーム画面アイコン・共有用の画像 |
| `robots.txt` `sitemap.xml` | 検索エンジン向け(`/api/` は対象外) |
| `wrangler.toml` | Cloudflare Pages の設定。公開するのは `dist/` |
| `scripts/build.mjs` | 公開するファイル(`FILES`)を `dist/` にまとめる。`dist/_headers` の script-src は `index.html` のインラインスクリプトのハッシュに置き換える |

## 動き方

AI面接官は、開いた場所によって自動で切り替わります。どの場合も最後まで練習できます。

| 開いた場所 | AI面接官・AIの振り返り |
|---|---|
| 公開サイト(Cloudflare Pages) | 同じサイトの `/api` → サーバーから Claude API(`claude-sonnet-5-5`) |
| Claude の Artifact | `window.claude` の `sample`(閲覧者の Claude) |
| `index.html` を直接開く / `/api` が無い / キー未登録 / 失敗したとき | 用意した質問で進む「練習モード」。振り返りはルールベース |

音声入力は Artifact では `dictation`、ほかではブラウザの音声認識(`webkitSpeechRecognition`。Chrome では音声が Google に送られて文字になる)で、どちらも無ければ文字入力です。読み上げは Artifact では `tts`、ほかではブラウザの `speechSynthesis` です(Android などは開始ボタンの操作の中で一度鳴らしておく)。設定・メモ・履歴は端末の localStorage にだけ保存します。

### サーバーに送るもの・送らないもの

- 送る: 職種・役職・面接官・テーマのキー、目安秒数、職種の詳細(60字まで)、経歴(6000字まで)、会話(直近40発言、1回1500字まで)
- 送らない: 面接メモ、プロンプト。プロンプトはサーバーが `shared.js` で組み立てます。知らないキーは捨てます
- サーバーは受け取った内容を保存せず、ログにも出しません(失敗時に状態コードだけ出します)

### サーバーの守り

- Origin が同じサイト(と `ALLOWED_ORIGINS`)でなければ 403
- 本文 256KB まで、入力は上の上限で切る
- IP ごとに1分20回まで(Workers のインスタンスごとの目安)
- 1問ごとは `max_tokens` 1024・effort low、振り返りは 8000・effort medium。どちらも構造化出力(JSON スキーマ)で返させる
- 振り返りは server-side fallback(`fallbacks: "default"`)を付けて、混雑時は別のモデルで返す

## 動かし方

```sh
npm install
open index.html          # 練習モードで動く
npx serve .              # マイクを使うなら localhost か HTTPS
npm run dev              # /api も含めて手元で動かす(キーは --binding ANTHROPIC_API_KEY=... を付ける)
```

## 公開(Cloudflare Pages)

1. 初回だけプロジェクトを作る: `npx wrangler pages project create hitokoto-mensetsu --production-branch main`
2. API キーを登録する(キーは聞かれたら貼る。リポジトリには書かない): `npx wrangler pages secret put ANTHROPIC_API_KEY --project-name hitokoto-mensetsu`
3. 公開する: `npm run deploy`
4. 独自ドメインは Cloudflare のダッシュボードの Pages → Custom domains で足す

公開後にやっておくこと:

- **Anthropic Console で月の利用上限(Spend limit)を決める。** 回数制限は目安なので、ここが最後の歯止めです
- Cloudflare の WAF → Rate limiting rules で `/api/*` に IP ごとの上限を付ける(例: 1分20回)
- 動作確認: `/api/health` が `{"ok":true}` を返すこと。キー未登録なら `{"ok":false}` で、画面は練習モードになります

## テスト

```sh
npm install
npx playwright install chromium      # 初回だけ。入っている Chrome を使うなら不要で、PW_CHANNEL=chrome を付ける
npm test                              # 全部(画面: Playwright、サーバー: node --test)
npx playwright test tests/ai.spec.js  # ファイルを指定
npx playwright test -g "意図確認"      # 名前で絞る
node --test tests/api.test.mjs        # サーバーだけ
```

| ファイル | 中身 |
|---|---|
| `tests/offline.spec.js` | 練習モードの判定(長さ・返し・意図確認)、振り返り、履歴、音声入力と遮り |
| `tests/ai.spec.js` | Artifact 上の AI面接官(`window.claude` のモック): プロンプト、HTML を文字で出すこと、失敗時の切り替え |
| `tests/server.spec.js` | 公開サイトの画面(`/api` のモック): 送る中身、練習モードへの切り替え。`shared.js` の整え方と検証 |
| `tests/api.test.mjs` | `server/api.mjs`: Claude API への送り方、Origin・上限・回数制限、失敗時の返し方(Claude への通信はモック) |
| `tests/flows.spec.js` | 全部の職種・役職・面接官とテーマで最後まで通す、読み上げと本番モード、二重送信、途中で AI が落ちたとき、タッチ操作 |
| `tests/app.spec.js` | 設定の保存、全部消す、スマホ幅のはみ出し、ライト・ダークのコントラスト |
| `tests/helpers.js` | 共通の準備。外部への通信と画面のエラーがあれば、どのテストでも失敗にする |

## Claude の Artifact として出すとき

`index.html` と `shared.js` の2ファイルで出します(`shared.js` を `<script src>` で読むため)。Artifact では `/api` を使わず、閲覧者の Claude で動きます。

## コードの地図(`index.html` の `<script>`)

| 区切り | 主な関数・定数 | 役割 |
|---|---|---|
| capabilities | `use()` `sampleAI` `serverAI` `aiP` | Claude ランタイムか `/api` かを決める。どちらも無ければ `ai` は `null` |
| profiles | `HK.JOBS` `HK.LEVELS` `HK.STAGES`(`shared.js`) `prof()` | 職種・役職・面接官ごとの観点、質問、コツ |
| local metrics | `metrics()` `HANDBACK` `CLARIFY` | 長さ・返し・意図確認の判定(ルールベース) |
| voice | `speak()` `sayNow()` `browserSpeak()` `setSpeaking()` | 読み上げと、面接官タイルの光り方 |
| AI interviewer | `aiData()` `aiTurn()` | 送るデータを作り、`HK.normalize` → 呼び出し → `HK.checkTurn` |
| offline interviewer | `BANK` `AMBIG` `offlinePlan()` `offlineTurn()` | AIが無いときの質問の流れ |
| flow | `begin()` `nextInterviewer()` `sendAnswer()` | 開始・言い直し、1往復の進行、遮り |
| dictation | `browserDictation()`・`wireDictation()` | 音声入力(無ければブラウザの音声認識)、秒数計測、長すぎたら遮る |
| summary | `localReview()` `aiReview()` `showSummary()` | 振り返り(強み/テクニック)。面接中は隠していた1問ごとの判定もここで出す |

プロンプト本体は `shared.js` の `turnPrompt()` と `reviewPrompt()` です。
