/** Plain words beside each error code, so the assistant tells the customer what to do instead of guessing. */
export function explain(code: string, phone: string) {
  const call = `The customer can call Alex Appliance Repair${phone ? ` at ${phone}` : ''}.`
  const messages: Record<string, string> = {
    invalid_input: 'Some details are missing or in the wrong format. Check the tool form and try again.',
    invalid_date: 'This date does not exist. Use a real calendar date as YYYY-MM-DD.',
    invalid_window: 'Use an arrival window exactly as getAvailableSlots returned it.',
    unsupported_appliance: 'This appliance is not on the list. Call getServices and use one of its labels.',
    clarify_microwave_installation: 'Ask whether the microwave is part of a built-in microwave and oven combination. Other microwaves are not repaired.',
    unsupported_microwave_installation: 'Over-the-range and countertop microwaves are not repaired.',
    excluded_service: 'Refrigerant, compressor and sealed-system work is not offered.',
    clarify_sealed_system_diagnosis: 'The problem mentions the sealed cooling system. Ask whether a technician suspects or confirmed it, and set diagnosis to match.',
    diagnostic_not_authorized: 'Refrigerant, compressor and sealed-system problems are not taken.',
    address_requires_manual_review: `This address cannot be booked online. ${call}`,
    outside_service_area: `Alex Appliance Repair does not serve this ZIP code. For a question about the area: ${call}`,
    slot_unavailable: 'This arrival window is no longer available. Call getAvailableSlots again and offer another one.',
    manual_review_required: `This booking needs a call. ${call}`,
    human_verification_required: 'The confirmation expired. Call createBooking again for a new link.',
    confirmation_not_found: 'The confirmation link expired. Call createBooking again for a new link.',
    customer_confirmation_required: 'The customer has not confirmed yet. Call createBooking again for a new link.',
    idempotency_conflict: 'This idempotencyKey was used with other details. For a new appointment generate a new UUID.',
    booking_not_found: `No booking with this number belongs to this customer. ${call}`,
    cancellation_requires_owner_review: `This appointment cannot be canceled here. ${call}`,
    rate_limited: 'Too many requests at once. Wait a minute and try again.',
    authorization_required: 'The customer has to sign in first.',
    insufficient_scope: 'The customer has to sign in again and allow this.',
    verified_phone_required: 'The phone number must be the one the customer signed in with.',
  }
  return messages[code] || `The booking system did not answer. Try once more in a minute. If it repeats: ${call}`
}
