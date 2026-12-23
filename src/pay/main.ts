import './pay.css'
import { invoiceDay, minimumOnlineCents, usd, type PublicInvoice } from '../../shared/onlineInvoice'
import { createSignaturePad } from './signaturePad'
import { loadStripe, type StripeClient, type StripeElements } from './stripe'

const phone = '(463) 248-8429'
const apiUrl = String(import.meta.env.VITE_API_URL || '').replace(/\/$/, '')
const root = document.getElementById('pay')!
const token = decodeURIComponent(location.hash.slice(1))

type Child = Node | string | null | undefined | false

function el(tag: string, attributes: Record<string, string> = {}, ...children: Child[]) {
  const node = document.createElement(tag)
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value)
  node.append(...children.filter((child): child is Node | string => Boolean(child)))
  return node
}

class RequestError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function call<T>(action = '', body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${apiUrl}/api/public/invoice/${encodeURIComponent(token)}${action}`, {
      method: action ? 'POST' : 'GET',
      cache: 'no-store',
      headers: action ? { 'Content-Type': 'application/json' } : {},
      body: action ? JSON.stringify(body || {}) : undefined,
    })
  } catch {
    throw new RequestError('No connection. Please check your internet and try again.', 0)
  }
  const data = await response.json().catch(() => ({})) as T & { error?: string }
  if (!response.ok) throw new RequestError(data.error || `Something went wrong. Please call ${phone}.`, response.status)
  return data
}

function show(...children: Child[]) {
  root.replaceChildren(...children.filter((child): child is Node | string => Boolean(child)))
  window.scrollTo(0, 0)
}

function message(title: string, text: string, kind = 'info', retry?: () => void) {
  const section = el('section', { class: `pay-card pay-message ${kind}` }, el('h1', {}, title), el('p', {}, text))
  if (retry) {
    const button = el('button', { type: 'button', class: 'pay-secondary' }, 'Try again')
    button.addEventListener('click', retry)
    section.append(button)
  }
  section.append(el('a', { class: 'pay-secondary', href: 'tel:+14632488429' }, `Call ${phone}`))
  return section
}

function invoiceCard(invoice: PublicInvoice) {
  const row = (label: string, cents: number, strong = false) =>
    el('div', strong ? { class: 'strong' } : {}, el('dt', {}, label), el('dd', {}, usd(cents)))
  return el('section', { class: 'pay-card' },
    el('div', { class: 'pay-heading' },
      el('h1', {}, `Invoice #${invoice.invoiceNumber}`),
      el('p', {}, [invoice.customer, invoice.service].filter(Boolean).join(' · ')),
      invoice.dueDate && el('p', {}, `Due ${invoiceDay(invoice.dueDate)}`)),
    el('ul', { class: 'pay-items' }, ...(invoice.items || []).map((item) => el('li', {},
      el('div', {},
        el('strong', {}, item.quantity === 1 ? item.label : `${item.label} × ${item.quantity}`),
        item.description && el('span', {}, item.description)),
      el('b', {}, usd(item.amountCents))))),
    el('dl', { class: 'pay-totals' },
      row('Total', invoice.totalCents || 0),
      invoice.paidCents ? row('Already paid', invoice.paidCents) : null,
      row('Balance', invoice.balanceCents || 0, !invoice.deposit)))
}

function paidView(invoice: PublicInvoice) {
  const paid = invoice.payment
  return el('section', { class: 'pay-card pay-message paid' },
    el('div', { class: 'pay-check', 'aria-hidden': 'true' }, '✓'),
    el('h1', {}, paid ? `Paid ${usd(paid.amountCents)}` : 'Payment received'),
    el('p', {}, `Thank you! Your payment for invoice #${invoice.invoiceNumber} was received.`),
    paid && el('p', { class: 'pay-small' }, new Date(paid.paidAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })),
    el('p', { class: 'pay-small' }, `Questions? Call ${phone}.`))
}

const closedViews: Partial<Record<PublicInvoice['status'], [string, string]>> = {
  replaced: ['This link is no longer used', 'We sent you a newer link for this invoice. Please open the latest message, or call us.'],
  expired: ['This link has expired', 'Please call us and we will send you a new one.'],
  canceled: ['This invoice is closed', 'There is nothing to pay here. Please call us if you have a question.'],
}

function render(invoice: PublicInvoice, notice = '') {
  const closed = closedViews[invoice.status]
  if (closed) return show(message(...closed))
  if (invoice.status === 'paid') return show(paidView(invoice), invoiceCard(invoice))
  if (invoice.status === 'nothing_due') {
    return show(message('Nothing to pay', 'This invoice has no balance due. Thank you!', 'paid'), invoiceCard(invoice))
  }
  if (invoice.status === 'processing') {
    window.setTimeout(() => void open('/complete'), 4000)
    return show(message('Your bank is confirming the payment', 'Please keep this page open. Do not pay again.'), invoiceCard(invoice))
  }
  return renderForm(invoice, notice)
}

