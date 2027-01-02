import type { JobListRow, JobRow, PriceBookItemRow } from './supabase'
import type { JobApprovals } from '../shared/clientApproval'
import type { PartMark, PartMarkName, PartMarks } from '../shared/partMarks'
import type { PaidLine, PaymentLines } from '../shared/linePayments'

const apiUrl = import.meta.env.VITE_API_URL as string | undefined

export async function nestwiseRequest(token: string, path: string, body?: unknown, signal?: AbortSignal): Promise<unknown> {
  if (!apiUrl || !token) throw new Error('Sign in to view synchronization')
  const response = await fetch(`${apiUrl}/api/nestwise/${path}`, {
    method: body === undefined ? 'GET' : 'POST', cache: 'no-store', signal,
    headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) throw Object.assign(new Error(response.status === 409 ? 'Review is required before retrying this event.' : 'Synchronization is unavailable. Refresh or retry the same request.'), {status: response.status})
  return response.json()
}

export async function partsRequest<T>(jobId: string, token: string | undefined, suffix = '', body?: unknown, signal?: AbortSignal): Promise<T> {
  if (!apiUrl || !token) throw new Error('Please sign in to manage parts')
  const response = await fetch(`${apiUrl}/api/jobs/${encodeURIComponent(jobId)}/parts${suffix}`, {
    method: body === undefined ? 'GET' : 'POST', cache: 'no-store', signal,
    headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) throw await parseApiError(response, 'Unable to manage parts')
  return response.json() as Promise<T>
}

export async function scanPartsLabel<T>(jobId: string, token: string | undefined, file: File): Promise<T> {
  if (!apiUrl || !token) throw new Error('Please sign in to manage parts')
  const response = await fetch(`${apiUrl}/api/jobs/${encodeURIComponent(jobId)}/parts/scan`, {
    method: 'POST', cache: 'no-store', headers: { ...authHeaders(token), 'Content-Type': file.type }, body: file,
  })
  if (!response.ok) throw await parseApiError(response, 'Unable to read label')
  return response.json() as Promise<T>
}

export async function receiptRequest<T>(jobId: string, token: string | undefined, suffix = '', body?: unknown, signal?: AbortSignal): Promise<T> {
  if (!apiUrl || !token) throw new Error('Please sign in to manage receipts')
  const response = await fetch(`${apiUrl}/api/jobs/${encodeURIComponent(jobId)}/receipts${suffix}`, {
    method: body === undefined ? 'GET' : 'POST', cache: 'no-store', signal,
    headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) throw await parseApiError(response, 'Unable to manage receipt')
  return response.json() as Promise<T>
}

export const isApiConfigured = Boolean(apiUrl)
export const configuredApiUrl = apiUrl

export type AuthUser = {
  id: string
  email: string
  name: string
  provider: string
  role: 'owner' | 'technician'
  phone?: string | null
}

export type AuthSession = {
  token: string
  user: AuthUser
}

export type TwoFactorChallenge = {
  requiresTwoFactor: true
  challengeId: string
  maskedPhone: string
  expiresInSeconds: number
}

export type PendingApprovalResponse = {
  pendingApproval: true
  email: string
  message: string
}

export type AuthLoginResponse = AuthSession | TwoFactorChallenge | PendingApprovalResponse

export type ApprovedUser = {
  user_id?: string | null
  email: string
  role: 'owner' | 'technician'
  name?: string | null
  phone?: string | null
  invited_by_user_id?: string | null
  created_at?: string
  online_until?: string | null
  now_online?: boolean
  approved?: boolean
}

export type PublicBookingPayload = {
  booking_request_id?: string
  google_actions_attribution_id?: string
  booking_source?: import('./bookingSource').BookingSource
  session_id?: string
  customer: string
  phone: string
  email?: string
  address: string
  appliance: string
  issue?: string
  details?: string
  job_text?: string
  model_photo_names?: string[]
  model_photos?: File[]
  model_photo_attachments?: PublicBookingPhotoAttachment[]
  service_date: string
  service_window: string
  lat?: number
  lng?: number
  device_id?: string
  started_at?: number
  website?: string
}

export type PublicBookingPhotoAttachment = {
  filename: string
  contentType: string
  content: string
  size: number
}

export type JobAttachmentSource = 'r2' | 'legacy'
export type JobAttachmentKind = 'image' | 'video' | 'document'
export type JobAttachmentStatus = 'pending' | 'ready' | 'failed' | 'deleted'

export type JobAttachmentMetadata = {
  id: string
  source: JobAttachmentSource
  job_id: string
  display_name: string
  original_filename: string
  mime_type: string
  kind: JobAttachmentKind | string
  size_bytes: number
  width: number | null
  height: number | null
  duration_ms: number | null
  upload_status: JobAttachmentStatus | string
  created_at: string
  deleted_at: string | null
  hidden_at?: string | null
}

export type JobAttachmentsResponse = {
  attachments: JobAttachmentMetadata[]
  archivedAttachments?: JobAttachmentMetadata[]
}

export type CreateAttachmentUploadPayload = {
  filename: string
  mimeType: string
  sizeBytes: number
  checksum?: string | null
  idempotencyKey?: string | null
}

export type AttachmentUploadSession = {
  attachment: JobAttachmentMetadata
  upload: {
    method: 'PUT'
    url: string
    expires_in_seconds: number
    headers: Record<string, string>
  }
}

export type AttachmentVariant = 'thumb' | 'screen'

export type AttachmentViewUrlResponse = {
  variant?: AttachmentVariant | 'original'
  url: string
  expires_in_seconds: number
}

export type BookingConfig = {
  googleActionsCenterEnabled?: boolean
  customerEmailEnabled?: boolean
  calendarInvitationsEnabled?: boolean
  turnstileSiteKey: string
  smsRequired: boolean
}

export type BookingAvailability = {
  date: string
  bookedWindows: string[]
}

export type AvailabilityBlock = {
  id: string
  blocked_date: string
  service_window?: string | null
  all_day: boolean
  reason?: string | null
  created_at?: string
}

export type BookingStartResponse = {
  sessionId: string
  riskScore: number
  decision: 'ACCEPT' | 'REVIEW' | 'BLOCK'
}

export type BookingOtpResponse = {
  challengeId: string
  maskedPhone: string
  expiresInSeconds: number
  smsUnavailable?: boolean
}

export type BookingVerifyResponse = {
  ok: true
  phoneVerified: true
}

export type PriceBookItemInput = {
  name: string
  description?: string
  category?: string
  unit_price_cents: number
  taxable: boolean
  active: boolean
}

export class ApiError extends Error {
  status: number
  code?: string

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

function authHeaders(token?: string): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {}
}

function normalizeApiDate(value: unknown) {
  const text = String(value || '').trim()
  const isoDate = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/)
  if (isoDate) return `${isoDate[1]}-${isoDate[2]}-${isoDate[3]}`

  const usDate = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (usDate) return `${usDate[3]}-${usDate[1].padStart(2, '0')}-${usDate[2].padStart(2, '0')}`

  const monthDate = text
    .replace(/\b(\d{1,2})(st|nd|rd|th)\b/gi, '$1')
    .match(/^(?:[a-z]{3,9},?\s+)?([a-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})/i)
  if (monthDate) {
    const month = monthNameToNumber(monthDate[1])
    if (month) return `${monthDate[3]}-${month}-${monthDate[2].padStart(2, '0')}`
  }

  return text
}

function monthNameToNumber(value: string) {
  const month = value.toLowerCase().slice(0, 3)
  const index = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(month)
  return index === -1 ? '' : String(index + 1).padStart(2, '0')
}

function normalizeJobRow<T extends JobRow | JobListRow>(row: T): T {
  return {
    ...row,
    service_date: normalizeApiDate(row.service_date),
    service_window: String(row.service_window || ''),
  }
}

async function parseApiError(response: Response, fallback: string) {
  let message = fallback
  let code: string | undefined

  try {
    const data = (await response.json()) as { error?: string; code?: string }
    if (data.error) message = data.error
    code = data.code
  } catch {
    // Keep the fallback message.
  }

  const error = new ApiError(message, response.status)
  error.code = code
  return error
}

export async function fetchJobsFromApi(token?: string, signal?: AbortSignal) {
  if (!apiUrl) return null

  const response = await fetch(`${apiUrl}/api/jobs`, {
    cache: 'no-store',
    headers: authHeaders(token),
    signal,
  })
  if (!response.ok) throw await parseApiError(response, 'Unable to load jobs')

  return ((await response.json()) as JobListRow[]).map(normalizeJobRow)
}

export async function fetchStatistics(token?: string, signal?: AbortSignal): Promise<{ reports: import('./statistics').MonthlyStatistics[]; orderStatuses?: import('./statistics').OrderStatusStatistics[]; paymentDateReporting?: boolean; acquisition?: import('./statistics').AcquisitionStatistics | null }> {
  if (!apiUrl || !token) throw new Error('Please sign in to view statistics')
  const response = await fetch(`${apiUrl}/api/statistics`, { cache: 'no-store', headers: authHeaders(token), signal })
  if (!response.ok) throw await parseApiError(response, 'Unable to load statistics')
  return response.json()
}

export type ClosedProfitAmounts = { invoiceCents: number; receivedCents: number; partsCents: number; profitCents: number }
export type ClosedOrderProfit = {
  month: string; totals: ClosedProfitAmounts;
  orders: (ClosedProfitAmounts & { id: string; customer: string; doneOn: string; noRecordedParts: boolean })[];
}
export async function fetchClosedOrderProfit(month: string, token?: string, signal?: AbortSignal): Promise<ClosedOrderProfit> {
  if (!apiUrl || !token) throw new Error('Please sign in to view closed-order profit')
  const response = await fetch(`${apiUrl}/api/statistics/closed-order-profit?month=${encodeURIComponent(month)}`, {
    cache: 'no-store', headers: authHeaders(token), signal,
  })
  if (!response.ok) throw await parseApiError(response, 'Unable to load closed-order profit')
  const data = await response.json()
  if (data?.month !== month || !data.totals || !Array.isArray(data.orders)) throw new Error('Closed-order profit is unavailable')
  return data
}

export type MissingReceiptOrder = { id: string; customer: string; appliance: string; service_date: string; created_on?: string; status: string }
export type StatisticsPartPurchase = {
  id: string; jobId: string | null; date: string; supplier: string; countedCents: number; receiptCents: number | null;
  items: { description: string; partNumber: string; quantity: number | null; amountCents: number | null }[];
}
export async function fetchStatisticsPartPurchases(month: string, token?: string, signal?: AbortSignal): Promise<{ month: string; purchases: StatisticsPartPurchase[] }> {
  if (!apiUrl || !token) throw new Error('Please sign in to view statistics')
  const response = await fetch(`${apiUrl}/api/statistics/part-purchases?month=${encodeURIComponent(month)}`, { cache: 'no-store', headers: authHeaders(token), signal })
  if (!response.ok) throw await parseApiError(response, 'Unable to load parts purchases')
  const data = await response.json()
  if (data?.month !== month || !Array.isArray(data.purchases)) throw new Error('Parts purchase details are unavailable')
  return data
}
export async function fetchStatisticsOrders(month: string, status: import('./statistics').StatisticsOrderFilter, token?: string, signal?: AbortSignal): Promise<{ orders: MissingReceiptOrder[] }> {
  if (!apiUrl || !token) throw new Error('Please sign in to view statistics')
  const response = await fetch(`${apiUrl}/api/statistics/orders?month=${encodeURIComponent(month)}&status=${encodeURIComponent(status)}`, { cache: 'no-store', headers: authHeaders(token), signal })
  if (!response.ok) throw await parseApiError(response, 'Unable to load orders')
  return response.json()
}
export async function fetchOrdersWithoutReceipts(month: string, token?: string, signal?: AbortSignal): Promise<{ month: string; orders: MissingReceiptOrder[] }> {
  if (!apiUrl || !token) throw new Error('Please sign in to view statistics')
  const response = await fetch(`${apiUrl}/api/statistics/missing-receipts?month=${encodeURIComponent(month)}`, { cache: 'no-store', headers: authHeaders(token), signal })
  if (!response.ok) throw await parseApiError(response, 'Unable to load orders without receipts')
  return response.json()
}

export async function fetchJobFromApi(id: string, token?: string, signal?: AbortSignal) {
  if (!apiUrl) return null

  const response = await fetch(`${apiUrl}/api/jobs/${encodeURIComponent(id)}?_=${Date.now()}`, {
    cache: 'no-store',
    headers: authHeaders(token),
    signal,
  })
  if (!response.ok) throw await parseApiError(response, 'Unable to load job')

  return normalizeJobRow((await response.json()) as JobRow)
}

export async function fetchJobDrafts(token?: string) {
  if (!apiUrl || !token) return [] as JobRow[]
  const response = await fetch(`${apiUrl}/api/job-drafts`, { headers: authHeaders(token), cache: 'no-store' })
  if (!response.ok) throw await parseApiError(response, 'Unable to load saved drafts')
  return ((await response.json()) as JobRow[]).map(normalizeJobRow)
}

export type DirectoryClientRow = { id: string; customer: string; phone: string; email: string; address: string }

// Clients without an order in the CRM. An older server without this address answers 404: then there are simply none.
export async function fetchDirectoryClients(token?: string) {
  if (!apiUrl || !token) return [] as DirectoryClientRow[]
  const response = await fetch(`${apiUrl}/api/clients`, { headers: authHeaders(token), cache: 'no-store' })
  if (response.status === 404) return [] as DirectoryClientRow[]
  if (!response.ok) throw await parseApiError(response, 'Unable to load clients')
  return (await response.json()) as DirectoryClientRow[]
}

export type PastOrder = {
  id: string; number: string; customer: string; phone: string; address: string; service_date: string; service_window: string; name: string; job_type: string
  status: string; description: string; total: number; due: number; link: string; tags: string[]; notes: { text: string; date: string }[]
  items: { name: string; description: string; quantity: number; total: number }[]; payments: { date: string; amount: number; type: string; pending: boolean }[]
}

// An older server without this address answers 404: then the signature is simply not offered.
export async function fetchJobApprovals(jobId: string, token?: string): Promise<JobApprovals | null> {
  if (!apiUrl || !token) return null
  const response = await fetch(`${apiUrl}/api/jobs/${encodeURIComponent(jobId)}/approval`, { headers: authHeaders(token), cache: 'no-store' })
  if (response.status === 404) return null
  if (!response.ok) throw await parseApiError(response, 'Unable to load the client signature')
  return (await response.json()) as JobApprovals
}

export async function prepareJobApproval(jobId: string, diagnosis: string, first: string[], token?: string): Promise<JobApprovals> {
  if (!apiUrl || !token) throw new Error('Please sign in to ask for a signature')
  const response = await fetch(`${apiUrl}/api/jobs/${encodeURIComponent(jobId)}/approval`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders(token) }, body: JSON.stringify({ diagnosis, first }), cache: 'no-store',
  })
  if (!response.ok) throw await parseApiError(response, 'Unable to prepare the link for the client')
  return (await response.json()) as JobApprovals
}

