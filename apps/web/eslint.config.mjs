import { globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import { createConfig } from "@rp/config/eslint";

// Next.js rules (React, hooks, a11y, Core Web Vitals) + our strict type-aware TS rules.
export default createConfig(import.meta.dirname, [
  ...nextVitals,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "src/components/ui/**"]),
]);
