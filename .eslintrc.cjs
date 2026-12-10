'use strict';

module.exports = {
  root: true,
  env: {
    es2022: true,
    node: true
  },
  parserOptions: {
    ecmaVersion: 2022,
    sourceType: 'script'
  },
  ignorePatterns: [
    'node_modules/',
    'app/node_modules/',
    'app/src/flash/',
    'dist/'
  ],
  rules: {
    'constructor-super': 'error',
    'for-direction': 'error',
    'getter-return': 'error',
    'no-async-promise-executor': 'error',
    'no-compare-neg-zero': 'error',
    'no-cond-assign': ['error', 'except-parens'],
    'no-const-assign': 'error',
    'no-constant-binary-expression': 'error',
    'no-dupe-args': 'error',
    'no-dupe-class-members': 'error',
    'no-dupe-else-if': 'error',
    'no-dupe-keys': 'error',
    'no-duplicate-case': 'error',
    'no-func-assign': 'error',
    'no-import-assign': 'error',
    'no-invalid-regexp': 'error',
    'no-loss-of-precision': 'error',
    'no-new-symbol': 'error',
    'no-obj-calls': 'error',
    'no-self-assign': 'error',
    'no-self-compare': 'error',
    'no-setter-return': 'error',
    'no-sparse-arrays': 'error',
    'no-this-before-super': 'error',
    'no-undef': 'error',
    'no-unreachable': 'error',
    'no-unsafe-finally': 'error',
    'no-unsafe-negation': 'error',
    'use-isnan': 'error',
    'valid-typeof': 'error'
  },
  overrides: [
    {
      files: ['app/src/renderer/**/*.js', 'app/src/preload/**/*.js', 'app/src/shared/**/*.js'],
      env: {
        browser: true,
        commonjs: true,
        es2022: true,
        node: true
      }
    },
    {
      // Main-process modules that serialize helper functions for page execution via Runtime.evaluate / executeJavaScript
      files: ['app/src/main/**/*.js'],
      env: {
        browser: true,
        es2022: true,
        node: true
      }
    }
  ]
};
