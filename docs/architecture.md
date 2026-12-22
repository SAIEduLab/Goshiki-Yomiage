# 五色百人一首 詠み人 アーキテクチャ設計書

## 1. システム概要と基本方針

本アプリは、Windows 10 以上（Windows 10 / 11 等）環境において **VOICEVOX 実行環境・Windows 標準音声・追加ダウンロード・インストーラ・外部ネットワークのすべてが不要で、単体 `.exe` だけで高品位な短歌読み上げまで完結するポータブルアプリ**（Tauri v2 以上 + Rust + React + TypeScript + Vite）として設計する。

- **完全アプリ内完結（ゼロ実行時外部依存）**:
  - 開発ビルド時にローカル VOICEVOX から 2 話者（四国めたん ノーマル・ずんだもん ノーマル）×全 100 首＋序歌（2 × 202＝**404 音声クリップ**）を短歌韻律チューニング済み（`speedScale = 0.70` ベース）で事前合成・エンコードし、`src-tauri/src/audio_assets.rs` の `include_bytes!` でバイナリ内へ完全コンパイル埋め込みする。
  - フロントエンドビルド成果物 (`dist/`) と 100 首＋序歌の全データもバイナリ内へ静的埋め込み。
  - 実行時の外部 HTTP 通信・外部 CDN・Google Fonts・外部プロセス起動は一切なし（`tauri.conf.json` の厳格 CSP `default-src 'self'; ... media-src 'self' blob:` で実行時にも遮断）。
- **単体ポータブル `.exe`**:
  - `npm.cmd run tauri:build:portable`（`tauri build --no-bundle && npm.cmd run copy:portable`）を実行し、`src-tauri/target/release/goshiki-hyakunin-isshu.exe` をビルドのうえ、MSVC リンカの非 ASCII リスクを避けつつプロジェクト直下の `release/五色百人一首_詠み人.exe` へ自動コピーする（`release/` は `.gitignore` 除外）。Tauri v2 は `WebView2LoaderStatic` を静的リンクするため、Windows 標準の Edge WebView2 ランタイムのみで単独実行できる。
- **責務分離**:
  - **Rust バックエンド**: 100 首データ・202 埋め込み音声バイナリ供給・デッキ構築・複数色フィルタ・空札（お手つき）厳格管理・動的決まり字計算・履歴・セッション状態管理・設定バリデーション（純粋・同期・`unsafe` ゼロ・外部 HTTP/音声クレートゼロ）。
  - **React + TypeScript フロントエンド**: 和モダン UI 描画、および WebView2 `HTMLAudioElement`（`preservesPitch = true` + `playbackRate` 0.60x〜1.80x リアルタイム速度調整）による内蔵音声再生シーケンサ（上の句→間合い→下の句→2 回読み→自動進行・一時停止・再開・即時停止）。

```mermaid
flowchart TD
    UI["React + TypeScript UI (src/)"] -->|"Zod検証済みIPC"| IPC["src/contracts/ipc.ts"]
    UI --> AUDIO["WebView2 HTMLAudioElement\n(preservesPitch=true, 0.60x-1.80x)"]
    IPC -->|"Tauri invoke / ArrayBuffer"| CMD["Tauri Command Layer\n(src-tauri/src/lib.rs)"]
    CMD --> DOMAIN["Pure Domain Layer\n(src-tauri/src/domain/)"]
    CMD --> ASSETS["Embedded Audio Assets\n(src-tauri/src/audio_assets.rs)\ninclude_bytes! x 404 (2 voices)"]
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

### 2.2 埋め込み音声アセット契約（`src-tauri/src/audio_assets.rs` — `audio-baker` 所有）

- 音声ファイル格納先: `src-tauri/assets/audio/{metan,zundamon}/`（標準原音ベース速度: `speedScale = 0.70`）
  - `metan/`（四国めたん ノーマル `speaker_id = 2`）: `001_kami.ogg`〜`100_kami.ogg`, `001_shimo.ogg`〜`100_shimo.ogg`, `joka_kami.ogg`, `joka_shimo.ogg`（計 202 本）
  - `zundamon/`（ずんだもん ノーマル `speaker_id = 3`）: 同一構成（計 202 本）
  - 合計 **404 クリップ**すべてを `include_bytes!` でコンパイル時埋め込み（1 ファイルでも欠損すればビルドエラー）。
- 公開 API 契約（`src-tauri/src/audio_assets.rs`）:
  ```rust
  use crate::domain::types::{
      AppError, AudioClipTarget, AudioPart, EmbeddedAudioMeta, EmbeddedVoiceId, EmbeddedVoiceProfile,
  };

  pub const EXPECTED_CLIP_COUNT_PER_VOICE: u32 = 202;
  pub const EXPECTED_TOTAL_CLIP_COUNT: u32 = 404;

  /// 内蔵2話者（四国めたん / ずんだもん）のプロファイル・統合クレジット・MIME・総数を返す
  pub fn audio_meta() -> EmbeddedAudioMeta { ... }

  /// 指定された話者 (`EmbeddedVoiceId`) と歌(1..=100)または序歌の上の句／下の句バイト列を返す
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

### 3.2 デッキ構築・空札（お手つき）アルゴリズム・動的決まり字

