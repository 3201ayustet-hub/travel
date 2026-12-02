# ムラノ旅行記 — 更新ファイル

このZIPには、既存アプリで上書き・追加が必要なファイルだけを収録しています。すべてZIP直下にあります。

## 配置するファイル
- `app.js` — 世界地図、国情報、国検索、表示内容の改善
- `styles.css` — 世界地図・国一覧・スマートフォン表示の改善
- `index.html` — キャッシュ更新用バージョン
- `sw.js` — 新しい国データのキャッシュ対応
- `world-countries.json` — 日本を除く世界194か国の日本語名、地域、ISOコード、首都、通貨、言語
- `supabase-migration.sql` — 専用テーブルの作成・6人対応
- `README.md` — 更新手順

## 上書き・追加方法
1. GitHubリポジトリの既存 `app.js`、`styles.css`、`index.html`、`sw.js` を上書きします。
2. `world-countries.json` を同じ階層に新規追加します。
3. `supabase-migration.sql` はSupabase SQL Editorで実行します。
4. `config.js`、アイコン、マニフェストなどは今回変更不要です。

## データベースについて
このSQLは `murano_travel_*` 専用テーブルだけを対象にします。既存の `travel_games` など別用途のテーブルは変更・削除しません。すでに `murano_travel_*` テーブルがある場合は、既存記録を保持しながら不足列・制約を整えます。

アプリは日本版と世界版の記録を `map_type` と `territory_code` で区別します。世界版は国連加盟国193か国とオブザーバー国家2か国の合計195か国から日本を除いた194か国です。小さな国・島国も国一覧から検索して選べます。

## 地図データ
国境形状はNatural Earth 10m Admin-0 Countriesを元にしたGeoJSONを利用します。国境データは初回の世界地図表示時に配信元から取得します。国名・地域・首都・通貨・言語は同梱の `world-countries.json` を参照します。
