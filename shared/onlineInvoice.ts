// Shared by the Worker, the CRM and the public payment page.

export type SignatureStroke = [number, number][]

export const signatureWidth = 1000
export const signatureHeight = 320
export const minimumOnlineCents = 50

export type PublicInvoiceStatus =
  | 'payable'
  | 'processing'
  | 'paid'
  | 'nothing_due'
  | 'replaced'
  | 'expired'
  | 'canceled'

export type OnlinePayment = { amountCents: number; paidAt: string; cardBrand?: string }

export type PublicInvoice = {
  status: PublicInvoiceStatus
  publishableKey?: string
  currency?: string
  invoiceNumber?: string
  invoiceDate?: string
  dueDate?: string
  customer?: string
  service?: string
  items?: { label: string; description: string; quantity: number; amountCents: number }[]
  totalCents?: number
  paidCents?: number
  balanceCents?: number
  dueCents?: number
  deposit?: boolean
  version?: string
  agreement?: string
  payment?: OnlinePayment
}

export type InvoiceSignature = {
  signerName: string
  signedAt: string
  amountCents: number
  strokes: SignatureStroke[]
}

export type InvoicePaymentLink = {
  id: string
  url: string
  invoiceNumber: string
  requestedCents: number | null
  dueCents: number
  status: PublicInvoiceStatus
  createdAt: string
  expiresAt: string
  emailedAt?: string
  viewedAt?: string
  payment?: OnlinePayment
  paymentIntentId?: string
  needsReview?: boolean
  signature?: InvoiceSignature
}

/** Dates are plain YYYY-MM-DD strings, so no time zone can move them. */
export type InvoiceDates = { invoiceDate: string; dueDate: string }

export type StaffInvoice = {
  enabled: boolean
  /** null until "Create Invoice" is pressed for this order. */
  dates: InvoiceDates | null
  link: InvoicePaymentLink | null
}

export function invoiceDay(value: string) {
  const date = new Date(`${value}T12:00:00Z`)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
}

export const usd = (cents: number) =>
  `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export function paymentAgreement(amountCents: number, invoiceNumber: string) {
  return `I authorize Alex Appliance Repair (Aksenov LLC) to charge my card ${usd(amountCents)} for invoice #${invoiceNumber} shown on this page.`
}

/** Accepts only a real drawing: bounded, inside the pad and longer than a dot. */
export function normalizeSignature(value: unknown): SignatureStroke[] | null {
  if (!Array.isArray(value) || !value.length || value.length > 60) return null
  let points = 0
  let length = 0
  const strokes: SignatureStroke[] = []
  for (const raw of value) {
    if (!Array.isArray(raw) || !raw.length) return null
    points += raw.length
    if (points > 3000) return null
    const stroke: SignatureStroke = []
    for (const point of raw) {
      if (!Array.isArray(point) || point.length !== 2) return null
      const [x, y] = point
      if (!Number.isInteger(x) || !Number.isInteger(y)) return null
      if (x < 0 || y < 0 || x > signatureWidth || y > signatureHeight) return null
      const previous = stroke[stroke.length - 1]
      if (previous) length += Math.hypot(x - previous[0], y - previous[1])
      stroke.push([x, y])
    }
    strokes.push(stroke)
  }
  return length >= 120 ? strokes : null
}

export const signaturePath = (strokes: SignatureStroke[]) =>
  strokes
    .map((stroke) => stroke.map(([x, y], index) => `${index ? 'L' : 'M'}${x} ${y}`).join('') + (stroke.length === 1 ? 'h1' : ''))
    .join('')
