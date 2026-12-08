import cloudflare from '@cloudflare/oxlint-config';
import { defineConfig } from 'oxlint';

export default defineConfig({
  extends: [cloudflare],
  env: cloudflare.env,
  ignorePatterns: [...cloudflare.ignorePatterns, '**/.*/**', 'public/**'],
  // ESLint still runs here, so its disable comments are not unused.
  options: { ...cloudflare.options, reportUnusedDisableDirectives: 'off' },
  rules: {
    // Async event handlers are normal in React; other promise misuse is still reported.
    '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: false }],
    // `!= null` deliberately covers null and undefined.
    eqeqeq: ['error', 'always', { null: 'ignore' }],
    // The embed widget keeps the referrer on purpose, so visits from host sites are attributed.
    'react/jsx-no-target-blank': ['error', { allowReferrer: true }],
    // Style preferences this project does not enforce.
    '@nkzw/no-instanceof': 'off',
    '@nkzw/require-use-effect-arguments': 'off',
    curly: 'off',
    'import/consistent-type-specifier-style': 'off',
    'import/no-namespace': 'off',
    'no-control-regex': 'off',
    'quality/no-array-filter-map': 'off',
    'quality/no-chained-type-assertions': 'off',
    'quality/no-conditional-empty-object-spread': 'off',
    'quality/no-known-value-widening': 'off',
    'quality/no-object-parameters': 'off',
    'quality/no-unknown-returns': 'off',
    'typescript/array-type': 'off',
    'typescript/consistent-type-imports': 'off',
    'unicorn/catch-error-name': 'off',
    'unicorn/consistent-function-scoping': 'off',
    'unicorn/numeric-separators-style': 'off',
    'unicorn/prefer-at': 'off',
    'unicorn/prefer-dom-node-append': 'off',
    'unicorn/prefer-import-meta-properties': 'off',
    'unicorn/prefer-node-protocol': 'off',
    'unicorn/prefer-number-properties': 'off',
    'unicorn/prefer-optional-catch-binding': 'off',
    'unicorn/prefer-string-raw': 'off',
    'unicorn/prefer-string-replace-all': 'off',
    'unicorn/prefer-string-slice': 'off',
    'unicorn/prefer-structured-clone': 'off',
    'unicorn/prefer-top-level-await': 'off',
    'unicorn/text-encoding-identifier-case': 'off',
    // Logging to the console is intentional here.
    'no-console': 'off',
    // Type safety and framework rules, deferred: each finding needs its own decision.
    'quality/no-unsafe-dictionary-type': 'off',
    'react/no-unknown-property': 'off',
    'react/purity': 'off',
    'typescript/await-thenable': 'off',
    'typescript/no-non-null-assertion': 'off',
    'typescript/no-unnecessary-type-assertion': 'off',
    'typescript/no-unsafe-argument': 'off',
    'typescript/no-unsafe-assignment': 'off',
    'typescript/no-unsafe-call': 'off',
    'typescript/no-unsafe-member-access': 'off',
    'typescript/no-unsafe-return': 'off',
    'typescript/no-unsafe-type-assertion': 'off',
    'typescript/use-unknown-in-catch-callback-variable': 'off',
    // Off for a reason specific to this project.
    // `new Promise((r) => setTimeout(r, ms))` is the intended sleep idiom.
    'no-promise-executor-return': 'off',
    // Temporary: fixed rule by rule in the commits that follow.
    'no-unused-vars': 'off',
    'no-useless-assignment': 'off',
    'prefer-const': 'off',
    'react/button-has-type': 'off',
    'typescript/no-explicit-any': 'off',
    'typescript/no-floating-promises': 'off',
    'unicorn/prefer-set-has': 'off',
  },
  overrides: [
    // The preset turns these back on per file type, so they are switched off again here.
    {
      files: ['**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}'],
      rules: {
        'typescript/no-floating-promises': 'off',
      },
    },
    // Scraper: closing a browser page may fail and that is fine to ignore.
    {
      files: ['scripts/scrape.ts'],
      rules: {
        'no-empty': 'off',
      },
    },
    // Left untyped for now.
    {
      files: ['lib/geocoding.ts'],
      rules: {
        'typescript/no-explicit-any': 'off',
      },
    },
  ],
});
