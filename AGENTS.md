# AGENTS.md — 五色百人一首 詠み人 プロジェクト開発・品質規約

本リポジトリは、Windows向け **完全アプリ内完結・事前合成VOICEVOX音声コンパイル埋め込み単体ポータブル `.exe`** アプリ「五色百人一首 詠み人」（Tauri v2 以上 + Rust + React + TypeScript + Vite）の実装規約を定める。
全エージェント（および人間開発者）は、LLM生成コードに特有の崩れ（型緩和・契約ズレ・記憶頼みのデータ誤り・モック残存・外部CDNや実行時外部プロセス依存の混入）を防ぐため、本規約を厳守すること。

---

## 1. 実行環境・コマンド規約（Windows）

- シェルは **PowerShell 5.1 以上**（Windows PowerShell 5.1 および PowerShell 7 以降互換）を前提とする。`&&` / `||` は使わず、`;` と `if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }` を使用する。
- PowerShell の ExecutionPolicy で `npm.ps1` / `npx.ps1` がブロックされるため、必ず **`npm.cmd`** / **`npx.cmd`** を使用する。
- 標準検証コマンド（リポジトリルートにて実行）：
  - フロントエンド型検査: `npx.cmd tsc --noEmit; npx.cmd tsc -p tsconfig.node.json --noEmit`
  - フロントエンド Lint: `npm.cmd run lint`
  - フロントエンド単体テスト: `npm.cmd test`
  - フロントエンド本番ビルド: `npm.cmd run build`
  - Rust 型・Lint・テスト: `Set-Location src-tauri; cargo check --all-targets; cargo clippy --all-targets -- -D warnings; cargo test`
  - 内蔵音声全数品質検証: `python scripts/bake-audio.py --verify-only`
  - 統合品質・契約整合・LLM不正防止・プライバシー監査: `npm.cmd run check:integrity`
  - 統合監査（全 Git コミット履歴プライバシー含む）: `npm.cmd run check:integrity:history`
  - 単体ポータブル `.exe` ビルド: `npm.cmd run tauri:build:portable`（出力: `src-tauri/target/release/goshiki-hyakunin-isshu.exe` および自動コピー先 `release/五色百人一首_詠み人.exe`）
  - ポータブル `.exe` バイナリ検証: `npm.cmd run check:integrity:exe`

---

## 2. Rust 側 LLM 崩れ防止ルール（`src-tauri/`）

1. **Cargo Lints / Clippy 設定による機械的強制**:
   - `src-tauri/Cargo.toml` の `[lints]` および `src-tauri/clippy.toml` で以下を `forbid` / `deny` としている。これらを緩めてはならない：
     - `unsafe_code = "forbid"` / `undocumented_unsafe_blocks = "deny"`
     - `dead_code = "deny"` / `unreachable_code = "deny"` / `unreachable_patterns = "deny"` / `unused_must_use = "deny"`
     - `clippy::all = "deny"` / `clippy::pedantic = "warn"`
     - `clippy::allow_attributes = "deny"` / `clippy::allow_attributes_without_reason = "deny"`（`#[allow(...)]` によるルール回避を全面禁止）
     - `clippy::unwrap_used = "deny"` / `clippy::expect_used = "deny"` / `clippy::unwrap_in_result = "deny"`
     - `clippy::panic = "deny"` / `clippy::panic_in_result_fn = "deny"`
     - `clippy::indexing_slicing = "deny"` / `clippy::string_slice = "deny"`
     - `clippy::todo = "deny"` / `clippy::unimplemented = "deny"` / `clippy::unreachable = "deny"`
     - `clippy::exit = "deny"` / `clippy::mem_forget = "deny"` / `clippy::let_underscore_must_use = "deny"` / `clippy::as_underscore = "deny"` / `clippy::fallible_impl_from = "deny"` / `clippy::empty_drop = "deny"`
     - `clippy::disallowed_types = "deny"` / `clippy::disallowed_methods = "deny"`（`std::process::Command`, `std::net::{TcpStream, TcpListener, UdpSocket}`, `std::process::abort`, `std::mem::forget` を禁止）
     - `clippy::dbg_macro = "deny"` / `clippy::print_stdout = "deny"` / `clippy::print_stderr = "deny"`