function renderForm(invoice: PublicInvoice, notice: string) {
  const due = invoice.dueCents || 0
  if (due < minimumOnlineCents || !invoice.publishableKey) {
    return show(message('Card payment is not available right now', 'Please call us to pay.'), invoiceCard(invoice))
  }

  const cardBox = el('div', { id: 'card-form' }, el('p', { class: 'pay-loading' }, 'Loading secure card form…'))
  const name = el('input', {
    id: 'signer', name: 'name', autocomplete: 'name', maxlength: '120', required: '', value: invoice.customer || '',
  }) as HTMLInputElement
  const pad = createSignaturePad()
  const clear = el('button', { type: 'button', class: 'pay-link' }, 'Clear')
  clear.addEventListener('click', () => pad.clear())
  const problem = el('p', { class: 'pay-error', role: 'alert' }, notice)
  const button = el('button', { type: 'submit', class: 'pay-button', disabled: '' }, `Pay ${usd(due)}`) as HTMLButtonElement

  const form = el('form', { class: 'pay-card', novalidate: '' },
    el('div', { class: 'pay-due' }, el('span', {}, invoice.deposit ? 'Deposit to pay now' : 'To pay now'), el('strong', {}, usd(due))),
    el('h2', {}, 'Card details'),
    cardBox,
    el('label', { for: 'signer' }, 'Your full name'),
    name,
    el('div', { class: 'pay-sign-heading' }, el('span', { id: 'sign-label' }, 'Sign with your finger'), clear),
    pad.element,
    el('p', { class: 'pay-agreement' }, invoice.agreement || ''),
    problem,
    button,
    el('p', { class: 'pay-small' }, 'Your card details go directly to Stripe, our payment processor. We never see or store your card number.'))

  let stripe: StripeClient | undefined
  let elements: StripeElements | undefined
  let busy = false

  loadStripe(invoice.publishableKey).then((client) => {
    stripe = client
    elements = client.elements({
      mode: 'payment',
      amount: due,
      currency: invoice.currency || 'usd',
      allowedPaymentMethodTypes: ['card'],
      appearance: { theme: 'stripe', variables: { colorPrimary: '#143a7b', borderRadius: '10px', fontSizeBase: '16px' } },
    })
    const card = elements.create('payment', { layout: 'tabs' })
    card.on('ready', () => { button.disabled = false })
    card.on('loaderror', () => { problem.textContent = `The card form did not load. Please reload the page or call ${phone}.` })
    cardBox.replaceChildren()
    card.mount(cardBox)
  }).catch(() => {
    cardBox.replaceChildren()
    problem.textContent = `The card form did not load. Please reload the page or call ${phone}.`
  })

  const setBusy = (value: boolean) => {
    busy = value
    button.disabled = value
    button.textContent = value ? 'Processing…' : `Pay ${usd(due)}`
    name.disabled = value
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (busy || !stripe || !elements) return
    problem.textContent = ''
    if (name.value.trim().length < 2) {
      problem.textContent = 'Please type your full name.'
      name.focus()
      return
    }
    const signature = pad.read()
    if (!signature) {
      problem.textContent = 'Please sign in the box above.'
      pad.element.scrollIntoView({ block: 'center' })
      return
    }
    setBusy(true)
    void pay(stripe, elements, { version: invoice.version, signerName: name.value, signature }).catch((error: unknown) => {
      problem.textContent = error instanceof Error ? error.message : `Something went wrong. Please call ${phone}.`
      setBusy(false)
    })
  })

  show(invoiceCard(invoice), form)
}

async function pay(stripe: StripeClient, elements: StripeElements, body: Record<string, unknown>) {
  const checked = await elements.submit()
  if (checked.error) throw new Error(checked.error.message || 'Please check your card details.')
  const started = await call<{ invoice: PublicInvoice; clientSecret?: string; changed?: boolean }>('/pay', body)
  if (!started.clientSecret) {
    render(started.invoice, started.changed ? 'The invoice was just updated. Please review it and pay again. Your card was not charged.' : '')
    return
  }
  const result = await stripe.confirmPayment({
    elements,
    clientSecret: started.clientSecret,
    confirmParams: { return_url: location.href },
    redirect: 'if_required',
  })
  if (result.error) throw new Error(result.error.message || 'Your card was not charged. Please try another card.')
  await open('/complete')
}

/** The server asks Stripe for the real result; this page never decides that money arrived. */
async function open(action = '') {
  try {
    const { invoice } = await call<{ invoice: PublicInvoice }>(action)
    render(invoice)
  } catch (error) {
    const status = error instanceof RequestError ? error.status : 0
    if (action) {
      show(message('We are checking your payment', 'Please do not pay again. Check the result with the button below or call us.', 'info', () => void open('/complete')))
    } else if (status === 404) {
      show(message('Invoice not found', 'Please open the full link from our message, or call us.'))
    } else {
      show(message('The invoice did not load', error instanceof Error ? error.message : 'Please try again.', 'info', () => void open()))
    }
  }
}

if (!/^[A-Za-z0-9_-]{22,64}$/.test(token)) {
  show(message('Invoice not found', 'Please open the full link from our message, or call us.'))
} else {
  // Stripe adds these when a bank sent the client to its own page to confirm.
  void open(new URLSearchParams(location.search).has('payment_intent') ? '/complete' : '')
}
window.addEventListener('hashchange', () => location.reload())
