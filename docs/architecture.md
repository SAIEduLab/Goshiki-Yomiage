# 五色百人一首 詠み人 アーキテクチャ設計書

## 1. システム概要と基本方針

本アプリは、Windows 10 以上（Windows 10 / 11 等）環境において **VOICEVOX 実行環境・Windows 標準音声・追加ダウンロード・インストーラ・外部ネットワークのすべてが不要で、単体 `.exe` だけで高品位な短歌読み上げまで完結するポータブルアプリ**（Tauri v2 以上 + Rust + React + TypeScript + Vite）として設計する。

- **完全アプリ内完結（ゼロ実行時外部依存）**:
  - 開発ビルド時にローカル VOICEVOX から 3 話者（四国めたん・ずんだもん・波音リツ）×2 読み上げスタイル（丁寧読み［`speedScale = 0.70` ベース］・競技リズム［全日本かるた協会 A 級公認読手準拠の 2 段階一直線抑揚・公式 5・3・1・6 伸ばし・下の句約 2.4 秒のにんじん型余韻・波音リツ歌唱専用／教師ハミング合成］）×全 100 首＋序歌（3 × 2 × 202＝**1,212 音声クリップ**）を事前合成・エンコードし、`src-tauri/src/audio_assets.rs` の `include_bytes!` でバイナリ内へ完全コンパイル埋め込みする。
  - フロントエンドビルド成果物 (`dist/`) と 100 首＋序歌の全データ（現代語訳 `modern_translation` 含む）もバイナリ内へ静的埋め込み。
  - 実行時の外部 HTTP 通信・外部 CDN・Google Fonts・外部プロセス起動は一切なし（`tauri.conf.json` の厳格 CSP `default-src 'self'; ... media-src 'self' blob:` で実行時にも遮断）。
- **単体ポータブル `.exe`**:
  - `npm.cmd run tauri:build:portable`（`tauri build --no-bundle && npm.cmd run copy:portable`）を実行し、`src-tauri/target/release/goshiki-hyakunin-isshu.exe` をビルドのうえ、MSVC リンカの非 ASCII リスクを避けつつプロジェクト直下の `release/五色百人一首_詠み人.exe` へ自動コピーする（`release/` は `.gitignore` 除外）。Tauri v2 は `WebView2LoaderStatic` を静的リンクするため、Windows 標準の Edge WebView2 ランタイムのみで単独実行できる。
- **責務分離**:
  - **Rust バックエンド**: 100 首＋序歌データ（現代語訳含む）・1,212 埋め込み音声バイナリ供給・複数色フィルタ・独立確率抽選＋既読本札対応のお手つき札（空札）管理・動的決まり字計算・履歴・セッション状態管理・設定バリデーション（純粋・同期・`unsafe` ゼロ・外部 HTTP/音声クレートゼロ）。
  - **React + TypeScript フロントエンド**: 和モダン UI 描画（現代語訳表示トグル含む）、および WebView2 `HTMLAudioElement`（`preservesPitch = true` + `playbackRate` 0.60x〜1.80x リアルタイム速度調整）による内蔵音声再生シーケンサ（丁寧読み／競技リズム［1首完結・返し連読］・一時停止・再開・即時停止）。

```mermaid
flowchart TD
    UI["React + TypeScript UI (src/)"] -->|"Zod検証済みIPC"| IPC["src/contracts/ipc.ts"]
    UI --> AUDIO["WebView2 HTMLAudioElement\n(preservesPitch=true, 0.60x-1.80x)"]
    IPC -->|"Tauri invoke / ArrayBuffer"| CMD["Tauri Command Layer\n(src-tauri/src/lib.rs)"]
    CMD --> DOMAIN["Pure Domain Layer\n(src-tauri/src/domain/)"]
    CMD --> ASSETS["Embedded Audio Assets\n(src-tauri/src/audio_assets.rs)\ninclude_bytes! x 1212 (3 voices x 2 styles)"]
    DOMAIN --> DATA["Static 100 Poems + Joka\n(src-tauri/src/data/)"]
    ASSETS -->|"get_audio_clip -> Raw bytes"| AUDIO
```

---

## 2. データモデル・埋め込み音声アセット契約

