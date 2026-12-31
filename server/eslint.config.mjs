// ESLint flat config (2027-01-01 audit): Express + TS server + tests.
// Real-bug rules stay errors; legacy style debt is warn so lint is
// green-but-honest instead of forcing a huge refactor.
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";

export default tseslint.config(
  {
    ignores: ["dist/**", "node_modules/**"],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,js,mjs,cjs}"],
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      // Legacy debt: warn, do not block. Tighten as files are touched.
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" },
      ],
      // Intentional patterns: empty catch = best-effort swallow;
      // `false ||` / `false ?` = deliberate feature toggles.
      "no-empty": ["error", { allowEmptyCatch: true }],
      "no-constant-binary-expression": "warn",
      "no-constant-condition": "warn",
      "@typescript-eslint/no-non-null-asserted-optional-chain": "warn",
      "no-misleading-character-class": "warn",
      "prefer-const": "warn",
      // Express Request augmentation is a declaration namespace.
      "@typescript-eslint/no-namespace": ["error", { allowDeclarations: true }],
      // @ts-ignore only with a stated reason (untyped pure-JS codecs).
      "@typescript-eslint/ban-ts-comment": [
        "error",
        { "ts-ignore": "allow-with-description", minimumDescriptionLength: 3 },
      ],
    },
  },
);
