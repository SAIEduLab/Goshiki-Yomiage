import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: ["dist/**", "src-tauri/**", "node_modules/**", "eslint.config.js"],
  },
  {
    extends: [js.configs.recommended, ...tseslint.configs.strictTypeChecked],
    files: ["src/**/*.{ts,tsx}"],
    linterOptions: {
      // インライン eslint-disable コメントによるルール回避を全面禁止
      noInlineConfig: true,
      reportUnusedDisableDirectives: "error",
    },
    languageOptions: {
      ecmaVersion: 2023,
      globals: globals.browser,
      parserOptions: {
        project: ["./tsconfig.json"],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": ["error", { allowConstantExport: true }],

      // LLM崩れ・ずる防止: 型安全性・エラー処理・網羅性の厳格強制
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unsafe-assignment": "error",
      "@typescript-eslint/no-unsafe-call": "error",
      "@typescript-eslint/no-unsafe-member-access": "error",
      "@typescript-eslint/no-unsafe-return": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/consistent-type-assertions": [
        "error",
        { assertionStyle: "never" },
      ],
      "@typescript-eslint/ban-ts-comment": [
        "error",
        {
          "ts-ignore": true,
          "ts-nocheck": true,
          "ts-expect-error": true,
          "ts-check": false,
        },
      ],
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
      "@typescript-eslint/no-empty-function": "error",
      "@typescript-eslint/only-throw-error": "error",
      "@typescript-eslint/prefer-promise-reject-errors": "error",
      "@typescript-eslint/no-dynamic-delete": "error",
      "@typescript-eslint/strict-boolean-expressions": [
        "error",
        {
          allowString: false,
          allowNumber: false,
          allowNullableObject: false,
          allowNullableBoolean: false,
          allowNullableString: false,
          allowNullableNumber: false,
          allowAny: false,
        },
      ],
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "no-empty": ["error", { allowEmptyCatch: false }],
      "no-console": ["error", { allow: ["warn", "error"] }],
      "no-restricted-syntax": [
        "error",
        {
          selector: "DebuggerStatement",
          message: "debugger 文の残存は禁止です。",
        },
        {
          selector: "CallExpression[callee.name='fetch']",
          message: "完全オフライン規約のため fetch() の使用は禁止です。",
        },
        {
          selector:
            "CallExpression[callee.object.name=/^(window|globalThis|self)$/][callee.property.name='fetch']",
          message: "完全オフライン規約のため window/globalThis/self.fetch の使用は禁止です。",
        },
        {
          selector:
            "CallExpression[callee.object.name='navigator'][callee.property.name='sendBeacon']",
          message: "完全オフライン規約のため navigator.sendBeacon の使用は禁止です。",
        },
        {
          selector: "NewExpression[callee.name=/^(XMLHttpRequest|WebSocket|EventSource)$/]",
          message: "完全オフライン規約のため外部通信 API の使用は禁止です。",
        },
        {
          selector: "CallExpression[callee.name='eval']",
          message: "動的コード実行 (eval) は禁止です。",
        },
        {
          selector: "CallExpression[callee.type='SequenceExpression'][callee.expressions.1.name='eval']",
          message: "間接 eval ((0, eval)()) は禁止です。",
        },
        {
          selector: "NewExpression[callee.name='Function']",
          message: "動的コード実行 (new Function) は禁止です。",
        },
        {
          selector: "CallExpression[callee.name='Function']",
          message: "動的コード実行 (Function()) は禁止です。",
        },
        {
          selector:
            "CallExpression[callee.object.name=/^(it|test|describe)$/][callee.property.name=/^(skip|only|todo|fails|skipIf|runIf)$/]",
          message: "テストの skip / only / todo / fails / skipIf / runIf は禁止です。",
        },
        {
          selector:
            "CallExpression[callee.object.property.name='concurrent'][callee.property.name=/^(skip|only|todo|fails)$/]",
          message: "concurrent テストの skip / only / todo / fails は禁止です。",
        },
      ],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/contracts/ipc.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@tauri-apps/api", "@tauri-apps/api/*"],
              message:
                "Tauri API は src/contracts/ipc.ts 経由でのみ呼び出してください。",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/**/*.test.{ts,tsx}"],
    rules: {
      "no-empty": ["error", { allowEmptyCatch: false }],
    },
  },
);