/** Keeps the quote and closes the unsigned link. The order itself is changed by the caller. */
export async function declineJobApproval(jobId: string, token?: string): Promise<JobApprovals> {
  if (!apiUrl || !token) throw new Error('Please sign in to change the order')
  const response = await fetch(`${apiUrl}/api/jobs/${encodeURIComponent(jobId)}/approval/decline`, { method: 'POST', headers: authHeaders(token), cache: 'no-store' })
  if (!response.ok) throw await parseApiError(response, 'Unable to save the declined quote')
  return (await response.json()) as JobApprovals
}

// Ordered and Got Parts on the orders. An older server without this address answers 404: then the marks are simply not offered.
export async function fetchPartMarks(token?: string): Promise<PartMarks | null> {
  if (!apiUrl || !token) return null
  const response = await fetch(`${apiUrl}/api/part-marks`, { headers: authHeaders(token), cache: 'no-store' })
  if (response.status === 404) return null
  if (!response.ok) throw await parseApiError(response, 'Unable to load the part marks')
  return ((await response.json()) as { marks: PartMarks }).marks
}

export async function savePartMark(jobId: string, mark: PartMarkName, on: boolean, token?: string): Promise<PartMark> {
  if (!apiUrl || !token) throw new Error('Please sign in to change the mark')
  const response = await fetch(`${apiUrl}/api/jobs/${encodeURIComponent(jobId)}/part-marks`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders(token) }, body: JSON.stringify({ mark, on }), cache: 'no-store',
  })
  if (!response.ok) throw await parseApiError(response, 'Unable to save the mark')
  return (await response.json()) as PartMark
}

