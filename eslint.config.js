// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import vue from 'eslint-plugin-vue';
import globals from 'globals';

/** 測試裡禁止 .only / .skip（CLAUDE.md §3.2） */
const noFocusedOrSkippedTests = ['describe', 'it', 'test'].flatMap((object) =>
  ['only', 'skip', 'todo'].map((property) => ({
    object,
    property,
    message: '不得提交 .only／.skip／.todo 測試（CLAUDE.md §3.2）',
  })),
);

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', '**/.turbo/**', 'docs/**', 'data/**'] },
  // 禁止以註解停用規則（CLAUDE.md §3.2）
  { linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'error' } },
  js.configs.recommended,
  ...tseslint.configs.strict,
  ...vue.configs['flat/recommended'],
  {
    files: ['**/*.vue'],
    languageOptions: { parserOptions: { parser: tseslint.parser } },
    // 版面交給 Prettier，關閉與它衝突的 Vue 排版規則
    rules: {
      'vue/max-attributes-per-line': 'off',
      'vue/singleline-html-element-content-newline': 'off',
      'vue/multiline-html-element-content-newline': 'off',
      'vue/html-self-closing': 'off',
      'vue/html-indent': 'off',
      'vue/html-closing-bracket-newline': 'off',
    },
  },
  {
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      'no-restricted-properties': ['error', ...noFocusedOrSkippedTests],
    },
  },
  {
    // 規則引擎必須是確定性的純函式（CLAUDE.md §3.5）
    files: ['packages/game-rules/src/**/*.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        ...noFocusedOrSkippedTests,
        { object: 'Math', property: 'random', message: '亂數只能來自 state.rng' },
        { object: 'Date', property: 'now', message: '規則引擎不得讀取時間' },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'setTimeout', message: '規則引擎不得使用計時器' },
        { name: 'setInterval', message: '規則引擎不得使用計時器' },
        { name: 'fetch', message: '規則引擎不得做 I/O' },
        { name: 'crypto', message: '亂數只能來自 state.rng' },
      ],
      'no-restricted-syntax': [
        'error',
        { selector: 'FunctionDeclaration[async=true]', message: '規則引擎不得使用 async' },
        { selector: 'ArrowFunctionExpression[async=true]', message: '規則引擎不得使用 async' },
        { selector: 'NewExpression[callee.name="Promise"]', message: '規則引擎不得使用 Promise' },
        { selector: 'NewExpression[callee.name="Date"]', message: '規則引擎不得讀取時間' },
      ],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['node:*', 'fs', 'path', 'os', 'http'], message: '規則引擎不得做 I/O' },
          ],
        },
      ],
    },
  },
);
