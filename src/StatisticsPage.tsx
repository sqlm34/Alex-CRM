import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { fetchStatistics, fetchOrdersWithoutReceipts, fetchStatisticsOrders, fetchStatisticsPartPurchases, fetchClosedOrderProfit, type ClosedOrderProfit, type MissingReceiptOrder, type StatisticsPartPurchase } from './api'
import { orderDays, savedSourceSeries, type MonthlyStatistics, type AcquisitionStatistics, type OrderStatusStatistics, type StatisticsView, type StatisticsOrderFilter } from './statistics'
import './StatisticsPage.css'

// Website, Phone, Google, Other: checked together for color-blind readers.
const colors = ['#eda100', '#2a78d6', '#008300', '#8b8f96']
const money = (cents: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100)
const orderFilters: { status: StatisticsOrderFilter; label: string; count: keyof Omit<OrderStatusStatistics, 'month'> }[] = [
  { status: 'all', label: 'All orders', count: 'total' }, { status: 'complete', label: 'Completed', count: 'completed' },
  { status: 'canceled', label: 'Canceled', count: 'canceled' }, { status: 'active', label: 'Active', count: 'active' },
]

function StatisticsChart({ series, max, label, month }: { series: ReturnType<typeof savedSourceSeries>; max: number; label: string; month: string }) {
  const [day, setDay] = useState<number | null>(null)
  const days = series[0].values.length
  const shown = series.filter(s => s.source !== 'Other' || s.total)
  const dayLabel = (value: number) => new Date(`${month}-${String(value).padStart(2, '0')}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  return <figure className="statistics-chart-container">
    <figcaption className="statistics-readout">{day === null ? 'New orders per day' : <><b>{dayLabel(day)}</b> {shown.map(s => `${s.source} ${s.values[day - 1]}`).join(', ')}</>}</figcaption>
    <div className="statistics-chart" role="img" aria-label={label} onPointerLeave={() => setDay(null)}>
      <span className="statistics-chart-max">{max}</span>
      {Array.from({ length: days }, (_, index) => <div key={index} className={day === index + 1 ? 'active' : ''} onPointerEnter={() => setDay(index + 1)} onPointerDown={() => setDay(index + 1)}>
        {shown.map(s => s.values[index] ? <i key={s.source} style={{ height: `${s.values[index] / max * 100}%`, background: colors[series.indexOf(s)] }} /> : null)}
      </div>)}
    </div>
    <div className="statistics-chart-days"><span>1</span><span>{Math.round(days / 2)}</span><span>{days}</span></div>
  </figure>
}

export function StatisticsPage({ token, view, onViewChange, orderNumbers, onOpenJob }: { token?: string; view: StatisticsView; onViewChange: (view: StatisticsView) => void; orderNumbers: Map<string,string>; onOpenJob: (id: string) => Promise<void> }) {
  const [defaultMonth] = useState(() => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Indiana/Indianapolis', year: 'numeric', month: '2-digit' }).formatToParts(new Date())
    return `${parts.find(p => p.type === 'year')!.value}-${parts.find(p => p.type === 'month')!.value}`
  })
  const month = view.month || defaultMonth
  const [missing, setMissing] = useState<{ key: string; orders?: MissingReceiptOrder[]; error?: string } | null>(null)
  const [opening, setOpening] = useState('')
  const [purchases, setPurchases] = useState<{ key: string; rows?: StatisticsPartPurchase[]; error?: string } | null>(null)
  const [orderStatuses, setOrderStatuses] = useState<OrderStatusStatistics[]>([])
  const [statusOrders, setStatusOrders] = useState<{ key: string; orders?: MissingReceiptOrder[]; error?: string } | null>(null)
  const [openError, setOpenError] = useState('')
  const [profit, setProfit] = useState<{ key: string; report?: ClosedOrderProfit; error?: string } | null>(null)
  const [reports, setReports] = useState<MonthlyStatistics[] | null>(null)
  const [cashReporting, setCashReporting] = useState(false)
  const [acquisition, setAcquisition] = useState<AcquisitionStatistics | null>(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const missingKey = `${month}:${revision}`
  const statusKey = `${month}:${view.orderStatus}:${revision}`
  useEffect(() => {
    const controller = new AbortController()
    fetchClosedOrderProfit(month, token, controller.signal).then(report => {
      if (!controller.signal.aborted) setProfit({ key: missingKey, report })
    }).catch(e => {
      if (!controller.signal.aborted) setProfit({ key: missingKey, error: e.message })
    })
    return () => controller.abort()
  }, [month, token, missingKey])
  const openingLock = useRef(false)
  const openOrder = (id: string) => {
    if (openingLock.current) return
    openingLock.current = true
    setOpening(id); setOpenError('')
    void onOpenJob(id).catch(e => setOpenError(e.message || 'Unable to open order')).finally(() => { openingLock.current = false; setOpening('') })
  }
  useEffect(() => {
    if (!view.partsExpanded) return
    const controller = new AbortController()
    fetchStatisticsPartPurchases(month, token, controller.signal).then(data => {
      if (!controller.signal.aborted) setPurchases({ key: missingKey, rows: data.purchases })
    }).catch(e => { if (!controller.signal.aborted) setPurchases({ key: missingKey, error: e.message }) })
    return () => controller.abort()
  }, [month, token, missingKey, view.partsExpanded])
  useEffect(() => {
    if (!view.orderStatus) return
    const controller = new AbortController()
    fetchStatisticsOrders(month, view.orderStatus, token, controller.signal).then(data => {
      if (!controller.signal.aborted) setStatusOrders({ key: statusKey, orders: data.orders })
    }).catch(e => { if (!controller.signal.aborted) setStatusOrders({ key: statusKey, error: e.message }) })
    return () => controller.abort()
  }, [month, view.orderStatus, token, statusKey])
  useEffect(() => {
    if (!view.expanded) return
    const controller = new AbortController()
    fetchOrdersWithoutReceipts(month, token, controller.signal).then(data => {
      if (!controller.signal.aborted) setMissing({ key: missingKey, orders: data.orders })
    }).catch(e => { if (!controller.signal.aborted) setMissing({ key: missingKey, error: e.message }) })
    return () => controller.abort()
  }, [month, token, missingKey, view.expanded])
  useEffect(() => {
    const controller = new AbortController()
    fetchStatistics(token, controller.signal).then(data => {
      if (!controller.signal.aborted) { setReports(data.reports); setOrderStatuses(data.orderStatuses ?? []); setCashReporting(data.paymentDateReporting === true); setAcquisition(data.acquisition ?? null); setError('') }
    }).catch(e => { if (!controller.signal.aborted) setError(e.message) })
    return () => controller.abort()
  }, [token, revision])
  const totals: MonthlyStatistics = reports?.find(r => r.month === month) || { month, orders: 0, gross: 0, parts: 0, fees: 0, net: 0, withoutReceipts: 0, days: [], ...(cashReporting ? { received: 0, receivedFees: 0, receivedNet: 0 } : {}) }
  const series = savedSourceSeries(totals)
  const max = Math.max(1, ...series[0].values.map((_, day) => series.reduce((sum, s) => sum + s.values[day], 0)))
  const months = [...new Set([month, ...orderStatuses.map(r => r.month), ...(reports || []).map(r => r.month), ...(acquisition?.calls || []).map(r => r.month), ...(acquisition?.orders || []).map(r => r.month)])].sort().reverse()
  const statusCounts = orderStatuses.find(row => row.month === month)
  const monthLabel = (value: string) => new Date(`${value}-15T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
  const monthAt = months.indexOf(month)
  const received = totals.received ?? 0, partsPaid = totals.receivedParts ?? totals.parts, fees = totals.receivedFees ?? 0, netIncome = totals.receivedNet ?? 0
  const share = (value: number) => `${received > 0 ? Math.min(100, Math.max(0, value / received * 100)) : 0}%`
  const chooseMonth = (value: string) => onViewChange({ month: value, expanded: false })
  return <main className="statistics-page">
    <header className="page-title"><h1>Statistics</h1><button type="button" className="ui-icon" aria-label="Refresh statistics" title="Refresh statistics" onClick={() => { setReports(null); setError(''); setRevision(v => v + 1) }}><RefreshCw size={20} /></button></header>
    <div className="statistics-month">
      <button type="button" className="ui-icon" aria-label="Previous month" disabled={monthAt < 0 || monthAt >= months.length - 1} onClick={() => chooseMonth(months[monthAt + 1])}><ChevronLeft size={22} /></button>
      <label><select aria-label="Month" value={month} onChange={e => chooseMonth(e.target.value)}>{months.map(m => <option key={m} value={m}>{monthLabel(m)}</option>)}</select></label>
      <button type="button" className="ui-icon" aria-label="Next month" disabled={monthAt <= 0} onClick={() => chooseMonth(months[monthAt - 1])}><ChevronRight size={22} /></button>
    </div>
    {error ? <p role="alert">{error}. Refresh to retry. Financial totals are unavailable.</p> : null}
    {!reports && !error ? <p role="status">Loading statistics...</p> : null}
    {reports ? <section className="statistics-hero" aria-label="Net income">
      <span>Net income, {monthLabel(month)}</span>
      <strong>{totals.received !== undefined ? money(netIncome) : 'Not available'}</strong>
      {totals.withoutReceipts ? <small>Not final: {totals.withoutReceipts} {totals.withoutReceipts === 1 ? 'order has' : 'orders have'} no parts receipt yet</small> : null}
    </section> : null}
    <div className="statistics-cards">
    {reports ? <>
      <section className="statistics-card" aria-label="Income"><h2>Where the money went</h2>
        {totals.received !== undefined ? <><dl className="statistics-flow">
          <div><dt>Received</dt><dd><i style={{ width: share(received) }} /><b>{money(received)}</b></dd></div>
          <div><dt>Parts</dt><dd><i style={{ width: share(partsPaid) }} /><b>{money(partsPaid)}</b></dd></div>
          <div><dt>Card fees</dt><dd><i style={{ width: share(fees) }} /><b>{money(fees)}</b></dd></div>
          <div className="kept"><dt>Kept</dt><dd><i style={{ width: share(netIncome) }} /><b>{money(netIncome)}</b></dd></div>
        </dl>
        <button type="button" className="ui-line statistics-toggle" aria-expanded={!!view.partsExpanded} aria-controls="statistics-part-purchases" onClick={() => { setOpenError(''); onViewChange({ ...view, month, partsExpanded: !view.partsExpanded }) }}><span>Paid parts purchases</span><b>{money(partsPaid)}</b><ChevronDown size={20} /></button>
        <div id="statistics-part-purchases" className="statistics-missing-orders" hidden={!view.partsExpanded}>
          {view.partsExpanded && <><h3>Paid Parts Purchases · {monthLabel(month)}</h3>
          <p className="statistics-basis">The amount counted is the amount included in this monthly total. Stock consumed on a repair is under that order’s Costs, not another purchase.</p>
          {openError && <p role="alert">{openError}</p>}
          {purchases?.key !== missingKey ? <p role="status">Loading paid parts purchases...</p> : purchases.error ? <p role="alert">{purchases.error} <button type="button" onClick={() => setRevision(v => v + 1)}>Retry</button></p> : <>
            {purchases.rows?.map(receipt => <article className="statistics-part-purchase" key={receipt.id}>
              <header><strong>{receipt.supplier || 'Supplier not recorded'}</strong><span>{receipt.date} · {money(receipt.countedCents)} counted</span></header>
              {receipt.receiptCents != null && receipt.receiptCents !== receipt.countedCents && <p className="statistics-basis">Full receipt: {money(receipt.receiptCents)}</p>}
              {receipt.items.length ? <ul>{receipt.items.map((item, index) => <li key={index}>
                {item.description || 'Part'}{item.partNumber && <> · {item.partNumber}</>}{item.quantity != null && <> × {item.quantity}</>}{item.amountCents != null && <> · {money(item.amountCents)}</>}
              </li>)}</ul> : <p className="statistics-basis">No part names were recorded on this receipt.</p>}
              {receipt.jobId ? <button type="button" className="statistics-missing-order" disabled={!!opening} onClick={() => openOrder(receipt.jobId!)}>
                {opening === receipt.jobId ? 'Opening...' : <>Open order #{orderNumbers.get(receipt.jobId) || receipt.jobId} →</>}
              </button> : <p className="statistics-basis">No linked order.</p>}
            </article>)}
            {!purchases.rows?.length && <p>No confirmed paid parts purchases in this month.</p>}
          </>}
          </>}
        </div>{totals.undatedPayments ? <p className="statistics-warning">{totals.undatedPayments} payments have no reliable received date and are excluded from monthly income.</p> : null}{totals.withoutReceipts || view.expanded ? <>
          <button type="button" className="ui-line statistics-toggle" aria-expanded={view.expanded} aria-controls="statistics-missing-receipts" onClick={() => onViewChange({ ...view, month, expanded: !view.expanded })}>
            <span>Orders without a parts receipt</span><b>{missing?.key === missingKey && missing.orders ? missing.orders.length : totals.withoutReceipts}</b><ChevronDown size={20} />
          </button>
          {view.expanded && <div id="statistics-missing-receipts" className="statistics-missing-orders">
            <h3>Orders to check · {monthLabel(month)}</h3>
            <p className="statistics-basis">Orders created this month with no active confirmed parts receipt. Some may not require parts.</p>
            {missing?.key !== missingKey ? <p role="status">Loading orders...</p> : missing.error ? <p role="alert">{missing.error} <button type="button" onClick={() => setRevision(v => v + 1)}>Retry</button></p> : <>
              {missing.orders?.map(order => <button type="button" className="statistics-missing-order" key={order.id} disabled={!!opening} onClick={() => { setOpening(order.id); void onOpenJob(order.id).finally(() => setOpening('')) }}>
                <strong>#{orderNumbers.get(order.id) || order.id}, {order.customer}</strong>
                <span>{orderDays(order)}, {order.appliance}, {order.status.replaceAll('_', ' ')}</span>
                <span>{opening === order.id ? 'Opening...' : 'Open order →'}</span>
              </button>)}
              {!missing.orders?.length && <p>No orders need a receipt check for this month.</p>}
            </>}
          </div>}
        </> : null}<details><summary>How it is counted</summary><p className="statistics-basis">Payments by the day they were received, any order status, minus paid parts receipts and card fees. Stock used on a job is shown in its costs and is not counted twice. Unrecorded expenses and taxes are not deducted. Indianapolis time.</p></details>
        </> : <p role="status">Payment-date totals are not available for this month. Refresh after the reporting update.</p>}
      </section>
      <section className="statistics-card" aria-label="Orders by source"><h2>Orders by source <span>{totals.orders}</span></h2>
        <StatisticsChart series={series} max={max} month={month} label={`Daily orders for ${monthLabel(month)}. Website ${series[0].total}, Phone ${series[1].total}, Google ${series[2].total}.`} />
        <dl className="statistics-legend">{series.filter(s => s.source !== 'Other' || s.total).map(s => <div key={s.source}><dt><i style={{ background: colors[series.indexOf(s)] }} />{s.source}</dt><dd>{s.total}</dd></div>)}</dl>
        {!totals.orders ? <p className="ui-none">No orders for this month.</p> : null}
        <details><summary>How it is counted</summary><p className="statistics-basis">By the day the order was created, Indianapolis time. Canceled orders are not counted, and neither are test orders, the ones with the company's own number as the client's phone.</p></details>
      </section>
      {acquisition ? <section className="statistics-card" aria-label="Calls and bookings"><h2>Calls that became orders</h2>
        {[['Phone Emily', 'Emily on the phone'], ['Website voice', 'Voice on the website']].map(([source, name]) => {
          const counts = acquisition.calls.find(row => row.month === month && row.source === source)
          const total = counts?.total ?? 0, booked = counts?.booked ?? 0
          return <div className="statistics-conversion" key={source}>
            <p><span>{name}</span><b>{booked} of {total}</b></p>
            <div className="ui-meter" aria-hidden="true"><i style={{ width: `${total ? booked / total * 100 : 0}%` }} /></div>
            <small>{counts?.callbackrequested !== undefined ? `${counts.callbackrequested} asked for a call back, ${counts.endedwithoutbooking ?? 0} ended without a booking` : `${counts?.unbooked ?? 0} without a booking`}</small>
          </div>
        })}
        <details><summary>New orders by source</summary><p className="statistics-basis">By the day the order was created. Canceled orders are not counted.</p>
        <dl className="statistics-income">{['Website form', 'Website voice', 'ChatGPT', 'Claude', 'Phone Emily', 'Phone / manual', 'Google', 'Other'].map(source => <div key={source}><dt>{source}</dt><dd>{acquisition.orders.find(row => row.month === month && row.source === source)?.orders ?? 0}</dd></div>)}</dl></details>
        <details><summary>How it is counted</summary><p className="statistics-basis">Ended conversations by call date, not unique callers. Repeat calls and hangups are included, deleted conversations are not. Booked means an order was created, even if it was canceled later.</p></details>
      </section> : null}
      <section className="statistics-card" aria-label="Order status"><h2>Orders created this month</h2>
        {orderFilters.map(filter => <button key={filter.status} type="button" className="ui-line statistics-toggle"
          aria-expanded={view.orderStatus === filter.status} aria-controls="statistics-status-orders"
          onClick={() => { setOpenError(''); onViewChange({ ...view, month, orderStatus: view.orderStatus === filter.status ? undefined : filter.status }) }}>
          <span>{filter.label}</span><b>{statusCounts?.[filter.count] ?? 0}</b><ChevronDown size={20} />
        </button>)}
        {view.orderStatus && <div id="statistics-status-orders" className="statistics-missing-orders">
          <h3>{orderFilters.find(filter => filter.status === view.orderStatus)?.label} · {monthLabel(month)}</h3>
          {openError && <p role="alert">{openError}</p>}
          {statusOrders?.key !== statusKey ? <p role="status">Loading orders...</p> : statusOrders.error ? <p role="alert">{statusOrders.error} <button type="button" onClick={() => setRevision(v => v + 1)}>Retry</button></p> : <>
            {statusOrders.orders?.map(order => <button type="button" className="statistics-missing-order" key={order.id} disabled={!!opening}
              onClick={() => openOrder(order.id)}>
              <strong>#{orderNumbers.get(order.id) || order.id}, {order.customer}</strong>
              <span>{orderDays(order)}, {order.appliance}, {order.status.replaceAll('_', ' ')}</span>
              <span>{opening === order.id ? 'Opening...' : 'Open order →'}</span>
            </button>)}
            {!statusOrders.orders?.length && <p>No matching orders for this month.</p>}
          </>}
        </div>}
        <details><summary>How it is counted</summary><p className="statistics-basis">By the day the order was created, Indianapolis time. An order stays in its month even if the visit or the part comes later. Test orders, the ones with the company's own number as the client's phone, are not counted.</p></details>
      </section>
    </> : null}
    <section className="statistics-card" aria-label="Profit on closed orders"><h2>Profit on finished orders</h2>
      {profit?.key !== missingKey ? <p role="status">Loading closed-order profit...</p> : profit.error ? <p role="alert">{profit.error}. Refresh to retry.</p> : profit.report ? <>
        <dl className="statistics-income">
          <div><dt>Closed orders</dt><dd>{profit.report.orders.length}</dd></div>
          <div><dt>Invoice totals</dt><dd>{money(profit.report.totals.invoiceCents)}</dd></div>
          <div><dt>Received after refunds</dt><dd>{money(profit.report.totals.receivedCents)}</dd></div>
          <div><dt>Parts cost</dt><dd>{money(profit.report.totals.partsCents)}</dd></div>
          <div className="statistics-net"><dt>Profit after parts</dt><dd>{money(profit.report.totals.profitCents)}</dd></div>
        </dl>
        {profit.report.orders.length ? <details className="statistics-missing-orders">
          <summary>View closed orders</summary>
          {openError && <p role="alert">{openError}</p>}
          {profit.report.orders.map(order => <button type="button" className="statistics-missing-order" key={order.id} disabled={!!opening}
            onClick={() => openOrder(order.id)}>
            <strong>#{orderNumbers.get(order.id) || order.id}, {order.customer}</strong>
            <span>Done {order.doneOn}, invoice {money(order.invoiceCents)}, received {money(order.receivedCents)}</span>
            <span>Parts {money(order.partsCents)}{order.noRecordedParts ? ', no confirmed parts costs' : ''} <b className={`ui-tag ${order.profitCents < 0 ? 'owe' : order.profitCents > 0 ? 'complete' : ''}`}>Profit {money(order.profitCents)}</b></span>
          </button>)}
        </details> : <p>No orders with a recorded Done date in this month.</p>}
        <details><summary>How it is counted</summary><p className="statistics-basis">By the day the order was marked Done, Indianapolis time. Payments after refunds minus confirmed parts, stock included, before card fees and other expenses. Older orders without a recorded Done date are not included. Costs added later update this report.</p></details>
      </> : null}
    </section>
    </div>
  </main>
}