// Which lines a payment was for. An older server without this address answers 404: then only what is certain without it is marked.
export async function fetchPaymentLines(jobId: string, token?: string): Promise<PaymentLines | null> {
  if (!apiUrl || !token) return null
  const response = await fetch(`${apiUrl}/api/jobs/${encodeURIComponent(jobId)}/payment-lines`, { headers: authHeaders(token), cache: 'no-store' })
  if (response.status === 404) return null
  if (!response.ok) throw await parseApiError(response, 'Unable to load what the payments were for')
  return (await response.json()) as PaymentLines
}

export async function savePaymentLines(jobId: string, payment: string, lines: PaidLine[], token?: string): Promise<PaymentLines> {
  if (!apiUrl || !token) throw new Error('Please sign in to change the payment')
  const response = await fetch(`${apiUrl}/api/jobs/${encodeURIComponent(jobId)}/payment-lines`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders(token) }, body: JSON.stringify({ payment, lines }), cache: 'no-store',
  })
  if (!response.ok) throw await parseApiError(response, 'Unable to save what the payment was for')
  return (await response.json()) as PaymentLines
}

// History brought from Workiz for one client. An older server without this address answers 404: then there is simply none.
export async function fetchPastOrders(client: string, phone: string, token?: string) {
  if (!apiUrl || !token) return [] as PastOrder[]
  const response = await fetch(`${apiUrl}/api/past-orders/find`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders(token) }, body: JSON.stringify({ client, phone }), cache: 'no-store',
  })
  if (response.status === 404) return [] as PastOrder[]
  if (!response.ok) throw await parseApiError(response, 'Unable to load past orders')
  return (await response.json()) as PastOrder[]
}

