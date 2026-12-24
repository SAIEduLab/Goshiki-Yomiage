# 五色百人一首 詠み人

Windows 10 以上（Windows 10 / 11 等）向けの完全オフライン「五色百人一首」読み上げデスクトップアプリです。  
全 100 首＋序歌（難波津の歌）の短歌データ（現代語訳含む）と、事前合成済み VOICEVOX 短歌音声（**四国めたん／ずんだもん／波音リツ 3 話者 × 2 読み上げスタイル［丁寧読み（`speedScale=0.70` ベース）・競技リズム（全日本かるた協会 A 級公認読手準拠の 2 段階一直線抑揚・公式 5・3・1・6 伸ばし・下の句にんじん型余韻・波音リツ歌唱専用／教師ハミング合成）］× 202＝計 1,212 クリップ**・OGG Opus）およびフロントエンド UI をすべて単一の実行ファイルへ埋め込んでおり、**インストーラ・追加ダウンロード・VOICEVOX 起動・インターネット接続は一切不要**で、`.exe` をそのままダブルクリックするだけで動作します。

---

## 単体ポータブル `.exe` の場所と起動方法

- **配布・起動用 単体実行ファイル（日本語名）**:
  `release\五色百人一首_詠み人.exe`（1,212 内蔵音声・全 100 首＋序歌データ・UI をすべて単一ファイルへ完全内蔵）
  （※内部ビルド元バイナリ: `src-tauri\target\release\goshiki-hyakunin-isshu.exe`）
- **起動方法**:
  `release\五色百人一首_詠み人.exe` を任意のフォルダへコピーしてダブルクリックするだけで単独起動します（Windows 10 以上（Windows 10 / 11 等）標準搭載の Edge WebView2 ランタイムのみで動作、外部 DLL や設定ファイル不要）。

---

## 主な機能

- **五色同時選択＆重複ゼロのランダム読み上げ**:
  TOSS 公式配分（青・ピンク・黄・緑・オレンジ各 20 首＝計 100 首）をチェックボックスで 1〜5 色自由に組み合わせ、重複なくランダム読み上げできます。
- **お手つき誘発（空札）機能（独立確率抽選・既読本札混入・使い切り自動再セット・終盤解禁モード対応）**:
  事前ノルマなしの各ドロー独立確率抽選（`0〜80%`・プリセット［控えめ / 標準 / 多め］＋カスタム）と 1 試合の上限枚数指定で空札を混ぜて読み上げられます。出どころは未選択色の自動／任意指定に加え、**既読本札の混入 ON/OFF** にも対応しており、全 5 色選択時でも既読本札をお手つき札として利用可能です。未選択色・既読本札いずれも候補を 1 周使い切ると自動で再セットされるため、指定色 1 色や自動モードでも本札を完読するまで完全確率抽選が途切れません（直前と同じ歌の連続は除外）。混入タイミングは **「最初から混入」** と **「残り本札が指定枚数（`2〜100` 枚）を切ってから抽選開始」** の終盤解禁モードに対応し、**最後の本札を読み終えた時点で即座に試合終了**する安全設計です。本札（`Target`）と空札（`Karafuda`）を厳格に区別しつつネタバレ防止進捗表示を備え、競技者向けの役割開示の伏せ機能・札テキスト隠しトグルも搭載しています。
- **現代表記ひらがな × 歴史的仮名遣い（札表記）の並列表示 ＋ 現代語訳表示モード**:
  上の句（5-7-5 の 3 句）・下の句（7-7 の 2 句）の句切れを整えて現代表記ひらがな（発音表記）と札表記ひらがな（歴史的仮名遣い）を並列表示し、仮名遣いの差異をハイライト。漢字原典・作者名（ふりがな）・百人一首番号・**選択中色セットでの動的決まり字**・100 首標準決まり字も確認できます。さらに全 100 首＋序歌の **現代語訳表示モード**（初期 OFF・トップバー／サイドバー／`T` キーで切替）を搭載し、漢字原典・作者ボックスおよび履歴詳細に表示（`H` 画面保護と連動）できます。
- **3 話者×2 読み上げスタイル（計 1,212 クリップ）＆ピッチ維持リアルタイム再生速度調整バー**:
  **四国めたん**・**ずんだもん**・**波音リツ** の 3 話者それぞれに、**丁寧読み（ノーマル）** と **競技リズム（全日本かるた協会 A 級公認読手準拠・波音リツは歌唱専用モデル／四国めたん・ずんだもんは波音リツ教師ハミング合成）** の全 100 首＋序歌の上の句・下の句（計 1,212 クリップ）をアプリ内へ完全埋め込みし、UI から自由に読み手・スタイルを切り替え・試し聴き可能です。競技リズムでは **1首完結** と **返し連読**（前首の下の句＋余韻→返し間合い `0〜5000ms` 調整可→次首の上の句）を選択できます。**再生速度調整バー（`0.60x〜1.80x`＋プリセット、`preservesPitch=true`）** は声の高さ（ピッチ）を保ったまま読み上げ途中でもリアルタイム反映され、音量・上の句→下の句の間合い・下の句 2 回読み ON/OFF・自動進行・序歌読み上げ（初期 OFF）・音声オフ（人間読み手向けプロンプターモード）にも対応します。
