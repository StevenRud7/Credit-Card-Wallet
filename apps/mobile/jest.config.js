/** @type {import("jest").Config} */
module.exports = {
  preset: "jest-expo",
  roots: ["<rootDir>/src"],
  // Relative glob: an absolute Windows path can turn "\\." into a glob escape and match nothing.
  testMatch: ["**/*.test.{ts,tsx}"],
  passWithNoTests: false,
  setupFiles: ["<rootDir>/src/test/setup.tsx"],
  moduleNameMapper: { "^@/(.*)$": "<rootDir>/src/$1" },
};
