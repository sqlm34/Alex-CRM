// Builds the CRM on invented data: node demo/build.mjs <folder>. It never talks to the working CRM.
import { copyFileSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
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
// The copy may live in any folder, so its own pictures are addressed from the page. Everything for the booking page stays out.
const pictures = /`\/(favicon\.png`|pwa-192\.png`|supplier-logos\/)/g
const code = readFileSync(`${outDir}/assets/app.js`, 'utf8')
writeFileSync(`${outDir}/assets/app.js`, code.replace(pictures, '`./$1'))
for (const name of readdirSync(outDir)) if (!['assets', 'index.html', 'favicon.png', 'pwa-192.png', 'supplier-logos'].includes(name)) rmSync(`${outDir}/${name}`, { recursive: true })
writeFileSync(`${outDir}/index.html`, `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <title>Новый дизайн CRM</title>
    <meta name="claude:search" content="A working sample copy of a repair business CRM in its new design: schedule, orders, money, files, clients, calls, inventory and statistics. All clients and amounts are invented and nothing is sent. White cards on a light ground, navy and yellow, for phone and computer.">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <link rel="icon" type="image/png" href="./favicon.png">
    <link rel="stylesheet" href="./assets/style.css">
  </head>
  <body>
    <div id="root"></div>
    <script src="./assets/demo-api.js"></script>
    <script src="./assets/app.js"></script>
  </body>
</html>
`)
