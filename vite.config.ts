import { defineConfig } from 'vite-plus';

export default defineConfig({
  defaultPackage: './apps/web',
  fmt: { singleQuote: true, ignorePatterns: ['docs/**', 'pnpm-lock.yaml'] },
  lint: {
    ignorePatterns: ['**/dist/**'],
    plugins: ['typescript', 'react', 'import', 'unicorn'],
    options: { typeAware: true, typeCheck: true },
    categories: { correctness: 'error', suspicious: 'error' },
    rules: { 'react/react-in-jsx-scope': 'off' },
    overrides: [
      {
        // The logic knows nothing about the interface or the engines, see docs/plan.md
        files: ['packages/core/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  group: ['react', 'react-dom', 'react/*', '@video-editor/*', '**/apps/**'],
                  message: 'packages/core must not depend on the interface or the engines.',
                },
              ],
            },
          ],
        },
      },
    ],
  },
  test: { include: ['packages/**/*.test.ts', 'scripts/**/*.test.ts'] },
  staged: { '*.{ts,tsx,json,css,html}': 'vp check --fix' },
});