- **読み上げ履歴パネル**:
  通し番号・百人一首番号・五色バッジ・空札マーク・初句・作者を一覧表示し、現代語訳を含む詳細確認が可能です。

---

## キーボードショートカット

| キー | 動作 |
|---|---|
| `Space` | 試合開始 / 次の札へ進む |
| `P` | 一時停止 / 再開 |
| `S` | 音声停止 |
| `J` | 序歌（難波津の歌）を読む |
| `H` | 札テキストを隠す / 表示（競技者向け画面保護） |
| `T` | 現代語訳の表示 / 非表示を切替 |

---

## 音声クレジット

- 内蔵音声: **`VOICEVOX:四国めたん / VOICEVOX:ずんだもん / VOICEVOX:波音リツ`**
  - 丁寧読み: 四国めたん（ノーマル）／ずんだもん（ノーマル）／波音リツ（ノーマル）
  - 競技リズム: 波音リツ（ノーマル・歌唱専用モデルおよび教師モデル）＋四国めたん／ずんだもん ハミング合成
- アプリ画面内にも常時クレジット表記を表示しています。

---

## 音声の再チューニング（`scripts/bake-audio.py`）

内蔵音声（3 話者 × 2 スタイル × 202＝計 1,212 クリップ）のスタイル別再合成・話速・句間ポーズ・抑揚・特定の歌だけの部分再合成は、`scripts/bake-audio.py`（要 Python 3 以上 / FFmpeg / ローカル VOICEVOX Engine）で再現可能に再ベイクできます。`--style` で `polite`（丁寧読み）・`competitive`（競技リズム）・`all`（両方・既定）を選択可能です。

```powershell
# VOICEVOX run.exe を自動起動→3話者×2スタイル×202＝全1212クリップ再ベイク→自動停止まで一括実行
python scripts/bake-audio.py --style all --launch-engine "%LOCALAPPDATA%\voicevox-engine\run.exe"

# 競技リズムのみ（3話者×202＝606クリップ）を再ベイク（既存の丁寧読み606本は変更しない）
python scripts/bake-audio.py --style competitive --launch-engine "%APPDATA%\voicevox\vvpp-engines\VOICEVOX_Engine+*\run.exe"

# 丁寧読みの話速・句間ポーズ・抑揚を変更して再ベイク（標準ベース速度: speed-scale 0.70）
python scripts/bake-audio.py --style polite --speed-scale 0.70 --pause-kami 0.22 --pause-shimo 0.23 --intonation-scale 1.00

# 特定の歌だけ部分再ベイク（歌番号・joka・clip_id 指定可、--voices で単一話者指定も可）
python scripts/bake-audio.py --style competitive --only joka,1,3,17,44,76,87,100
python scripts/bake-audio.py --style polite --only joka 001_kami

# 個別読み・韻律上書き JSON を指定して部分再ベイク
python scripts/bake-audio.py --style polite --only 44,76 --overrides scripts/audio-overrides.json

# 既存 OGG 全1212ファイルの ffprobe / 音量・波形品質検証のみ
python scripts/bake-audio.py --verify-only
```

再ベイク後は `npm.cmd run tauri:build:portable` で `.exe` を再ビルドすると新しい音声が埋め込まれます（監査ログは `scripts/baked-readings-audit.json` に出力されます）。

---

## 開発・テスト・ポータブルビルドコマンド（PowerShell 5.1 以上・5.1 / 7+ 互換）

> PowerShell 5.1 以上で共通動作させるため、コマンド連結に `;` を使用し、ExecutionPolicy 回避のため `npm.cmd` / `npx.cmd` を使用してください。

```powershell
# 依存関係インストール
npm.cmd install

# 開発起動（Vite + Tauri）
npm.cmd run tauri:dev

# フロントエンド型検査・Lint・単体テスト・ビルド
npx.cmd tsc --noEmit; npx.cmd tsc -p tsconfig.node.json --noEmit
npm.cmd run lint
npm.cmd test
npm.cmd run build

# Rust 静的解析・全数テスト（100首データ・1212内蔵音声・ドメイン・IPC統合）
Set-Location src-tauri
cargo clippy --all-targets -- -D warnings
cargo test
Set-Location ..

# 統合品質・契約整合・プライバシー監査（全 Git コミット履歴含む）
npm.cmd run check:integrity
npm.cmd run check:integrity:history

# 単体ポータブル .exe ビルド（ビルド後に release\五色百人一首_詠み人.exe へ自動コピー）
npm.cmd run tauri:build:portable

# ポータブル .exe バイナリ検証（埋め込み OpusHead 1212 個等）
npm.cmd run check:integrity:exe
```

---

## 設計・開発規約ドキュメント

- アーキテクチャ・IPC 契約・内蔵音声設計: [docs/architecture.md](docs/architecture.md)
- LLM 崩れ防止規約・所有権マトリクス・監査チェックリスト: [AGENTS.md](AGENTS.md)
