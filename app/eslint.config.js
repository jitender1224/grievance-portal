import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactHooks from 'eslint-plugin-react-hooks';
import i18next from 'eslint-plugin-i18next';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', '**/coverage/**', 'frontend/test-results/**', 'frontend/playwright-report/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{js,mjs}'],
    languageOptions: { globals: { process: 'readonly', console: 'readonly' } },
  },
  {
    files: ['**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-restricted-syntax': [
        'error',
        { selector: "MemberExpression[object.name='localStorage']", message: 'Tokens never go in localStorage (A2).' },
        { selector: "MemberExpression[object.name='sessionStorage']", message: 'Tokens never go in sessionStorage (A2).' },
      ],
    },
  },
  // Frontend (plan 04 J7, knowledge/frontend.md): WCAG lint, hooks rules, and no hard-coded UI strings.
  {
    files: ['frontend/**/*.{ts,tsx}'],
    languageOptions: {
      globals: { window: 'readonly', document: 'readonly', fetch: 'readonly', FormData: 'readonly', HTMLElement: 'readonly', HTMLDialogElement: 'readonly', HTMLHeadingElement: 'readonly', requestAnimationFrame: 'readonly', URLSearchParams: 'readonly', Response: 'readonly', File: 'readonly', Element: 'readonly', Intl: 'readonly', process: 'readonly', console: 'readonly' },
    },
  },
  { ...jsxA11y.flatConfigs.strict, files: ['frontend/src/**/*.tsx'] },
  {
    files: ['frontend/src/**/*.tsx'],
    // A scrollable table region must be focusable so keyboard users can scroll it (axe: scrollable-region-focusable).
    rules: { 'jsx-a11y/no-noninteractive-tabindex': ['error', { tags: [], roles: ['tabpanel', 'region'] }] },
  },
  { ...reactHooks.configs.flat.recommended, files: ['frontend/src/**/*.{ts,tsx}'] },
  {
    files: ['frontend/src/**/*.tsx'],
    plugins: { i18next },
    // JSX text plus the attributes users see or hear; routes, values and class names are not UI text.
    rules: { 'i18next/no-literal-string': ['error', { mode: 'jsx-only', 'jsx-attributes': { include: ['aria-label', 'title', 'placeholder', 'alt'] } }] },
  },
  {
    files: ['backend/src/**/*.ts'],
    ignores: ['backend/src/config/env.ts', 'backend/src/server.ts'],
    rules: {
      'no-restricted-properties': ['error', { object: 'process', property: 'env', message: 'Read config from loadConfig() (scaffold-backend step 3).' }],
      'no-console': 'error',
    },
  },
);