型定義の正本は `src-tauri/src/domain/types.rs` とし、`src/contracts/types.ts` に 1:1 対応する TypeScript 型・Zod スキーマを配置する。

### 2.1 100 首＋序歌データ契約（`src-tauri/src/data/mod.rs` — `poems-data` 所有）

- 静的シード型: `Color`, `KamiVerseSeed`, `ShimoVerseSeed`, `PoemSeed`, `JokaSeed`（各色 `[PoemSeed; 20]` 固定長配列で各色 20 首・5 句構造をコンパイル時保証）。
- 公開関数 8 本: `all_poem_seeds`, `poem_seeds_by_color`, `joka_seed`, `all_poems`, `poems_by_color`, `poem_by_id`, `joka`, `color_counts`。
- 各句の 4 表記: `kanji`（漢字かな混じり原典）、`fuda_kana`（歴史的仮名遣い取り札表記）、`modern_kana`（現代表記ひらがな）、`tts_reading`（事前 VOICEVOX 合成用発音最適化テキスト）。
- 各首・序歌の現代語訳: `modern_translation`（JSON: `modernTranslation`、全 101 首で常体・句点止め・一意の鑑賞訳）。

### 2.2 埋め込み音声アセット契約（`src-tauri/src/audio_assets.rs` — `audio-baker` 所有）

- 音声ファイル格納先: `src-tauri/assets/audio/{metan,zundamon,ritsu,metan_competitive,zundamon_competitive,ritsu_competitive}/`
  - `metan/`（丁寧読み: 四国めたん ノーマル `speaker_id = 2`）: `001_kami.ogg`〜`100_kami.ogg`, `001_shimo.ogg`〜`100_shimo.ogg`, `joka_kami.ogg`, `joka_shimo.ogg`（計 202 本）
  - `zundamon/`（丁寧読み: ずんだもん ノーマル `speaker_id = 3`）: 同一構成（計 202 本）
  - `ritsu/`（丁寧読み: 波音リツ ノーマル `speaker_id = 9`）: 同一構成（計 202 本）
  - `metan_competitive/`（競技リズム: 波音リツ `6000` 教師＋四国めたん ハミング `3002`）: 同一構成（計 202 本）
  - `zundamon_competitive/`（競技リズム: 波音リツ `6000` 教師＋ずんだもん ハミング `3003`）: 同一構成（計 202 本）
  - `ritsu_competitive/`（競技リズム: 波音リツ `6000` 教師＋波音リツ 歌唱専用 `6000`）: 同一構成（計 202 本）
  - 合計 **1,212 クリップ**すべてを `include_bytes!` でコンパイル時埋め込み（1 ファイルでも欠損すればビルドエラー）。
- 公開 API 契約（`src-tauri/src/audio_assets.rs`）:
  ```rust
  use crate::domain::types::{
      AppError, AudioClipTarget, AudioPart, EmbeddedAudioMeta, EmbeddedVoiceId,
      EmbeddedVoiceProfile, ReadingStyle,
  };

  pub const EXPECTED_CLIP_COUNT_PER_VOICE_STYLE: u32 = 202;
  pub const EXPECTED_CLIP_COUNT_PER_VOICE: u32 = 404;
  pub const EXPECTED_TOTAL_CLIP_COUNT: u32 = 1212;
  pub const EMBEDDED_COMBINED_CREDIT_TEXT: &str =
      "VOICEVOX:四国めたん / VOICEVOX:ずんだもん / VOICEVOX:波音リツ";

  /// 内蔵3話者×2スタイルのプロファイル・統合クレジット・MIME・総数を返す
  pub fn audio_meta() -> EmbeddedAudioMeta { ... }

  /// 指定された話者 (`EmbeddedVoiceId`)・スタイル (`ReadingStyle`) と歌(1..=100)または序歌の上の句／下の句バイト列を返す
  pub fn get_audio_clip(target: AudioClipTarget) -> Result<&'static [u8], AppError> { ... }
  ```
  - `poem_id` が `1..=100` の範囲外のときは `Err(AppError::PoemNotFound { id: poem_id })` を返す。

---

## 3. セッション状態遷移・デッキ・空札・動的決まり字設計

