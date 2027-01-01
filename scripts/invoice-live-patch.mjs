// Puts the invoice PDF of worker/invoicePdf.ts into the exact live Worker bundle, which has code that is in no branch.
// Fits before or after the patches of the client signature, the part marks and the paid lines. Needs only the TypeScript library.
// Both pieces are one line, because the Cloudflare editor indents typed lines by itself:
// node scripts/invoice-live-patch.mjs <live-worker.js> <output.js>, or --print for the pieces to paste.
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const ts = require(require.resolve('typescript', { paths: [fileURLToPath(new URL('..', import.meta.url)), '/opt/node-tools'] }))
const name = 'InvoicePdf20261230'
const own = ts.transpileModule(readFileSync(new URL('../worker/invoicePdf.ts', import.meta.url), 'utf8'), { compilerOptions: { target: 'ES2022', module: 'ESNext', removeComments: true } }).outputText
  .replace(/^export (?=function |const )/gm, '').replace(/^export \{\s*\};?\n/gm, '')
if (/^\s*(import|export)\b|\/\/|\/\*/m.test(own)) throw Error('unsupported import, export or comment')
// No text in the module spans two lines, so a line break between statements means the same as a space.
if ((own.match(/`/g) || []).length % 2 || own.split('\n').some(line => (line.match(/`/g) || []).length % 2)) throw Error('a text spans two lines')
const oneLine = code => code.trim().replace(/\s*\n\s*/g, ' ')

/** Goes at the end of the line before the Workiz link. The logo, the money and the date are the ones already in the live code. */
export const block = oneLine(`var ${name} = (() => {\n${own}\nreturn { buildInvoicePdf: (invoice) => buildInvoicePdf(invoice, { logo: INVOICE_LOGO_JPEG_BASE64, money: formatMoney, paymentDate: formatInvoicePaymentDate }) };\n})();`)
if (/[^\x20-\x7e]/.test(block)) throw Error('unexpected character')
const from = '  return buildInvoicePdf({\n', to = `  return ${name}.buildInvoicePdf({\n`
// The day on the PDF is the day in Indianapolis. It was the day in Greenwich, so in the evening the invoice had tomorrow's date. Released a few minutes after the rest.
const day = '    invoiceDate: formatInvoiceDateOnly((/* @__PURE__ */ new Date()).toISOString()),\n'
const localDay = '    invoiceDate: formatInvoiceDateOnly(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Indiana/Indianapolis" }).format(/* @__PURE__ */ new Date())),\n'
export const edits = [[from, to], [day, localDay]]
const helpers = ['var INVOICE_LOGO_JPEG_BASE64 = ', 'function formatMoney(value) {\n  return `$${normalizeInvoiceValue(value).toFixed(2)}`;\n}', 'function formatInvoicePaymentDate(value) {', 'function createInvoicePdf(job, invoiceNumber) {']
// The Workiz link's own patch script takes everything from its title to the end of the file as the link, so this block goes before it.
const link = '\n// CRM <-> Workiz link (branch feat/workiz-sync).'

export function applyPatch(live) {
  if (live.includes(name)) throw Error('already in the live bundle')
  for (const text of [...helpers, from, day]) if (live.split(text).length !== 2) throw Error(`not found exactly once in the live bundle: ${text.trim().slice(0, 70)}`)
  if (live.split(link).length > 2) throw Error('the Workiz link is there twice')
  const put = live.replace(from, () => to).replace(day, () => localDay)
  const out = live.includes(link) ? put.replace(link, () => block + link) : put + block
  if (out.replace(block, () => '').replace(to, () => from).replace(localDay, () => day) !== live) throw Error('live code changed')
  return out
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--print') console.log(JSON.stringify({ block, edits, helpers, link }))
  else {
    const live = readFileSync(process.argv[2], 'utf8'), out = applyPatch(live)
    writeFileSync(process.argv[3], out)
    console.log('ok, invoice PDF replaced', live.length, out.length)
  }
}
