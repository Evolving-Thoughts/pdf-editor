import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    // T29.1: page text comes from the one cache per document, which alone asks PDF.js.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/core/textCache.ts'],
    rules: {
      'no-restricted-syntax': ['error', {
        selector: "CallExpression[callee.property.name='getSearchText']",
        message: 'Seitentext über textOf(pdf).text(index) aus src/core/textCache.ts lesen.',
      }],
    },
  },
  {
    // T29.2: the UI changes pending redactions only by intents of PendingRedactions, each one named step.
    files: ['src/ui/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', { paths: [{
        name: '../core/redactions',
        importNames: ['replaceRedactions'],
        message: 'Vorgemerkte Schwärzungen über PendingRedactions ändern (markText, add, remove, recolor, clear, cover, reshape, moveGroup).',
      }] }],
    },
  },
])
