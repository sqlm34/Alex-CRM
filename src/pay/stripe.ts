// Stripe requires its script to come from js.stripe.com and never from a bundle.
// Only the few calls this page uses are described here.

type StripeError = { message?: string }

export type StripeElements = {
  submit: () => Promise<{ error?: StripeError }>
  create: (type: 'payment', options: { layout: string }) => {
    mount: (target: HTMLElement) => void
    on: (event: 'ready' | 'loaderror', handler: () => void) => void
  }
}

export type StripeClient = {
  elements: (options: {
    mode: 'payment'
    amount: number
    currency: string
    allowedPaymentMethodTypes: string[]
    appearance?: unknown
  }) => StripeElements
  confirmPayment: (options: {
    elements: StripeElements
    clientSecret: string
    confirmParams: { return_url: string }
    redirect: 'if_required'
  }) => Promise<{ error?: StripeError }>
}

type StripeFactory = (publishableKey: string) => StripeClient

// Endive renamed paymentMethodTypes to allowedPaymentMethodTypes; keep both in step.
const scriptUrl = 'https://js.stripe.com/endive/stripe.js'
let script: Promise<StripeFactory> | undefined

export async function loadStripe(publishableKey: string) {
  script ??= new Promise<StripeFactory>((resolve, reject) => {
    const tag = document.createElement('script')
    tag.src = scriptUrl
    tag.onload = () => {
      const factory = (window as unknown as { Stripe?: StripeFactory }).Stripe
      if (factory) resolve(factory)
      else reject(new Error('Stripe did not start'))
    }
    tag.onerror = () => {
      script = undefined
      reject(new Error('Stripe did not load'))
    }
    document.head.append(tag)
  })
  return (await script)(publishableKey)
}
