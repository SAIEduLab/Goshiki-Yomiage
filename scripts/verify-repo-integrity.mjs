#!/usr/bin/env node
/**
 * 五色百人一首 詠み人 — 統合品質・契約整合・LLM不正防止・オフライン・プライバシー監査スクリプト
 *
 * 実行:
 *   node scripts/verify-repo-integrity.mjs
 *   node scripts/verify-repo-integrity.mjs --verify-exe
 *   node scripts/verify-repo-integrity.mjs --scan-git-history
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const VERIFY_EXE = process.argv.includes("--verify-exe");
const SCAN_GIT_HISTORY = process.argv.includes("--scan-git-history");

const errors = [];

function fail(category, message) {
  errors.push(`[${category}] ${message}`);
}

function readUtf8(relPath) {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

function listFilesRecursive(absDir) {
  if (!fs.existsSync(absDir)) {
    return [];
  }
  const results = [];
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    const full = path.join(absDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

function toPosixRel(absPath) {
  return path.relative(REPO_ROOT, absPath).split(path.sep).join("/");
}

function snakeToCamel(name) {
  return name.replace(/_([a-z0-9])/g, (_, ch) => ch.toUpperCase());
}

function stripRustComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trimStart();
      if (trimmed.startsWith("//")) {
        return "";
      }
      return line;
    })
    .join("\n");
}

/**
 * コメント除去後の Rust ソースから `#[cfg(test)] mod <name> { ... }` ブロックのみを
 * 波括弧のネストを追跡して分離する（ダミー `#[cfg(test)]` によるバイパスを防止）。
 */
function splitRustProdAndTest(source) {
  const noComments = stripRustComments(source);
  const prodParts = [];
  const testParts = [];
  const cfgTestModRe = /#\[\s*cfg\s*\(\s*test\s*\)\s*\]\s*(?:pub(?:\s*\([^)]*\))?\s+)?mod\s+[A-Za-z0-9_]+\s*\{/g;

  let cursor = 0;
  let match;
  while ((match = cfgTestModRe.exec(noComments)) !== null) {
    prodParts.push(noComments.slice(cursor, match.index));
    const openBraceIdx = noComments.indexOf("{", match.index);
    let depth = 0;
    let endIdx = noComments.length;
    for (let i = openBraceIdx; i < noComments.length; i += 1) {
      const ch = noComments[i];
      if (ch === "{") {
        depth += 1;
      } else if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          endIdx = i + 1;
          break;
        }
      }
    }
    testParts.push(noComments.slice(match.index, endIdx));
    cursor = endIdx;
    cfgTestModRe.lastIndex = endIdx;
  }
  prodParts.push(noComments.slice(cursor));
  return { prod: prodParts.join("\n"), test: testParts.join("\n") };
}

function stripTsComments(source) {
  const withoutBlocks = source.replace(/\/\*[\s\S]*?\*\//g, "");
  return withoutBlocks
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trimStart();
      if (trimmed.startsWith("//")) {
        return "";
      }
      return line;
    })
    .join("\n");
}

function stripTomlComments(source) {
  return source
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trimStart();
      return trimmed.startsWith("#") ? "" : line;
    })
    .join("\n");
}

