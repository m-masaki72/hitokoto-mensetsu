# ひとこと面接

声で答える、AI面接官との対話型の面接練習アプリです。
「結論を一言で止める」「最後に相手へ返す」「抽象的な質問だけ意図を確認する」の3つを、1問ごとに判定します。

- スマホ前提の Zoom 風画面(面接官タイルが話すと光る、自分の小窓、下に操作バー)
- 職種16種類 × 役職5段階 × 面接官4タイプ(人事・現場・部長・役員)で質問が変わる
- 自己紹介から始まり、深掘り(どうやった → 他の方法 → 立て直し → 予防)を経て、逆質問で締める
- 話が長すぎると面接官が途中で遮る
- 終了後に「変えなくていい強み」と「変えたほうがいいテクニック」に分けて解説
- 面接のコツ(7分野)、手元の面接メモ

## ファイル

| ファイル | 中身 |
|---|---|
| `index.html` | アプリ本体。HTML・CSS・JS がこの1ファイルに入っています。外部依存なし(フォントは端末のもの) |
| `_headers` | 公開時のセキュリティヘッダー(CSP など)。Cloudflare Pages / Netlify はそのまま効く。Vercel は `vercel.json` の `headers` に同じ内容を書く |
| `README.md` | このファイル |
| `CLAUDE.md` | Claude Code で作業するときの前提とルール |

## 動かし方

```sh
# どちらか
open index.html
npx serve .        # マイクを使うなら http://localhost か HTTPS で開く
```

## テスト

Playwright で `index.html` を直接開いて確かめます。AI・音声入力は `window.claude` のモックで動かします。

```sh
npm install
npx playwright install chromium      # 初回だけ。入っている Chrome を使うなら不要で、PW_CHANNEL=chrome を付ける
npm test                              # 全部
npx playwright test tests/ai.spec.js  # ファイルを指定
npx playwright test -g "意図確認"      # 名前で絞る
```

| ファイル | 中身 |
|---|---|
| `tests/offline.spec.js` | 練習モードの判定(長さ・返し・意図確認)、振り返り、履歴、音声入力と遮り |
| `tests/ai.spec.js` | AI面接官に送るプロンプト(経歴は囲う・メモは送らない)、HTML を文字で出すこと、失敗時の切り替え |
| `tests/app.spec.js` | 設定の保存、全部消す、スマホ幅のはみ出し、ライト・ダークのコントラスト |
| `tests/helpers.js` | 共通の準備。外部への通信と画面のエラーがあれば、どのテストでも失敗にする |

## いまの動作(Claude の Artifact から持ち出した状態)

このアプリは Claude の Artifact として作ったため、AI・音声入力・読み上げは Claude のランタイム(`window.claude.use(...)`)を使っています。
`index.html` を単体で開くと `window.claude` が無いので、自動で次のように切り替わります。そのままでも最後まで練習できます。

| 機能 | Claude 上 | 単体で開いたとき |
|---|---|---|
| AI面接官・AIの振り返り | `sample`(閲覧者の Claude) | 用意した質問で進む「練習モード」、振り返りはルールベース |
| 音声入力 | `dictation` | 文字入力(スマホはキーボードのマイクで話せる) |
| 質問の読み上げ | `tts`(面接官ごとに声が違う) | ブラウザの `speechSynthesis`(日本語の声がある場合) |
| 設定・メモ・履歴の保存 | `localStorage` | 同じ |

## 一般公開するアプリにするための作業

Claude Code でこの順に進めるのがおすすめです。

1. **AI面接官をサーバー経由にする**
   - `sample.json(prompt, opts)` を呼んでいる箇所は2つです: `aiTurn()`(1問ごと、速さ重視)と `aiReview()`(終了後の解説)。
   - 小さなサーバー関数(Cloudflare Workers / Vercel Functions など)を作り、そこから Claude API を呼ぶ。API キーは必ずサーバー側に置く。
   - **フロントで組み立てたプロンプトをそのまま受け取るサーバーにしない。** 誰でも自分の API キーで Claude を自由に使えてしまう。サーバーは職種・役職・面接官・テーマ・経歴・会話履歴だけを受け取り、プロンプトはサーバー側で組み立てる。
   - サーバーで必ず入れるもの: 入力の文字数上限(経歴6000字・会話の往復数)、IP などでの回数制限、`max_tokens` の上限、呼び出し元を自分のサイトに限る(Origin の確認)。
   - プロンプトは `buildPrompt()` と `aiReview()` の中にそのまま使えます。返り値は JSON(形はプロンプト末尾に記載)。
   - 1問ごとは速いモデル、振り返りは標準モデルが目安。
2. **音声入力をブラウザ標準にする**
   - `wireDictation(d)` は `onPartial` / `onFinal` / `onState` を受け取る作りです。Web Speech API(`SpeechRecognition`、`lang = "ja-JP"`)で同じ形の小さなラッパーを作れば、そのまま差し替えられます。
   - マイクは HTTPS 必須。iOS Safari は対応状況に差があるので、文字入力の逃げ道は残す。
3. **読み上げ**
   - `browserSpeak()` がすでにブラウザ音声の実装です。より自然な声にするならクラウドTTSをサーバー経由で。
4. **公開前のチェック**
   - API の利用料: 1人あたりの回数制限、連打対策
   - 経歴やメモを送る範囲の説明(現状、メモはAIに送らない。経歴と回答は送る)とプライバシーポリシー。画面の「あなたのClaudeアカウント経由で送られます」もサーバー経由の説明に書き換える
   - 経歴・メモ・履歴は端末の localStorage に暗号化せず保存している。設定画面の「経歴・メモ・履歴を消す」で消せることもポリシーに書く
   - `_headers` の CSP はサーバー関数が同じドメインにある前提(`connect-src 'self'`)。別ドメインに置くならそのドメインを足す
   - ホスティング: 静的サイト(GitHub Pages / Cloudflare Pages / Vercel)+ 上のサーバー関数

## コードの地図(`index.html` の `<script>`)

| 区切り | 主な関数・定数 | 役割 |
|---|---|---|
| capabilities | `use()` | Claude ランタイムの取得。無ければ `null` |
| profiles | `JOBS` `LEVELS` `STAGES` | 職種・役職・面接官ごとの観点、質問、コツ |
| local metrics | `metrics()` `HANDBACK` `CLARIFY` | 長さ・返し・意図確認の判定(ルールベース) |
| voice | `speak()` `sayNow()` `browserSpeak()` `setSpeaking()` | 読み上げと、面接官タイルの光り方 |
| AI interviewer | `buildPrompt()` `aiTurn()` | AI面接官のプロンプトと呼び出し |
| offline interviewer | `BANK` `AMBIG` `offlinePlan()` `offlineTurn()` | AIが無いときの質問の流れ |
| flow | `nextInterviewer()` `sendAnswer()` | 1往復の進行、遮り |
| dictation | `wireDictation()` | 音声入力、秒数計測、長すぎたら遮る |
| summary | `localReview()` `aiReview()` `showSummary()` | 振り返り(強み/テクニック) |
