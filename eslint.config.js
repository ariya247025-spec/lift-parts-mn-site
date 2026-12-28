import js from '@eslint/js'
import globals from 'globals'
export default [
  { ignores: ['dist/', '.wrangler/', 'site-assets/app.js', 'site-assets/customer.js'] },
  js.configs.recommended,
  { files: ['worker/**'], languageOptions: { globals: globals.serviceworker } },
  { files: ['tests/**', 'scripts/**'], languageOptions: { globals: globals.node } },
  { files: ['site-assets/**'], languageOptions: { globals: globals.browser } }
]
