import { useId, useState } from 'react'

export type PaymentAmountFieldsProps = {
  totalCents: number
  paidCents: number
  balanceCents: number
  items: { id: string; label: string; cents: number }[]
  amount: string
  onAmountChange: (value: string) => void
  disabled?: boolean
  /** What the client signed to pay today and has not paid yet. */
  agreedCents?: number
}

export function PaymentAmountFields({ totalCents, paidCents, balanceCents, items, amount, onAmountChange, disabled = false, agreedCents = 0 }: PaymentAmountFieldsProps) {
  const [selected, setSelected] = useState<string[]>([])
  const id = useId()
  const money = (value: number) => `$${(value / 100).toFixed(2)}`
  return <>
    <dl className="tap-payment-summary">
      <div><dt>Order total</dt><dd>{money(totalCents)}</dd></div>
      <div><dt>Paid</dt><dd>{money(paidCents)}</dd></div>
      <div><dt>Remaining</dt><dd>{money(balanceCents)}</dd></div>
    </dl>
    <label className="tap-payment-amount-heading" htmlFor={id}>Payment amount</label>
    <input id={id} className="payment-amount" inputMode="decimal" value={amount} placeholder="Enter amount received" disabled={disabled} onChange={event => { onAmountChange(event.target.value); setSelected([]) }} />
    {agreedCents > 0 && agreedCents < balanceCents ? <button type="button" className="back-button" disabled={disabled} onClick={() => { onAmountChange((agreedCents / 100).toFixed(2)); setSelected([]) }}>Agreed for today, {money(agreedCents)}</button> : null}
    <button type="button" className="back-button" disabled={disabled} onClick={() => { onAmountChange((balanceCents / 100).toFixed(2)); setSelected([]) }}>All that is left, {money(balanceCents)}</button>
    <fieldset className="payment-item-options" disabled={disabled}><legend>Or tick what is being paid</legend>{items.map(item => <label key={item.id} className="tap-payment-item">
      <input type="checkbox" checked={selected.includes(item.id)} onChange={event => {
        const next = event.target.checked ? [...selected, item.id] : selected.filter(id => id !== item.id)
        setSelected(next)
        onAmountChange((items.filter(row => next.includes(row.id)).reduce((sum, row) => sum + row.cents, 0) / 100).toFixed(2))
      }} />
      <span>{item.label}</span><strong>{money(item.cents)}</strong>
    </label>)}</fieldset>
  </>
}