### 3.1 セッション状態機械（`SessionPhase`）

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Joka : start_session (includeJoka=true)
    Idle --> Playing : start_session (includeJoka=false)
    Joka --> Playing : next_card (1枚目ドロー)
    Playing --> Playing : next_card (残り札あり)
    Playing --> Paused : pause_session
    Paused --> Playing : resume_session
    Paused --> Playing : next_card (次札へ進行)
    Playing --> Finished : next_card (全札終了)
    Paused --> Finished : next_card (全札終了)
    Joka --> Idle : reset_session
    Playing --> Idle : reset_session
    Paused --> Idle : reset_session
    Finished --> Idle : reset_session
    Finished --> Joka : start_session (includeJoka=true)
    Finished --> Playing : start_session (includeJoka=false)
```

- **不変条件**:
  - `Idle`: `current_card == None`, `history.is_empty()`。
  - `Joka`: `current_card == None`, `history.is_empty()`。UI は `snapshot.joka` を表示。
  - `Playing` / `Paused`: `current_card == Some(card)`。`history` は直前までに読み終えた札のみを古い順（`sequence_number` 昇順）で保持し、`current_card` と重複しない。
  - `Finished`: 最後に表示していた札も `history` に格納し、`current_card == None` とする（最終札は `history.last()` で参照可能）。
  - 許可されないフェーズでの操作（例: `Idle` 中の `next_card` / `pause_session` / `resume_session`）は `AppError::InvalidStateTransition { phase, action }` を返す。

### 3.2 デッキ構築・お手つき札（空札）独立確率抽選アルゴリズム・動的決まり字

- `selected_colors` は重複除去し `Color::ALL` 順へ正規化する。空の場合は `AppError::NoColorsSelected`。
- **本札デッキ（ターゲット札）**: `selected_colors` に属する全歌（20〜100 枚）を `domain::shuffle_slice` でシャッフルし、順に消化する。
- **お手つき候補プール（2 系統・使い切り時自動再セット）**:
  - **未選択色プール（`KarafudaSource::UnselectedColor`）**: `karafuda.allowed_colors` が `None`（自動モード）のときは `Color::ALL` から `selected_colors` を除いた未選択色の全歌（0〜80 枚）。`Some(colors)`（色指定モード）のときは重複除去および `selected_colors` との重複自動除外を行った指定色の全歌（0〜80 枚、空配列可）。1 周使い切った時点で試合開始時の未選択色マスタープールから自動再セットし、自動モード・色指定モードを問わず完全独立確率を維持する（再セット直後を含め直前と同一歌の連続は除外）。
  - **既読本札プール（`KarafudaSource::AlreadyRead`）**: `karafuda.include_already_read == true` の場合、既に読み終えた本札もお手つき候補へ加える（直前と同一歌の連続は禁止のため、全 5 色選択時は 1〜2 枚目が本札、3 枚目以降から既読本札を抽選）。未使用かつ直前でない既読本札を使い切った時点で再利用済み履歴を自動リセットし、未選択色プールと独立して枯渇を防ぎ完全独立確率を維持する。
- **各ドローごとの独立確率抽選＆本札完読即終了**:
  - 事前に空札の固定ノルマを山札へ押し込む方式は採用しない。各ドロー時に以下の条件をすべて満たす場合のみ、確率 `p` でお手つき札を抽選する：
    1. `karafuda.enabled == true` かつ残り本札が 1 枚以上存在する（**残り本札が 0 枚になった次操作で即座に `SessionPhase::Finished` へ遷移**し、場に本札 0 枚の状態で空札を読むことは決して起きない）。
    2. 有効確率 `p = match preset { Custom => probability_percent, other => other.default_probability_percent() }` が `1..=80`（`KARAFUDA_PROBABILITY_MAX = 80`）である。
    3. `max_count` 上限（`0..=100`）に達していない（`max_count.map_or(true, |m| drawn_karafuda_cards < u32::from(m))`）。
    4. `activate_below_remaining` が `None`、または `Some(threshold)`（`2..=100`）かつ `remaining_target_cards < threshold`（残り本札が `threshold - 1` 枚以下）である。
    5. 利用可能なお手つき候補プール（未選択色残プール＋`include_already_read` 有効時の既読本札候補）が空でない。
  - **ネタバレなし進捗（`SessionProgress`）**: 事前ノルマ・残空札数を排し、`drawn_total` / `total_target_cards` / `drawn_target_cards` / `remaining_target_cards` / `drawn_karafuda_cards` / `karafuda_pool_size` の 6 項目を提供する。
  - **空プール時エッジケース**: `karafuda.enabled == true` かつ未選択色プールが空かつ `include_already_read == false` の場合でもエラーにせず安全開始し、`karafuda_pool_empty = true` と日本語 `notice` を設定する。
- **動的決まり字（`dynamic_kimariji`）**:
  - 選択中色セットの全ターゲット札（空札の場合は当該空札自身も含む）の `kami.modern_kana.concat()`（`Vec<char>`）同士で最長共通接頭辞長 `max_lcp` を求め、先頭 `(max_lcp + 1).min(chars.len())` 文字を算出する。

---

## 4. IPC 契約（Tauri v2 全 10 コマンド & 1 イベント）

### 4.1 Serde・バイナリ応答・引数変換規約

- すべての構造体・列挙体は `#[serde(rename_all = "camelCase")]`。
- `AudioClipTarget`: `#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]`
  - `{"kind": "poem", "voice": "metan", "style": "polite", "poemId": 1, "part": "kami"}`
  - `{"kind": "joka", "voice": "zundamon", "style": "competitive", "part": "shimo"}`
