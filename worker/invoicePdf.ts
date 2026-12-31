/** The invoice PDF that goes to the client by email. Every block starts where the one above it ended, long text wraps, and what does not fit goes to the next page. */
export type InvoicePdf = {
  invoiceNumber: string
  invoiceDate: string
  dueDate: string
  customerName: string
  customerAddress: string
  customerPhone: string
  customerEmail: string
  items: { label: string; amount: number }[]
  payments: { amount: number; createdAt: string; method?: string }[]
  total: number
  paid: number
  balance: number
}
export type InvoicePdfTools = { logo: string; money: (value: number) => string; paymentDate: (value: string) => string }
type Font = 'F1' | 'F2' | 'F3'
type Align = 'left' | 'right' | 'center'

// Widths of the characters 32 to 126 in thousandths of the font size: Helvetica (the same for its oblique) and Helvetica Bold.
const regular = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584]
const bold = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584]

/** The built-in PDF fonts know Latin letters only. */
const latin = (value: string) => String(value || '')
  .replace(/[\u2018\u2019\u02bc]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/\u2026/g, '...')
  .normalize('NFC').replace(/[^\x20-\x7e\xa1-\xff]/g, letter => letter.normalize('NFD').replace(/[^\x20-\x7e]/g, '') || (/\s/.test(letter) ? ' ' : ''))
const width = (text: string, size: number, font: Font) => [...text].reduce((sum, letter) => {
  const code = letter.normalize('NFD').charCodeAt(0)
  return sum + ((font === 'F2' ? bold : regular)[code - 32] ?? 611)
}, 0) * size / 1000

/** Lines that fit. A word that is wider than the whole line, like a long email address, is cut. */
export function wrapPdfLines(value: string, room: number, size: number, font: Font) {
  const lines: string[] = []
  let current = ''
  for (let word of latin(value).split(/\s+/).filter(Boolean)) {
    if (current && width(`${current} ${word}`, size, font) <= room) { current += ` ${word}`; continue }
    if (current) lines.push(current)
    while (width(word, size, font) > room) {
      let end = word.length - 1
      while (end > 1 && width(word.slice(0, end), size, font) > room) end -= 1
      lines.push(word.slice(0, end))
      word = word.slice(end)
    }
    current = word
  }
  if (current) lines.push(current)
  return lines.length ? lines : ['']
}

const terms = 'By paying the due balance on invoices provided, the Client hereby acknowledges that all requested service items for this date and/or any other dates listed above in the description section of the table, have been performed and have been tested showing successful satisfactory install/repair, unless otherwise stated on the invoice, in which labor service charges still apply if any repairs have been made. By accepting this invoice, the Client agrees to pay in full the amount listed in the Total section of the invoice.'

