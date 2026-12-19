# 五色百人一首 詠み人

Windows 10 以上（Windows 10 / 11 等）向けの完全オフライン「五色百人一首」読み上げデスクトップアプリです。  
全 100 首＋序歌（難波津の歌）の短歌データと、事前合成済み VOICEVOX 短歌音声（**四国めたん／ずんだもん 2 話者×202＝計 404 クリップ**・OGG Opus・ゆったり聞き取りやすい標準話速 `speedScale=0.70` ベース）およびフロントエンド UI をすべて単一の実行ファイルへ埋め込んでおり、**インストーラ・追加ダウンロード・VOICEVOX 起動・インターネット接続は一切不要**で、`.exe` をそのままダブルクリックするだけで動作します。

---

## 単体ポータブル `.exe` の場所と起動方法

- **配布・起動用 単体実行ファイル（日本語名）**:
  `release\五色百人一首_詠み人.exe`（約 11.9 MB）
  （※内部ビルド元バイナリ: `src-tauri\target\release\goshiki-hyakunin-isshu.exe`）
- **起動方法**:
  `release\五色百人一首_詠み人.exe` を任意のフォルダへコピーしてダブルクリックするだけで単独起動します（Windows 10 以上（Windows 10 / 11 等）標準搭載の Edge WebView2 ランタイムのみで動作、外部 DLL や設定ファイル不要）。

---

## 主な機能

- **五色同時選択＆重複ゼロのランダム読み上げ**:
  TOSS 公式配分（青・ピンク・黄・緑・オレンジ各 20 首＝計 100 首）をチェックボックスで 1〜5 色自由に組み合わせ、重複なくランダム読み上げできます。
- **お手つき誘発（空札）機能（終盤解禁モード対応）**:
  未選択の色から設定割合・プリセット（控えめ / 標準 / 多め / カスタム）および上限枚数で空札を混ぜて読み上げられます。混入タイミングは **「最初から混入」** に加え **「残り本札が指定枚数（2〜100枚）を切ってから混入開始」** にも対応し、最終 1 枚は必ず本札になるよう制御。本札（`Target`）と空札（`Karafuda`）を厳格に区別し、朱色バッジで識別可能（競技者向けに役割開示の伏せ機能・札テキスト隠しトグルも搭載）。全 5 色選択時は空札プールが空になるため自動で安全に本札のみで動作します。
- **現代表記ひらがな × 歴史的仮名遣い（札表記）の並列表示**:
  上の句（5-7-5 の 3 句）・下の句（7-7 の 2 句）の句切れを整えて現代表記ひらがな（発音表記）と札表記ひらがな（歴史的仮名遣い）を並列表示し、仮名遣いの差異をハイライト。漢字原典・作者名（ふりがな）・百人一首番号・**選択中色セットでの動的決まり字**・100 首標準決まり字も確認できます。
- **2 話者完全内蔵音声＆ピッチ維持リアルタイム再生速度調整バー**:
  **四国めたん（ノーマル）** と **ずんだもん（ノーマル）** の全 100 首＋序歌の上の句・下の句（計 404 クリップ）をアプリ内へ完全埋め込みし、UI から自由に読み手を切り替え可能。**再生速度調整バー（`0.60x〜1.80x`＋プリセット）** は声の高さ（ピッチ）を保ったまま読み上げ途中でもリアルタイム反映されます。音量・上の句→下の句の間合い・下の句 2 回読み ON/OFF・自動進行・序歌読み上げ・音声オフ（人間読み手向けプロンプターモード）にも対応。
- **読み上げ履歴パネル**:
  通し番号・百人一首番号・五色バッジ・空札マーク・初句・作者を一覧表示し、詳細確認が可能です。

---

## キーボードショートカット

| キー | 動作 |
|---|---|
| `Space` | 試合開始 / 次の札へ進む |
| `P` | 一時停止 / 再開 |
| `S` | 音声停止 |
| `J` | 序歌（難波津の歌）を読む |
| `H` | 札テキストを隠す / 表示（競技者向け画面保護） |

---

## 音声クレジット

- 内蔵音声: **`VOICEVOX:四国めたん / VOICEVOX:ずんだもん`**（いずれもスタイル: ノーマル）
- アプリ画面内にも常時クレジット表記を表示しています。

---

## 音声の再チューニング（`scripts/bake-audio.py`）

内蔵音声の話者変更・話速・句間ポーズ・抑揚・特定の歌だけの部分再合成は、`scripts/bake-audio.py`（要 Python 3 以上 / FFmpeg / ローカル VOICEVOX Engine）で再現可能に再ベイクできます。

```powershell
# VOICEVOX run.exe を自動起動→2話者×202＝全404クリップ再ベイク→自動停止まで一括実行
python scripts/bake-audio.py --launch-engine "%LOCALAPPDATA%\voicevox-engine\run.exe"

# 話速・句間ポーズ・抑揚を変更して全体再ベイク（標準ベース速度: speed-scale 0.70）
python scripts/bake-audio.py --speed-scale 0.70 --pause-kami 0.22 --pause-shimo 0.23 --intonation-scale 1.00

# 特定の歌だけ部分再ベイク（歌番号・joka・clip_id 指定可）
python scripts/bake-audio.py --only 44,76
python scripts/bake-audio.py --only joka 001_kami

# 個別読み・韻律上書き JSON を指定して部分再ベイク
python scripts/bake-audio.py --only 44,76 --overrides scripts/audio-overrides.json

# 既存 OGG 全404ファイルの ffprobe / 音量・波形品質検証のみ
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

# Rust 静的解析・全数テスト（100首データ・404内蔵音声・ドメイン・IPC統合）
Set-Location src-tauri
cargo clippy --all-targets -- -D warnings
cargo test
Set-Location ..

# 単体ポータブル .exe ビルド（ビルド後に release\五色百人一首_詠み人.exe へ自動コピー）
npm.cmd run tauri:build:portable
```

---

## 設計・開発規約ドキュメント

- アーキテクチャ・IPC 契約・内蔵音声設計: [docs/architecture.md](docs/architecture.md)
- LLM 崩れ防止規約・所有権マトリクス・監査チェックリスト: [AGENTS.md](AGENTS.md)
