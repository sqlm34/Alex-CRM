/** The part of one payment that went to one line of Work and parts. The name is kept as it was then. */
export type PaidLine = { id: string; label: string; cents: number }
/** What the server remembers beside the payments: the lines each one was for, and which voided ones were really given back. */
export type PaymentLines = { lines: Record<string, PaidLine[]>; returned: string[] }
export type WorkLine = { id: string; label: string; cents: number }
export type LinePayment = { id: string; cents: number; status?: string; voidedAt?: string }
export type LineState = { paid: number; left: number; refunded: number }

export const isLivePayment = (payment: LinePayment) => !payment.voidedAt && ['', 'succeeded', 'completed', 'paid'].includes((payment.status || '').toLowerCase())
/** Money that went back to the client. A payment that was only voided, or voided as a wrong entry, is not that. */
export const isReturnedPayment = (payment: LinePayment, saved: PaymentLines | null) => payment.status?.toLowerCase() === 'refunded' || Boolean(saved?.returned.includes(payment.id))

/**
 * What is certainly paid on each line. Certain is only: the whole order is paid, the order has a single line,
 * or the payment was saved together with the lines it was for. Anything else stays unmarked.
 */
export function lineStates(work: WorkLine[], payments: LinePayment[], saved: PaymentLines | null, balanceCents: number): Record<string, LineState> {
  const priced = work.filter(line => line.cents > 0), covered = priced.length > 0 && balanceCents <= 0
  const live = payments.filter(isLivePayment), returned = payments.filter(payment => isReturnedPayment(payment, saved))
  const sum = (from: LinePayment[], id: string) => from.reduce((all, payment) => all + (saved?.lines[payment.id] || []).reduce((part, line) => line.id === id ? part + line.cents : part, 0), 0)
  return Object.fromEntries(work.map(({ id, cents }) => {
    const known = covered ? cents : priced.length === 1 && cents > 0 ? live.reduce((all, payment) => all + payment.cents, 0) : sum(live, id)
    const paid = Math.max(0, Math.min(cents, known)), left = Math.max(0, cents) - paid
    return [id, { paid, left, refunded: Math.min(left, sum(returned, id)) }]
  }))
}

/** Puts the money on the ticked lines in the order they were ticked; the last one may get only a part. */
export function shareAmong(ids: string[], cents: number, open: { id: string; label: string; left: number }[]): PaidLine[] {
  let rest = Math.max(0, cents)
  return ids.flatMap(id => {
    const line = open.find(row => row.id === id), part = Math.min(rest, line?.left || 0)
    rest -= part
    return line && part > 0 ? [{ id, label: line.label, cents: part }] : []
  })
}

/** The line a typed amount can only mean: the single open one, everything that is left, or the one line with exactly this price. */
export function linesForAmount(cents: number, open: { id: string; left: number }[]): string[] {
  if (!(cents > 0)) return []
  if (open.length === 1) return [open[0].id]
  if (cents === open.reduce((sum, line) => sum + line.left, 0)) return open.map(line => line.id)
  const same = open.filter(line => line.left === cents)
  return same.length === 1 ? [same[0].id] : []
}