- `AppError`: `#[serde(tag = "code", rename_all = "camelCase")]` による判別共用体。
- Rust の `Option<T>` は JSON で `T | null`、TS 側は `.nullable()` で検証。
- **Tauri v2 引数規約**: Rust の `snake_case` 引数名は JS `invoke()` では **`camelCase`** となる。
- **バイナリ音声転送**: `get_audio_clip` は `Result<tauri::ipc::Response, AppError>` を返し（`Ok(tauri::ipc::Response::new(bytes.to_vec()))`）、JS 側では Base64 変換なしの生 `ArrayBuffer` として高速受信する。

### 4.2 コマンド一覧（全 10 コマンド）

| コマンド名 | Rust 引数 | JS `invoke` 引数 | 戻り値 (`Ok`) | 主な役割 |
|---|---|---|---|---|
| `get_catalog` | なし | なし | `CatalogResponse` | 全 100 首・序歌・5 色枚数・`audioMeta`（VOICEVOXクレジット/MIME）を取得 |
| `get_audio_clip` | `target: AudioClipTarget` | `{ target }` | `tauri::ipc::Response` (JS: `ArrayBuffer`) | 指定した歌または序歌の上の句／下の句バイナリ音声を返す |
| `get_session_snapshot` | なし | なし | `SessionSnapshot` | 現在のセッション状態を取得 |
| `update_settings` | `settings: GameSettings` | `{ settings }` | `SessionSnapshot` | 設定を検証・更新（`speech` の速度・音量・間合い・モード・自動進行は試合中も即時反映） |
| `start_session` | `settings: GameSettings` | `{ settings }` | `SessionSnapshot` | 新規セッション開始（デッキ生成・序歌または 1 枚目開始） |
| `next_card` | なし | なし | `SessionSnapshot` | 序歌→1 枚目、または現在札を履歴へ送り次札へ進行（最終札後は `Finished`） |
| `pause_session` | なし | なし | `SessionSnapshot` | `Playing` -> `Paused` へ遷移（`playbackStage = Idle`） |
| `resume_session` | なし | なし | `SessionSnapshot` | `Paused` -> `Playing` へ復帰 |
| `set_playback_stage` | `stage: PlaybackStage` | `{ stage }` | `SessionSnapshot` | フロント音声シーケンサの進行ステージを `SessionSnapshot` へ同期 |
| `reset_session` | なし | なし | `SessionSnapshot` | `Idle` へリセット（`settings` は保持） |

### 4.3 バックエンド -> フロントエンド イベント（1 種）

| イベント名 | ペイロード型 | 発行タイミング |
|---|---|---|
| `goshiki://session-updated` | `SessionSnapshot` | Rust 側でセッション状態が更新された際（必要に応じて任意購読） |

---

## 5. 内蔵音声再生・ピッチ維持リアルタイム再生速度制御（フロントエンド設計）

### 5.1 音声モード（`SpeechBackendKind`: `embedded` | `off`）

