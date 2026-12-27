# 開発と公開

## 確認と配信

- Node.js 22 で `npm ci`、`npm test`、`npm run build` を実行する。[CI](../.github/workflows/check.yml) も同じ検証だけを行う。
- PCとタッチ端末で右上のメニューの開閉、発進、操縦、着水、再挑戦を確認する。竜海・QX-25・自作機の切替、リプレイ、組立場での設計と結果からの再設計も確認する。自作機の記録は端末内だけに保存し、公開ランキングには送らない。
- [Cloudflare Pages](https://birdman-simulator.pages.dev/) が公開先。リポジトリ直下でビルド後に `npx wrangler@4.177.0 pages deploy dist --project-name birdman-simulator --branch main` を実行する。設定は [wrangler.jsonc](../wrangler.jsonc)。既存のD1を引き継ぐ。
- 公開後はゲーム、[離台比較](https://birdman-simulator.pages.dev/opening) を確認する。[上位記録の取得](https://birdman-simulator.pages.dev/api/ranking?aircraft=ryukai&weather=day-easy) は読み取りだけで確認できる。

スマホは縦持ちでスワイプとボタン操作を試す。横向きでの起動と飛行中の回転で縦向き固定または回転案内を確認する。縦に戻したときに飛行時間が進まず、設定画面での一時停止も維持されることを確認する。
描画は WebGL の最大テクスチャ寸法・サンプル数、取得できる場合は論理コア数と端末メモリを使って初期設定を決める。3D の上限は低負荷構成で115万画素、スマホで190万画素、PCで230万または460万画素。影・反射の解像度と湖岸の小物の密度も切り替える。

飛行中はフレーム間隔と、対応端末で8フレームごとに非同期計測する GPU 時間を使う。負荷が続いたら反射の更新頻度と遠景の細かさを先に落とし、次に3Dの解像度を下げる。150フレーム安定するごとに1段階戻す。入力と飛行計算は独立。URL に `?perf=1` を付けると開発者コンソールに場面別の FPS・フレーム時間の95パーセンタイル・描画倍率が出る。

## コードの構成

本番に含める3Dモデルは [vite.config.js](../vite.config.js) の `models`、音源は [sound-assets.js](../src/presentation/sound-assets.js) で管理する。音源の一覧はゲームの読み込みとビルドで共有する。[場面ごとのBGM](../src/presentation/scene-music.js) は曲を切り替える際に前の取得を中断する。検証用の素材は `assets/` に置くだけでは本番に含まれない。地形データは `assets/terrain/` からまとめて配信する。

| 場所 | 担当 |
| --- | --- |
| `src/domain/` | 3機の諸元、発進条件、風、飛行力学、最初の接水による計測 |
| `src/application/` | 同じ風・発進方向での試技、基準飛行、条件別の記録、発進コールとリプレイ用データ |
| `models/` | 機体、人物、追走車、ボート、発進台、会場のBlender原本。[アセットの再利用と書き出し](technology.md#blender-の原本と再利用) |
| `src/rendering/` | Blenderモデルの読み込みと制御、接触判定用の機体外形、水面・空・軌跡の描画 |
| `src/presentation/` | 画面の進行、タッチ・キーボード入力、字幕、風向計、記録掲示板 |
| `src/main.js` | ブラウザの起動と各モジュールの接続 |
| `analysis/` | 飛行ログや映像の解析、地形の再生成に使うスクリプト |
| `docs/` | 検証結果・比較図・出典 |
| `assets/` | ブラウザに配信する地形・航空写真などのデータ |
| `functions/api/`・`migrations/` | ランキングAPIとD1のスキーマ |

試技の時計は「GO」を起点とし、飛行ログの時計は離台時にゼロになる。ゲームでは陸地上空を飛行禁止区域とし、機体が岸線を越えると失格になる。湖上で最初に接水した時点で飛距離と滞空時間が確定する。水上滑走と着水後のカメラ移動は結果発表の演出として扱う。

飛行計算と試技管理は、時刻と操縦入力を引数で受け取る。Node.jsのテストはブラウザを起動せずに両者を検証する。`npm test` はモジュールの依存方向も確認する。[技術選定と見直し条件](technology.md)

## 公開版とランキング

[Cloudflare Pages 版](https://birdman-simulator.pages.dev/) で結果の「ランキング」を開き、公開ボタンを押した試技だけを送信する。竜海とQX-25を合わせ、距離飛行は難易度別、輪くぐりは日付と難易度別でブラウザ別ベスト上位5件を表示し、通信に失敗した場合だけ端末内の記録に切り替える。初回は公開ニックネームを1〜12文字で指定する。識別にはランダムなCookieを使い、D1に識別子、ニックネーム、公開した種目、記録と更新時刻を保存する。別のブラウザやCookie削除後は別人として扱われ、元の名前を引き継げない。投稿値は範囲を確認する。飛行の再計算や本人確認は行わない。

[コース定義](../src/domain/courses.js)の配置が変わったら `courseVersion` を更新する。競技ルールや計時方法が変わった場合も同様。変更前のタイムと進捗は新コースに混ぜない。新しいテーブルを使う場合、Pages 配信より先に `npx wrangler d1 migrations apply birdman-flight-records --remote` で適用する。

機体・飛行条件別の前回と自己ベストは、このブラウザに距離と離台後の時刻・高度・対気速度（毎秒4点と着水点）を保存する。飛行中に過去の機体を表示するための位置・姿勢は読み書きしない。飛行スタンプも端末内に保存する。交代対戦の名前や得点はその場限りで、ランキングAPIには送信しない。詳細な操縦履歴はセッション内のみ。設計図の共有リンクは `#glider=` 以下に寸法・搭乗条件・設計速度と配色を含み、保存名や記録は含まない。ランキングAPIに設計図や高度の履歴は送信しない。

輪くぐりは `glide-v2` で機体・難易度・日本時間の日付別に集計する。APIは日付と風番号の組を検証し、前日の投稿は午前0時10分まで受け付ける。旧コースのデータは残し、現行の順位には混ぜない。

人力プロペラ機と `cruise.html` は `npm start` でのみ試せる。公開ビルドは機体選択、機体データ、巡航試験、関連する説明を除外する。ランキングAPIも既定では聯の取得・投稿に404を返し、保存済みの記録を保持する。開発用の Functions でのみ `POWERED_PREVIEW=1` を指定すると既存のコースをテストできる。

Vite などの静的配信では端末内のランキングを使える。Cloudflare Pages は `dist` を配信し、`assets/_routes.json` により `/api/ranking` だけを Functions へ送る。Pages プロジェクトと D1 のバインドは [wrangler.jsonc](../wrangler.jsonc) を参照。ローカルでは `npm run build`、`npx wrangler d1 migrations apply birdman-flight-records --local`、`npx wrangler pages dev dist` の順で確認できる。
