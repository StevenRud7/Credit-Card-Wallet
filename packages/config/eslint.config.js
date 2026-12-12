// Shared ESLint flat config: type-aware, strict TypeScript, no `any`.
// Usage in a package's eslint.config.js:
//   import { createConfig } from "@rp/config/eslint";
//   export default createConfig(import.meta.dirname);
import js from "@eslint/js";
import tseslint from "typescript-eslint";

export const ignores = [
  "**/node_modules/**",
  "**/dist/**",
  "**/.next/**",
  "**/.expo/**",
  "**/coverage/**",
  "**/src/generated/**",
  "**/*.d.ts",
];

/**
 * @param {string} tsconfigRootDir - directory containing the package's tsconfig.json
 * @param {import("typescript-eslint").ConfigArray} [extra] - package-specific configs
 */
export function createConfig(tsconfigRootDir, extra = []) {
  return tseslint.config(
    { ignores },
    js.configs.recommended,
    ...tseslint.configs.strictTypeChecked,
    ...tseslint.configs.stylisticTypeChecked,
    {
      languageOptions: {
        parserOptions: { projectService: true, tsconfigRootDir },
      },
      rules: {
        "@typescript-eslint/no-explicit-any": "error",
        "@typescript-eslint/consistent-type-imports": "error",
        "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      },
    },
    {
      files: ["**/*.js", "**/*.mjs", "**/*.cjs"],
      ...tseslint.configs.disableTypeChecked,
    },
    ...extra,
  );
}
