import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    ".amplify/**",
    "out/**",
    "build/**",
    "coverage/**",
    "next-env.d.ts",
    "docs/diseno/**",
  ]),
]);

export default eslintConfig;