export async function updateDirectoryClientInApi(client: DirectoryClientRow, token?: string) {
  if (!apiUrl || !token) throw new Error('Please sign in to save a client')
  const response = await fetch(`${apiUrl}/api/clients/${encodeURIComponent(client.id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify({ customer: client.customer, phone: client.phone, email: client.email, address: client.address }),
  })
  if (!response.ok) throw await parseApiError(response, 'Unable to save client')
  return (await response.json()) as DirectoryClientRow
}

export async function saveJobToApi(job: JobRow, token?: string, allowOverlap = false) {
  if (!apiUrl) return null

  const response = await fetch(`${apiUrl}/api/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify({ ...job, allow_overlap: allowOverlap }),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to save job')

  return normalizeJobRow((await response.json()) as JobRow)
}

export async function createPublicBooking(booking: PublicBookingPayload) {
  if (!apiUrl) throw new Error('API is not configured')

  const { model_photos: modelPhotos, ...bookingFields } = booking
  const attachments = modelPhotos?.length ? await filesToBookingPhotoAttachments(modelPhotos) : []
  const body = JSON.stringify({
    ...bookingFields,
    model_photo_names: attachments.length ? attachments.map((photo) => photo.filename) : bookingFields.model_photo_names,
    model_photo_attachments: attachments,
  })

  const response = await fetch(`${apiUrl}/api/public/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to book appointment')

  return normalizeJobRow((await response.json()) as JobRow)
}

async function filesToBookingPhotoAttachments(photos: File[]) {
  if (photos.length > 5) throw new Error('Upload no more than 5 model sticker photos')

  let totalSize = 0
  const attachments: PublicBookingPhotoAttachment[] = []
  for (const photo of photos) {
    totalSize += photo.size
    if (!photo.type.startsWith('image/')) throw new Error('Model sticker upload must be an image file')
    if (photo.size > 8 * 1024 * 1024) throw new Error('Each model sticker photo must be under 8 MB')
    if (totalSize > 16 * 1024 * 1024) throw new Error('Model sticker photos must be under 16 MB total')
    attachments.push({
      filename: photo.name || 'model-sticker.jpg',
      contentType: photo.type || 'application/octet-stream',
      content: await fileToBase64(photo),
      size: photo.size,
    })
  }
  return attachments
}

function fileToBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result || '')
      resolve(result.includes(',') ? result.split(',').pop() || '' : result)
    }
    reader.onerror = () => reject(new Error('Unable to read model sticker photo'))
    reader.readAsDataURL(file)
  })
}

export async function fetchBookingConfig() {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/public/booking/config`, {
    cache: 'no-store',
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to load booking settings')

  return (await response.json()) as BookingConfig
}

export async function capturePublicGoogleActionsAttribution(payload: import('./googleActionsAttribution').GoogleActionsCapture) {
  if (!apiUrl) return null
  const response = await fetch(`${apiUrl}/api/public/booking/google-actions/attribution`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    signal: AbortSignal.timeout(5000),
  })
  // Downstream attribution must never make customer booking fail or expose errors/tokens.
  if (!response.ok) return null
  const result = await response.json() as import('./googleActionsAttribution').GoogleActionsReceipt & {enabled?: boolean}
  return result.enabled === false ? null : result
}

export async function fetchBookingAvailability(date: string, signal?: AbortSignal) {
  if (!apiUrl) throw new Error('API is not configured')

  const params = new URLSearchParams({
    date,
    _: String(Date.now()),
  })

  const response = await fetch(`${apiUrl}/api/public/booking/availability?${params.toString()}`, {
    cache: 'no-store',
    signal,
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to load booking availability')

  return (await response.json()) as BookingAvailability
}

export async function startPublicBooking(payload: {
  google_actions_attribution_id?: string
  device_id: string
  started_at: number
  website?: string
  turnstile_token?: string
  referrer?: string
  source?: string
}) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/public/booking/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to start booking')

  return (await response.json()) as BookingStartResponse
}

export async function sendPublicBookingOtp(sessionId: string, phone: string) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/public/booking/send-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, phone }),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to send SMS code')

  return (await response.json()) as BookingOtpResponse
}

