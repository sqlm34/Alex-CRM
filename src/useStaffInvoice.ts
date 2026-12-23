import { useCallback, useEffect, useRef, useState } from 'react'
import type { InvoiceDates, StaffInvoice } from '../shared/onlineInvoice'
import { cancelPaymentLink, createPaymentLink, emailPaymentLink, fetchStaffInvoice, saveInvoiceDates } from './api'

const empty: StaffInvoice = { enabled: false, dates: null, link: null }

/** Server state of one order's invoice: its dates, payment link and signature. */
export function useStaffInvoice(jobId: string, token: string | undefined, recordedIntents: string, onPaid: () => void) {
  const [saved, setSaved] = useState<{ jobId: string; value: StaffInvoice }>({ jobId, value: empty })
  const value = saved.jobId === jobId ? saved.value : empty
  const reported = useRef('')
  const paidCallback = useRef(onPaid)
  useEffect(() => { paidCallback.current = onPaid })

  const accept = useCallback((next: StaffInvoice) => {
    setSaved({ jobId, value: next })
    return next
  }, [jobId])

  useEffect(() => {
    if (!token) return
    let current = true
    const load = () => fetchStaffInvoice(jobId, token).then((next) => { if (current) accept(next) }).catch(() => undefined)
    void load()
    // The client pays elsewhere; look again when staff come back to the app.
    const onVisible = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      current = false
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [jobId, token, accept])

  // The server has already put this payment into the order; reload the order once.
  const intent = value.link?.needsReview ? '' : value.link?.paymentIntentId || ''
  const missing = Boolean(intent) && !recordedIntents.split(' ').includes(intent)
  useEffect(() => {
    if (!missing || reported.current === intent) return
    reported.current = intent
    paidCallback.current()
  }, [missing, intent])

  return {
    ...value,
    refresh: async () => accept(await fetchStaffInvoice(jobId, token)),
    saveDates: async (dates: InvoiceDates) => accept(await saveInvoiceDates(jobId, dates, token)),
    prepareLink: async (amountCents: number | null) => {
      const { link } = accept(await createPaymentLink(jobId, amountCents, token))
      if (!link) throw new Error('The payment link was not created.')
      return link
    },
    sendEmail: async () => {
      const { email, ...next } = await emailPaymentLink(jobId, token)
      accept(next)
      return email
    },
    turnOff: async () => accept(await cancelPaymentLink(jobId, token)),
  }
}

export type StaffInvoiceState = ReturnType<typeof useStaffInvoice>
