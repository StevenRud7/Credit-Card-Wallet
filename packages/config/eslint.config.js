// Shared ESLint flat config: type-aware, strict TypeScript, no `any`.
// Usage in a package's eslint.config.js:
//   import { createConfig } from "@rp/config/eslint";
//   export default createConfig(import.meta.dirname);
import { fixupPluginRules } from "@eslint/compat";
import js from "@eslint/js";
import tseslint from "typescript-eslint";

/**
 * Framework presets (Next.js, Expo) bundle plugins that still call context APIs ESLint 10
 * removed (e.g. eslint-plugin-react's `context.getFilename`). Wrap those plugins with the
 * official @eslint/compat shim. typescript-eslint is already ESLint-10 native and must stay
 * the same object everywhere, so it is left untouched.
 *
 * @param {import("eslint").Linter.Config[]} configs
 * @returns {import("eslint").Linter.Config[]}
 */
export function withEslint10Compat(configs) {
  return configs.map((config) => {
    if (!config.plugins) return config;
    const plugins = Object.fromEntries(
      Object.entries(config.plugins).map(([name, plugin]) => [
        name,
        name === "@typescript-eslint" ? plugin : fixupPluginRules(plugin),
      ]),
    );
    return { ...config, plugins };
  });
}

export const ignores = [
  "**/node_modules/**",
  "**/dist/**",
  "**/.next/**",
  "**/.expo/**",
  "**/coverage/**",
  "**/src/generated/**",
  "**/*.d.ts",
];

const TS_FILES = ["**/*.ts", "**/*.tsx", "**/*.mts", "**/*.cts"];

/**
 * @param {string} tsconfigRootDir - directory containing the package's tsconfig.json
 * @param {import("typescript-eslint").ConfigArray} [frameworkConfigs] - framework presets
 *   (e.g. Next.js, Expo). Applied BEFORE our strict TypeScript rules so ours take precedence.
 */
export function createConfig(tsconfigRootDir, frameworkConfigs = []) {
  return tseslint.config(
    { ignores },
    js.configs.recommended,
    ...withEslint10Compat(frameworkConfigs),
    {
      files: TS_FILES,
      extends: [...tseslint.configs.strictTypeChecked, ...tseslint.configs.stylisticTypeChecked],
      languageOptions: {
        parserOptions: { projectService: true, tsconfigRootDir },
      },
      rules: {
        "@typescript-eslint/no-explicit-any": "error",
        "@typescript-eslint/consistent-type-imports": "error",
        "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      },
    },
  );
}
