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
  ...((pageText, keys, tools) => [
    { files: ['src/**/*.{ts,tsx}'], rules: { 'no-restricted-syntax': ['error', pageText, keys, tools] } },
    { files: ['src/core/textCache.ts'], rules: { 'no-restricted-syntax': ['error', keys, tools] } },
    { files: ['src/ui/keyRouter.ts'], rules: { 'no-restricted-syntax': ['error', pageText, tools] } },
    { files: ['src/core/editorMode.ts'], rules: { 'no-restricted-syntax': ['error', pageText, keys] } },
  ])(
    // T29.1: page text comes from the one cache per document, which alone asks PDF.js.
    { selector: "CallExpression[callee.property.name='getSearchText']", message: 'Seitentext über textOf(pdf).text(index) aus src/core/textCache.ts lesen.' },
    // T29.3: key presses enter at one place, which asks core/keyOwner.ts who they belong to.
    { selector: "CallExpression[callee.property.name='addEventListener'][arguments.0.value=/^key/]", message: 'Tasten über keyRouter (src/ui/keyRouter.ts, useKeys) annehmen.' },
    // T29.4: whether tools can be used has one answer, the editor mode's.
    { selector: "CallExpression[callee.name='lockReason'] > Literal[value='tools']", message: 'Ob Werkzeuge nutzbar sind, sagt EditorMode.availability() aus src/core/editorMode.ts.' },
  ),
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
