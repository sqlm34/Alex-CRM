// The client's signature under the diagnosis, the repair and its price. Used by the server and the CRM.
export type SignatureStroke = [number, number][]
export type ApprovalItem = { label: string; quantity: number; amountCents: number }
/** What was paid before signing, what the client pays before the repair, and what is left for the end. */
export type PaymentPlan = { paidCents: number; todayCents: number; laterCents: number }
/** Exactly what the client's page showed. */
export type ApprovalContent = PaymentPlan & { orderNumber: string; customer: string; appliance: string; diagnosis: string; items: ApprovalItem[]; totalCents: number; agreement: string }
export type ApprovalStatus = 'waiting' | 'signed' | 'expired' | 'closed'
export type PublicApproval = Partial<ApprovalContent> & { status: ApprovalStatus; version?: string; signerName?: string; signedAt?: string; strokes?: SignatureStroke[]; paidNowCents?: number }
export type StaffApproval = { id: string; url: string; status: 'waiting' | 'signed' | 'expired'; diagnosis: string; first: string[]; preparedAt: string; signed?: ApprovalContent & { signerName: string; signedAt: string; strokes: SignatureStroke[]; phone: string } }
/** The client chose not to repair. `quote` holds the order's own lines, to put them back if the client calls later. */
export type DeclinedQuote = { id: string; declinedAt: string; totalCents: number; items: ApprovalItem[]; quote: Record<string, unknown>[] }
/** `current`: the newest signature still matches the order's work and price. */
export type JobApprovals = { open: StaffApproval | null; signed: StaffApproval[]; declined: DeclinedQuote[]; current: boolean }

export const signatureWidth = 1000
export const signatureHeight = 360

export const approvalMoney = (cents: number) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** `first` are the lines paid before the repair, usually the parts. Money received earlier counts toward them. */
export function paymentPlan(lines: { id: string; cents: number }[], first: string[], totalCents: number, paidCents: number): PaymentPlan {
  const left = Math.max(0, totalCents - paidCents)
  const wanted = lines.filter(line => first.includes(line.id)).reduce((sum, line) => sum + line.cents, 0)
  const todayCents = Math.min(left, Math.max(0, wanted - paidCents))
  return { paidCents, todayCents, laterCents: left - todayCents }
}

export function approvalAgreement(totalCents: number, { paidCents, todayCents, laterCents }: PaymentPlan) {
  const parts = [paidCents > 0 && `${approvalMoney(paidCents)} already paid`, todayCents > 0 && `${approvalMoney(todayCents)} due today`, laterCents > 0 && `${approvalMoney(laterCents)} due when the repair is finished`].filter(Boolean)
  const plan = parts.length > 1 ? `: ${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : todayCents > 0 ? ', due today' : laterCents > 0 ? ', due when the repair is finished' : ''
  return `I agree with the diagnosis and approve the repair listed on this page by Alex Appliance Repair (Aksenov LLC) for a total of ${approvalMoney(totalCents)}${plan}.`
}

export const signaturePath = (strokes: SignatureStroke[]) => strokes
  .map(stroke => stroke.map(([x, y], index) => `${index ? 'L' : 'M'}${x} ${y}`).join('') + (stroke.length === 1 ? 'h1' : '')).join('')

/** Accepts only a real drawing: inside the box, not endless, longer than a dot. */
export function readSignature(value: unknown): SignatureStroke[] | null {
  if (!Array.isArray(value) || !value.length || value.length > 60) return null
  let points = 0, length = 0
  const strokes: SignatureStroke[] = []
  for (const raw of value) {
    if (!Array.isArray(raw) || !raw.length || (points += raw.length) > 3000) return null
    const stroke: SignatureStroke = []
    for (const point of raw) {
      if (!Array.isArray(point) || point.length !== 2) return null
      const [x, y] = point
      if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x > signatureWidth || y > signatureHeight) return null
      const last = stroke[stroke.length - 1]
      if (last) length += Math.hypot(x - last[0], y - last[1])
      stroke.push([x, y])
    }
    strokes.push(stroke)
  }
  return length >= 120 ? strokes : null
}
