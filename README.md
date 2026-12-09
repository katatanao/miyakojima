# ふたりの宮古島

[旅のしおりを開く](https://katatanao.github.io/miyakojima/)

## 構成

- `index.html` — 各画面・フォーム・一覧行のテンプレート
- `css/design-system.css` — 共通の色・文字・余白と、操作ボタンの種類・状態
- `css/journal.css` — しおり各画面のレイアウトとレスポンシブ表示
- `trip-data.json` — 端末版・Python共有版の初期データ。旅程、施設、予算、チェックリストを含む
- `js/journal-data.js` — 保存データの検証と形式の補正
- `js/store.js` — 保存先ごとの読み書き、ログイン状態と競合の管理
- `js/firebase-journal.mjs` — FirebaseのGoogleログインとリアルタイム同期
- `js/journal-view.js` — 画面に表示する値の計算とHTMLテンプレートへの反映
- `js/app.js` — 画面切り替え、入力フォーム、編集・保存の操作
- `assets/` — 海とウミガメの写真

しおりのJSONは、日付や施設などの案内データを `guide` に含みます。控えの保存・復元のコードは、Firebase共有を終了して端末版に移行するときに備え、コメントとして残しています。

## 端末版

端末版を使う場合は、手元の `js/firebase-config.js` で `journalFirebaseEnabled` を `false` にして、プロジェクトのルートで `python -m http.server 8000 --bind 127.0.0.1` を実行し、`http://127.0.0.1:8000/` を開きます。初期データの読み込みにはHTTP経由で開く必要があります。
ZIPをすべて展開し、HTMLとcss・js・assetsの相対位置を維持してください。端末版は日程・予算・準備の閲覧編集が可能です。外部リンクには通信が必要です。
保存先はブラウザごとに異なります。
画像はデザイン案の生成画像を使用しています。営業時間・料金は旅行日の確定情報ではありません。

## Firebase共有版（GitHub Pages）

Sparkの `miyakojima-journal` にウェブアプリとRealtime Databaseを作成し、`katatanao.github.io` を承認済みドメインに追加しています。共有版では、許可されたGoogleアカウントでログインします。ログイン状態はブラウザに保存されます。

- `js/firebase-config.js` の `journalFirebaseConfig` に、ウェブアプリの設定とRealtime DatabaseのURLを入れています。
- `database.rules.json` に、許可されたGoogleアカウントの読み書き権限と更新番号の検証を定義しています。Firebase CLIでルールを更新する場合は `firebase deploy --only database --project miyakojima-journal` を実行します。
- Realtime Databaseの `/allowedAccounts` に、許可するメールアドレスをキー、真偽値の `true` を値として登録します。キーは小文字にし、`%` を `%25`、`.` を `%2E` に置き換えます。ほかにキーとして使えない `#`、`$`、`[`、`]`、`/` も、ルールに合わせてパーセント表記にします。管理画面から設定し、メールアドレスを公開リポジトリに登録しません。
- Googleログインと許可リストを設定したら、`js/firebase-config.js` の `journalFirebaseEnabled` を `true` にしてGitHub Pagesに反映します。

共有版は Realtime Database の `/journal` を読み込みます。`/journal` の `state` に `trip-data.json` と同じ構造をJSONオブジェクトとして保存します。`rev` は数値で、初回は `1`、既存データを置き換えるときは現在の値に `1` を足します。

保存データには予定、予約状況、予算、チェックリスト、メモと、`guide` の日付・施設案内などが含まれます。旅の記録はテキストで保存します。端末版の初期データと同梱の画像は、GitHubリポジトリから参照できます。

## Python共有版（ローカル稼働確認用・Python 3.9以上）

展開したプロジェクト一式を同一の非公開フォルダに置きます。
環境変数 MIYAKO_USER1、MIYAKO_PASS1、MIYAKO_USER2、MIYAKO_PASS2 に二人それぞれのユーザー名と12文字以上の別々のパスワードを設定します。
python3 shared.py を起動して http://127.0.0.1:8788/ を開きます。PORTで変更可能。
SQLiteファイルは同じフォルダに自動生成されます。共有サーバーの読み書きはログインした二人に限定されます。
別々のスマートフォンから利用するには、常時起動するホストとHTTPSリバースプロキシが必要です。ループバックのHTTPを直接インターネットに露出させないでください。
Python共有版は15秒ごとに更新し、同時保存の競合があれば通知します。