- **`embedded`（デフォルト・内蔵 VOICEVOX 音声オン／話者: `settings.speech.voice` [`metan` | `zundamon` | `ritsu`]、スタイル: `settings.speech.readingStyle` [`polite` | `competitive`]）**:
  1. `ipc.getAudioClip({ kind: "poem", voice: speech.voice, style: speech.readingStyle, poemId, part: "kami" })`（または `joka`）で `ArrayBuffer` を取得し、`new Blob([buf], { type: audioMeta.mimeType })` → `URL.createObjectURL(blob)` でローカル `blob:` URL を生成する。
  2. `HTMLAudioElement` へ以下を設定して再生する：
     - **`audio.preservesPitch = true`**（声の高さ・ピッチを維持したまま速度変更！）
     - **`audio.playbackRate = speech.playbackRate`**（`0.60〜1.80`、スライダー操作時に **再生中の `HTMLAudioElement` へ即座にリアルタイム反映**！）
     - **`audio.volume = speech.volume`**（`0.0〜1.0`、リアルタイム反映）
  3. 再生シーケンス（世代トークンで競合・中断を完全ガード）：
     - **丁寧読み（`readingStyle === "polite"`）または競技 1 首完結（`competitiveFlow === "single"`）**:
       - `readingKami`（上の句再生）→ `pauseKamiToShimo`（`kamiToShimoPauseMs` 待機）→ `readingShimoFirst`（下の句 1 回目再生）→ `repeatShimo === true` なら `pauseShimoRepeat`（`repeatShimoPauseMs` 待機）→ `readingShimoSecond`（下の句 2 回目再生）→ `completed`（`autoAdvance === true` なら `nextCardPauseMs` 待機後に `ipc.nextCard()`）
     - **競技返し連読（`readingStyle === "competitive"` かつ `competitiveFlow === "kaeshi"`）**:
       - 序歌は上の句→下の句 2 回（余韻含む）→ `kaeshiPauseMs`（デフォルト 1000ms）の静寂間合いを経て 1 首目の上の句へ接続。
       - 本試合中は前首の下の句（返し＋約 2.4 秒余韻）→ `kaeshiPauseMs`（`0..=5000ms`）の静寂間合い → 次首の上の句を連続読唱し、札取り待機後に次へ進む。
  4. **リソース解放**: クリップ切替・停止・リセット・コンポーネントアンマウント時に必ず `audio.pause()`、タイマー解除、`URL.revokeObjectURL(url)` を実行する。
  5. **試し聴き**: 現在選択中の話者 (`speech.voice`)・スタイル (`speech.readingStyle`) で序歌（`{ kind: "joka", voice: speech.voice, style: speech.readingStyle, part: "kami" }` 等）を現在の `playbackRate` / `volume` で再生して即座に確認可能。
- **`off`（音声オフ・プロンプターモード）**:
  - 音声クリップの再生は行わず、人間の読み手向けに現在札（歴史的仮名遣い＋現代表記ひらがな＋決まり字）を大きく提示する。
  - `autoAdvance === true` の場合は `nextCardPauseMs` 待機後に自動で `ipc.nextCard()` へ進む（一時停止／停止／リセットで即キャンセル）。

### 5.2 再生速度調整バー仕様（必須 UI 要件）

- スライダー範囲: **`0.60x 〜 1.80x`**（刻み `0.05`、デフォルト `1.00x`）。
- プリセットボタン（例: `0.75x ゆっくり` / `1.00x 標準` / `1.25x やや速め` / `1.50x 競技`）と現在倍率の明瞭な数値表示（例: `1.00x`）。
- 読み上げ途中にスライダーを動かしても再生を途切れさせず、現在の `HTMLAudioElement.playbackRate` に即時反映しつつ `preservesPitch = true` を維持する。

### 5.3 Cargo 依存関係（最小・完全オフライン・`unsafe` ゼロ）

- `tauri = ">=2.13"`
- `serde = ">=1.0"` (`derive`)
- `serde_json = ">=1.0"`
- `thiserror = ">=2.0"`
- `rand = ">=0.10"`（`rand::rng()` + `SliceRandom`、`domain::shuffle_slice` 提供済）
- ※ `reqwest`, `rodio`, `windows`, `tokio` は一切依存しない。
