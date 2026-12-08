# ふたりの宮古島

[旅のしおりを開く](https://katatanao.github.io/miyakojima/)

## 構成

- `index.html` — 各画面・フォーム・一覧行のテンプレート
- `css/journal.css` — レイアウト・配色・レスポンシブ表示
- `js/trip-data.js` — 旅程・施設・予算の初期値
- `js/store.js` — 保存・読込・同期と競合検出
- `js/firebase-journal.mjs` — FirebaseのGoogleログインとリアルタイム同期
- `js/app.js` — テンプレートへの値の反映、操作・計算
- `assets/` — 海とウミガメの写真

旧版の編集内容を移す場合は、旧版の右上メニューで「データの控えを保存」、新版で「控えから復元」を選択してください。同一配信元の共有版では既存のjournal.sqliteを引き続き利用できます。

## 端末版

公開ページをブラウザで開きます。手元のファイルで使う場合は、プロジェクト一式をダウンロードして `index.html` をブラウザで開きます。ファイルプレビューでは操作できない場合があります。
ZIPをすべて展開し、HTMLとcss・js・assetsの相対位置を維持してください。端末版は日程・予算・準備の閲覧編集が可能です。外部リンクには通信が必要です。
保存先はブラウザごとに異なります。メニューの「データの控えを保存」でJSONを保管できます。控えには旅程と登録した写真が含まれます。
画像はデザイン案の生成画像を使用しています。営業時間・料金は旅行日の確定情報ではありません。

## Firebase共有版の接続準備（GitHub Pages）

Sparkの `miyakojima-journal` にウェブアプリとRealtime Databaseを作成し、`katatanao.github.io` を承認済みドメインに追加しています。公開ページは、合言葉でのアクセス設定が済むまで端末版として使います。

- `js/firebase-config.js` の `journalFirebaseConfig` に、ウェブアプリの設定とRealtime DatabaseのURLを入れています。
- `database.rules.json` を反映しています。データを読み書きできるのは、Firebase Authenticationで認証され、Realtime Databaseで `/members/<ユーザーID>` が真偽値の `true` に設定された利用者です。Firebase CLIでルールを更新する場合は `firebase deploy --only database --project miyakojima-journal` を実行します。
- 合言葉で認証できるようにしたら、許可された利用者で読み書きできることを確かめてから `js/firebase-config.js` の `journalFirebaseEnabled` を `true` にし、GitHub Pagesに反映します。

共有版への切り替え後、引き継ぐデータがこのブラウザにある場合は、初回に「この端末のデータを取り込む」を選びます。別の端末のJSONを使う場合は「控えから復元」を選びます。「この端末の控えを保存」から以前の端末版のデータも書き出せます。事前にふたりで引き継ぐ控えを決めてください。

保存するのは予定、予約状況、予算、チェックリスト、メモです。端末版で登録した写真は、共有版への取り込み時に省かれます。公開ページの初期データと画像は、GitHubリポジトリから参照できます。

## Python共有版（ローカル稼働確認用・Python 3.9以上）

展開したプロジェクト一式を同一の非公開フォルダに置きます。
環境変数 MIYAKO_USER1、MIYAKO_PASS1、MIYAKO_USER2、MIYAKO_PASS2 に二人それぞれのユーザー名と12文字以上の別々のパスワードを設定します。
python3 shared.py を起動して http://127.0.0.1:8788/ を開きます。PORTで変更可能。
SQLiteファイルは同じフォルダに自動生成されます。共有サーバーの読み書きはログインした二人に限定されます。
別々のスマートフォンから利用するには、常時起動するホストとHTTPSリバースプロキシが必要です。ループバックのHTTPを直接インターネットに露出させないでください。
Python共有版は15秒ごとに更新し、同時保存の競合があれば通知します。端末版との間はJSONの控えで移行できます。復元操作は全項目を置き換えます。
