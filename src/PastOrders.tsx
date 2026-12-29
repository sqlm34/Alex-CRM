import { useEffect, useState } from 'react'
import { fetchPastOrders, type PastOrder } from './api'

const usd = (value: number) => value.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
const longDay = (value: string) => value ? new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''
const statusClass = (status: string) => /^done/i.test(status) ? 'complete' : /^cancel/i.test(status) ? 'canceled' : 'scheduled'
const paidBy = (type: string) => { const text = type.replace(/_offline$/, '').replace(/_/g, ' '); return text.charAt(0).toUpperCase() + text.slice(1) }

/** Orders finished in Workiz before the CRM existed. Read only, and never part of the CRM's own orders. */
export function PastOrders({ client, token }: { client: { id: string; phone: string }; token?: string }) {
  const [orders, setOrders] = useState<PastOrder[]>([])
  // Looked up once per opened card: typing in the phone field must not start a search on every key.
  useEffect(() => {
    let cancelled = false
    setOrders([])
    void fetchPastOrders(client.id, client.phone, token).then(rows => { if (!cancelled) setOrders(rows) }).catch(() => undefined)
    return () => { cancelled = true }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client.id, token])
  if (!orders.length) return null
  return <>
    <h2>Past orders from Workiz</h2>
    <div className="past-orders">{orders.map(order => <details className="ui-disclosure" key={order.id}>
      <summary>
        <span>{order.job_type || order.name || 'Appliance repair'}<small>{longDay(order.service_date)}, Workiz #{order.number}{order.total ? `, ${usd(order.total)}` : ''}</small></span>
        <span className={`ui-tag ${statusClass(order.status)}`}>{order.status}</span>
      </summary>
      <div>
        {order.name && order.job_type ? <p>{order.name}</p> : null}
        {order.description ? <p style={{ whiteSpace: 'pre-line' }}>{order.description}</p> : null}
        <p>{order.customer}, {order.address}{order.service_window ? <><br />{order.service_window}</> : null}</p>
        {order.items.length ? <p>{order.items.map((item, index) => <span key={index} style={{ display: 'block' }}>{item.name}{item.quantity > 1 ? ` x ${item.quantity}` : ''}: {usd(item.total)}</span>)}</p> : null}
        {order.total ? <p><strong>Total {usd(order.total)}</strong>{order.due > 0 ? `, not paid ${usd(order.due)}` : ''}
          {order.payments.map((payment, index) => <span key={index} style={{ display: 'block' }}>{paidBy(payment.type)} {usd(payment.amount)}{payment.date ? `, ${longDay(payment.date)}` : ''}{payment.pending ? ', pending' : ''}</span>)}</p> : null}
        {order.notes.map((note, index) => <p key={index} style={{ whiteSpace: 'pre-line' }}><small style={{ display: 'block' }}>Note{note.date ? `, ${longDay(note.date)}` : ''}</small>{note.text}</p>)}
        {order.tags.length ? <p>{order.tags.map(tag => <span className="ui-tag" key={tag} style={{ marginRight: 6 }}>{tag}</span>)}</p> : null}
        {order.link ? <p><a href={order.link} target="_blank" rel="noreferrer">Photos and full order in Workiz</a></p> : null}
      </div>
    </details>)}</div>
  </>
}