2. **`unwrap` / `expect` / `panic!` の本番コード全面禁止**:
   - すべての失敗し得る操作は `Result<T, AppError>` を返し、`?` または明示的なエラー変換で処理する。
   - テストモジュール（`#[cfg(test)]`）のみ、`src-tauri/clippy.toml` の `allow-unwrap-in-tests = true` / `allow-expect-in-tests = true` / `allow-indexing-slicing-in-tests = true` / `allow-panic-in-tests = true` により利用可能とする（本番コードへの `#[allow(...)]` / `#[expect(...)]` 混入は禁止）。
3. **`unsafe` 全面禁止・実行時外部依存ゼロ**:
   - 全 Rust コードで `unsafe_code = "forbid"` を維持し、`unsafe` ブロックは 0 箇所とする。
   - 実行時の外部 HTTP 通信（VOICEVOX サーバー接続、`reqwest`）、Windows 音声 API（WinRT / SAPI、`windows` クレート）、ネイティブ音声再生クレート（`rodio`）、外部プロセス起動（`Command::new("powershell")` / `cmd.exe` 等）は **全面禁止**。
   - 音声は開発ビルド時に事前合成した 3 話者（四国めたん・ずんだもん・波音リツ）×2 読み上げスタイル（丁寧読み・競技リズム［波音リツ歌唱専用モデル／波音リツ教師ハミング合成］）×各 202 本＝全 1,212 クリップ（100首×上下句＋序歌上下句）を `src-tauri/src/audio_assets.rs` にて `include_bytes!` でコンパイル時埋め込みし、`get_audio_clip` コマンドで `tauri::ipc::Response`（バイナリ）として供給する。
4. **レイヤー分離**:
   - `src-tauri/src/domain/`: 純粋なドメインモデル・状態遷移・デッキ生成・お手つき札（空札）制御・動的決まり字計算。**`tauri` クレート・I/O に依存してはならない**（単体 `cargo test` で完全に検証可能にする）。
   - `src-tauri/src/data/`: 100首データ・序歌データ（現代語訳 `modern_translation` を含む）・データ完全性テストのみ。副作用・状態を持たない。
   - `src-tauri/src/audio_assets.rs`: `include_bytes!` による 3 話者×2 スタイル×202＝全 1,212 音声クリップ埋め込み・メタデータ（`EmbeddedAudioMeta` / VOICEVOX 3 話者合算クレジット含む）・バイナリ検証テストのみ。
   - `src-tauri/src/lib.rs`: Tauri コマンドハンドラ（全 10 コマンド）・`AppState`・イベント発行（薄いアダプタ層）。
5. **Serde / Tauri IPC 契約**:
   - すべての公開ドメイン構造体・列挙体は `#[serde(rename_all = "camelCase")]` を付与する。
   - `AudioClipTarget` は `#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]` とし、`Poem` / `Joka` 双方に `style: ReadingStyle` を必須とする。
   - `AppError` は `#[serde(tag = "code", rename_all = "camelCase")]` による判別共用体とし、文字列エラーを返さない。
   - Tauri v2 以降の `#[tauri::command]` の引数名（Rust 側 `snake_case`）は JS 側 `invoke()` では自動的に **`camelCase`** へ変換される。引数名を変更してはならない。
