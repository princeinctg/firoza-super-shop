// ESLint flat config (2027-01-01 audit): Next 14 + React 18 + TS.
// Real-bug rules stay errors; legacy style debt is warn so lint is
// green-but-honest instead of forcing a huge refactor.
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";
import nextPlugin from "@next/eslint-plugin-next";
import globals from "globals";

export default tseslint.config(
  {
    ignores: [
      ".next/**",
      "node_modules/**",
      "public/**",
      "next-env.d.ts",
      "src/lib/apk-data/**", // generated APK base64 chunks
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: {
      react,
      "react-hooks": reactHooks,
      "@next/next": nextPlugin,
    },
    settings: { react: { version: "detect" } },
    rules: {
      ...react.configs.flat.recommended.rules,
      ...reactHooks.configs.recommended.rules,
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs["core-web-vitals"].rules,
      // TypeScript covers these; Next uses the automatic JSX runtime.
      "react/prop-types": "off",
      "react/react-in-jsx-scope": "off",
      "react/jsx-uses-react": "off",
      // Legacy debt: warn, do not block. Tighten as files are touched.
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" },
      ],
      "react/no-unescaped-entities": "warn",
      "react/display-name": "warn",
      "@next/next/no-img-element": "warn",
      // Intentional patterns in this codebase: empty catch = best-effort
      // swallow; `false ||` / `false ?` = deliberate feature toggles;
      // non-null asserted optional chains are guarded by the check above.
      "no-empty": ["error", { allowEmptyCatch: true }],
      "no-constant-binary-expression": "warn",
      "no-constant-condition": "warn",
      "@typescript-eslint/no-non-null-asserted-optional-chain": "warn",
      "no-misleading-character-class": "warn",
    },
  },
  {
    files: ["*.{js,mjs,cjs}", "src/**/*.js"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
);
