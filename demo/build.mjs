// Builds the CRM on invented data: node demo/build.mjs <folder>. It never talks to the working CRM.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
process.env.VITE_API_URL = 'https://crm-demo.invalid'
process.env.VITE_NESTWISE_SYNC_UI = 'true'
const { build } = await import('vite')
const outDir = resolve(process.argv[2] || 'demo/dist')
await build({
  base: './', logLevel: 'warn',
  resolve: { alias: { 'heic-to/csp': resolve('demo/no-heic.ts') } },
  build: { outDir, emptyOutDir: true, cssCodeSplit: false, chunkSizeWarningLimit: 5000, modulePreload: false, rollupOptions: { output: { format: 'iife', inlineDynamicImports: true, entryFileNames: 'assets/app.js', assetFileNames: 'assets/[name][extname]' } } },
})
copyFileSync('demo/demo-api.js', `${outDir}/assets/demo-api.js`)
const page = readFileSync(`${outDir}/index.html`, 'utf8').replace(' crossorigin', '')
  .replace(/<script src="[^"]*logo-flag[^>]*><\/script>/, '').replace(/<link rel="stylesheet" href="[^"]*booking-flag[^>]*>/, '').replace(/<link rel="manifest"[^>]*>/, '')
  .replace(/<script type="module"[^>]*><\/script>/, '')
  
  .replace('</body>', '  <script src="./assets/demo-api.js"></script>\n    <script src="./assets/app.js"></script>\n  </body>')
writeFileSync(`${outDir}/index.html`, page)