6. **空札（お手つき）と境界条件の厳格扱い**:
   - 本札と空札は必ず `CardRole::Target` / `CardRole::Karafuda` で厳格に区別し、空札の出どころは `DrawnCard.karafuda_source: Option<KarafudaSource>`（`UnselectedColor` / `AlreadyRead`）で明示する（`bool` フラグや暗黙の ID 判定は禁止）。
   - お手つき札は事前ノルマ制を廃し、**各ドローごとの独立確率抽選**（`KarafudaSettings.probability_percent: 0..=80`、`KARAFUDA_PROBABILITY_MAX = 80`）と 1 試合の上限枚数（`KarafudaSettings.max_count: Option<u8>` [`0..=100`]）で制御する。
   - `KarafudaSettings.allowed_colors`（`None`: 自動［未選択色すべて］ / `Some(colors)`: 指定色のみ［空配列可］）で未選択色の空札候補を任意指定でき、本札色と重複する色はドメイン・UI の両方で自動除外する。未選択色プール（自動・色指定とも）は 1 周使い切った時点で試合開始時のマスタープールから自動再セットし、枯渇によって完全独立確率が崩れないようにする（直前と同一歌の連続は除外）。
   - `KarafudaSettings.include_already_read`（デフォルト `false`）を有効にすると、既に詠み終えた本札もお手つき候補（`KarafudaSource::AlreadyRead`）に含められる。未使用かつ直前でない既読本札を使い切った時点で再利用済み履歴を自動リセットし、未選択色プールと独立して枯渇を防ぐ（全 5 色選択＋既読本札 ON の 1〜2 枚目は連続防止のため本札、3 枚目以降はずっと完全確率を維持）。
   - `KarafudaSettings.activate_below_remaining`（`None` または `2..=100`）で「残り本札が指定枚数を切ってから（残り `N - 1` 枚以下）お手つき抽選開始」を厳密に制御し、**最後の本札を読み終えた時点で即座に `SessionPhase::Finished` へ遷移**する（場に本札 0 枚で空札を読む状態を起こさない）。
   - `GameSettings.include_joka` のデフォルトは `false`（序歌なし）とする。
   - 全 5 色選択時や空札指定色が空（かつ `include_already_read == false`）の状態で空札が有効でも、パニック・ゼロ除算・重複混入を起こさず安全に開始し、`karafuda_pool_empty: true` と適切な `notice` を返す。

---

## 3. TypeScript / React 側 LLM 崩れ防止ルール（`src/`）

1. **TypeScript 厳格設定（`tsconfig.json` / `tsconfig.node.json`）**:
   - `strict: true`、`noUncheckedIndexedAccess: true`、`exactOptionalPropertyTypes: true`、`noImplicitOverride: true`、`noImplicitReturns: true`、`noFallthroughCasesInSwitch: true`、`noUnusedLocals: true`、`noUnusedParameters: true`、`allowUnreachableCode: false`、`allowUnusedLabels: false` を維持し、緩和してはならない。
2. **ESLint 厳格ルール（`eslint.config.js`）**:
   - `linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "error" }`（インライン `eslint-disable` によるルール回避を全面禁止）。
   - `any` 禁止（`@typescript-eslint/no-explicit-any` / `no-unsafe-*`）、非 null 断定禁止（`@typescript-eslint/no-non-null-assertion`）。
   - `@ts-ignore` / `@ts-nocheck` / `@ts-expect-error` 全面禁止（`@typescript-eslint/ban-ts-comment`）。
   - 無検証の型アサーション（`value as Foo`）全面禁止（`@typescript-eslint/consistent-type-assertions: ["error", { assertionStyle: "never" }]`）。型絞り込みには型ガードまたは Zod スキーマを使用する（`as const` は可）。
   - 曖昧な truthy/falsy 判定禁止（`@typescript-eslint/strict-boolean-expressions`）、空関数・空 catch 禁止、動的 `delete` 禁止、非 Error throw/reject 禁止。
   - 非網羅 `switch` 禁止（`@typescript-eslint/switch-exhaustiveness-check`）、浮遊 Promise 禁止（`@typescript-eslint/no-floating-promises`）。
   - 外部通信 API（`fetch` / `XMLHttpRequest` / `WebSocket` / `EventSource`）・`eval` / `new Function`・`debugger`・テストの `.skip`/`.only`/`.todo`/`.fails` 禁止（`no-restricted-syntax`）。
   - `src/contracts/ipc.ts` 以外での `@tauri-apps/api/*` 直接 import 禁止（`no-restricted-imports`）。
