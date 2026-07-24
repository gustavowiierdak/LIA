import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: new URL(".", import.meta.url).pathname });

const eslintConfig = [
  { ignores: [".next/**", ".next-dev/**", "next-env.d.ts"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
];

export default eslintConfig;