export async function verifyPublicBookingOtp(sessionId: string, challengeId: string, code: string) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/public/booking/verify-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, challengeId, code }),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to verify SMS code')

  return (await response.json()) as BookingVerifyResponse
}

export async function updateJobInApi(
  id: string,
  patch: Partial<Pick<JobRow, 'customer' | 'phone' | 'email' | 'address' | 'appliance' | 'issue' | 'details' | 'job_text' | 'paid' | 'status' | 'invoice' | 'finance_items' | 'payments' | 'model_photo_attachments' | 'service_date' | 'service_window' | 'created_by_user_id'>>,
  token?: string,
) {
  if (!apiUrl) return null

  const response = await fetch(`${apiUrl}/api/jobs/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify(patch),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to update job')

  return normalizeJobRow((await response.json()) as JobRow)
}

export async function fetchPriceBookItems(token?: string, signal?: AbortSignal) {
  if (!apiUrl) return [] as PriceBookItemRow[]

  const response = await fetch(`${apiUrl}/api/price-book`, {
    cache: 'no-store',
    headers: authHeaders(token),
    signal,
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to load price book')
  return (await response.json()) as PriceBookItemRow[]
}

export async function createPriceBookItem(payload: PriceBookItemInput, token?: string) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/price-book`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify(payload),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to save price book item')
  return (await response.json()) as PriceBookItemRow
}

export async function updatePriceBookItem(id: string, payload: Partial<PriceBookItemInput>, token?: string) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/price-book/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify(payload),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to update price book item')
  return (await response.json()) as PriceBookItemRow
}

export type OfflinePaymentMethod =
  | 'cash'
  | 'check'
  | 'zelle'
  | 'venmo'
  | 'cash_app'
  | 'bank_transfer'
  | 'credit_offline'
  | 'debit_offline'
  | 'other'

export type OfflinePaymentInput = {
  amountCents: number
  method: OfflinePaymentMethod
  paymentDate: string
  reference?: string
  note?: string
  idempotencyKey: string
}