3. **IPC 境界・内蔵音声再生規約**:
   - フロントエンドから `@tauri-apps/api/core` の `invoke` や `@tauri-apps/api/event` の `listen` を直接呼び出してはならない。必ず `src/contracts/ipc.ts` の `ipc`（またはテスト用 `GoshikiIpcClient` DI）を経由すること。
   - 内蔵音声の再生は WebView2 標準の `HTMLAudioElement` + `Blob` / `URL.createObjectURL` で行い、**必ず `audio.preservesPitch = true` を設定してピッチ維持リアルタイム速度変更（`0.60x〜1.80x`）を実現すること**。
   - 生成した `blob:` URL はクリップ切替・停止・アンマウント時に必ず `URL.revokeObjectURL()` で解放しメモリリークを防止すること。
   - VOICEVOX クレジット（`catalog.audioMeta.combinedCreditText`: `VOICEVOX:四国めたん / VOICEVOX:ずんだもん / VOICEVOX:波音リツ` または選択話者の `creditText`）を画面内に品良く表示すること。
   - 読み上げスタイル（`ReadingStyle`: `polite` 丁寧読み / `competitive` 競技リズム）および競技進行フロー（`CompetitiveFlow`: `single` 1首完結 / `kaeshi` 返し連読、`kaeshiPauseMs: 0..=5000`）に対応する。
4. **完全オフライン・ゼロ外部依存**:
   - `index.html`, CSS, TS/TSX に外部 CDN、Google Fonts、`http://` / `https://` 外部 URL・API 呼び出しを一切記述しない。
   - `src-tauri/tauri.conf.json` の厳格 CSP（`default-src 'self'; ... media-src 'self' blob:`）を緩和しない。
   - フォントは Windows 標準搭載の日本語システムフォント（`Yu Mincho`, `BIZ UDPMincho`, `MS PMincho`, `Yu Gothic UI`, `BIZ UDPGothic`, `Meiryo` 等）のみを指定する。
5. **モック・スタブ残存禁止**:
   - 本番コードにダミー歌データ、未接続ボタン、`TODO` / `FIXME` プレースホルダ、`console.log` デバッグ出力を残してはならない。

---

## 4. ファイル所有権マトリクス

並列開発での競合・破壊的変更を防ぐため、各担当の編集権限を以下に固定する。

