// The owner's rule of Jan 2, 2027: test orders are never in the statistics. An order is a test when the client's phone is the business's own number;
// no client has it, and all 14 test orders made until then have it. The name is not used: a real client may be called anything.
export const ownPhone = '4632488429'

export const isTestOrder = (job: { phone?: string | null }) => (job.phone ?? '').replace(/\D/g, '').slice(-10) === ownPhone

/** Canceled test orders are left out of the lists. An open one stays in the schedule, so that it can be worked with. */
export const isHiddenOrder = (job: { phone?: string | null; status: string }) => job.status === 'canceled' && isTestOrder(job)
