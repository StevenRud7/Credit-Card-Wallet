import { globalIgnores } from "eslint/config";
import expoConfig from "eslint-config-expo/flat.js";
import { createConfig } from "@rp/config/eslint";

// Expo's React Native rules + our strict type-aware TypeScript rules.
// ESLint-10 compat shims for legacy plugins are applied inside createConfig.
export default createConfig(import.meta.dirname, [
  ...expoConfig,
  globalIgnores(["dist/**", ".expo/**", "expo-env.d.ts", "metro.config.js", "jest.config.js"]),
]);