export async function createOfflinePayment(jobId: string, payload: OfflinePaymentInput, token?: string) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/jobs/${encodeURIComponent(jobId)}/payments/offline`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify(payload),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to save offline payment')
  return normalizeJobRow((await response.json()) as JobRow)
}

export async function voidOfflinePayment(jobId: string, paymentId: string, payload: { reason: string; disposition?: 'entry_error' | 'returned' }, token?: string) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/jobs/${encodeURIComponent(jobId)}/payments/${encodeURIComponent(paymentId)}/void`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify(payload),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to void offline payment')
  return normalizeJobRow((await response.json()) as JobRow)
}

export async function fetchJobAttachments(jobId: string, token?: string, signal?: AbortSignal) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/jobs/${encodeURIComponent(jobId)}/attachments`, {
    cache: 'no-store',
    headers: authHeaders(token),
    signal,
  })
  if (!response.ok) throw await parseApiError(response, 'Unable to load attachments')
  return (await response.json()) as JobAttachmentsResponse
}

export async function createAttachmentUploadSession(jobId: string, payload: CreateAttachmentUploadPayload, token?: string) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/jobs/${encodeURIComponent(jobId)}/attachments/uploads`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify({
      filename: payload.filename,
      mimeType: payload.mimeType,
      sizeBytes: payload.sizeBytes,
      checksum: payload.checksum || undefined,
      idempotencyKey: payload.idempotencyKey || undefined,
    }),
  })
  if (!response.ok) throw await parseApiError(response, 'Unable to prepare attachment upload')
  return (await response.json()) as AttachmentUploadSession
}

export async function completeAttachmentUpload(jobId: string, attachmentId: string, token?: string) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/jobs/${encodeURIComponent(jobId)}/attachments/${encodeURIComponent(attachmentId)}/complete`, {
    method: 'POST',
    headers: authHeaders(token),
  })
  if (!response.ok) throw await parseApiError(response, 'Unable to finish attachment upload')
  return (await response.json()) as { attachment: JobAttachmentMetadata }
}

export async function fetchAttachmentViewUrl(jobId: string, attachmentId: string, token?: string, variant?: AttachmentVariant, signal?: AbortSignal) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/jobs/${encodeURIComponent(jobId)}/attachments/${encodeURIComponent(attachmentId)}/url${variant ? `?variant=${variant}` : ''}`, {
    cache: 'no-store',
    signal,
    headers: authHeaders(token),
  })
  if (!response.ok) throw await parseApiError(response, 'Unable to open attachment')
  return (await response.json()) as AttachmentViewUrlResponse
}

export async function fetchAttachmentDownloadUrl(jobId: string, attachmentId: string, token?: string) {
  if (!apiUrl || !token) throw new Error('Please sign in again to download the attachment.')
  const response = await fetch(`${apiUrl}/api/jobs/${encodeURIComponent(jobId)}/attachments/${encodeURIComponent(attachmentId)}/download-url`, {
    cache: 'no-store', headers: authHeaders(token),
  })
  if (!response.ok) throw await parseApiError(response, 'Unable to download attachment')
  const result = await response.json() as AttachmentViewUrlResponse
  const url = new URL(result.url)
  if (url.protocol !== 'https:' || url.origin !== new URL(apiUrl).origin || url.pathname !== '/api/attachment-download') throw new Error('Invalid download link')
  return url.href
}

export async function renameJobAttachment(jobId: string, attachmentId: string, displayName: string, token?: string) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/jobs/${encodeURIComponent(jobId)}/attachments/${encodeURIComponent(attachmentId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify({ display_name: displayName }),
  })
  if (!response.ok) throw await parseApiError(response, 'Unable to rename attachment')
  return (await response.json()) as { attachment: JobAttachmentMetadata }
}

export async function deleteJobAttachment(jobId: string, attachmentId: string, token?: string) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/jobs/${encodeURIComponent(jobId)}/attachments/${encodeURIComponent(attachmentId)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  })
  if (!response.ok) throw await parseApiError(response, 'Unable to delete attachment')
  return (await response.json()) as { attachment: JobAttachmentMetadata }
}

class TransientUploadError extends Error {}

export async function uploadAttachmentFile(
  uploadUrl: string,
  file: File,
  options: {
    headers?: Record<string, string>
    signal?: AbortSignal
    timeoutMs?: number
    retryTransientOnce?: boolean
    onProgress?: (progress: number) => void
  } = {},
) {
  const send = () => new Promise<{ etag: string | null }>((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new Error('Upload canceled'))
      return
    }
    const xhr = new XMLHttpRequest()
    const timeoutId = window.setTimeout(() => {
      xhr.abort()
      reject(new Error('Upload timed out. Try again'))
    }, options.timeoutMs || 120000)

    const cleanup = () => {
      window.clearTimeout(timeoutId)
      options.signal?.removeEventListener('abort', abort)
    }
    const abort = () => xhr.abort()
    options.signal?.addEventListener('abort', abort, { once: true })

    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) return
      options.onProgress?.(Math.round((event.loaded / event.total) * 100))
    }
    xhr.onload = () => {
      cleanup()
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve({ etag: xhr.getResponseHeader('ETag') })
        return
      }
      reject([408, 429, 500, 502, 503, 504].includes(xhr.status) ? new TransientUploadError('Upload failed. Try again') : new Error('Upload failed. Try again'))
    }
    xhr.onerror = () => {
      cleanup()
      reject(new TransientUploadError('Upload failed. Try again'))
    }
    xhr.onabort = () => {
      cleanup()
      reject(new Error('Upload canceled'))
    }
    xhr.open('PUT', uploadUrl)
    xhr.withCredentials = false
    for (const [key, value] of Object.entries(options.headers || {})) {
      if (key.toLowerCase() === 'authorization' || key.toLowerCase() === 'content-length') continue
      xhr.setRequestHeader(key, value)
    }
    xhr.send(file)
  })
  try {
    return await send()
  } catch (error) {
    if (!options.retryTransientOnce || !(error instanceof TransientUploadError) || options.signal?.aborted) throw error
    options.onProgress?.(0)
    await new Promise((resolve) => window.setTimeout(resolve, 350))
    return send()
  }
}

