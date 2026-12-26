# びわ湖グライドのチーム比較

プロジェクト直下で `npm run start` を実行し、表示されたローカルURLから開く。

- `/carrier.html#team` で竜海の12人を一覧表示。顔を選ぶと同じ時刻・照明・カメラの旧版と新版を比較できる。担当名で一覧に戻る。横ドラッグで回転、縦ドラッグで仰角を変更。翼持ちのみ後縁の断面模型で掌の位置も確認できる。パイロットと操船担当の全身比較は立ち姿。
- `/carrier.html` は従来どおり左翼内側から始まる。
- 通常のゲームで新モデルを使用。竜海、QX-25、自作滑空機に対応。旧版との比較用の `/?crew=legacy` と一覧画面は開発環境のみ。

## 素材

[Quaternius Universal Base Characters](https://quaternius.com/packs/universalbasecharacters.html) の Standard 版（2025-12-16）の Superhero_Male_FullBody.fbx を使用。[取得元と照合情報](https://github.com/zongjunlv/FPS/tree/43d750b81ba3b86033656fa281e8a6d59f37609d/Assets/ThirdParty/Quaternius/UniversalBaseCharacters)。[CC0 1.0](./LICENSE-Quaternius.txt)。

Blender 5.3 で四肢の曲面を切り出し、頭と胸の断面を採取する。extract.py は入力の SHA-256 を確認して athlete.bin を生成する。reduce.mjs で四肢を近景用・遠景用の2段階に簡略化して、実行時に読み込む squad.bin にまとめる。両方生成済み。

```sh
blender --background --factory-startup --disable-autoexec --python-exit-code 1 -P study/carrier/extract.py -- .cache/quaternius/Superhero_Male_FullBody.fbx
node study/carrier/reduce.mjs
```

## ユニフォーム

胸から袖口までをひとつの面で作る。Blender で元の形と細分割した形を生成し、両方を `src/rendering/crew-study/carrier/jersey-data.js` に出力する。生地の境界と胸のマークには変形前の座標を使う。袖の接合部は胴の側と同じ位置、法線、変形になることをテストする。

```sh
blender --background --factory-startup --disable-autoexec --python-exit-code 1 -P study/carrier/jersey.py
```

## 描画と検証

`src/rendering/crew-study/carrier/profiles.js` に顔と体格、機体別ユニフォームを定義。運搬、作業場、発進で担当を引き継ぐ。搭乗中のパイロットは歩行時と同じ頭部と専用配色のスーツを使用する。操船担当は帽子、眼鏡、上着を変更。操縦系と連動する既存の身体リグやハーネス、救命胴衣は維持する。

スマホでは運搬中のパイロットを近景用、残り10人を顔と身体の2メッシュずつで描画する。運搬の遠景用は指と布の細かい変形を省く。発進と作業場の3人は手指・表情・ウェアの変形を維持する。比較一覧の描画は表示・サイズ変更時のみ。

```sh
node --test tests/architecture.test.js tests/carrier-study.test.js tests/crew-camera.test.js
node study/carrier/measure.mjs
```

計測対象は人物の形状と標準レイヤーのメッシュ数。遮蔽、画角による除外、影の追加パス、他の景物、実機のフレーム時間は含めない。