function extractRustEnumVariants(source, enumName) {
  const re = new RegExp(`pub\\s+enum\\s+${enumName}\\s*\\{([\\s\\S]*?)\\n\\}`);
  const m = source.match(re);
  if (!m) {
    fail("contract", `Rust enum ${enumName} が見つかりません`);
    return [];
  }
  return m[1]
    .split(/\r?\n/)
    .map((line) => line.replace(/\/\/.*$/, "").trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"))
    .map((line) => {
      const vm = line.match(/^([A-Za-z0-9_]+)/);
      if (!vm) {
        return null;
      }
      const raw = vm[1];
      return raw.charAt(0).toLowerCase() + raw.slice(1);
    })
    .filter((v) => v !== null);
}

function extractRustStructFields(source, structName) {
  const re = new RegExp(`pub\\s+struct\\s+${structName}\\s*\\{([\\s\\S]*?)\\n\\}`);
  const m = source.match(re);
  if (!m) {
    fail("contract", `Rust struct ${structName} が見つかりません`);
    return [];
  }
  const fields = [];
  for (const line of m[1].split(/\r?\n/)) {
    const cleaned = line.replace(/\/\/.*$/, "").trim();
    const fm = cleaned.match(/^pub\s+([a-z0-9_]+)\s*:/);
    if (fm) {
      fields.push(snakeToCamel(fm[1]));
    }
  }
  return fields;
}

function extractTsZodEnumValues(source, schemaName) {
  const constRe = new RegExp(`export\\s+const\\s+${schemaName}\\s*=\\s*z\\.enum\\(([^)]+)\\)`);
  const m = source.match(constRe);
  if (!m) {
    fail("contract", `TS schema ${schemaName} が見つかりません`);
    return [];
  }
  const arg = m[1].trim();
  let listText = arg;
  if (/^[A-Z0-9_]+$/.test(arg)) {
    const arrRe = new RegExp(`export\\s+const\\s+${arg}\\s*=\\s*\\[([\\s\\S]*?)\\]\\s*as\\s+const`);
    const am = source.match(arrRe);
    if (!am) {
      fail("contract", `TS定数配列 ${arg} が見つかりません`);
      return [];
    }
    listText = am[1];
  }
  return [...listText.matchAll(/"([^"]+)"/g)].map((item) => item[1]);
}

function extractTsZodObjectKeys(source, schemaName) {
  const re = new RegExp(`export\\s+const\\s+${schemaName}\\s*=\\s*z\\.object\\(\\{([\\s\\S]*?)\\n\\}\\)`);
  const m = source.match(re);
  if (!m) {
    fail("contract", `TS object schema ${schemaName} が見つかりません`);
    return [];
  }
  const keys = [];
  for (const line of m[1].split(/\r?\n/)) {
    const cleaned = line.replace(/\/\/.*$/, "").trim();
    const km = cleaned.match(/^([a-zA-Z0-9_]+)\s*:/);
    if (km) {
      keys.push(km[1]);
    }
  }
  return keys;
}

function assertSameSet(category, label, rustItems, tsItems) {
  const r = [...new Set(rustItems)].sort();
  const t = [...new Set(tsItems)].sort();
  if (JSON.stringify(r) !== JSON.stringify(t)) {
    fail(category, `${label} 不一致: Rust=${JSON.stringify(r)} / TS=${JSON.stringify(t)}`);
  }
}

// 1. Rust <-> TS 契約 1:1 整合
function checkContracts() {
  const rustTypes = readUtf8("src-tauri/src/domain/types.rs");
  const tsTypes = readUtf8("src/contracts/types.ts");
  const rustLib = readUtf8("src-tauri/src/lib.rs");
  const tsIpc = readUtf8("src/contracts/ipc.ts");

  const rustEvent = rustTypes.match(/pub const SESSION_UPDATED_EVENT: &str = "([^"]+)";/);
  const tsEvent = tsTypes.match(/export const SESSION_UPDATED_EVENT = "([^"]+)" as const;/);
  if (!rustEvent || !tsEvent || rustEvent[1] !== tsEvent[1]) {
    fail("contract", `SESSION_UPDATED_EVENT 不一致: Rust=${rustEvent?.[1]} / TS=${tsEvent?.[1]}`);
  }

  const handlerBlock = rustLib.match(/tauri::generate_handler!\[([\s\S]*?)\]/);
  if (!handlerBlock) {
    fail("contract", "lib.rs に tauri::generate_handler! が見つかりません");
  } else {
    const rustCommands = handlerBlock[1]
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const tsCommands = [
      ...[...tsIpc.matchAll(/invokeValidated\(\s*"([^"]+)"/g)].map((m) => m[1]),
      ...[...tsIpc.matchAll(/invoke\(\s*"([^"]+)"/g)].map((m) => m[1]),
    ];
    assertSameSet("contract", "IPCコマンド一覧", rustCommands, tsCommands);
    if (rustCommands.length !== 10) {
      fail("contract", `期待IPCコマンド数 10 に対して ${rustCommands.length}`);
    }
  }

  const enumPairs = [
    ["Color", "ColorSchema"],
    ["EmbeddedVoiceId", "EmbeddedVoiceIdSchema"],
    ["ReadingStyle", "ReadingStyleSchema"],
    ["CompetitiveFlow", "CompetitiveFlowSchema"],
    ["AudioPart", "AudioPartSchema"],
    ["CardRole", "CardRoleSchema"],
    ["KarafudaSource", "KarafudaSourceSchema"],
    ["KarafudaPreset", "KarafudaPresetSchema"],
    ["SpeechBackendKind", "SpeechBackendKindSchema"],
    ["SessionPhase", "SessionPhaseSchema"],
    ["PlaybackStage", "PlaybackStageSchema"],
    ["ReadPart", "ReadPartSchema"],
  ];
  for (const [rustEnum, tsSchema] of enumPairs) {
    assertSameSet(
      "contract",
      `enum ${rustEnum}`,
      extractRustEnumVariants(rustTypes, rustEnum),
      extractTsZodEnumValues(tsTypes, tsSchema),
    );
  }

  const rustAppErrorVariants = extractRustEnumVariants(rustTypes, "AppError");
  const tsAppErrorVariants = [...tsTypes.matchAll(/code:\s*z\.literal\("([^"]+)"\)/g)].map(
    (m) => m[1],
  );
  assertSameSet("contract", "AppError variants", rustAppErrorVariants, tsAppErrorVariants);

  const structPairs = [
    ["KamiVerse", "KamiVerseSchema"],
    ["ShimoVerse", "ShimoVerseSchema"],
    ["Poem", "PoemSchema"],
    ["Joka", "JokaSchema"],
    ["EmbeddedVoiceProfile", "EmbeddedVoiceProfileSchema"],
    ["EmbeddedAudioMeta", "EmbeddedAudioMetaSchema"],
    ["ColorCount", "ColorCountSchema"],
    ["CatalogResponse", "CatalogResponseSchema"],
    ["KarafudaSettings", "KarafudaSettingsSchema"],
    ["SpeechSettings", "SpeechSettingsSchema"],
    ["GameSettings", "GameSettingsSchema"],
    ["DrawnCard", "DrawnCardSchema"],
    ["SessionProgress", "SessionProgressSchema"],
    ["SessionSnapshot", "SessionSnapshotSchema"],
  ];
  for (const [rustStruct, tsSchema] of structPairs) {
    assertSameSet(
      "contract",
      `struct ${rustStruct} fields`,
      extractRustStructFields(rustTypes, rustStruct),
      extractTsZodObjectKeys(tsTypes, tsSchema),
    );
  }

  checkAudioClipTargetContract(rustTypes, tsTypes);
}

function checkAudioClipTargetContract(rustTypes, tsTypes) {
  const rustEnumMatch = rustTypes.match(/pub\s+enum\s+AudioClipTarget\s*\{([\s\S]*?)\n\}/);
  if (!rustEnumMatch) {
    fail("contract", "Rust enum AudioClipTarget が見つかりません");
    return;
  }
  const tsUnionMatch = tsTypes.match(
    /export\s+const\s+AudioClipTargetSchema\s*=\s*z\.discriminatedUnion\("kind",\s*\[([\s\S]*?)\n\]\)/,
  );
  if (!tsUnionMatch) {
    fail("contract", "TS AudioClipTargetSchema が見つかりません");
    return;
  }
  const rustVariants = {};
  for (const vm of rustEnumMatch[1].matchAll(/([A-Z][A-Za-z0-9_]*)\s*\{([\s\S]*?)\}/g)) {
    const name = vm[1].charAt(0).toLowerCase() + vm[1].slice(1);
    const fields = [];
    for (const line of vm[2].split(/\r?\n/)) {
      const cleaned = line.replace(/\/\/.*$/, "").trim();
      const fm = cleaned.match(/^([a-z0-9_]+)\s*:/);
      if (fm) {
        fields.push(snakeToCamel(fm[1]));
      }
    }
    rustVariants[name] = fields;
  }
  const tsVariants = {};
  for (const vm of tsUnionMatch[1].matchAll(/z\.object\(\{([\s\S]*?)\}\)/g)) {
    const kindMatch = vm[1].match(/kind:\s*z\.literal\("([^"]+)"\)/);
    if (!kindMatch) {
      continue;
    }
    const name = kindMatch[1];
    const fields = [];
    for (const line of vm[1].split(/\r?\n/)) {
      const cleaned = line.replace(/\/\/.*$/, "").trim();
      const km = cleaned.match(/^([a-zA-Z0-9_]+)\s*:/);
      if (km && km[1] !== "kind") {
        fields.push(km[1]);
      }
    }
    tsVariants[name] = fields;
  }
  assertSameSet(
    "contract",
    "AudioClipTarget variants",
    Object.keys(rustVariants),
    Object.keys(tsVariants),
  );
  for (const variant of Object.keys(rustVariants)) {
    if (tsVariants[variant]) {
      assertSameSet(
        "contract",
        `AudioClipTarget::${variant} fields`,
        rustVariants[variant],
        tsVariants[variant],
      );
    }
  }
}

// 2. 厳格Lint・TSConfig設定の緩和防止（コメント除外＋行アンカー検証）
function checkGuardrailConfigs() {
  const cargoTomlActive = stripTomlComments(readUtf8("src-tauri/Cargo.toml"));
  const requiredCargoEntries = [
    /^\s*unsafe_code\s*=\s*"forbid"\s*$/m,
    /^\s*dead_code\s*=\s*"deny"\s*$/m,
    /^\s*unreachable_code\s*=\s*"deny"\s*$/m,
    /^\s*unreachable_patterns\s*=\s*"deny"\s*$/m,
    /^\s*unused_imports\s*=\s*"deny"\s*$/m,
    /^\s*unused_variables\s*=\s*"deny"\s*$/m,
    /^\s*unused_must_use\s*=\s*"deny"\s*$/m,
    /^\s*allow_attributes\s*=\s*"deny"\s*$/m,
    /^\s*allow_attributes_without_reason\s*=\s*"deny"\s*$/m,
    /^\s*unwrap_used\s*=\s*"deny"\s*$/m,
    /^\s*expect_used\s*=\s*"deny"\s*$/m,
    /^\s*unwrap_in_result\s*=\s*"deny"\s*$/m,
    /^\s*panic\s*=\s*"deny"\s*$/m,
    /^\s*panic_in_result_fn\s*=\s*"deny"\s*$/m,
    /^\s*todo\s*=\s*"deny"\s*$/m,
    /^\s*unimplemented\s*=\s*"deny"\s*$/m,
    /^\s*unreachable\s*=\s*"deny"\s*$/m,
    /^\s*indexing_slicing\s*=\s*"deny"\s*$/m,
    /^\s*string_slice\s*=\s*"deny"\s*$/m,
    /^\s*exit\s*=\s*"deny"\s*$/m,
    /^\s*mem_forget\s*=\s*"deny"\s*$/m,
    /^\s*let_underscore_must_use\s*=\s*"deny"\s*$/m,
    /^\s*as_underscore\s*=\s*"deny"\s*$/m,
    /^\s*fallible_impl_from\s*=\s*"deny"\s*$/m,
    /^\s*empty_drop\s*=\s*"deny"\s*$/m,
    /^\s*undocumented_unsafe_blocks\s*=\s*"deny"\s*$/m,
    /^\s*disallowed_types\s*=\s*"deny"\s*$/m,
    /^\s*disallowed_methods\s*=\s*"deny"\s*$/m,
    /^\s*dbg_macro\s*=\s*"deny"\s*$/m,
    /^\s*print_stdout\s*=\s*"deny"\s*$/m,
    /^\s*print_stderr\s*=\s*"deny"\s*$/m,
  ];
  for (const re of requiredCargoEntries) {
    if (!re.test(cargoTomlActive)) {
      fail("guardrail", `src-tauri/Cargo.toml から必須lint設定が欠落/緩和されています: ${re}`);
    }
  }

  const bannedCrates = ["reqwest", "rodio", "windows", "tokio", "ureq", "hyper", "curl"];
  for (const crate of bannedCrates) {
    const depRe = new RegExp(`(?:^\\s*${crate}\\s*=|package\\s*=\\s*"${crate}")`, "m");
    if (depRe.test(cargoTomlActive)) {
      fail("guardrail", `src-tauri/Cargo.toml に禁止クレートが含まれています: ${crate}`);
    }
  }

  const clippyTomlPath = path.join(REPO_ROOT, "src-tauri/clippy.toml");
  if (!fs.existsSync(clippyTomlPath)) {
    fail("guardrail", "src-tauri/clippy.toml が存在しません");
  } else {
    const clippyToml = stripTomlComments(readUtf8("src-tauri/clippy.toml"));
    for (const sym of [
      "std::process::Command",
      "std::net::TcpStream",
      "std::net::TcpListener",
      "std::net::UdpSocket",
    ]) {
      if (!clippyToml.includes(sym)) {
        fail("guardrail", `src-tauri/clippy.toml に禁止シンボルがありません: ${sym}`);
      }
    }
  }

  for (const tsConfigFile of ["tsconfig.json", "tsconfig.node.json"]) {
    const cfg = JSON.parse(readUtf8(tsConfigFile));
    const co = cfg.compilerOptions ?? {};
    for (const flag of [
      "strict",
      "noUncheckedIndexedAccess",
      "exactOptionalPropertyTypes",
      "noImplicitOverride",
      "noImplicitReturns",
      "noPropertyAccessFromIndexSignature",
      "noUnusedLocals",
      "noUnusedParameters",
      "noFallthroughCasesInSwitch",
      "forceConsistentCasingInFileNames",
    ]) {
      if (co[flag] !== true) {
        fail("guardrail", `${tsConfigFile} の ${flag} が true ではありません`);
      }
    }
    if (co.allowUnreachableCode !== false || co.allowUnusedLabels !== false) {
      fail("guardrail", `${tsConfigFile} で到達不能コード/未使用ラベルが禁止されていません`);
    }
  }

  const eslintActive = stripTsComments(readUtf8("eslint.config.js"));
  for (const token of [
    "noInlineConfig: true",
    "no-explicit-any",
    "no-non-null-assertion",
    "consistent-type-assertions",
    "ban-ts-comment",
    "strict-boolean-expressions",
    "no-floating-promises",
    "no-restricted-imports",
    "no-restricted-syntax",
  ]) {
    if (!eslintActive.includes(token)) {
      fail("guardrail", `eslint.config.js から必須ルールが欠落しています: ${token}`);
    }
  }
}

// 3. Rust / TS / CSS ソースコード内のLLMずる・怠慢・チート・外部依存スキャン
function checkSourceShortcuts() {
  const rustFiles = [
    ...listFilesRecursive(path.join(REPO_ROOT, "src-tauri/src")).filter((f) => f.endsWith(".rs")),
    path.join(REPO_ROOT, "src-tauri/build.rs"),
  ].filter((f) => fs.existsSync(f));

  const rustProdBanned = [
    { re: /\bunsafe\b/, label: "unsafe キーワード" },
    { re: /\.unwrap\s*\(/, label: "unwrap()" },
    { re: /\.expect\s*\(/, label: "expect()" },
    { re: /\bpanic!\s*\(/, label: "panic!()" },
    { re: /\bpanic_any\s*\(/, label: "panic_any()" },
    { re: /\btodo!\s*\(/, label: "todo!()" },
    { re: /\bunimplemented!\s*\(/, label: "unimplemented!()" },
    { re: /\bunreachable!\s*\(/, label: "unreachable!()" },
    { re: /\bdbg!\s*\(/, label: "dbg!()" },
    { re: /\bprintln!\s*\(/, label: "println!()" },
    { re: /\beprintln!\s*\(/, label: "eprintln!()" },
    { re: /#!?\[\s*(allow|expect)\s*\(/, label: "allow/expect属性によるlint回避" },
    { re: /#!?\[\s*cfg_attr\s*\[?[\s\S]{0,120}\b(allow|expect)\s*\(/, label: "cfg_attr によるlint回避" },
    { re: /\bCommand::new\b/, label: "外部プロセス起動" },
    { re: /\bprocess::exit\b/, label: "std::process::exit 呼び出し" },
    { re: /\bprocess::abort\b/, label: "std::process::abort 呼び出し" },
    { re: /\bmem::forget\b/, label: "std::mem::forget 呼び出し" },
    { re: /\b(TODO|FIXME|HACK)\b/, label: "未完了マーカー" },
    { re: /https?:\/\//i, label: "外部URL" },
  ];

  for (const file of rustFiles) {
    const rel = toPosixRel(file);
    const raw = fs.readFileSync(file, "utf8");
    const { prod, test } = splitRustProdAndTest(raw);

    for (const rule of rustProdBanned) {
      if (rule.re.test(prod)) {
        fail("rust-audit", `${rel}: 本番コードに ${rule.label} を検出`);
      }
    }

    if (rel.startsWith("src-tauri/src/domain/")) {
      for (const domRule of [
        { re: /\btauri::/, label: "domain層のtauri依存" },
        { re: /\bstd::fs\b/, label: "domain層のファイルI/O" },
        { re: /\bstd::net\b/, label: "domain層のネットワーク依存" },
        { re: /\bstd::process\b/, label: "domain層のプロセス依存" },
      ]) {
        if (domRule.re.test(prod)) {
          fail("architecture", `${rel}: ${domRule.label} を検出`);
        }
      }
    }

    if (/#\[\s*ignore\b/.test(test)) {
      fail("test-quality", `${rel}: #[ignore] でスキップされたテストを検出`);
    }
    if (/\bassert!\s*\(\s*true\s*\)/.test(test)) {
      fail("test-quality", `${rel}: 恒真アサーション assert!(true) を検出`);
    }
  }

  const tsFiles = listFilesRecursive(path.join(REPO_ROOT, "src")).filter((f) =>
    /\.(ts|tsx)$/.test(f),
  );
  const tsBannedAll = [
    { re: /\beslint-disable\b/, label: "eslint-disable" },
    { re: /\beslint-enable\b/, label: "eslint-enable" },
    { re: /@ts-(ignore|nocheck|expect-error)\b/, label: "@ts-ignore系抑制コメント" },
    { re: /\b(TODO|FIXME|HACK)\b/, label: "未完了マーカー" },
    { re: /\bconsole\.log\s*\(/, label: "console.log()" },
    { re: /\bdebugger\b/, label: "debugger文" },
  ];

  let testFileCount = 0;
  for (const file of tsFiles) {
    const rel = toPosixRel(file);
    const raw = fs.readFileSync(file, "utf8");
    const isTest = /\.test\.(ts|tsx)$/.test(rel);

    for (const rule of tsBannedAll) {
      if (rule.re.test(raw)) {
        fail("ts-audit", `${rel}: ${rule.label} を検出`);
      }
    }

    if (rel !== "src/contracts/ipc.ts" && /@tauri-apps\/api/.test(raw)) {
      fail("architecture", `${rel}: src/contracts/ipc.ts 以外からの @tauri-apps/api 直接参照を検出`);
    }

    const codeOnly = stripTsComments(raw);
    if (!isTest && /https?:\/\//i.test(codeOnly)) {
      fail("offline", `${rel}: 外部URL (http/https) を検出`);
    }

    if (isTest) {
      testFileCount += 1;
      if (/\b(it|test|describe)(?:\.concurrent)?\.(skip|only|todo|fails|skipIf|runIf)\s*\(/.test(codeOnly)) {
        fail("test-quality", `${rel}: スキップ/限定/TODOテストを検出`);
      }
      if (!/\bexpect\s*\(/.test(codeOnly)) {
        fail("test-quality", `${rel}: expect() アサーションが1件も存在しません`);
      }
      if (
        /\bexpect\s*\(\s*(true|false|\d+)\s*\)\s*\.\s*(toBe|toEqual|toStrictEqual)\s*\(\s*\1\s*\)/.test(
          codeOnly,
        ) ||
        /\bexpect\s*\(\s*true\s*\)\s*\.\s*toBeTruthy\s*\(\s*\)/.test(codeOnly) ||
        /\bexpect\s*\(\s*false\s*\)\s*\.\s*toBeFalsy\s*\(\s*\)/.test(codeOnly)
      ) {
        fail("test-quality", `${rel}: 恒真ダミーアサーションを検出`);
      }
      const itBlocks = [...codeOnly.matchAll(/\b(?:it|test)\s*\(\s*["'`][^"'`]+["'`]\s*,\s*(?:async\s*)?\([^)]*\)\s*=>\s*\{/g)];
      for (const m of itBlocks) {
        const openIdx = codeOnly.indexOf("{", m.index);
        let depth = 0;
        let endIdx = codeOnly.length;
        for (let i = openIdx; i < codeOnly.length; i += 1) {
          if (codeOnly[i] === "{") {
            depth += 1;
          } else if (codeOnly[i] === "}") {
            depth -= 1;
            if (depth === 0) {
              endIdx = i + 1;
              break;
            }
          }
        }
        const body = codeOnly.slice(openIdx, endIdx);
        if (!/\bexpect\s*\(/.test(body)) {
          fail("test-quality", `${rel}: expect() を含まないテストケースを検出`);
        }
      }
    }
  }
  if (testFileCount === 0) {
    fail("test-quality", "src/ 配下にテストファイルが見つかりません");
  }

  const cssFiles = listFilesRecursive(path.join(REPO_ROOT, "src")).filter((f) =>
    f.endsWith(".css"),
  );
  for (const file of cssFiles) {
    const rel = toPosixRel(file);
    const content = fs.readFileSync(file, "utf8");
    if (/https?:\/\//i.test(content)) {
      fail("offline", `${rel}: CSS内に外部URLを検出`);
    }
  }
}

// 4. オフライン・CSP・音声アセット整合
function checkOfflineAndAssets() {
  const indexHtml = readUtf8("index.html");
  if (/https?:\/\//i.test(indexHtml)) {
    fail("offline", "index.html に外部URLが含まれています");
  }

  const tauriConf = JSON.parse(readUtf8("src-tauri/tauri.conf.json"));
  const csp = String(tauriConf?.app?.security?.csp ?? "");
  if (!csp.includes("default-src 'self'") || !csp.includes("media-src 'self' blob:")) {
    fail("security", `tauri.conf.json の厳格CSPが損なわれています: ${csp}`);
  }
  if (csp.includes("unsafe-eval") || csp.includes("https:") || csp.includes(" *")) {
    fail("security", `tauri.conf.json のCSPに危険な許可が混入しています: ${csp}`);
  }

  const audioRoot = path.join(REPO_ROOT, "src-tauri/assets/audio");
  const rootOggs = fs
    .readdirSync(audioRoot, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith(".ogg"));
  if (rootOggs.length > 0) {
    fail("assets", `src-tauri/assets/audio/ 直下に旧音声ファイルが残存しています: ${rootOggs.length}件`);
  }
  const expectedAudioBanks = [
    "metan",
    "zundamon",
    "ritsu",
    "metan_competitive",
    "zundamon_competitive",
    "ritsu_competitive",
  ];
  let totalOggCount = 0;
  for (const bank of expectedAudioBanks) {
    const dir = path.join(audioRoot, bank);
    if (!fs.existsSync(dir)) {
      fail("assets", `src-tauri/assets/audio/${bank}/ が存在しません`);
      continue;
    }
    const oggs = fs.readdirSync(dir).filter((n) => n.endsWith(".ogg"));
    if (oggs.length !== 202) {
      fail("assets", `src-tauri/assets/audio/${bank}/ の音声数が202ではありません: ${oggs.length}`);
    }
    totalOggCount += oggs.length;
  }
  if (totalOggCount !== 1212) {
    fail("assets", `音声アセット総数が1212ではありません: ${totalOggCount}`);
  }
}

// 5. プライバシー・.gitignore 保護（追跡ファイル + 未追跡新規ファイル + Git履歴全文）
function scanTextForPrivacy(label, content) {
  // 汎用ドライブレター絶対パス検出（URLスキームや正規表現文字クラス等を除外）
  const absWinPathRe = /(?:^|[\s"'`(=,;])([A-Za-z]:\\[^\s"'`<>|*?]+|[A-Za-z]:\/(?:Users|Program Files|Windows|Temp|home|Desktop|Documents|Downloads)\b)/i;
  const absUnixHomeRe = /(?:^|[\s"'`(])\/(?:Users|home)\/[A-Za-z0-9._-]+/;
  const emailRe = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
  const secretRe = /\b(?:ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9]{20,})\b/;

  if (absWinPathRe.test(content)) {
    fail("privacy", `${label}: Windowsローカル絶対パスらしき記述を検出`);
  }
  if (absUnixHomeRe.test(content)) {
    fail("privacy", `${label}: Unixホームディレクトリ絶対パスらしき記述を検出`);
  }
  if (secretRe.test(content)) {
    fail("privacy", `${label}: APIキー/トークンらしき文字列を検出`);
  }
  const emails = content.match(emailRe) ?? [];
  for (const email of emails) {
    const lower = email.toLowerCase();
    if (
      !lower.endsWith("@users.noreply.github.com") &&
      !lower.endsWith("@example.com") &&
      !/@\d+x\.(png|jpg|jpeg|webp)$/.test(lower)
    ) {
      fail("privacy", `${label}: メールアドレスらしき記述を検出 (${email})`);
    }
  }
}

function checkPrivacyAndGitignore() {
  const gitignore = readUtf8(".gitignore");
  for (const entry of [
    ".env",
    ".env.*",
    "*.log",
    "release/",
    "dist/",
    "node_modules/",
    "src-tauri/target/",
    "src-tauri/gen/",
  ]) {
    if (!gitignore.split(/\r?\n/).some((line) => line.trim() === entry)) {
      fail("privacy", `.gitignore に必須エントリがありません: ${entry}`);
    }
  }

  const tracked = execFileSync("git", ["ls-files"], { cwd: REPO_ROOT, encoding: "utf8" })
    .split(/\r?\n/)
    .filter((f) => f.length > 0);
  const untracked = execFileSync(
    "git",
    ["ls-files", "--others", "--exclude-standard"],
    { cwd: REPO_ROOT, encoding: "utf8" },
  )
    .split(/\r?\n/)
    .filter((f) => f.length > 0);

  for (const rel of new Set([...tracked, ...untracked])) {
    if (/\.(ogg|png|ico|jpg|jpeg|webp|woff2?|lock)$/i.test(rel)) {
      continue;
    }
    const abs = path.join(REPO_ROOT, rel);
    if (!fs.existsSync(abs)) {
      continue;
    }
    scanTextForPrivacy(rel, fs.readFileSync(abs, "utf8"));
  }

  if (SCAN_GIT_HISTORY) {
    const authors = execFileSync(
      "git",
      ["log", "--all", "--format=%ae%n%ce"],
      { cwd: REPO_ROOT, encoding: "utf8" },
    )
      .split(/\r?\n/)
      .filter((s) => s.length > 0);
    for (const mail of new Set(authors)) {
      if (!mail.toLowerCase().endsWith("@users.noreply.github.com")) {
        fail("privacy-history", `Git履歴に非noreplyメールアドレスを検出: ${mail}`);
      }
    }
    const historyDump = execFileSync(
      "git",
      ["log", "--all", "--format=fuller", "-p", "--", ".", ":!*.ogg", ":!*.png", ":!*.ico"],
      { cwd: REPO_ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    );
    scanTextForPrivacy("git-history", historyDump);
  }
}

// 6. オプション: ポータブル exe バイナリ検証
function checkPortableExe() {
  const exePath = path.join(REPO_ROOT, "release", "五色百人一首_詠み人.exe");
  if (!fs.existsSync(exePath)) {
    fail("exe", "release/五色百人一首_詠み人.exe が存在しません");
    return;
  }
  const stat = fs.statSync(exePath);
  if (stat.size < 10 * 1024 * 1024 || stat.size > 100 * 1024 * 1024) {
    fail("exe", `ポータブルexeのサイズが想定外です: ${stat.size} bytes`);
  }
  const buf = fs.readFileSync(exePath);
  const needle = Buffer.from("OpusHead");
  let count = 0;
  let pos = 0;
  while ((pos = buf.indexOf(needle, pos)) !== -1) {
    count += 1;
    pos += needle.length;
  }
  if (count !== 1212) {
    fail("exe", `埋め込み OpusHead 数が期待値 1212 と一致しません: ${count}`);
  } else {
    console.log(`[exe] OK: ${stat.size} bytes, OpusHead=${count}`);
  }
}

checkContracts();
checkGuardrailConfigs();
checkSourceShortcuts();
checkOfflineAndAssets();
checkPrivacyAndGitignore();
if (VERIFY_EXE) {
  checkPortableExe();
}

if (errors.length > 0) {
  console.error("リポジトリ品質・監査チェックに失敗しました:");
  for (const err of errors) {
    console.error("  -", err);
  }
  process.exit(1);
}

console.log(
  `[integrity] PASS: 契約整合・LLM不正防止・オフライン・音声アセット(1212)・プライバシー検査すべて合格${
    VERIFY_EXE ? " (+ ポータブルexe検証)" : ""
  }`,
);
