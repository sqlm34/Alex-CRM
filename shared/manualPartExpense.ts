import type { ReceiptData } from './receipts'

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
  return { supplier: '', date: '', currency: 'USD', items: [{ description: name, partNumber, quantity, amountCents: totalCents }], subtotalCents: totalCents, taxCents: null, shippingCents: null, totalCents, expenseCents: totalCents }
}
