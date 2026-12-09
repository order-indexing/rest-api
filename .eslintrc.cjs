module.exports = {
  root: true,
  parser: '@typescript-eslint/parser',
  parserOptions: {
    project: './tsconfig.json',
    tsconfigRootDir: __dirname,
    ecmaVersion: 2020,
    sourceType: 'module',
  },
  ignorePatterns: [
    'dist',
    'node_modules',
    '*.config.ts',
    '*.config.mts',
    '*.config.js',
    '*.config.cjs',
    '.eslintrc.cjs',
  ],
  env: { node: true, es2020: true },
  plugins: ['@typescript-eslint', 'prettier'],
  extends: ['eslint:recommended', 'plugin:@typescript-eslint/recommended', 'prettier'],
  rules: {
    'prettier/prettier': 'error',
  },
};