| 担当エージェント | 所有ファイル・ディレクトリ | 編集制約・注意事項 |
|---|---|---|
| `architect` | `AGENTS.md`, `docs/architecture.md`, `package.json`, `tsconfig*.json`, `vite.config.ts`, `vitest.config.ts`, `eslint.config.js`, `src/contracts/*`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/build.rs`, `src-tauri/capabilities/*`, `src-tauri/icons/*`, `src-tauri/src/domain/types.rs` | 基盤・契約の確定担当。 |
| `poems-data` | `src-tauri/src/data/*`（`mod.rs`, `blue.rs`, `pink.rs`, `yellow.rs`, `green.rs`, `orange.rs`, `joka.rs` 等） | **専有所有**。`src-tauri/src/data/` 以外のファイルは編集禁止。公開関数 8 本を維持。 |
| `audio-baker` | `scripts/bake-audio.py`, `src-tauri/assets/audio/*`, `src-tauri/src/audio_assets.rs` | **専有所有**。開発時ローカル VOICEVOX から 3 話者×2 スタイル×202＝全 1,212 音声を生成・検証し、`audio_assets.rs` の公開契約（`EXPECTED_CLIP_COUNT_PER_VOICE_STYLE`, `EXPECTED_CLIP_COUNT_PER_VOICE`, `EXPECTED_TOTAL_CLIP_COUNT`, `audio_meta()`, `get_audio_clip(AudioClipTarget)`）を実装。他ディレクトリ編集禁止。 |
| `rust-engine` | `src-tauri/src/domain/*`（`types.rs` 契約維持）, `src-tauri/src/lib.rs`, `src-tauri/src/main.rs`（旧 `src-tauri/src/speech/` は削除） | `domain/types.rs` の公開型・serde 契約、および `data::*` / `audio_assets::*` 公開シグネチャを破壊しないこと。`data/` と `audio_assets.rs` / `assets/audio/` は編集禁止。 |
| `frontend` | `index.html`, `src/*`（`src/contracts/*` を除く） | `src/contracts/*` は読み取り専用。契約変更が必要な場合は必ずボードで合意を取ること。 |
| `auditor` | **読み取り専用**（全ファイル閲覧可、編集禁止） | 独立監査チェックリストに基づき検証し、事実ベースで指摘を報告する。 |

---

## 5. パブリック GitHub 公開・プライバシー保護規約（厳守）

本リポジトリは将来的に **パブリック GitHub リポジトリとして公開する** ことを前提とする。
個人情報や開発者個人のマシン環境を推測できる情報をコード・ドキュメント・監査ログ・Git コミット履歴のいずれにも残してはならない。

1. **混入全面禁止項目（追跡ファイルおよび全 Git コミット履歴で 0 件）**:
   - OS のユーザー名・アカウント名・PC ホスト名・ローカルネットワーク名
   - Windows ドライブレター付きの絶対パスや OS ホームディレクトリの絶対パス。ドキュメントやスクリプトでは必ず **リポジトリ相対パス**（例: `release/五色百人一首_詠み人.exe`）または **汎用環境変数表記**（例: `%LOCALAPPDATA%\voicevox-engine\run.exe`）のみを使用する
   - 個人のローカル作業親フォルダ名・開発支援ツール固有のディレクトリ名や内部会話 ID
   - 個人メールアドレス（Git Author/Committer は公開安全な GitHub noreply メールアドレスのみ許可）
   - API キー・アクセストークン・認証情報・`.env` ファイル・ログファイル（`.gitignore` で `.env`, `.env.*`, `*.log`, `release/`, `dist/`, `node_modules/`, `src-tauri/target/`, `src-tauri/gen/` を必ず除外）
2. **コミット前必須プライバシースキャン基準**:
   - コミット前に全追跡ファイルおよび `git log --all --format=fuller -p` に対して、ユーザー名・ホスト名・ローカル絶対パス・個人メールアドレス・シークレット類が **0 件** であることを確認する。
   - 過去コミットに機微情報やローカル絶対パスが混入した場合は、履歴上からも物理的に除去（クリーン再構築）する。

---

## 6. 独立監査チェックリスト（`auditor` 必須確認項目）

最終統合完了時に、以下全項目をコマンド実行と静的検査で確認すること：

1. **ビルド・Lint・テスト全通過**:
   - [ ] `npx.cmd tsc --noEmit` および `npx.cmd tsc -p tsconfig.node.json --noEmit` がエラー 0 件
   - [ ] `npm.cmd run lint` がエラー 0 件・警告 0 件
   - [ ] `npm.cmd test` が全件 PASS
   - [ ] `npm.cmd run build` が成功し `dist/` が生成される
   - [ ] `cargo clippy --all-targets -- -D warnings` がエラー 0 件・警告 0 件
   - [ ] `cargo test` が全件 PASS（100首＋序歌の現代語訳含む全数検証・3話者×2スタイル1,212埋め込み音声検証・セッション状態遷移・お手つき確率抽選/既読本札/終盤解禁/本札完読即終了ロジック・動的決まり字を含む）
2. **型・IPC 契約一致**:
   - [ ] `src-tauri/src/domain/types.rs` の全公開型・フィールド名・enum 値が `src/contracts/types.ts` の Zod スキーマと 1:1 一致している
   - [ ] `src-tauri/src/lib.rs` の `tauri::generate_handler![...]` に登録された全 10 コマンド名・引数名（camelCase変換後）が `src/contracts/ipc.ts` と完全一致している
   - [ ] `SESSION_UPDATED_EVENT` が Rust / TS 間で完全一致している
   - [ ] フロントエンドで `src/contracts/ipc.ts` 以外から `invoke` / `listen` を直接呼んでいない
3. **100首データ正確性（`src-tauri/src/data/`）**:
   - [ ] ID `1..=100` が重複・欠番なく全 100 首存在し、TOSS 公式 5 色配分（青・ピンク・黄・緑・オレンジ各 20 首）に 100/100 一致している
   - [ ] 全 100 首 + 序歌が 5 句構造・4 表記（`kanji`, `fuda_kana`, `modern_kana`, `tts_reading`）および正確な現代語訳（`modern_translation`）で誤りなく、100 首標準決まり字が一意性テストに合格している
4. **完全アプリ内完結・事前埋め込み音声＆再生速度調整**:
   - [ ] `src-tauri/Cargo.toml` に `reqwest`, `rodio`, `windows`, `tokio` が存在せず、実行時 VOICEVOX 接続・Windows TTS・外部プロセス起動の残骸がリポジトリ全体に 0 件である
   - [ ] `src-tauri/assets/audio/{metan,zundamon,ritsu,metan_competitive,zundamon_competitive,ritsu_competitive}/` に全 1,212 ファイル（3 話者×2 スタイル×202 本）が存在し、`ffprobe` 品質検証を通過し、`src-tauri/src/audio_assets.rs` で全件 `include_bytes!` 埋め込みされている（旧直下の `assets/audio/*.ogg` 残存ゼロ）
   - [ ] `CatalogResponse.audioMeta.combinedCreditText`（`VOICEVOX:四国めたん / VOICEVOX:ずんだもん / VOICEVOX:波音リツ`）または選択話者クレジットが画面表示され、UI から四国めたん／ずんだもん／波音リツ・丁寧読み／競技リズム（1首完結／返し連読）を切替・試し聴きできる
   - [ ] 再生速度調整バー（`0.60x〜1.80x`）が `preservesPitch = true`（および `defaultPlaybackRate` 設定による `src` 代入時リセット対策）付きでリアルタイム反映され、音量・上下句間合い・返し間合い（`0〜5000ms`）・下の句 2 回読み・自動進行・音声オフ（プロンプター）・即時停止が正しく動作する
   - [ ] お手つき札（空札）の独立確率抽選（`probabilityPercent: 0..=80`、`maxCount`、`includeAlreadyRead`、終盤解禁 `activateBelowRemaining: null | 2..=100`）が序盤安全区間・本札完読即終了・ネタバレなし進捗の不変条件をすべて満たす
   - [ ] 生成した `blob:` URL が確実に `URL.revokeObjectURL` で解放されている
5. **単体ポータブル `.exe` ＆ 完全オフライン完結**:
   - [ ] `index.html` / `src/` / `dist/` / `src-tauri/src/` に外部 URL（`http://`, `https://`）が含まれていない（`tauri.conf.json` の `$schema` と Tauri ローカルプロトコル `http://ipc.localhost` / `http://asset.localhost` を除く）
   - [ ] `npm.cmd run tauri:build:portable` が成功し、フロントエンド＋100首データ＋1,212音声すべてを内包した単体 `release/五色百人一首_詠み人.exe`（元バイナリ `src-tauri/target/release/goshiki-hyakunin-isshu.exe`、`OpusHead` 1,212 個）が生成され、VOICEVOX 無し環境で単独起動クラッシュしない
   - [ ] `unsafe` / `unwrap()` / `expect()` / `panic!()` / `todo!()` / `any` / `@ts-ignore` / 無検証 `as` キャストが本番コードに残存していない
6. **パブリック GitHub 公開・プライバシー保護**:
   - [ ] 全追跡ファイルおよび全 Git コミット履歴（`git log --all --format=fuller -p`）に OS ユーザー名・PC ホスト名・ローカル絶対パス（ドライブレター付き絶対パスやホームディレクトリ絶対パス）・個人メールアドレス（`@users.noreply.github.com` 以外）・シークレット類が **0 件** である
   - [ ] `.gitignore` に `.env`, `.env.*`, `*.log`, `release/`, `dist/`, `node_modules/`, `src-tauri/target/`, `src-tauri/gen/` が含まれ、ビルド生成物が未追跡である

---

## 7. 修正・機能追加の標準開発ルーティン（必須完遂フロー）

今後すべての不具合修正・機能追加・リファクタリング・規約更新は、以下の 6 段階を省略せずに実行して完了とすること。

1. **要件・設計の事前確認**:
   - 曖昧な仕様・境界条件・デフォルト値・競合時挙動・CI 範囲がある場合は、実装に着手する前に日本語で簡潔にユーザーへ確認する。
2. **契約駆動の実装と回帰テスト追加**:
   - Rust (`src-tauri/src/domain/types.rs`) と TS (`src/contracts/types.ts`) の 1:1 同期を維持する。
   - 不具合修正は根本原因を特定して再発防止策を実装し、回帰テスト（ユニットテスト＋UI／統合テスト）を必ず追加する。
   - 厳格 lint（`src-tauri/Cargo.toml` / `src-tauri/clippy.toml` / `tsconfig*.json` / `eslint.config.js`）や `scripts/verify-repo-integrity.mjs` の緩和、および回避属性（`#[allow]` / `#[expect]` / `eslint-disable` / `@ts-ignore` / `.skip` 等）の混入は全面禁止。
3. **ローカル全検証（エラー 0 件・警告 0 件）**:
   - フロントエンド: `npx.cmd tsc --noEmit; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx.cmd tsc -p tsconfig.node.json --noEmit; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm.cmd run lint; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm.cmd test; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm.cmd run build`
   - 統合・履歴監査: `npm.cmd run check:integrity:history`
   - 音声品質検証: `python scripts/bake-audio.py --verify-only`
   - Rust: `Set-Location src-tauri; cargo fmt --all -- --check; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; cargo check --all-targets --locked; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; cargo clippy --all-targets --locked -- -D warnings; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; cargo test --locked`
4. **サブエージェントによる独立監査（必須ゲート）**:
   - 実装担当とは独立した読み取り専用サブエージェントへ監査を依頼し、全差分・エッジケース・競合／多重実行・LLM ずる抜け穴・CI 整合性・プライバシー保護を確認させる。
   - Critical / High / プライバシー違反 / 実害のある Medium 指摘はすべて修正し、再検証および再監査 **PASS** を取得してからコミットへ進む。
5. **コミット・Push・GitHub Actions CI 全パス確認**:
   - 未追跡の新規必要ファイル（ワークフロー・スクリプト・設定等）を含めて漏れなくステージングし、公開安全な Git Author（`@users.noreply.github.com`）でコミットする。
   - push 前に `npm.cmd run check:integrity:history` で全履歴プライバシー 0 件を確認して `origin/main` へ push する。
   - GitHub Actions（`.github/workflows/ci.yml`）の全ジョブ（`Frontend / Integrity / Audio Verify`・`Rust Lint / Tests / Portable EXE Build`）が全パスするまで完了を見届ける。失敗した場合は修正→再監査→再 push を行う。
6. **単体ポータブル `.exe` のローカルコンパイル＆バイナリ検証**:
   - CI 全パス後、アプリコード・設定・アセットに変更がある場合は必須で `npm.cmd run tauri:build:portable` および `npm.cmd run check:integrity:exe`（サイズ妥当性・`OpusHead=1212`）を実行して完了報告する。
   - ドキュメント追記のみでアプリ本体バイナリに差分がない場合は、CI 側のビルド＆バイナリ検証 PASS（および既存成果物の `npm.cmd run check:integrity:exe` 確認）をもってローカル再ビルドを省略可とする。
