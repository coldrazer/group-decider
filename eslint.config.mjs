import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // No escape hatches: an `eslint-disable` comment is itself an error, and so is one that
    // no longer disables anything.
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'error' },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/ban-ts-comment': [
        'error',
        { 'ts-expect-error': true, 'ts-ignore': true, 'ts-nocheck': true },
      ],
    },
  },
  {
    // Type-aware checks for promises: every promise is awaited, returned, or explicitly
    // handed off with `void` (fire and forget, with its own catch).
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': [
        'error',
        { checksVoidReturn: { attributes: false } },
      ],
      '@typescript-eslint/await-thenable': 'error',
    },
  },
  {
    // src/domain is pure: data in, data out. No framework, database, network, filesystem,
    // clock or randomness, so the fairness engine gives the same answer anywhere, forever.
    files: ['src/domain/**/*.ts'],
    ignores: ['src/domain/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              // Anything but a sibling module (./x), including ./../ escapes.
              regex: '^(?!\\./)|\\.\\.',
              message:
                'src/domain is pure: import only other src/domain modules (./…), never a framework, Prisma or I/O. Pass the data in instead.',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        { selector: 'ImportExpression', message: 'src/domain is pure: no dynamic import().' },
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: 'src/domain is pure: no clock. Pass times in.',
        },
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'Date',
          property: 'now',
          message: 'src/domain is pure: no clock. Pass times in.',
        },
        {
          object: 'Math',
          property: 'random',
          message: 'src/domain is deterministic: no randomness.',
        },
      ],
      'no-restricted-globals': [
        'error',
        ...['process', 'require', 'fetch', 'console', 'crypto', 'performance'].map((name) => ({
          name,
          message: 'src/domain is pure: no I/O or environment access.',
        })),
      ],
    },
  },
  globalIgnores([
    '.next/**',
    'out/**',
    'build/**',
    'coverage/**',
    'playwright-report/**',
    'test-results/**',
    'data/**',
    'src/generated/**',
    'next-env.d.ts',
  ]),
]);