- `selected_colors` は重複除去し `Color::ALL` 順へ正規化する。空の場合は `AppError::NoColorsSelected`。
- **ターゲット札プール**: `selected_colors` に属する全歌（20〜100 枚）。
- **空札プール**: `karafuda.allowed_colors` が `None`（自動モード）のときは `Color::ALL` から `selected_colors` を除いた未選択色の全歌（0〜80 枚）。`Some(colors)`（色指定モード）のときは重複除去および `selected_colors` との重複自動除外を行った指定色の全歌（0〜80 枚）。
- **空札混入枚数の決定（完全整数演算・ゼロ除算なし）**:
  - `karafuda.enabled == false` または `karafuda_pool.is_empty()` のとき `actual_karafuda = 0`。
  - `karafuda.fixed_count == Some(n)`（枚数直接指定モード、`0..=100`）のとき `actual_karafuda = usize::from(n).min(karafuda_pool.len())`。
  - `karafuda.fixed_count == None`（割合モード）のとき、`karafuda.preset == KarafudaPreset::None` なら `0`、それ以外は：
    1. `ratio = match preset { Custom => ratio_percent, other => other.default_ratio_percent() }`
    2. `desired = (target_pool.len() * usize::from(ratio) + 50) / 100`
    3. `capped = karafuda.max_count.map_or(desired, |m| desired.min(usize::from(m)))`
    4. `actual_karafuda = capped.min(karafuda_pool.len())`
  - **全 5 色選択時・空札色未選択時エッジケース**: `karafuda_pool.is_empty()` のため `actual_karafuda = 0` とし、`karafuda.enabled == true` ならエラーにせず安全開始して `karafuda_pool_empty = true` と日本語 `notice` を設定する。
- **空札混入開始タイミング（`activate_below_remaining: Option<u32>`）と厳格型区別・シャッフル**:
  - `activate_below_remaining` は `None`（最初から混入）または `Some(threshold)`（`2..=100`、対象色の残り本札が `threshold` 枚を切った［残り `threshold - 1` 枚以下になった］終盤区間から混入開始）。範囲外（`<= 1` または `> 100`）は `AppError::InvalidSettings`。
  - `Some(threshold)` かつ `2 <= threshold <= target_pool.len()` の場合：
    - `endgame_target_count = threshold - 1`、`safe_target_count = target_pool.len() - endgame_target_count`。
    - 序盤安全区間：シャッフル済み本札の先頭 `safe_target_count` 枚を配置（空札 0 枚）。
    - 終盤お手つき解禁区間：残り本札 `endgame_target_count` 枚と空札 `actual_karafuda` 枚を混入する。場に本札が 0 枚の状態で空札を読む不自然さを防ぐため、**最終 1 枚は必ず本札 (`CardRole::Target`) に固定**し、その直前に残り `(endgame_target_count - 1)` 枚の本札＋空札 `actual_karafuda` 枚をシャッフル配置する。
  - `None` または `threshold > target_pool.len()` の場合（最初から混入）：
    - 空札がある場合も同様に最終 1 枚を本札 (`CardRole::Target`) に固定し、残りの本札＋空札を `domain::shuffle_slice`（`rand 0.10`）で重複ゼロシャッフルして `sequence_number = 1..=total` を付与する。
- **動的決まり字（`dynamic_kimariji`）**:
  - 選択中色セットの全ターゲット札（空札の場合は当該空札自身も含む）の `kami.modern_kana.concat()`（`Vec<char>`）同士で最長共通接頭辞長 `max_lcp` を求め、先頭 `(max_lcp + 1).min(chars.len())` 文字を算出する。

---

## 4. IPC 契約（Tauri v2 全 10 コマンド & 1 イベント）

### 4.1 Serde・バイナリ応答・引数変換規約

- すべての構造体・列挙体は `#[serde(rename_all = "camelCase")]`。
- `AudioClipTarget`: `#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]`
  - `{"kind": "poem", "voice": "metan", "poemId": 1, "part": "kami"}`
  - `{"kind": "joka", "voice": "zundamon", "part": "shimo"}`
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

- **`embedded`（デフォルト・内蔵 VOICEVOX 音声オン／話者: `settings.speech.voice` [`metan` | `zundamon`]）**:
  1. `ipc.getAudioClip({ kind: "poem", voice: speech.voice, poemId, part: "kami" })`（または `joka`）で `ArrayBuffer` を取得し、`new Blob([buf], { type: audioMeta.mimeType })` → `URL.createObjectURL(blob)` でローカル `blob:` URL を生成する。
  2. `HTMLAudioElement` へ以下を設定して再生する：
     - **`audio.preservesPitch = true`**（声の高さ・ピッチを維持したまま速度変更！）
     - **`audio.playbackRate = speech.playbackRate`**（`0.60〜1.80`、スライダー操作時に **再生中の `HTMLAudioElement` へ即座にリアルタイム反映**！）
     - **`audio.volume = speech.volume`**（`0.0〜1.0`、リアルタイム反映）
  3. 再生シーケンス（世代トークンで競合・中断を完全ガード）：
     - `readingKami`（上の句再生）
     - `pauseKamiToShimo`（`kamiToShimoPauseMs` 待機）
     - `readingShimoFirst`（下の句 1 回目再生）
     - `repeatShimo === true` なら `pauseShimoRepeat`（`repeatShimoPauseMs` 待機）→ `readingShimoSecond`（下の句 2 回目再生）
     - `completed` → `autoAdvance === true` なら `nextCardPauseMs` 待機後に `ipc.nextCard()` を呼び出して自動進行
  4. **リソース解放**: クリップ切替・停止・リセット・コンポーネントアンマウント時に必ず `audio.pause()`、タイマー解除、`URL.revokeObjectURL(url)` を実行する。
  5. **試し聴き**: 現在選択中の話者 (`speech.voice`) で序歌の上の句 (`{ kind: "joka", voice: speech.voice, part: "kami" }`) を現在の `playbackRate` / `volume` で再生して即座に確認可能。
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
