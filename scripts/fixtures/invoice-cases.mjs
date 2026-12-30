// Invented people, prices and addresses. Shared by the check of the PDF and the walk through the Invoice window.
const long = 'Evaporator fan motor with harness and bracket, OEM part number W10XXXXXX99, extra'
export const cases = {
  short: { lines: [['Diagnostic visit', 8900]] },
  empty: { lines: [['Labor', 0], ['Parts', 0]] },
  usual: { lines: [['Drain pump', 16500], ['Labor', 17500]], payments: [['zelle', 16500]] },
  paid: { lines: [['Drain pump', 16500], ['Door gasket', 9250], ['Labor', 17500]], payments: [['zelle', 25750], ['card', 17500]] },
  long: {
    lines: [[long, 123456], ['Control-board-assembly-without-any-space-in-its-very-long-name-W10XXXXXX99', 1284599], ['Labor', 37500]], payments: [['zelle', 123456], ['Card, tapped on the phone, first half', 200000]],
    customer: 'Bartholomew Featherstonehaugh-Cunningham and Marguerite Featherstonehaugh', address: '12875 North Meridian Corporate Parkway Boulevard, Building 14, Apartment 2207, Indianapolis, IN 46032',
    email: 'bartholomew.featherstonehaugh.cunningham.household@example-long-domain.invalid',
  },
  many: { lines: Array.from({ length: 12 }, (_, i) => [`Line number ${i + 1}`, 5000 + i]), payments: Array.from({ length: 6 }, (_, i) => ['check', 4000 + i]) },
  huge: { lines: Array.from({ length: 45 }, (_, i) => [i % 4 ? `Line number ${i + 1}` : long, 5000 + i]), payments: Array.from({ length: 25 }, (_, i) => ['check', 1000 + i]) },
  names: { lines: [['Pump \u2013 \u201cnew\u201d (50%) \\ caf\u00e9', 5000]], customer: 'Jos\u00e9 N\u00fa\u00f1ez O\u2019Brien \u0160imek' },
}
export const customer = name => cases[name].customer || { short: 'Leila Haddad', empty: 'Owen Lindqvist', usual: 'Nora Whitfield', paid: 'Caleb Ostrander', many: 'Imogen Tarrant', huge: 'Desmond Achterberg' }[name]
export async function addInvoiceJobs(lab) {
  for (const [name, one] of Object.entries(cases)) {
    await lab.addJob(name, one.lines, { customer: customer(name) })
    const payments = (one.payments || []).map(([method, cents], i) => ({ id: `payment-${i}`, amount: cents / 100, method, createdAt: `2026-12-${10 + i % 20}T15:0${i % 10}:00.000Z` }))
    await lab.db.query('update jobs set address = coalesce($2, address), email = coalesce($3, email), payments = $4 where id = $1', [name, one.address || null, one.email || null, JSON.stringify(payments)])
  }
}