export async function fetchAvailabilityBlocks(token?: string, signal?: AbortSignal) {
  if (!apiUrl || !token) return []

  const response = await fetch(`${apiUrl}/api/availability-blocks`, {
    cache: 'no-store',
    signal,
    headers: authHeaders(token),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to load time off')
  return (await response.json()) as AvailabilityBlock[]
}

export async function saveAvailabilityBlock(
  block: {
    blocked_date: string
    service_windows: string[]
    all_day: boolean
    reason?: string
  },
  token?: string,
) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/availability-blocks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify(block),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to save time off')
  return (await response.json()) as AvailabilityBlock[]
}

export async function deleteAvailabilityBlock(id: string, token?: string) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/availability-blocks/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to delete time off')
}

export async function sendInvoiceEmail(id: string, token?: string) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/jobs/${encodeURIComponent(id)}/invoice/email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to send invoice')

  return (await response.json()) as { ok: boolean; email: string }
}

export type StripeTerminalConfig = {
  ready: boolean
  locationId: string
  currency: string
  paymentAttemptsEnabled?: boolean
}

export type StripeAccountDiagnostic = {
  accountId: string
  livemode: boolean
  apiVersion: string
}

export async function fetchStripeAccountDiagnostic(token: string, signal?: AbortSignal): Promise<StripeAccountDiagnostic> {
  if (!apiUrl) throw new Error('Stripe account check is unavailable. Please try again.')
  const response = await fetch(`${apiUrl}/api/stripe/diagnostics`, {
    method: 'GET', cache: 'no-store', headers: authHeaders(token), signal,
  })
  if (response.status === 401) throw new Error('Session expired. Please sign in again.')
  if (response.status === 403) throw new Error('Only the owner can check the Stripe account.')
  if (!response.ok) throw new Error('Stripe account check is unavailable. Please try again.')
  const data = await response.json()
  if (!data || typeof data.accountId !== 'string' || !/^acct_[a-zA-Z0-9]+$/.test(data.accountId)
    || typeof data.livemode !== 'boolean') throw new Error('Invalid Stripe diagnostic response.')
  return {
    accountId: data.accountId,
    livemode: data.livemode,
    apiVersion: typeof data.apiVersion === 'string' && /^\d{4}-\d{2}-\d{2}(?:\.[a-z]+)?$/.test(data.apiVersion) ? data.apiVersion : 'unknown',
  }
}

export async function fetchStripeTerminalConfig(token?: string) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/stripe/terminal/config`, {
    cache: 'no-store',
    headers: authHeaders(token),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to load Stripe Terminal settings')
  return (await response.json()) as StripeTerminalConfig
}

export type StripePaymentAttempt = {
  id: string
  jobId: string
  paymentIntentId?: string
  internalStatus: string
  stripeStatus?: string
  desiredNetCents: number
  chargeAmountCents: number
  expectedFeeCents: number | null
  actualFeeCents: number | null
  actualNetCents: number | null
  currency: string
  cardFunding?: string
  cardType?: string
  cardBrand?: string
  chargeId?: string
  balanceTransactionId?: string
  failureCode?: string
  failureMessage?: string
  createdAt: string
  updatedAt: string
  completedAt?: string
  canceledAt?: string
}

export type StripePaymentAttemptCreateResponse = {
  attempt: StripePaymentAttempt
  clientSecret?: string
  reused?: boolean
}

export type StripePaymentAttemptVerifyResponse = {
  attempt: StripePaymentAttempt
  job?: JobRow
  recorded?: boolean
}

export async function createStripePaymentAttempt(
  payload: { jobId: string; amountCents: number; currency: string; idempotencyKey: string },
  token?: string,
) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/stripe/terminal/attempts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify(payload),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to prepare Tap to Pay')
  return (await response.json()) as StripePaymentAttemptCreateResponse
}

export async function fetchStripePaymentAttempt(attemptId: string, token?: string) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/stripe/terminal/attempts/${encodeURIComponent(attemptId)}`, {
    cache: 'no-store',
    headers: authHeaders(token),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to load Tap to Pay status')
  return (await response.json()) as { attempt: StripePaymentAttempt }
}

