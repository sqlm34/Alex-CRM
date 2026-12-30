import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isLivePayment, isReturnedPayment, lineStates, type LinePayment, type PaidLine, type PaymentLines, type WorkLine } from '../shared/linePayments'
import { fetchPaymentLines, savePaymentLines } from './api'

/** Lines ticked for a payment that is being saved. The server adds the payment itself, by hand or after Tap to Pay; then its lines are saved. */
const expected = new Map<string, { before: string[]; cents: number; lines: PaidLine[] }>()

type Payment = { id: string; amount: number; status?: string; voidedAt?: string }
type Order = { id: string; payments: Payment[]; financeItems: unknown[] }
export function useLinePayments({ id: jobId, payments: jobPayments, financeItems }: Order, items: { id: string; label: string; lineTotalCents?: number }[], balanceCents: number, token: string | undefined, ready: boolean) {
  const [state, setState] = useState<{ jobId: string; value: PaymentLines | null }>({ jobId: '', value: null })
  const [problem, setProblem] = useState('')
  const run = useRef(0), picked = useRef<PaidLine[]>([])
  // An old order with a price and no lines is shown with invented ones: there is nothing to tie a payment to.
  const ownLines = financeItems.length > 0
  const paymentKey = JSON.stringify(jobPayments.map(({ id, amount, status, voidedAt }) => ({ id, cents: Math.round(amount * 100), status, voidedAt })))
  const payments = useMemo(() => JSON.parse(paymentKey) as LinePayment[], [paymentKey])
  const save = useCallback(async (payment: string, lines: PaidLine[]) => {
    const current = ++run.current, value = await savePaymentLines(jobId, payment, lines, token)
    if (run.current === current) setState({ jobId, value })
  }, [jobId, token])
  useEffect(() => {
    if (!ready || !token || !payments.length) return
    const wait = expected.get(jobId)
    const paid = wait && payments.find(payment => isLivePayment(payment) && payment.cents === wait.cents && !wait.before.includes(payment.id))
    const load = async () => {
      const current = ++run.current
      try {
        const value = await fetchPaymentLines(jobId, token)
        if (run.current === current) setState({ jobId, value })
      } catch { /* The lines stay unmarked, which is never wrong. The next change asks again. */ }
    }
    if (!paid) { void load(); return }
    expected.delete(jobId)
    save(paid.id, wait.lines).then(() => setProblem(''), () => {
      setProblem('The payment is saved, but not what it was for. Choose it here.')
      void load()
    })
  }, [jobId, payments, ready, save, token])
  useEffect(() => () => { run.current += 1 }, [])

  const saved = state.jobId === jobId ? state.value : null
  const work: WorkLine[] = items.map(item => ({ id: item.id, label: item.label || 'Item', cents: item.lineTotalCents || 0 }))
  return {
    saved, work, payments, balanceCents, ownLines, save, problem,
    states: lineStates(work, payments, saved, balanceCents),
    pick: (lines: PaidLine[]) => { picked.current = lines },
    /** Before a payment is saved or taken: its lines are saved as soon as it is in the order. */
    expect: (cents: number) => {
      setProblem('')
      if (ownLines && picked.current.length) expected.set(jobId, { before: payments.map(payment => payment.id), cents, lines: picked.current })
      else expected.delete(jobId)
    },
    forget: () => { expected.delete(jobId) },
  }
}
export type Lines = ReturnType<typeof useLinePayments>

/** After the kind of a payment that no longer counts: whether the money went back or the entry was only voided. */
export function paymentEnd(payment: Payment, { saved }: Lines) {
  return isReturnedPayment({ ...payment, cents: 0 }, saved) ? ', refunded' : payment.status === 'voided' ? ', voided' : ''
}
