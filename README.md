# ムラノ旅行記 世界地図修正版

## 上書きするファイル
- `app.js`
- `index.html`
- `sw.js`

ZIPを展開し、GitHub Pages の公開ルートにある同名ファイルを上書きしてください。
`world-countries.json`、`config.js`、SupabaseのSQLは変更不要です。

## 修正内容
- GeoJSONの実際のISOコード項目 `ISO3166-1-Alpha-3` を正しく参照
- 国カタログとの照合を修正
- 地図投影の表示範囲を修正し、世界全体がSVG内に収まるよう調整
- 地図データの取得・認識に失敗した場合に原因を画面とコンソールに表示
- アプリとService Workerのキャッシュバージョンを更新

地図データは datasets/geo-countries（Natural Earth 10m由来）を利用します。
