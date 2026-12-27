# 機能と資料の一覧

[ゲームを開く](https://birdman-simulator.pages.dev/) · [操作方法](play.md) · [開発と公開](operations.md)

## 公開機能

| 種目 | 目標 | 風 | 記録・振り返り |
| --- | --- | --- | --- |
| 滑空機（竜海・QX-25） | 着水までの飛距離 | 条件ごとに固定 | 前回比、自己ベスト、ランキング、比較リプレイ |
| 自作滑空機 | 設計を変えて飛距離を伸ばす | 条件ごとに固定 | 設計図の保存・比較・共有、設計別ベスト、再設計 |

- 会場は琵琶湖の松原湖岸。昼夜と難易度は「飛行条件」で指定する。
- 右上のメニューでカメラを切り替えたり拡大・縮小したりできる。速度と高度は操縦席の計器で読む。メニューの「設定」に音、方向ボタン、操作説明、出典をまとめている。
- 竜海・QX-25の成績は端末内に保存する。公開ランキングへの投稿は結果画面で選べる。初回の公開時にニックネームを決める。
- [離台比較](https://birdman-simulator.pages.dev/opening) は独立した検証ページ。人力プロペラ機と巡航試験は開発環境のみ。富士川は開発資料と解析用データのみ。

- [スマホとPCの画面回帰テスト・描画負荷の確認](visual-qa.md)

## 更新するとき

操作は [遊び方](play.md)、コースは [聯の練習](ren-practice.md)、配信と保存先は [運用手順](operations.md) にまとめる。過去の実測、推定、比較試験は当時の条件を残す。資料を追加したら以下にリンクし、`npm test` で相対リンクと一覧の漏れを確認する。

## ゲームと運用

- [自作機と組立場の操作・重量配分の根拠](trainer.md)
- [竜海の高度差と鉛直風の検証（迎角・加速度・GPS）](trainer-wind.md)
- [自作機 v7 と竜海の離台角速度・対気速度・高度の比較](trainer-departure.md)
- [走者の押力・ブームの変形・脚の引き込みと実機との差](trainer-run.md)
- [自作機の主翼位置と飛距離、竜海の大会ログとの照合](trainer-balance.md)
- [設計速度別のトリムと飛距離](trainer-speed.md)
- [竜海の飛行ログとフゴイド運動、離台と減衰の切り分け](trainer-phugoid.md)
- [竜海の引き起こしで不足した23 N·mと助走の推進力の検証](tatsumi-check.md)
- [設計機の乗員姿勢と全機重心、竜海のログとの比較](trainer-pilot.md)
- [竜海の体重移動を逆算し、通常の操縦入力で再生する](tatsumi-inverse.md)

- [遊び方](play.md)
- [聯で湖上を飛ぶ](ren-practice.md)
- [開発と公開](operations.md)
- [技術選定](technology.md)
- [シミュレーターの再現範囲と検証資料](model-guide.md)

## 飛行計算と環境

- [飛行計算の変更と検証](solver-physics.md)
- [琵琶湖の湖風・陸風・突風](lake-breeze.md)
- [竜海・QX-25の主翼のたわみと荷重試験](wing-structure.md)

## 滑空機の飛行と実測

- [竜海の2025年大会飛行とモデルの照合](flight-validation.md)
- [竜海の飛行モデルと2025年大会の照合](physics-audit.md)
- [竜海の再現で、実機との違いが残るところ](realism-review.md)
- [竜海の離台時の姿勢と機首下げ速度](release-imu.md)
- [竜海の最初の引き起こし](pullup-validation.md)
- [竜海の引き起こしで翼のたわみと体重移動を切り分ける](elastic-pullup.md)
- [竜海の左右操舵と2025年大会の航跡](steering-validation.md)

## 竜海の離台映像とセンサーの照合

- [竜海の大会映像に離台後の時刻をつける](tatsumi-video-timing.md)
- [竜海の離台姿勢と引き起こし後の中立復帰](tatsumi-release.md)
- [竜海の離台0.75秒後に残る機首下げの差](tatsumi-release-loads.md)
- [竜海の離台直後に機首下げが緩む時刻](tatsumi-opening-window.md)
- [竜海は離台から2秒でなぜ右に傾いたか](tatsumi-opening-lateral.md)
- [竜海の左右の翼持ちはいつ手を離したか](tatsumi-wing-handoff.md)
- [竜海の翼持ちが1コマずれて手を離した場合](tatsumi-wing-handoff-roll.md)

## 聯の推進、姿勢、構造

- [聯の助走、桁の曲げと着水](ren-launch-water.md)
- [聯のペダルとプロペラの駆動](ren-drive.md)
- [聯のプロペラと推力線](ren-propeller.md)
- [聯の翼型・非定常揚力・支持荷重](ren-airfoil.md)
- [聯の揚力分布と旋回安定性](ren-lifting-line.md)
- [聯の背風発進と安定性](ren-stability.md)
- [聯の尾翼と操舵応答](ren-tail-response.md)
- [聯の主翼・プロペラの後流と尾翼](ren-tail-wake.md)
- [聯の片翼突風と逆ラダー](ren-gust-recovery.md)
- [聯の空気の付加質量と接地衝撃](ren-inertia.md)
- [聯の主翼桁とフライングワイヤ](ren-spar.md)
- [聯の左右翼のねじりと揚力差](ren-torsion.md)
- [聯の曲げ・ねじり連成試験](ren-vibration.md)
- [聯の左右翼・水面効果・片翼突風の試験](ren-wing-response.md)

## 設計時の候補と比較試験

- [竜海に続く滑空機の候補](aircraft-candidates.md)
- [人力プロペラ機を追加するときの設計](propeller-aircraft.md)
- [人力プロペラ機の候補と飛行モデル](human-powered-propeller.md)
- [聯とSkyronの60秒巡航試験](powered-cruise.md)
- [富士川滑空場の地形](fujikawa-terrain.md)
- [富士川での試験飛行と地上クルー](fujikawa-test-flight.md)
