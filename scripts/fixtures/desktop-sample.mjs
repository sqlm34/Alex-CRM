// The sample server of demo/demo-api.js for a page that asks the working address: the same invented people, with enough orders, clients and calls
// to fill a large screen. Runs inside the page, so nothing ever leaves the test browser.
import { readFileSync } from 'node:fs'

const orders = `
  Object.assign(people, {
    marta: ['Marta Lindqvist', '(317) 555-0111', 'marta@example.com', '702 Fox Glove Ln, Carmel, IN 46032'], owen: ['Owen Achterberg', '(317) 555-0112', '', '5120 Lantern Rd, Fishers, IN 46038'],
    leila: ['Leila Haddad', '(463) 555-0113', 'leila@example.com', '19 Quarry Stone Ct, Noblesville, IN 46062'], tobias: ['Tobias Renner', '(317) 555-0115', 'tobias@example.com', '844 Birch Hollow, Westfield, IN 46074'],
    grace: ['Grace Okafor', '(317) 555-0116', '', '2270 Juniper Trl, Zionsville, IN 46077'], hugo: ['Hugo Castellan', '(317) 555-0117', 'hugo@example.com', '61 Tall Reed Dr, Carmel, IN 46033'],
    june: ['June Abernathy', '(317) 555-0118', 'june@example.com', '3904 Slate Run, Fishers, IN 46037'], ravi: ['Ravi Subramanian', '(463) 555-0120', '', '15 Copper Beech Way, McCordsville, IN 46055'],
  })
  const windows = ['9:00 AM - 11:00 AM', '11:00 AM - 1:00 PM', '1:00 PM - 3:00 PM', '3:00 PM - 5:00 PM']
  const machines = [['Whirlpool washer', 'Stops before the spin.'], ['Samsung refrigerator', 'Ice in the back, warm on top.'], ['GE dishwasher', 'Leaves water at the bottom.'], ['LG dryer', 'Runs, no heat.'], ['Bosch dishwasher', 'Error E15, water under the unit.'], ['Maytag washer', 'Does not fill with cold water.'], ['KitchenAid refrigerator', 'Loud fan, frost on the coil.'], ['Electrolux dryer', 'Shuts off after ten minutes.']]
  const names = Object.keys(people)
  ;[2, 3, 3, 5, 6, 6, 7, 8, 9, 9, 12, 13].forEach((n, i) => jobs.push(job('E-' + i, names[(i * 5 + 6) % names.length], n, windows[i % 4], 'scheduled', ...machines[i % 8], { source: ['website', 'google', 'phone'][i % 3], items: i % 2 ? [item('Service call', 8900)] : [] })))
  for (let i = 0; i < 34; i++) jobs.push(job('H-' + i, names[(i * 3 + 1) % names.length], -13 - i * 2, windows[(i + 1) % 4], i % 7 === 3 ? 'canceled' : 'complete', ...machines[(i + 3) % 8], { source: ['website', 'google', 'phone', 'google_maps'][i % 4], items: [item('Labor', 14000 + i * 100)], pays: i % 9 === 4 ? [] : [pay(14000 + i * 100, ['Zelle', 'Check', 'Venmo'][i % 3], -13 - i * 2)] }))
`
const more = `
  const directory = Array.from({ length: 24 }, (_, i) => ({ id: 'client:' + i, customer: ['Alma', 'Bruno', 'Celia', 'Dorian', 'Edith', 'Felix'][i % 6] + ' ' + ['Marsh', 'Quill', 'Rowan', 'Sayer'][i % 4], phone: '31755502' + String(i).padStart(2, '0'), email: '', address: (100 + i * 7) + ' Orchard St, Carmel, IN 46032' }))
  for (let i = 0; i < 9; i++) calls.push(call('call-x' + i, -3 - i, '1' + i % 9 + ':15', { customer: i % 3 ? people[names[i]][0] : null, caller_phone: people[names[i]][1], duration_ms: 90000 + i * 11000, outcome: i % 2 ? 'booked' : 'information', job_id: i % 2 ? 'E-' + i : null, summary: i % 2 ? 'Booked a visit after a short talk about the appliance.' : 'Asked about the diagnostic fee and the service area.', location: { city: 'Carmel', zip: '46032' } }))
`
const answers = `
    ['GET', '/api/clients', () => directory],
    ['PATCH', '/api/clients/([^/]+)', (id, b) => Object.assign(directory.find(c => c.id === id), b)],
    ['POST', '/api/past-orders/find', (_, b) => String(b.phone).replace(/\\D/g, '').endsWith('5550142') || String(b.client).startsWith('client:') ? [{ id: 'past-1', number: '604', customer: 'Sample', phone: '', address: '1 Sample St, Carmel, IN', service_date: '2025-08-14', service_window: '9 AM to 11 AM', name: '', job_type: 'Washer repair', status: 'Done', description: 'Drain pump replaced.', total: 265, due: 0, link: '', tags: [], notes: [], items: [{ name: 'Labor', description: '', quantity: 1, total: 265 }], payments: [{ date: '2025-08-14', amount: 265, type: 'check_offline', pending: false }] }] : []],
    ['POST', '/api/receptionist/calls-seen', () => ({ new_calls: 0 })],
`

export function sampleServer(api) {
  let code = readFileSync(new URL('../../demo/demo-api.js', import.meta.url), 'utf8')
  for (const [anchor, text] of [
    ["const API = 'https://crm-demo.invalid'", `const API = '${api}'`],
    ["  const inPhone = location.hash === '#phone'\n", '  const inPhone = true\n'],
    ['window.google ||= { maps: {', 'window.google ||= { maps: { event: { addListener() { return { remove() {} } }, clearInstanceListeners() {}, removeListener() {} }, places: { Autocomplete: class { addListener() { return { remove() {} } } setFields() {} setOptions() {} getPlace() {} } }, '],
    ['  const drafts = [{', `${orders}  const drafts = [{`],
    ['  let abandoned = [', `${more}  let abandoned = [`],
    ['  const routes = [\n', `  const routes = [\n${answers}`],
  ]) {
    if (code.split(anchor).length !== 2) throw Error(`expected once: ${anchor}`)
    code = code.replace(anchor, () => text)
  }
  return code
}
