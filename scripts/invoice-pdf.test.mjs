// The invoice email of the real Worker on an in-memory PostgreSQL. The mail service is imitated here: nothing is sent.
// APPROVAL_WORKER=<file> checks a ready bundle. PDF_OUT=<folder> keeps the files. EXPECT_BROKEN=1 is for the code before the fix.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createLab } from './fixtures/approval-lab.mjs'
import { addInvoiceJobs, cases } from './fixtures/invoice-cases.mjs'

let lab, mails = []
before(async () => {
  lab = await createLab({ RESEND_API_KEY: 'invented', INVOICE_FROM_EMAIL: 'Lab <lab@example.invalid>' })
  await addInvoiceJobs(lab)
  const inner = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    if (String(input) !== 'https://api.resend.com/emails') return inner(input, init)
    mails.push(JSON.parse(init.body))
    return Response.json({ id: 'invented' })
  }
})
after(() => lab.close())

/** Every text and line of every page with its place. */
function read(file) {
  assert.match(file, /^%PDF-1\.4\n[\s\S]*%%EOF$/)
  const start = Number(file.match(/startxref\n(\d+)/)[1])
  assert.ok(file.startsWith('xref\n', start), 'the table of the file is not where it says')
  ;[...file.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].forEach(([, at], index) => assert.ok(file.startsWith(`${index + 1} 0 obj\n`, Number(at)), `object ${index + 1} is not where the table says`))
  return [...file.matchAll(/<< \/Length (\d+) >>\nstream\n/g)].map(found => {
    const page = file.slice(found.index + found[0].length, found.index + found[0].length + Number(found[1]))
    assert.ok(file.startsWith('\nendstream', found.index + found[0].length + Number(found[1])))
    return {
      texts: [...page.matchAll(/^BT \S+ g \/(F\d) (\S+) Tf (\S+) (\S+) Td \((.*)\) Tj ET$/gm)].map(([, font, size, x, y, raw]) => {
        const text = raw.replace(/\\([\\()])/g, '$1')
        return { text, x: +x, y: +y, size: +size, wide: measure(text, font) * size / 1000 }
      }).filter(one => one.text),
      lines: [...page.matchAll(/^q \S+ G \S+ w (\S+) (\S+) m (\S+) (\S+) l S Q$/gm)].map(found => found.slice(1).map(Number)),
    }
  })
}
// A slightly narrow measure of its own (narrow letters, capitals and the rest), so that only a real overlap counts.
const measure = (text, font) => [...text].reduce((sum, c) => sum + (/[ iIjlft.,:;'|()[\]!/\\-]/.test(c) ? 240 : /[A-HK-Zm%@]/.test(c) ? 640 : 500) + (font === 'F2' ? 20 : 0), 0) * 0.98
function faults(pages) {
  const found = []
  pages.forEach(({ texts, lines }, page) => {
    const box = texts.map(one => ({ ...one, left: one.x, right: one.x + one.wide, low: one.y, high: one.y + one.size * 0.7 }))
    box.forEach((a, i) => {
      if (a.left < 32 || a.right > 580 || a.low < 26 || a.high > 768) found.push(`page ${page + 1}: outside the frame: ${a.text}`)
      for (const b of box.slice(i + 1)) if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.low < b.high && b.low < a.high) found.push(`page ${page + 1}: "${a.text}" over "${b.text}"`)
      for (const [x1, y1, x2, y2] of lines) if (Math.min(x1, x2) < a.right && Math.max(x1, x2) > a.left && Math.min(y1, y2) < a.high && Math.max(y1, y2) > a.low) found.push(`page ${page + 1}: a line through "${a.text}"`)
    })
  })
  return found
}
const send = async name => {
  mails = []
  const answer = await lab.api('POST', `jobs/${name}/invoice/email`, {}, lab.token)
  assert.equal(answer.status, 200, JSON.stringify(answer.data))
  assert.equal(mails.length, 1)
  const [{ filename, content }] = mails[0].attachments
  if (process.env.PDF_OUT) { mkdirSync(process.env.PDF_OUT, { recursive: true }); writeFileSync(join(process.env.PDF_OUT, `${name}.pdf`), Buffer.from(content, 'base64')); writeFileSync(join(process.env.PDF_OUT, `${name}.html`), mails[0].html) }
  return { mail: mails[0], filename, file: Buffer.from(content, 'base64').toString('latin1') }
}

if (process.env.EXPECT_BROKEN) test('the PDF before the fix', async () => {
  const report = {}
  for (const name of Object.keys(cases)) { const list = faults(read((await send(name)).file)); report[name] = list.length; console.log(name, list.length, list.slice(0, 4)) }
  assert.ok(report.usual > 0 && report.long > 0 && report.many > 0, 'this check has to see the overlap that was there')
})
else {
  for (const [name, one] of Object.entries(cases)) test(`the PDF reads well: ${name}`, async () => {
    const { mail, filename, file } = await send(name), pages = read(file), words = pages.flatMap(page => page.texts.map(text => text.text)).join(' ')
    assert.equal(filename, `invoice-${name}.pdf`)
    assert.equal(mail.to, one.email || 'client@example.invalid')
    assert.deepEqual(faults(pages), [])
    assert.equal(pages.length, { many: 2, huge: 4 }[name] || 1)
    const money = cents => `$${(cents / 100).toFixed(2)}`, total = one.lines.reduce((sum, line) => sum + line[1], 0), paid = (one.payments || []).reduce((sum, line) => sum + line[1], 0)
    for (const [label, cents] of one.lines) { if (name !== 'names') for (const word of label.split(' ')) assert.ok(words.replace(/ /g, '').includes(word), `${word} is missing`); assert.ok(words.includes(money(cents))) }
    for (const [method, cents] of one.payments || []) { assert.ok(words.includes(method.split(' ')[0])); assert.ok(words.includes(money(cents))) }
    for (const text of ['INVOICE', 'Aksenov LLC', 'Bill To:', 'Service Location:', 'Sub total', `Balance Due ${money(Math.max(0, total - paid))}`, 'Payment history', 'Terms:', 'listed in the Total section of the invoice.', 'Notes:', 'Thank you for your business!']) assert.ok(words.includes(text), `${text} is missing`)
    if (!paid) assert.ok(words.includes('No payments yet'))
    assert.match(mail.html, new RegExp(`Total: \\${money(total)}<br>Paid: \\${money(paid)}<br>Balance: \\${money(Math.max(0, total - paid))}`))
  })
  test('letters outside the English alphabet', async () => {
    const words = read((await send('names')).file).flatMap(page => page.texts.map(text => text.text))
    assert.ok(words.includes("Jos\u00e9 N\u00fa\u00f1ez O'Brien Simek"), words.join('|'))
    assert.ok(words.includes('Pump - "new" (50%) \\ caf\u00e9'), words.join('|'))
  })
  test('nothing in the orders is changed', async () => {
    const rows = async () => JSON.stringify((await lab.db.query('select * from jobs order by id')).rows), was = await rows()
    await send('usual')
    assert.equal(await rows(), was)
  })
}
