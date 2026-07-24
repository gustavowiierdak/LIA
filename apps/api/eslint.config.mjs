import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: new URL(".", import.meta.url).pathname });

export default [
  { ignores: ["dist/**", "node_modules/**"] },
  ...compat.extends("plugin:@typescript-eslint/recommended", "prettier"),
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
];