/** Returns the file as base64. */
export function buildInvoicePdf(invoice: InvoicePdf, tools: InvoicePdfTools) {
  const left = 42, right = 570, bottom = 44, gray = '0.42', dark = '0.32', light = '0.90'
  // The columns of the table: a line on the left of QTY, Price and Amount.
  const qty = 336, price = 384, amount = 477, pad = 8
  const pages: string[][] = [[]]
  let y = 742

  const text = (value: string, x: number, at: number, size = 10, font: Font = 'F1', color = gray, align: Align = 'left') => {
    const plain = latin(value), wide = width(plain, size, font)
    const start = align === 'right' ? x - wide : align === 'center' ? x - wide / 2 : x
    pages[pages.length - 1].push(`BT ${color} g /${font} ${size} Tf ${start.toFixed(2)} ${at.toFixed(2)} Td (${plain.replace(/[\\()]/g, '\\$&')}) Tj ET`)
  }
  const line = (x1: number, y1: number, x2: number, y2: number, wide = 0.5, color = light) => {
    pages[pages.length - 1].push(`q ${color} G ${wide} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S Q`)
  }
  const nextPage = () => { pages.push([]); y = 742 }
  const need = (height: number) => { if (y - height >= bottom) return false; nextPage(); return true }
  /** Writes wrapped lines down from `at` and returns the place for the next line. */
  const wrapped = (value: string, x: number, at: number, room: number, step = 12, size = 10, font: Font = 'F1') => {
    const lines = wrapPdfLines(value, room, size, font)
    lines.forEach((part, index) => text(part, x, at - index * step, size, font))
    return at - lines.length * step
  }

  pages[0].push('q 76 0 0 76 42 680 cm /Im1 Do Q')
  text('INVOICE', right, 736, 16, 'F1', dark, 'right')
  ;['Aksenov LLC', '6463 Bayside S Dr Indianapolis IN 46250', '(463) 248-8429', 'alexeasyrepair@gmail.com'].forEach((value, index) => text(value, left, 660 - index * 12, 9))
  ;[['Invoice #', invoice.invoiceNumber], ['Date', invoice.invoiceDate], ['Balance', tools.money(invoice.balance)], ['Due On', invoice.dueDate]].forEach(([label, value], index) => {
    text(label, 410, 660 - index * 14, 9)
    text(value, right, 660 - index * 14, 9, 'F1', gray, 'right')
  })

  const address = (title: string, x: number, lines: string[]) => {
    text(title, x, 590, 10, 'F2')
    return lines.filter(Boolean).reduce((at, value) => wrapped(value, x, at, 245), 575)
  }
  y = Math.min(
    address('Bill To:', left, [invoice.customerName, invoice.customerAddress, invoice.customerPhone, invoice.customerEmail]),
    address('Service Location:', 316, [invoice.customerName, invoice.customerAddress, invoice.customerPhone]),
  ) - 10

  const tableHead = () => {
    line(left, y, right, y, 2, dark)
    text('Description', left + pad, y - 19, 10, 'F2')
    text('QTY', (qty + price) / 2, y - 19, 10, 'F2', gray, 'center')
    text('Price', amount - pad, y - 19, 10, 'F2', gray, 'right')
    text('Amount', right - pad, y - 19, 10, 'F2', gray, 'right')
    line(left, y - 30, right, y - 30, 2, dark)
    y -= 30
  }
  tableHead()
  for (const item of invoice.items) {
    const lines = wrapPdfLines(item.label || 'Service', qty - left - 2 * pad, 10, 'F2'), height = 20 + lines.length * 12
    if (need(height)) tableHead()
    lines.forEach((part, index) => text(part, left + pad, y - 19 - index * 12, 10, 'F2'))
    text('1.00', (qty + price) / 2, y - 19, 10, 'F1', gray, 'center')
    text(tools.money(item.amount), amount - pad, y - 19, 10, 'F1', gray, 'right')
    text(tools.money(item.amount), right - pad, y - 19, 10, 'F1', gray, 'right')
    for (const x of [qty, price, amount]) line(x, y, x, y - height)
    y -= height
    line(left, y, right, y)
  }

  need(70)
  for (const [label, value, font] of [['Sub total', invoice.total, 'F1'], ['Total', invoice.total, 'F1'], ['Balance Due', invoice.balance, 'F2']] as const) {
    text(label, price + pad, y - 18, 10, font)
    text(tools.money(value), right - pad, y - 18, 10, font, gray, 'right')
    y -= 18
  }
  y -= 10

  need(66)
  text('Payment history', 306, y - 26, 14, 'F2', dark, 'center')
  y -= 36
  if (!invoice.payments.length) { text('No payments yet', 306, y - 14, 9, 'F1', gray, 'center'); y -= 20 }
  for (const payment of invoice.payments) {
    const lines = wrapPdfLines(payment.method || 'Payment', amount - 380, 9, 'F1'), height = 7 + lines.length * 11
    need(height)
    text(payment.createdAt ? tools.paymentDate(payment.createdAt) : '', 236, y - 14, 9)
    lines.forEach((part, index) => text(part, 380, y - 14 - index * 11, 9))
    text(tools.money(payment.amount), right - pad, y - 14, 9, 'F1', gray, 'right')
    y -= height
    line(236, y, right, y)
  }

  // The closing part stays together at the foot of the last page.
  const closing = wrapPdfLines(terms, right - left, 9, 'F1'), foot = 58 + closing.length * 11 + 30
  if (y - 12 < foot) nextPage()
  text('Terms:', left, foot - 2, 10, 'F2')
  closing.forEach((part, index) => text(part, left, foot - 15 - index * 11, 9))
  text('Notes:', left, 62, 10, 'F2')
  text('Thank you for your business!', 306, 37, 14, 'F3', dark, 'center')

  const logo = atob(tools.logo), objects: string[] = [], first = 7
  const stream = (dictionary: string, data: string) => `<< ${dictionary}/Length ${data.length} >>\nstream\n${data}\nendstream`
  const font = (name: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`
  objects.push(
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_, index) => `${first + index * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    font('Helvetica'), font('Helvetica-Bold'), font('Helvetica-Oblique'),
    stream('/Type /XObject /Subtype /Image /Width 64 /Height 64 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode ', logo),
  )
  pages.forEach((page, index) => {
    page.push(`q ${light} G 0.5 w 32 24 548 744 re S Q`)
    if (pages.length > 1) page.push(`BT ${gray} g /F1 8 Tf 540 30 Td (${index + 1} / ${pages.length}) Tj ET`)
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> /XObject << /Im1 6 0 R >> >> /Contents ${first + index * 2 + 1} 0 R >>`,
      stream('', page.join('\n')),
    )
  })

  let file = '%PDF-1.4\n'
  const offsets = objects.map((object, index) => { const at = file.length; file += `${index + 1} 0 obj\n${object}\nendobj\n`; return at })
  const xref = file.length
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(at => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}`
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return btoa(file)
}
