import { z } from 'zod'
import { empty } from './schemas'

// The tools as Claude's directory asks for them: a title and hints on each, and texts that say what a tool does, not how Claude has to behave.
// ChatGPT keeps its own list on /mcp. Both use the same backend, so the rules and the calendar are the same.
const zip = z.string().regex(/^\d{5}$/).describe('Five-digit US ZIP code of the service address.')
const address = z.string().trim().min(10).max(300).describe('Street address of the visit, with city and state.')
const service = z.object({
  appliance: z.string().trim().min(1).max(60).describe('A label returned by getServices, for example "Washer repair". Freezer and ice maker problems belong to "Refrigerator repair"; stove, range and cooktop problems to "Oven repair".'),
  issue: z.string().trim().min(1).max(1200).describe('The problem in the customer\'s words, for example "Does not drain, error 5E". Brand and model may be included.'),
  diagnosis: z.enum(['unknown', 'suspected_sealed_system', 'confirmed_sealed_system']).default('unknown').describe('Use "unknown" unless a technician already suspects or confirmed a sealed cooling system fault.'),
  requestedService: z.enum(['diagnostic', 'repair', 'refrigerant', 'compressor', 'sealed_system']).default('repair').describe('What the customer asks for.'),
}).strict()
const slots = z.object({ zip, address, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('Day of the visit as YYYY-MM-DD, Indianapolis time.'), service }).strict()
const booking = slots.extend({
  customer: z.string().trim().min(2).max(120).describe('Full name of the customer.'),
  phone: z.string().regex(/^\+1\d{10}$/).describe('US phone number of the customer as +1 and ten digits.'),
  email: z.string().trim().max(254).optional().describe('Optional.'),
  window: z.string().min(1).max(40).describe('An arrival window exactly as getAvailableSlots returned it, for example "9:00 AM - 11:00 AM".'),
  confirmed: z.literal(true).describe('True when the customer has agreed to these details.'),
  idempotencyKey: z.string().uuid().describe('A random UUID for this appointment. The same key with the same details returns the same appointment instead of a second one.'),
}).strict()

export const claudeTools: { name: string; title: string; description: string; schema: z.ZodObject; readOnly: boolean }[] = [
  { name: 'getBusinessInfo', title: 'Get business contact info', readOnly: true, schema: empty,
    description: 'Returns the name, phone number, website and time zone of Alex Appliance Repair, and how an existing appointment is changed or canceled. Use it when the customer asks who does the repair or how to reach the company.' },
  { name: 'getServices', title: 'List repair services', readOnly: true, schema: empty,
    description: 'Returns the appliances Alex Appliance Repair works on, with the labels that getAvailableSlots and createBooking accept.' },
  { name: 'getBusinessPolicies', title: 'Get fees and service rules', readOnly: true, schema: empty,
    description: 'Returns the diagnostic fee, the ZIP codes served and the kinds of repair that are not offered. Repair prices are not included: a technician gives the quote after the diagnosis.' },
  { name: 'checkServiceArea', title: 'Check a ZIP code', readOnly: true,
    schema: z.object({ zip, address: z.string().trim().max(300).default('').describe('Optional street address. Needed only when the answer for the ZIP code asks for it.') }).strict(),
    description: 'Checks whether Alex Appliance Repair, a company in the Indianapolis area, serves a ZIP code or street address. Returns covered true or false with the reason.' },
  { name: 'getAvailableSlots', title: 'Find open appointment times', readOnly: true, schema: slots,
    description: 'Returns the open two-hour arrival windows of one day for a repair visit at an address. Checks the ZIP code and the kind of repair first. The times are not held: a window is taken only when a booking is saved.' },
  { name: 'createBooking', title: 'Request a repair appointment', readOnly: false, schema: booking,
    description: 'Prepares a repair appointment and returns a link to a review page. The appointment is saved only after the customer opens that page and presses "Confirm appointment"; the page then shows the booking number. Calling again with the same details and idempotencyKey returns confirmed true and the booking number once it is saved, or a new link if it is not. No payment is taken.' },
]
export const claudeInstructions = 'Repair visits by Alex Appliance Repair in the Indianapolis, Indiana area: services, fees, coverage, open times and appointments. No account is needed. Times are in Indianapolis time. An appointment exists only after createBooking returned confirmed true or the review page showed a booking number.'
export const claudePending = 'Not booked yet. The customer reviews the details on this page and presses "Confirm appointment". The page then shows the booking number. The link works for 30 minutes.'
