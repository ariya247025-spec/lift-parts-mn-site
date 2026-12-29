import js from '@eslint/js'
import globals from 'globals'
export default [
  { ignores: ['dist/', 'dist-preview/', '.wrangler/', 'site-assets/app.js', 'site-assets/customer.js', 'site-assets/qr.js'] },
  js.configs.recommended,
  { files: ['worker/**'], languageOptions: { globals: globals.serviceworker } },
  { files: ['tests/**', 'scripts/**'], languageOptions: { globals: globals.node } },
  { files: ['preview/**'], languageOptions: { globals: { __PHONE__: 'readonly' } } },
  { files: ['site-assets/**', 'preview/**'], languageOptions: { globals: globals.browser } }
]