export async function verifyStripePaymentAttempt(attemptId: string, token?: string) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/stripe/terminal/attempts/${encodeURIComponent(attemptId)}/verify`, {
    method: 'POST',
    headers: authHeaders(token),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to verify Tap to Pay')
  return (await response.json()) as StripePaymentAttemptVerifyResponse
}

export async function cancelStripePaymentAttempt(attemptId: string, token?: string) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/stripe/terminal/attempts/${encodeURIComponent(attemptId)}/cancel`, {
    method: 'POST',
    headers: authHeaders(token),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to cancel Tap to Pay')
  return (await response.json()) as { attempt: StripePaymentAttempt }
}

export async function deleteJobFromApi(id: string, token?: string, orderNumber?: string) {
  if (!apiUrl) return

  const url = new URL(`${apiUrl}/api/jobs/${encodeURIComponent(id)}`)
  if (orderNumber) {
    url.searchParams.set('orderNumber', orderNumber)
  }

  const response = await fetch(url.toString(), {
    method: 'DELETE',
    headers: authHeaders(token),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to delete job')
}

export async function registerPushToken(token: string, platform: string, authToken?: string) {
  if (!apiUrl) return
  if (!authToken) return

  const response = await fetch(`${apiUrl}/api/push-tokens`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(authToken) },
    body: JSON.stringify({ token, platform }),
  })

  if (!response.ok) throw new Error('Unable to register push token')
}

export async function loginWithPassword(
  email: string,
  password: string,
  options: { trustedDeviceId?: string; platform?: 'android' | 'web' } = {},
) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, trustedDeviceId: options.trustedDeviceId, platform: options.platform }),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to sign in')

  return (await response.json()) as AuthLoginResponse
}

export async function requestSmsLogin(email: string, options: { platform?: 'android' | 'web' } = {}) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/auth/request-sms-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, platform: options.platform }),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to send SMS code')

  return (await response.json()) as TwoFactorChallenge
}

export async function registerWithPassword(
  name: string,
  email: string,
  password: string,
  options: { phone?: string; platform?: 'android' | 'web' } = {},
) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password, phone: options.phone, platform: options.platform }),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to register')

  return (await response.json()) as AuthLoginResponse
}

export async function loginWithGoogle(idToken: string, options: { ownerOnly?: boolean } = {}) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/auth/google`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken, ownerOnly: options.ownerOnly }),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to sign in with Google')

  return (await response.json()) as AuthSession
}

export async function verifySmsCode(challengeId: string, code: string, trustedDeviceId?: string) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/auth/verify-sms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ challengeId, code, trustedDeviceId }),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to verify code')

  return (await response.json()) as AuthSession
}

export async function fetchCurrentUser(token: string) {
  if (!apiUrl) return null

  const response = await fetch(`${apiUrl}/api/auth/me`, {
    cache: 'no-store',
    headers: authHeaders(token),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to load profile')

  return (await response.json()) as AuthUser
}

export async function sendHeartbeat(token: string, signal?: AbortSignal) {
  if (!apiUrl) return

  const response = await fetch(`${apiUrl}/api/auth/heartbeat`, {
    method: 'POST',
    cache: 'no-store',
    headers: authHeaders(token),
    signal,
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to update online status')
}

export async function sendOffline(token: string, options: { beacon?: boolean } = {}) {
  if (!apiUrl) return
  const offlineUrl = `${apiUrl}/api/auth/offline`

  if (options.beacon !== false && typeof navigator !== 'undefined' && navigator.sendBeacon) {
    const sent = navigator.sendBeacon(offlineUrl, new Blob([JSON.stringify({ token })], { type: 'text/plain' }))
    if (sent) return
  }

  const response = await fetch(offlineUrl, {
    method: 'POST',
    cache: 'no-store',
    keepalive: true,
    headers: authHeaders(token),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to update online status')
}

export async function fetchApprovedUsers(token: string, signal?: AbortSignal) {
  if (!apiUrl) return []

  const response = await fetch(`${apiUrl}/api/approved-users`, {
    cache: 'no-store',
    headers: authHeaders(token),
    signal,
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to load technicians')

  return (await response.json()) as ApprovedUser[]
}

export async function removeApprovedUser(email:string,token:string) {
  const response=await fetch(`${apiUrl}/api/approved-users`,{method:'DELETE',headers:{'Content-Type':'application/json',...authHeaders(token)},body:JSON.stringify({email,confirmed:true})})
  if(!response.ok)throw await parseApiError(response,'Unable to remove technician')
}

export async function addApprovedUser(email: string, token: string, details?:{name:string;phone:string}) {
  if (!apiUrl) throw new Error('API is not configured')

  const response = await fetch(`${apiUrl}/api/approved-users`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
    body: JSON.stringify({ email, ...details }),
  })

  if (!response.ok) throw await parseApiError(response, 'Unable to add technician')

  return (await response.json()) as ApprovedUser
}
