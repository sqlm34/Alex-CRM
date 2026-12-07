import { validateReceipt, type ReceiptData } from './receipts.ts'

export function manualPartExpense(value: unknown): ReceiptData {
  const input = value as Record<string, unknown> | null
  const name = typeof input?.name === 'string' ? input.name.trim() : ''
  const partNumber = typeof input?.partNumber === 'string' ? input.partNumber.trim() : ''
  const { quantity, unitCostCents } = input || {}
  if (!name || name.length > 500) throw new Error('Enter a part name (up to 500 characters).')
  if (!partNumber || partNumber.length > 100) throw new Error('Enter a part number (up to 100 characters).')
  if (typeof quantity !== 'number' || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100000) throw new Error('Enter a positive whole quantity.')
  if (typeof unitCostCents !== 'number' || !Number.isSafeInteger(unitCostCents) || unitCostCents < 1 || unitCostCents > 100000000 || unitCostCents * quantity > 100000000) throw new Error('Enter a positive unit cost and a total no greater than $1,000,000.')
  const totalCents = unitCostCents * quantity
  const cost: ReceiptData = { supplier: '', date: '', currency: 'USD', items: [{ description: name, partNumber, quantity, amountCents: totalCents }], subtotalCents: totalCents, taxCents: null, shippingCents: null, totalCents, expenseCents: totalCents }
  const paid = input?.paidPurchase
  if (paid === undefined) return cost
  if (!paid || typeof paid !== 'object' || Array.isArray(paid)) throw new Error('Invalid paid purchase.')
  const details = paid as Record<string, unknown>
  const supplier = typeof details.supplier === 'string' ? details.supplier.trim() : ''
  const reference = typeof details.reference === 'string' ? details.reference.trim() : ''
  const date = typeof details.date === 'string' ? details.date : ''
  if (!reference || reference.length > 100) throw new Error('Enter the supplier order or invoice number.')
  if (date < '1900-01-01' || date > '2199-12-31') throw new Error('Enter the actual date the supplier was paid.')
  return { ...validateReceipt({ ...cost, supplier, date }, true), nestwisePaidReference: reference }
}
