import { crmCallerMatch } from './receptionist/caller-identity'
import { singleZipAddress, customerDescription } from '../shared/booking-text'
import { neon, Pool } from '@neondatabase/serverless'
import { mcpRoute } from './mcp/server'
import { createBackend } from './mcp/backend'
import { reviewDatabase } from './mcp/review'
import { McpError, type McpEnv } from './mcp/security'
import { removeTechnician } from './technicians'
import { inventoryRoute, InventoryError } from './inventory'
import { inventoryMedia } from './inventoryMedia'
import { jobPushPresentation } from '../shared/push-presentation'
import { safelyDispatchNestwise, dispatchAllowed, productionDispatchConfigured, nestwiseEnvironment, type NestwiseEnvironment } from './nestwise-delivery.mjs'
import { nestwiseAdmin } from './nestwise-admin.mjs'
import { nestwiseLabels } from './nestwise-labels.mjs'
import { receptionistRoute, type ReceptionistEnv } from './receptionist/routes'
import { createPhoneBooking, verifyBookingAddress } from './receptionist/booking'
import { processReceptionistPush, processReceptionistCallbackPush, processReceptionistCallPush, callStartedPushMessage, callEndedPushMessage, checkReceptionistPush, callbackPushMessage } from './receptionist/notifications'
import { listJobDrafts, saveJobDraft, removeJobDraft } from './jobDrafts'
import { ensureBookingNotificationTables } from './bookingNotificationSchema'
import { processBookingNotifications, calendarConnected, type BookingNotificationEnv } from './bookingNotifications'
import { recognizeReceipt } from './receiptRecognition'
import { migrateJobDetails } from './jobTextMigration'
import { partsRoute } from './parts/routes'
import type { PartsService } from './parts/connectors'
import type { SupplierSecrets } from './parts/supplierAuth'
import { ensureReceiptTables, restoreReceipt } from './receiptStorage'
import { readStatistics, readOrdersWithoutReceipts, readStatisticsOrders, readStatisticsPartPurchases } from './statisticsStorage'
import { readClosedOrderProfit } from './closedOrderProfit'
import { validateReceipt } from '../shared/receipts'
import { manualPartExpense } from '../shared/manualPartExpense'
import { parseServiceWindows, serviceWindowsOverlap } from '../shared/serviceWindows'
import { googleActionsConfig, type GoogleActionsEnv } from './googleActionsConfig'
import { allowGoogleCapture, readGoogleCaptureBody, captureGoogleAttribution, safelyProcessGoogleConversions } from './googleActions'
import { bookingPayloadHash, bookingReceiptLookup, bookingPersistenceStatements, type BookingReceipt } from './bookingPersistence'
import { normalizeBookingSource, type BookingSource } from '../src/bookingSource'
import { isItemPricingVersion, itemSalePrice, prepareItemPricing } from '../src/itemPricing'
import {
  attachmentUploadUrlTtlSeconds,
  attachmentViewUrlTtlSeconds,
  createDeletedAttachmentObjectKey,
  createPendingAttachmentObjectKey,
  createPermanentAttachmentObjectKey,
  createR2PresignedUrl,
  extensionFromObjectKey,
  legacyAttachmentMetadata,
  maxAttachmentFilesPerJob,
  normalizeAttachmentUploadInput,
  publicAttachmentMetadata,
  validateAttachmentSignature,
} from './r2Attachments'
import {
  finishOnlinePayments,
  invoiceDates,
  latestInvoiceSignature,
  OnlineInvoiceError,
  onlineInvoicesEnabled,
  publicInvoiceRoute,
  releaseOnlineAttempts,
  staffInvoiceRoute,
  type OnlineAttempt,
  type OnlineInvoiceDeps,
  type OnlineInvoiceEnv,
  type OnlinePaymentNotice,
} from './onlineInvoice'
import { invoiceDay, signatureHeight, usd, type InvoiceDates, type InvoiceSignature } from '../shared/onlineInvoice'
import { signDownload, verifyDownload, downloadHeaders } from './attachmentDownloads'

type Env = McpEnv & NestwiseEnvironment & GoogleActionsEnv & BookingNotificationEnv & SupplierSecrets & ReceptionistEnv & OnlineInvoiceEnv & {
  DATABASE_URL: string
  ALLOWED_ORIGIN?: string
  ATTACHMENTS_BUCKET?: R2Bucket
  OPENAI_API_KEY?: string
  PARTS_SERVICE?: PartsService
  PARTS_PUBLIC_CATALOG_ENABLED?: string
  OPENAI_RECEIPT_MODEL?: string
  R2_ACCOUNT_ID?: string
  R2_ACCESS_KEY_ID?: string
  R2_SECRET_ACCESS_KEY?: string
  R2_BUCKET_NAME?: string
  ATTACHMENTS_R2_ENABLED?: string
  FIREBASE_PROJECT_ID?: string
  FIREBASE_CLIENT_EMAIL?: string
  FIREBASE_PRIVATE_KEY?: string
  GOOGLE_CLIENT_ID?: string
  APPROVED_EMAILS?: string
  APPROVED_USER_PHONES?: string
  OWNER_PHONE?: string
  TWILIO_ACCOUNT_SID?: string
  TWILIO_AUTH_TOKEN?: string
  TWILIO_FROM_PHONE?: string
  TWILIO_VERIFY_SERVICE_SID?: string
  STRIPE_SECRET_KEY?: string
  STRIPE_TERMINAL_LOCATION_ID?: string
  STRIPE_CURRENCY?: string
  STRIPE_PAYMENT_ATTEMPTS_ENABLED?: string
  STRIPE_WEBHOOK_ENABLED?: string
  STRIPE_WEBHOOK_SECRET?: string
  RESEND_API_KEY?: string
  INVOICE_FROM_EMAIL?: string
  BOOKING_NOTIFY_EMAIL?: string
  TURNSTILE_SITE_KEY?: string
  TURNSTILE_SECRET_KEY?: string
}

type JobPayload = {
  booking_source_detail?: 'actions_center' | 'voice_assistant' | 'phone_assistant' | 'mcp_assistant' | null
  booking_source?: BookingSource | null
  id: string
  created_by_user_id?: string | null
  technician_name?: string | null
  technician_email?: string | null
  customer: string
  phone: string
  email?: string | null
  address: string
  appliance: string
  issue: string
  details?: string | null
  job_text?: string | null
  service_date: string
  service_window: string
  status: 'new' | 'scheduled' | 'in_progress' | 'complete' | 'canceled'
  invoice: number
  paid: boolean
  finance_items?: FinanceItemPayload[]
  payments?: PaymentPayload[]
  model_photo_attachments?: PublicBookingPhoto[]
  lat: number
  lng: number
}

type JobListPayload = Omit<JobPayload, 'finance_items' | 'payments' | 'model_photo_attachments' | 'details' | 'job_text'>

type FinanceItemPayload = {
  baseUnitPriceCents?: number
  pricingVersion?: string
  id: string
  label: string
  amount: number
  description?: string
  quantity?: number
  unitPriceCents?: number
  discountCents?: number
  taxable?: boolean
  taxRateBps?: number
  lineTotalCents?: number
  priceBookItemId?: string | null
}

type PaymentPayload = {
  id: string
  amount: number
  createdAt: string
  method?: string
  reference?: string
  note?: string
  receivedBy?: string
  source?: string
  processingFeeCents?: number
  voidedAt?: string
  voidReason?: string
  paymentIntentId?: string
  status?: string
}

type OfflinePaymentMethod =
  | 'cash'
  | 'check'
  | 'zelle'
  | 'venmo'
  | 'cash_app'
  | 'bank_transfer'
  | 'credit_offline'
  | 'debit_offline'
  | 'other'

type OfflinePaymentRow = {
  id: string
  job_id: string
  amount_cents: number
  method: OfflinePaymentMethod
  status: 'succeeded' | 'voided'
  payment_date: string
  reference?: string | null
  note?: string | null
  received_by?: string | null
  created_by?: string | null
  idempotency_key: string
  processing_fee_cents: number
  source: 'offline'
  created_at: string
  updated_at: string
  voided_at?: string | null
  voided_by?: string | null
  void_reason?: string | null
}

type StripePaymentAttemptRow = {
  id: string
  job_id: string
  created_by?: string | null
  idempotency_key: string
  stripe_payment_intent_id?: string | null
  internal_status: string
  stripe_status?: string | null
  desired_net_cents: number
  charge_amount_cents: number
  expected_fee_cents?: number | null
  actual_fee_cents?: number | null
  actual_net_cents?: number | null
  currency: string
  card_funding?: string | null
  card_type?: string | null
  card_brand?: string | null
  charge_id?: string | null
  balance_transaction_id?: string | null
  failure_code?: string | null
  failure_message?: string | null
  created_at: string
  updated_at: string
  completed_at?: string | null
  canceled_at?: string | null
}

type StripePaymentAttemptInput = {
  jobId: string
  amountCents: number
  currency: string
  idempotencyKey: string
  metadata?: Record<string, string>
}

type StripePaymentIntentResponse = {
  id: string
  client_secret?: string
  amount?: number
  currency?: string
  status?: string
  latest_charge?: string | StripeChargeResponse | null
  metadata?: Record<string, string> | null
  last_payment_error?: {
    code?: string
    message?: string
  } | null
}

type StripeChargeResponse = {
  id?: string
  balance_transaction?: string | StripeBalanceTransactionResponse | null
  payment_method_details?: {
    type?: string
    card_present?: {
      brand?: string
      funding?: string
      wallet?: Record<string, unknown> | null
    }
    card?: {
      brand?: string
      funding?: string
    }
  } | null
}

type StripeBalanceTransactionResponse = {
  id?: string
  fee?: number
  net?: number
}

type PriceBookItemPayload = {
  id: string
  name: string
  description?: string | null
  category?: string | null
  unit_price_cents: number
  taxable: boolean
  active: boolean
  created_by?: string | null
  created_at?: string
  updated_at?: string
}

type PushTokenPayload = {
  token: string
  platform?: string
}

type UserRole = 'owner' | 'technician'

type AuthUser = {
  id: string
  email: string
  name: string
  provider: string
  role: UserRole
  phone?: string | null
}

type ApprovedUser = {
  user_id?: string | null
  email: string
  role: UserRole
  name?: string | null
  phone?: string | null
  invited_by_user_id?: string | null
  created_at?: string
  online_until?: string | null
  now_online?: boolean
  approved?: boolean
}

type BookingSession = {
  id: string
  device_hash: string
  ip_hash: string
  phone?: string | null
  phone_verified_at?: string | null
  risk_score: number
  risk_decision: 'ACCEPT' | 'REVIEW' | 'BLOCK'
  risk_reasons: string[] | string
}

type AuthPayload = {
  email?: string
  password?: string
  name?: string
  idToken?: string
  ownerOnly?: boolean
  phone?: string
  challengeId?: string
  code?: string
  trustedDeviceId?: string
  platform?: string
}

type PublicBookingPayload = Partial<JobPayload> & {
  booking_request_id?: string
  google_actions_attribution_id?: string
  session_id?: string
  device_id?: string
  started_at?: number
  turnstile_token?: string
  website?: string
  referrer?: string
  source?: string
  model_photo_names?: string[]
  model_photo_attachments?: PublicBookingPhoto[]
}

type PublicBookingPhoto = {
  filename: string
  contentType: string
  content: string
  size: number
}

type AvailabilityBlockPayload = {
  id: string
  blocked_date: string
  service_window?: string | null
  all_day: boolean
  reason?: string | null
  created_at?: string
  created_by_user_id?: string | null
}

type JobAttachmentPayload = {
  id: string
  job_id: string
  object_key: string
  thumbnail_key?: string | null
  original_filename?: string | null
  display_name?: string | null
  mime_type: string
  kind: 'image' | 'video' | 'document'
  size_bytes: number
  width?: number | null
  height?: number | null
  duration_ms?: number | null
  uploaded_by?: string | null
  upload_status: 'pending' | 'ready' | 'failed' | 'deleted'
  checksum?: string | null
  idempotency_key?: string | null
  created_at: string
  updated_at?: string
  deleted_at?: string | null
  hidden_at?: string | null
}

type GoogleTokenInfo = {
  aud?: string
  email?: string
  email_verified?: string | boolean
  name?: string
  sub?: string
}

let authTablesReady = false
let bookingTablesReady = false

export default {
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    env = nestwiseEnvironment(env)
    if (env.MCP_ENABLED === 'true') {
      const sql = getSql(env)
      ctx.waitUntil(sql.transaction([
        sql.query('delete from mcp_intents where expires_at<now()'),
        sql.query('delete from mcp_approvals where expires_at<now()'),
        sql.query("delete from mcp_rate_limits where minute<floor(extract(epoch from now())/60)-1440"),
        sql.query("delete from mcp_audit where created_at<now()-interval '90 days'"),
      ]).catch(() => console.error('MCP maintenance failed')))
    }
    if (env.AI_RECEPTIONIST_ENABLED === 'true' && env.AI_RECEPTIONIST_PUSH_ENABLED === 'true') {
      ctx.waitUntil(sendReceptionistPush(env).catch(() => console.error('Receptionist notification processing failed')))
    }
    ctx.waitUntil(processBookingNotifications(env).catch(() => console.error('Booking notification processing failed')))
    if (googleActionsConfig(env)) ctx.waitUntil(safelyProcessGoogleConversions(getSql(env), env))
    if (dispatchAllowed(env))
      ctx.waitUntil(safelyDispatchNestwise(getSql(env), env))
    ctx.waitUntil(settleOnlineInvoices(env))
  },
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    env = nestwiseEnvironment(env)
    const mcpPath = new URL(request.url).pathname
    if (mcpPath === '/mcp' || mcpPath.startsWith('/mcp/') || mcpPath === '/.well-known/oauth-protected-resource/mcp' || mcpPath === '/.well-known/openai-apps-challenge') {
      // Isolated opt-in route: existing website and Retell routes retain their behavior.
      if (env.MCP_ENABLED !== 'true') return new Response('Not found', { status: 404 })
      return mcpRoute(request, env, principal => {
      const isolatedEnv = reviewDatabase(env, principal)
      const sql = getSql(isolatedEnv)
      return createBackend({
        query: (text, values) => sql.query(text, values),
        transaction: async run => {
          const pool = new Pool({ connectionString: isolatedEnv.DATABASE_URL, max: 1 })
          try {
            return await runSerializablePaymentTransaction(async () => {
              const client = await pool.connect()
              try {
                await client.query('begin isolation level serializable')
                await client.query("set local statement_timeout='8000ms'")
                await client.query("set local lock_timeout='3000ms'")
                const result = await run(async (text, values) => (await client.query(text, values)).rows)
                await client.query('commit')
                return result
              } catch (error) { await client.query('rollback'); throw error }
              finally { client.release() }
            })
          } finally { await pool.end() }
        },
        availability: async date => {
          const booked = await getBookedBookingWindows(sql, date)
          const unavailable = getLeadTimeUnavailableBookingWindows(date)
          return bookingWindows().filter(window => !booked.includes(window) && !unavailable.includes(window))
        },
        leadTime: (date, window) => {
          if (!bookingWindows().includes(window)) throw new McpError('invalid_window')
          requirePublicBookingLeadTime(date, window)
        },
        locate: input => verifyBookingAddress(input, env.AI_RECEPTIONIST_GEOCODING_KEY || ''),
        boundaryHash: env.AI_RECEPTIONIST_APPROVED_BOUNDARY_SHA256,
        createSession: async (req, input) => {
          if (!env.TURNSTILE_SECRET_KEY || !env.TURNSTILE_SITE_KEY) throw new McpError('human_verification_unavailable', 503)
          const session = await createBookingSession(sql, env, req, { ...input, source: 'mcp' })
          if (session.decision !== 'ACCEPT') throw new McpError('manual_review_required', 409)
          return session.sessionId
        },
        checkRisk: async (sessionId, phone, address) => {
          const [session] = await sql.query(`select * from booking_sessions where id=$1 and created_at>now()-interval '45 minutes'`, [sessionId])
          if (!session || session.turnstile_success !== true || session.risk_decision !== 'ACCEPT') throw new McpError('human_verification_required', 403)
          const risk = await calculateBookingRisk(sql, { deviceHash: session.device_hash, ipHash: session.ip_hash,
            phone, address, turnstile: { success: session.turnstile_success }, elapsedMs: Date.now() - new Date(session.started_at).getTime() })
          await recordBookingRiskEvent(sql, sessionId, null, 'mcp_scored_submit', risk)
          if (risk.decision !== 'ACCEPT') throw new McpError('manual_review_required', 409)
        },
        newJobId: createJobId,
        notificationEnv: principal?.review ? {} : env,
        confirmationUrl: `${new URL(request.url).origin}/mcp/confirm`,
        notify: (value, event) => {
          if (principal?.review) return
          const job = value as JobPayload
          ctx.waitUntil(sendJobPush(env, { job, title: event === 'created' ? 'MCP booking confirmed' : 'MCP booking canceled', body: `${job.customer} - ${job.appliance}`, event }).catch(() => console.error('MCP push delivery failed')))
          if (event === 'created') ctx.waitUntil(sendPublicBookingEmail(env, job, []).catch(() => console.error('MCP booking email failed')))
          ctx.waitUntil(processBookingNotifications(env).catch(() => console.error('MCP customer notification failed')))
        },
      })
      })
    }
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders(request, env) })
    }

    const url = new URL(request.url)

    try {
      if (url.pathname.startsWith('/api/inventory/')) {
        const sql = getSql(env)
        const user = await requireAuth(request, sql)
        requireOwner(user)
        try {
          await ensureReceiptTables(sql)
          const media = await inventoryMedia(request, sql, user.id, env)
          if (media instanceof Response) { const headers = new Headers(media.headers); for (const [key,value] of Object.entries(corsHeaders(request,env))) headers.set(key,value); return new Response(media.body,{status:media.status,headers}) }
          return json(media || await inventoryRoute(request, sql, user.id), request, env)
        }
        catch (error) { if (error instanceof InventoryError) return json({ error: error.message }, request, env, error.status); throw error }
      }
      if (url.pathname.startsWith('/api/receptionist/')) {
        const sql = getSql(env)
        const result = await receptionistRoute(request, env, {
          sql,
          testPush: async actor => {
            if (!env.FIREBASE_PROJECT_ID || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) throw new ApiHttpError('Push is not configured', 503)
            const [device] = await sql.query("select token from push_tokens where user_id=$1 and platform='android' order by updated_at desc limit 1", [actor])
            if (!device) throw new ApiHttpError('No Android device registered for this owner', 409)
            const accessToken = await getFirebaseAccessToken(env)
            return checkReceptionistPush(sql, actor, async () => {
              const result = await fetch(`https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/messages:send`, {
                method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: { token: device.token,
                  notification: { title: 'AI Receptionist - TEST', body: 'Notification check. No appointment was created.' },
                  data: { event: 'receptionist_test' },
                  android: { priority: 'HIGH', ttl: '60s', notification: { channel_id: 'alex-new-orders-v5', sound: 'nice_melodic_sound', tag: 'receptionist-test', icon: 'ic_stat_alex_notification' } },
                } }),
              })
              if (!result.ok) throw new Error('Push not accepted')
            })
          },
          owner: async () => {
            const user = await requireAuth(request, sql)
            requireOwner(user)
            return user.id
          },
          availability: async date => {
            const booked = await getBookedBookingWindows(sql, date)
            const unavailable = getLeadTimeUnavailableBookingWindows(date)
            return bookingWindows().filter(window => !booked.includes(window) && !unavailable.includes(window))
          },
          book: async (callId, input, channel) => {
            const result = await createPhoneBooking(env.DATABASE_URL, {
            callId, input, channel, newJobId: createJobId(),
            expectedTestMode: env.AI_RECEPTIONIST_DEPLOYMENT !== 'production',
            locate: () => verifyBookingAddress(input, env.AI_RECEPTIONIST_GEOCODING_KEY || ''),
            approvedBoundaryHash: env.AI_RECEPTIONIST_APPROVED_BOUNDARY_SHA256,
            requireLeadTime: (date, window) => {
              if (!bookingWindows().includes(window)) throw new ApiHttpError('Invalid appointment window', 400)
              requirePublicBookingLeadTime(date, window)
            },
            })
            if (env.AI_RECEPTIONIST_PUSH_ENABLED === 'true') ctx.waitUntil(sendReceptionistPush(env).catch(() => console.error('Receptionist notification processing failed')))
            return result
          },
        })
        if (result.status === 200 && (url.pathname.endsWith('/webhook') || url.pathname.endsWith('/tools/requestCallback') || result.value?.callbackRecorded === true) && env.AI_RECEPTIONIST_PUSH_ENABLED === 'true') {
          ctx.waitUntil(sendReceptionistPush(env).catch(() => console.error('Receptionist notification processing failed')))
        }
        return json(result.value, request, env, result.status)
      }
      if (url.pathname === '/api/health' && request.method === 'GET') {
        return json({ ok: true, service: 'alex-crm-worker' }, request, env)
      }

      if (url.pathname.startsWith('/api/nestwise/')) {
        if (url.pathname === '/api/nestwise/order-labels') return nestwiseLabels(request, getSql(env), env)
        if (env.NESTWISE_ENVIRONMENT !== 'staging' && !productionDispatchConfigured(env)) return json({ error: 'Not found' }, request, env, 404)
        const sql = getSql(env)
        const user = await requireAuth(request, sql)
        const result = await nestwiseAdmin(request, sql, user, env)
        if (request.method === 'POST' && result.status >= 200 && result.status < 300 && dispatchAllowed(env))
          ctx.waitUntil(safelyDispatchNestwise(sql, env))
        return json(result.body, request, env, result.status)
      }

      if (url.pathname === '/api/public/booking/config' && request.method === 'GET') {
        return json(
          {
            turnstileSiteKey: env.TURNSTILE_SITE_KEY || '',
            smsRequired: false,
            googleActionsCenterEnabled: Boolean(googleActionsConfig(env)),
            customerEmailEnabled: env.CUSTOMER_BOOKING_EMAIL_ENABLED === 'true' && Boolean(env.RESEND_API_KEY && env.INVOICE_FROM_EMAIL),
            calendarInvitationsEnabled: calendarConnected(env),
          },
          request,
          env,
        )
      }

      if (url.pathname === '/api/public/booking/google-actions/attribution' && request.method === 'POST') {
        if (!googleActionsConfig(env)) return json({ enabled: false }, request, env)
        const origin = request.headers.get('Origin') || ''
        const allowed = (env.ALLOWED_ORIGIN || '').split(',').map(value => value.trim())
        if (!origin || !allowed.includes(origin)) return json({ error: 'Origin not allowed' }, request, env, 403)
        if (!allowGoogleCapture(request.headers.get('CF-Connecting-IP') || 'unknown')) return json({ error: 'Too many attribution requests' }, request, env, 429)
        // Bound the stream as well as Content-Length. Capture errors must never expose token-bearing SQL.
        try {
          const { status, input } = await readGoogleCaptureBody(request)
          if (status !== 200) return json({ error: 'Invalid attribution request' }, request, env, status)
          const result = await captureGoogleAttribution(getSql(env), env, input)
          return json(result || { error: 'Invalid attribution' }, request, env, result ? 200 : 400)
        } catch {
          return json({ error: 'Attribution unavailable' }, request, env, 503)
        }
      }

      if (url.pathname === '/api/public/booking/availability' && request.method === 'GET') {
        const date = String(url.searchParams.get('date') || '').trim()
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ApiHttpError('Valid appointment date is required', 400)

        const sql = getSql(env)
        await ensureAvailabilityBlocksTable(sql)
        const bookedWindows = await getBookedBookingWindows(sql, date)
        const unavailableWindows = getLeadTimeUnavailableBookingWindows(date)
        const closedWindows = bookingWindows().filter((window) => bookedWindows.includes(window) || unavailableWindows.includes(window))
        return json({ date, bookedWindows: closedWindows, unavailableWindows }, request, env)
      }

      if (url.pathname === '/api/public/booking/start' && request.method === 'POST') {
        const payload = (await request.json()) as PublicBookingPayload
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        await ensureBookingTables(sql)

        const session = await createBookingSession(sql, env, request, payload)
        return json(session, request, env, 201)
      }

      if (url.pathname === '/api/public/booking/send-otp' && request.method === 'POST') {
        const payload = (await request.json()) as { sessionId?: string; phone?: string; sms_domain?: string }
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        await ensureBookingTables(sql)

        const challenge = await sendBookingOtp(sql, env, payload)
        return json(challenge, request, env, 201)
      }

      if (url.pathname === '/api/public/booking/verify-otp' && request.method === 'POST') {
        const payload = (await request.json()) as { sessionId?: string; challengeId?: string; code?: string }
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        await ensureBookingTables(sql)

        await verifyBookingOtp(sql, env, payload)
        return json({ ok: true, phoneVerified: true }, request, env)
      }

      if (url.pathname === '/api/public/bookings' && request.method === 'POST') {
        const { payload, photos } = await readPublicBookingRequest(request)
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        await ensureBookingTables(sql)
        await ensureAvailabilityBlocksTable(sql)

        const sessionId = String(payload.session_id || '').trim()
        const requestId = String(payload.booking_request_id || sessionId).trim()
        if (!/^[a-z0-9_-]{16,100}$/i.test(requestId) || !/^[a-z0-9_-]{16,100}$/i.test(sessionId)) {
          throw new ApiHttpError('Valid booking session and request ID are required', 400)
        }
        const receipt = { requestId, sessionId, payloadHash: await bookingPayloadHash(payload, photos) }
        const lookup = bookingReceiptLookup(receipt)
        const previous = await sql.query(lookup.text, lookup.values)
        if (previous.length) return json(normalizeJobForResponse(requireMatchingBookingReceipt(previous, receipt)), request, env)

        const session = await requireVerifiedBookingSession(sql, payload)
        const job = await normalizePublicBooking(sql, payload, session, photos)
        requirePublicBookingLeadTime(job.service_date, job.service_window)
        const statements = bookingPersistenceStatements(receipt, job, env, payload.google_actions_attribution_id)
        if (env.CUSTOMER_BOOKING_EMAIL_ENABLED === 'true') await ensureBookingNotificationTables(sql)
        const results = await runSerializablePaymentTransaction(() => sql.transaction(tx =>
          statements.map(statement => tx.query(statement.text, statement.values)), { isolationLevel: 'Serializable' }))
        const savedJob = requireMatchingBookingReceipt(results[results.length - 1], receipt)
        // Only the transaction that inserted the job may schedule customer/owner notifications.
        if (!results[2].length) return json(normalizeJobForResponse(savedJob), request, env)
        if (savedJob.booking_source_detail === 'actions_center') {
          ctx.waitUntil(safelyProcessGoogleConversions(sql, env))
        }

        ctx.waitUntil(
          sendPublicBookingEmail(env, savedJob, photos).catch((error) => console.error('Public booking email failed', error)),
        )
        ctx.waitUntil(processBookingNotifications(env).catch(() => console.error('Customer booking notification failed')))

        ctx.waitUntil(
          sendJobPush(env, {
            job: savedJob,
            title: 'New job in Alex',
            body: `${savedJob.customer} - ${savedJob.appliance}`,
            event: 'created',
          }).catch((error) => console.error('Public booking push notification failed', error)),
        )

        return json(normalizeJobForResponse(savedJob), request, env, 201)
      }

      if (url.pathname === '/api/auth/register' && request.method === 'POST') {
        const payload = (await request.json()) as AuthPayload
        const sql = getSql(env)
        await ensureAuthTables(sql, env)

        const session = await registerPasswordUser(sql, env, payload)
        return json(session, request, env, 201)
      }

      if (url.pathname === '/api/auth/login' && request.method === 'POST') {
        const payload = (await request.json()) as AuthPayload
        const sql = getSql(env)
        await ensureAuthTables(sql, env)

        const session = await loginPasswordUser(sql, env, payload)
        return json(session, request, env)
      }

      if (url.pathname === '/api/auth/request-sms-login' && request.method === 'POST') {
        const payload = (await request.json()) as AuthPayload
        const sql = getSql(env)
        await ensureAuthTables(sql, env)

        const challenge = await requestSmsLogin(sql, env, payload)
        return json(challenge, request, env)
      }

      if (url.pathname === '/api/auth/verify-sms' && request.method === 'POST') {
        const payload = (await request.json()) as AuthPayload
        const sql = getSql(env)
        await ensureAuthTables(sql, env)

        const session = await verifySmsCode(sql, env, payload)
        return json(session, request, env)
      }

      if (url.pathname === '/api/auth/google' && request.method === 'POST') {
        const payload = (await request.json()) as AuthPayload
        const sql = getSql(env)
        await ensureAuthTables(sql, env)

        const session = await loginGoogleUser(sql, env, payload)
        return json(session, request, env)
      }

      if (url.pathname === '/api/auth/me' && request.method === 'GET') {
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const user = await requireAuth(request, sql)
        return json(user, request, env)
      }

      if (url.pathname === '/api/auth/heartbeat' && request.method === 'POST') {
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const tokenHash = await authTokenHashFromRequest(request)
        const rows = await sql.query(
          `update auth_sessions
           set last_seen_at = now(),
               online_until = now() + interval '70 seconds'
           where token_hash = $1 and expires_at > now()
           returning id`,
          [tokenHash],
        )
        if (!rows.length) throw new ApiHttpError('Session expired. Please sign in again.', 401)
        return json({ ok: true }, request, env)
      }

      if (url.pathname === '/api/auth/offline' && request.method === 'POST') {
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const tokenHash = await authTokenHashFromOfflineRequest(request)
        const rows = await sql.query(
          `update auth_sessions
           set last_seen_at = now() - interval '10 minutes',
               online_until = now() - interval '10 minutes'
           where token_hash = $1 and expires_at > now()
           returning id`,
          [tokenHash],
        )
        if (!rows.length) throw new ApiHttpError('Session expired. Please sign in again.', 401)
        return json({ ok: true }, request, env)
      }

      if (url.pathname === '/api/approved-users' && request.method === 'GET') {
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const user = await requireAuth(request, sql)
        requireOwner(user)

        const rows = await sql.query(
          `with approved_list as (
             select approved_users.email,
                    users.id as user_id,
                    approved_users.role,
                    users.name,
                    coalesce(users.phone, approved_users.phone) as phone,
                    approved_users.invited_by_user_id,
                    approved_users.created_at,
                    max(auth_sessions.online_until) as online_until,
                    coalesce(max(auth_sessions.online_until) > now(), false) as now_online,
                    true as approved
             from approved_users
             left join users on users.email = approved_users.email
             left join auth_sessions
               on auth_sessions.user_id = users.id
              and auth_sessions.expires_at > now()
             where approved_users.role in ('owner','technician')
             group by approved_users.email,
                     approved_users.role,
                     users.id,
                     users.name,
                      users.phone,
                      approved_users.phone,
                      approved_users.invited_by_user_id,
                      approved_users.created_at
           ),
           pending_list as (
             select users.email,
                    users.id as user_id,
                    'technician' as role,
                    users.name,
                    users.phone,
                    null::text as invited_by_user_id,
                    users.created_at,
                    max(auth_sessions.online_until) as online_until,
                    coalesce(max(auth_sessions.online_until) > now(), false) as now_online,
                    false as approved
             from users
             left join approved_users on approved_users.email = users.email
             left join auth_sessions
               on auth_sessions.user_id = users.id
              and auth_sessions.expires_at > now()
             where approved_users.email is null and users.role = 'technician'
             group by users.email, users.id, users.name, users.phone, users.created_at
           )
           select * from pending_list
           union all
           select * from approved_list
           order by approved asc, created_at desc, email asc`,
        )
        return json(rows, request, env)
      }

      if (url.pathname === '/api/approved-users' && request.method === 'DELETE') {
        const sql = getSql(env)
        const user = await requireAuth(request, sql)
        requireOwner(user)
        const payload = await request.json() as {email?:string;confirmed?:boolean}
        const email = normalizeEmail(payload.email)
        if(!email || payload.confirmed !== true) return json({error:'Confirm technician removal'},request,env,400)
        if(parseApprovedEmails(env.APPROVED_EMAILS).includes(email)) return json({error:'Owner cannot be removed'},request,env,400)
        const rows = await removeTechnician(sql,email,user.id)
        if(!rows.length)return json({error:'Technician not found or owner cannot be removed'},request,env,400)
        return json({ok:true},request,env)
      }

      if (url.pathname === '/api/approved-users' && request.method === 'POST') {
        const payload = (await request.json()) as { email?: string; phone?: string; name?:string }
        const email = normalizeEmail(payload.email)
        if (!email) return json({ error: 'Valid technician email is required' }, request, env, 400)

        const phone = normalizePhone(payload.phone)
        const name = String(payload.name || '').trim().slice(0,120)
        if(name && !normalizeSmsPhone(phone))return json({error:'Valid technician mobile phone is required'},request,env,400)

        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const user = await requireAuth(request, sql)
        requireOwner(user)

        const rows = (await sql.query(
          `insert into approved_users (email, role, phone, invited_by_user_id)
           values ($1, 'technician', $2, $3)
           on conflict (email) do update set
             role = case when approved_users.role = 'owner' then 'owner' else excluded.role end,
             phone = coalesce(excluded.phone, approved_users.phone),
             invited_by_user_id = excluded.invited_by_user_id
           returning email, role, phone, invited_by_user_id, created_at`,
          [email, phone, user.id],
        )) as ApprovedUser[]

        await sql.query(
          `update users
           set role = case when role = 'owner' then role else 'technician' end,
               phone = coalesce(phone, $2),
               updated_at = now()
           where email = $1`,
          [email, phone],
        )

        if(name){
          await sql.query(`insert into users(id,email,name,provider,role,phone)
            values($1,$2,$3,'password','technician',$4)
            on conflict(email) do update set name=case when users.role='owner' then users.name else excluded.name end,
              phone=case when users.role='owner' then users.phone else excluded.phone end,updated_at=now()`,
            [crypto.randomUUID(),email,name,phone])
        }
        return json({ ...rows[0], approved: true }, request, env, 201)
      }

      if (url.pathname === '/api/push-status' && request.method === 'GET') {
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        await ensurePushTokensTable(sql)
        const rows = (await sql.query(
          `select platform, updated_at from push_tokens order by updated_at desc`,
        )) as Array<{ platform: string; updated_at: string }>

        return json(
          {
            firebaseConfigured: Boolean(
              env.FIREBASE_PROJECT_ID && env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY,
            ),
            tokenCount: rows.length,
            tokens: rows.map((row) => ({
              platform: row.platform,
              updated_at: row.updated_at,
            })),
          },
          request,
          env,
        )
      }

      if (url.pathname === '/api/stripe/diagnostics' && request.method === 'GET') {
        const user = await requireAuth(request, getSql(env))
        requireOwner(user)
        return json(await stripeAccountDiagnostics(env), request, env)
      }

      if (url.pathname === '/api/stripe/terminal/config' && request.method === 'GET') {
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        await requireAuth(request, sql)

        return json(
          {
            ready: Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_TERMINAL_LOCATION_ID),
            locationId: env.STRIPE_TERMINAL_LOCATION_ID || '',
            currency: stripeCurrency(env),
            paymentAttemptsEnabled: env.STRIPE_PAYMENT_ATTEMPTS_ENABLED === 'true',
          },
          request,
          env,
        )
      }

      if (url.pathname === '/api/stripe/terminal/connection-token' && request.method === 'POST') {
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        await requireAuth(request, sql)

        const token = await createStripeConnectionToken(env)
        return json({ secret: token.secret }, request, env)
      }

      if (url.pathname === '/api/stripe/terminal/payment-intent' && request.method === 'POST') {
        const payload = (await request.json()) as { jobId?: string; amount?: number; currency?: string }
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const user = await requireAuth(request, sql)
        const job = await requireJobAccess(sql, user, payload.jobId)
        const amount = normalizeStripeAmount(payload.amount ?? dollarsToCents(job.invoice))
        const currency = stripeCurrency(env, payload.currency)

        const intent = await createStripePaymentIntent(env, job, user, amount, currency)
        return json(
          {
            id: intent.id,
            clientSecret: intent.client_secret,
            amount,
            currency,
            locationId: env.STRIPE_TERMINAL_LOCATION_ID || '',
          },
          request,
          env,
        )
      }

      if (url.pathname === '/api/stripe/terminal/attempts' && request.method === 'POST') {
        requireStripePaymentAttemptsEnabled(env)
        const payload = (await request.json()) as Record<string, unknown>
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const user = await requireAuth(request, sql)
        const input = normalizeStripePaymentAttemptInput(payload, env)
        await requireJobAccess(sql, user, input.jobId)
        await releaseOnlineAttempts(onlineInvoiceDeps(env), input.jobId)
        const result = await createOrReuseStripePaymentAttempt(sql, env, user, input)
        return json(result, request, env, result.reused ? 200 : 201)
      }

      const stripeAttemptMatch = url.pathname.match(/^\/api\/stripe\/terminal\/attempts\/([^/]+)$/)
      if (stripeAttemptMatch && request.method === 'GET') {
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const user = await requireAuth(request, sql)
        const attempt = await requireStripePaymentAttemptAccess(sql, user, decodeURIComponent(stripeAttemptMatch[1]))
        return json({ attempt: publicStripePaymentAttempt(attempt) }, request, env)
      }

      const stripeAttemptVerifyMatch = url.pathname.match(/^\/api\/stripe\/terminal\/attempts\/([^/]+)\/verify$/)
      if (stripeAttemptVerifyMatch && request.method === 'POST') {
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const user = await requireAuth(request, sql)
        const attempt = await requireStripePaymentAttemptAccess(sql, user, decodeURIComponent(stripeAttemptVerifyMatch[1]))
        const result = await verifyStripePaymentAttempt(sql, env, user, attempt)
        if (dispatchAllowed(env)) ctx.waitUntil(safelyDispatchNestwise(sql, env))
        return json(result, request, env)
      }

      const stripeAttemptCancelMatch = url.pathname.match(/^\/api\/stripe\/terminal\/attempts\/([^/]+)\/cancel$/)
      if (stripeAttemptCancelMatch && request.method === 'POST') {
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const user = await requireAuth(request, sql)
        const attempt = await requireStripePaymentAttemptAccess(sql, user, decodeURIComponent(stripeAttemptCancelMatch[1]))
        const result = await cancelStripePaymentAttempt(sql, env, attempt)
        return json(result, request, env)
      }

      if (url.pathname === '/api/stripe/webhook' && request.method === 'POST') {
        const response = await handleStripeWebhook(request, env)
        if (response.ok) ctx.waitUntil(settleOnlineInvoices(env))
        if (response.ok && dispatchAllowed(env)) ctx.waitUntil(safelyDispatchNestwise(getSql(env), env))
        return response
      }

      const publicInvoiceMatch = url.pathname.match(/^\/api\/public\/invoice\/([^/]+)(?:\/(pay|complete))?$/)
      if (publicInvoiceMatch) {
        const result = await publicInvoiceRoute(request, onlineInvoiceDeps(env), publicInvoiceMatch[1], publicInvoiceMatch[2] || '')
        if (request.method === 'POST') ctx.waitUntil(settleOnlineInvoices(env))
        return json(result, request, env)
      }

      const paymentLinkMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/payment-link(?:\/(email))?$/)
      if (paymentLinkMatch) {
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const user = await requireAuth(request, sql)
        const job = await requireJobAccess(sql, user, decodeURIComponent(paymentLinkMatch[1]))
        const result = await staffInvoiceRoute(request, onlineInvoiceDeps(env), paymentLinkMatch[2] || '', {
          job: { id: job.id, invoiceNumber: await invoiceOrderNumber(sql, user, job) },
          userId: user.id,
          sendEmail: async (online, invoiceNumber) => {
            await restoreOfflinePaymentTimes(sql, job)
            await sendInvoiceEmail(env, job, invoiceNumber, { online, dates: await invoiceDates(sql, job.id) })
            return job.email || ''
          },
        })
        return json(result, request, env)
      }

      if (url.pathname === '/api/price-book' && request.method === 'GET') {
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const user = await requireAuth(request, sql)
        const rows = user.role === 'owner'
          ? await sql.query(`
              select id, name, description, category, unit_price_cents, taxable, active, created_by, created_at, updated_at
              from price_book_items
              order by active desc, category asc, name asc
            `)
          : await sql.query(`
              select id, name, description, category, unit_price_cents, taxable, active, created_by, created_at, updated_at
              from price_book_items
              where active = true
              order by category asc, name asc
            `)
        return json(rows.map((row) => normalizePriceBookItemForResponse(row as PriceBookItemPayload)), request, env)
      }

      if (url.pathname === '/api/price-book' && request.method === 'POST') {
        const payload = (await request.json()) as Partial<PriceBookItemPayload>
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const user = await requireAuth(request, sql)
        requireOwner(user)
        const item = normalizePriceBookInput(payload)
        const rows = await sql.query(
          `insert into price_book_items (id, name, description, category, unit_price_cents, taxable, active, created_by)
           values ($1, $2, $3, $4, $5, $6, $7, $8)
           returning id, name, description, category, unit_price_cents, taxable, active, created_by, created_at, updated_at`,
          [crypto.randomUUID(), item.name, item.description, item.category, item.unit_price_cents, item.taxable, item.active, user.id],
        )
        return json(normalizePriceBookItemForResponse(rows[0] as PriceBookItemPayload), request, env, 201)
      }

      const priceBookMatch = url.pathname.match(/^\/api\/price-book\/([^/]+)$/)
      if (priceBookMatch && request.method === 'PATCH') {
        const patch = (await request.json()) as Partial<PriceBookItemPayload>
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const user = await requireAuth(request, sql)
        requireOwner(user)
        const existing = (await sql.query(
          `select id, name, description, category, unit_price_cents, taxable, active, created_by, created_at, updated_at
           from price_book_items where id = $1 limit 1`,
          [decodeURIComponent(priceBookMatch[1])],
        )) as PriceBookItemPayload[]
        if (!existing.length) return json({ error: 'Price book item not found' }, request, env, 404)
        const item = normalizePriceBookInput({ ...existing[0], ...patch })
        const rows = await sql.query(
          `update price_book_items
           set name = $1, description = $2, category = $3, unit_price_cents = $4, taxable = $5, active = $6, updated_at = now()
           where id = $7
           returning id, name, description, category, unit_price_cents, taxable, active, created_by, created_at, updated_at`,
          [item.name, item.description, item.category, item.unit_price_cents, item.taxable, item.active, existing[0].id],
        )
        return json(normalizePriceBookItemForResponse(rows[0] as PriceBookItemPayload), request, env)
      }

      if (url.pathname === '/api/statistics/closed-order-profit' && request.method === 'GET') {
        const sql = getSql(env)
        const user = await requireAuth(request, sql)
        requireOwner(user)
        const month = url.searchParams.get('month') || ''
        if (!/^(19|20|21)\d{2}-(0[1-9]|1[0-2])$/.test(month)) return json({ error: 'Invalid statistics month' }, request, env, 400)
        return json(await readClosedOrderProfit(sql, month), request, env)
      }

      if (['/api/statistics', '/api/statistics/missing-receipts', '/api/statistics/orders', '/api/statistics/part-purchases'].includes(url.pathname) && request.method === 'GET') {
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const user = await requireAuth(request, sql)
        requireOwner(user)
        await ensureReceiptTables(sql)
        if (url.pathname.endsWith('/orders')) {
          const month = url.searchParams.get('month') || ''
          const status = url.searchParams.get('status') || ''
          if (!/^(19|20|21)\d{2}-(0[1-9]|1[0-2])$/.test(month) || !['all','complete','canceled','active'].includes(status)) return json({ error: 'Invalid statistics filter' }, request, env, 400)
          return json(await readStatisticsOrders(sql, month, status), request, env)
        }
        if (url.pathname.endsWith('/part-purchases')) {
          const month = url.searchParams.get('month') || ''
          if (!/^(19|20|21)\d{2}-(0[1-9]|1[0-2])$/.test(month)) return json({ error: 'Invalid statistics month' }, request, env, 400)
          return json(await readStatisticsPartPurchases(sql, month), request, env)
        }
        if (url.pathname.endsWith('/missing-receipts')) {
          const month = url.searchParams.get('month') || ''
          if (!/^(19|20|21)\d{2}-(0[1-9]|1[0-2])$/.test(month)) return json({ error: 'Invalid statistics month' }, request, env, 400)
          return json(await readOrdersWithoutReceipts(sql, month), request, env)
        }
        return json(await readStatistics(sql), request, env)
      }

      if (url.pathname === '/api/jobs' && request.method === 'GET') {
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const user = await requireAuth(request, sql)
        const listFields = `
          jobs.id,
          jobs.created_by_user_id,
          jobs.customer,
          jobs.phone,
          jobs.email,
          jobs.address,
          jobs.appliance,
          jobs.issue,
          jobs.service_date,
          jobs.service_window,
          jobs.status,
          jobs.invoice,
          jobs.paid,
          (select coalesce(sum(round((p->>'amount')::numeric*100)),0)::text
           from jsonb_array_elements(case when jsonb_typeof(jobs.payments)='array' then jobs.payments else '[]'::jsonb end) p
           where coalesce(p->>'voidedAt','')='' and lower(coalesce(p->>'status','')) in ('','succeeded','completed','paid')
            and coalesce(p->>'amount','') ~ '^[0-9]+([.][0-9]{1,2})?$') as recorded_payment_cents,
          exists(select 1 from jsonb_array_elements(case when jsonb_typeof(jobs.payments)='array' then jobs.payments else '[]'::jsonb end) p
           where lower(coalesce(p->>'status',''))='refunded') as has_refunded_payment,
          jobs.booking_source,
          jobs.booking_source_detail,
          jobs.lat,
          jobs.lng,
          jobs.created_at,
          users.name as technician_name,
          users.email as technician_email
        `
        const rows =
          user.role === 'owner'
            ? await sql.query(`
                select ${listFields}
                from jobs
                left join users on users.id = jobs.created_by_user_id
                order by jobs.service_date asc, jobs.service_window asc, jobs.created_at asc
              `)
            : await sql.query(
                `select ${listFields}
                 from jobs
                 left join users on users.id = jobs.created_by_user_id
                 where jobs.created_by_user_id = $1
                 order by jobs.service_date asc, jobs.service_window asc, jobs.created_at asc`,
                [user.id],
              )
        return json(rows.map((row) => normalizeJobForResponse(row as JobListPayload)), request, env)
      }

      if (url.pathname === '/api/job-drafts' && request.method === 'GET') {
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const user = await requireAuth(request, sql)
        return json(await listJobDrafts(sql, user.id), request, env)
      }

      if (url.pathname === '/api/jobs' && request.method === 'POST') {
        const { allow_overlap: allowOverlap, ...job } = (await request.json()) as JobPayload & { allow_overlap?: boolean }
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const user = await requireAuth(request, sql)

        if (!job.id || !job.customer?.trim() || !job.phone?.trim() || !job.address?.trim()) {
          return json({ error: 'Customer, phone and address are required' }, request, env, 400)
        }
        if (allowOverlap === true) requireOwner(user)
        // A retry after a lost response must return the original job, not create another.
        const existing = await sql.query('select * from jobs where id = $1', [job.id])
        if (existing[0]) {
          if (existing[0].created_by_user_id !== user.id) return json({ error: 'Job ID is already in use' }, request, env, 409)
          await removeJobDraft(sql, user.id, job.id)
          return json(normalizeJobForResponse(existing[0] as JobPayload), request, env)
        }
        const windows = parseServiceWindows(job.service_window)
        if (!windows.length) return json({ error: 'Valid appointment time is required' }, request, env, 400)
        await ensureAvailabilityBlocksTable(sql)
        if (allowOverlap !== true) {
          try {
            await requireAvailableBookingWindow(sql, job.service_date, windows.join('; '))
          } catch (error) {
            if (!(error instanceof ApiHttpError) || error.status !== 409) throw error
            await saveJobDraft(sql, user.id, { ...job, service_window: windows.join('; ') })
            return json({ error: 'This time is already booked. Client and job saved as a draft in Clients.', code: 'BOOKING_CONFLICT_DRAFT_SAVED' }, request, env, 409)
          }
        }
        const savedJob = await insertJob(sql, { ...job, service_window: windows.join('; '), booking_source: null }, user.id)
        await removeJobDraft(sql, user.id, job.id)

        ctx.waitUntil(
          sendJobPush(env, {
            job: savedJob,
            title: 'New job in Alex',
            body: `${savedJob.customer} - ${savedJob.appliance}`,
            event: 'created',
          }).catch((error) => console.error('Push notification failed', error)),
        )
        return json(normalizeJobForResponse(savedJob), request, env, 201)
      }

      if (url.pathname === '/api/push-tokens' && request.method === 'POST') {
        const payload = (await request.json()) as PushTokenPayload
        if (!payload.token) return json({ error: 'Token is required' }, request, env, 400)

        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const user = await requireAuth(request, sql)
        await ensurePushTokensTable(sql)
        await sql.query(
          `insert into push_tokens (token, platform, user_id, updated_at)
           values ($1, $2, $3, now())
           on conflict (token) do update set
             platform = excluded.platform,
             user_id = excluded.user_id,
             updated_at = now()`,
          [payload.token, payload.platform || 'android', user.id],
        )

        return json({ ok: true }, request, env)
      }

      if (url.pathname === '/api/availability-blocks' && request.method === 'GET') {
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        await ensureAvailabilityBlocksTable(sql)
        const user = await requireAuth(request, sql)
        requireOwner(user)

        const rows = await sql.query(
          `select id, blocked_date, service_window, all_day, reason, created_at
           from availability_blocks
           where blocked_date >= current_date - interval '30 days'
           order by blocked_date asc, all_day desc, service_window asc`,
        )
        return json(rows.map((row) => normalizeAvailabilityBlock(row as AvailabilityBlockPayload)), request, env)
      }

      if (url.pathname === '/api/availability-blocks' && request.method === 'POST') {
        const payload = (await request.json()) as {
          blocked_date?: string
          service_windows?: string[]
          all_day?: boolean
          reason?: string
        }
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        await ensureAvailabilityBlocksTable(sql)
        const user = await requireAuth(request, sql)
        requireOwner(user)

        const savedBlocks = await saveAvailabilityBlocks(sql, user, payload)
        return json(savedBlocks.map((row) => normalizeAvailabilityBlock(row)), request, env, 201)
      }

      const availabilityBlockMatch = url.pathname.match(/^\/api\/availability-blocks\/([^/]+)$/)
      if (availabilityBlockMatch && request.method === 'DELETE') {
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        await ensureAvailabilityBlocksTable(sql)
        const user = await requireAuth(request, sql)
        requireOwner(user)

        const rows = await sql.query('delete from availability_blocks where id = $1 returning id', [decodeURIComponent(availabilityBlockMatch[1])])
        if (!rows.length) return json({ error: 'Time off not found' }, request, env, 404)
        return json({ ok: true }, request, env)
      }

      const invoiceEmailMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/invoice\/email$/)
      if (invoiceEmailMatch && request.method === 'POST') {
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const user = await requireAuth(request, sql)
        const job = await requireJobAccess(sql, user, decodeURIComponent(invoiceEmailMatch[1]))
        await restoreOfflinePaymentTimes(sql, job)
        const invoiceNumber = await invoiceOrderNumber(sql, user, job)
        await sendInvoiceEmail(env, job, invoiceNumber, onlineInvoicesEnabled(env)
          ? { signature: await latestInvoiceSignature(sql, job.id), dates: await invoiceDates(sql, job.id) }
          : {})
        return json({ ok: true, email: job.email }, request, env)
      }

      const partsMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/parts(\/models|\/scan|\/search(?:\/[^/]+)?)?$/)
      if (partsMatch) {
        const sql = getSql(env)
        const user = await requireAuth(request, sql)
        const job = await requireJobAccess(sql, user, decodeURIComponent(partsMatch[1]))
        const result = await partsRoute(request, partsMatch[2] || '', {
          sql, userId: user.id, jobId: job.id, key: env.OPENAI_API_KEY, service: env.PARTS_SERVICE, publicCatalog: env.PARTS_PUBLIC_CATALOG_ENABLED === 'true', supplierSecrets: env,
          loadImage: async id => {
            requireR2AttachmentsEnabled(env)
            await ensureJobAttachmentsTable(sql)
            const attachment = await requireAttachmentAccess(sql, user, id)
            requireAttachmentBelongsToJob(attachment, job.id)
            if (attachment.upload_status !== 'ready' || attachment.deleted_at) throw new ApiHttpError('Label photo is not ready', 409)
            if (!['image/jpeg', 'image/png', 'image/webp'].includes(attachment.mime_type) || attachment.size_bytes > 10000000) throw new ApiHttpError('Choose a JPG, PNG or WebP label under 10 MB', 400)
            const object = await env.ATTACHMENTS_BUCKET!.get(attachment.object_key)
            if (!object || object.size > 10000000) throw new ApiHttpError('Label photo is unavailable', 400)
            return { bytes: await object.arrayBuffer(), mime: attachment.mime_type }
          },
        })
        return json(result.value, request, env, result.status)
      }

      const receiptsMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/receipts(?:\/([^/]+)\/(confirm|void|discard|restore)|\/(manual))?$/)
      if (receiptsMatch && ['GET', 'POST'].includes(request.method)) {
        const sql = getSql(env)
        const user = await requireAuth(request, sql)
        requireOwner(user)
        const job = await requireJobAccess(sql, user, decodeURIComponent(receiptsMatch[1]))
        await ensureJobAttachmentsTable(sql)
        await ensureReceiptTables(sql)
        const fields = "id, attachment_id, status, data, created_at, confirmed_at, history, inventory_usage_id, (content_hash like 'manual:%') as is_manual"
        if (request.method === 'GET' && !receiptsMatch[2] && !receiptsMatch[4]) {
          const receipts = await sql.query(`select ${fields} from parts_receipts where job_id = $1 and deleted_at is null order by created_at desc`, [job.id])
          return json({ receipts, aiEnabled: Boolean(env.OPENAI_API_KEY) }, request, env)
        }
        if (request.method !== 'POST') throw new ApiHttpError('Not found', 404)
        const raw = await request.text()
        if (raw.length > 80000) throw new ApiHttpError('Receipt data is too large', 413)
        let payload: Record<string, unknown>
        try { payload = JSON.parse(raw) } catch { throw new ApiHttpError('Invalid receipt request', 400) }
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new ApiHttpError('Invalid receipt request', 400)
        if (receiptsMatch[4]) {
          const id = typeof payload.requestId === 'string' ? payload.requestId : ''
          if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)) throw new ApiHttpError('Invalid part request ID', 400)
          let data
          try { data = manualPartExpense(payload) } catch (error) { throw new ApiHttpError((error as Error).message, 400) }
          if (payload.attachmentId !== undefined && (typeof payload.attachmentId !== 'string' || payload.attachmentId.length > 128)) throw new ApiHttpError('Invalid part photo', 400)
          const attachmentId = String(payload.attachmentId || '')
          const values = [id, job.id, attachmentId, JSON.stringify(data), user.id]
          const existing = async () => (await sql.query(`select ${fields} from parts_receipts
            where id=$1 and job_id=$2 and attachment_id=$3 and data=$4::jsonb and created_by=$5
              and content_hash='manual:' || $1 and status='confirmed' and deleted_at is null`, values))[0]
          const previous = await existing()
          if (previous) return json({ receipt: previous }, request, env)
          if (attachmentId) {
            const attachment = await requireAttachmentAccess(sql, user, attachmentId)
            requireAttachmentBelongsToJob(attachment, job.id)
            if (attachment.upload_status !== 'ready' || attachment.deleted_at || attachment.kind !== 'image') throw new ApiHttpError('Part photo is not ready', 409)
          }
          let created
          try { [created] = await sql.query(`select ${fields} from public.crm_add_manual_part_cost($1,$2,$3,$4::jsonb,$5)`, values) }
          catch (error) {
            const issue = error as { code?: string; constraint?: string; message?: string }
            if (issue.code === '23505' && (issue.constraint === 'crm_paid_manual_part_document' || issue.message?.includes('crm_paid_manual_part_document')))
              throw new ApiHttpError('This supplier document already has a paid parts expense. Do not enter it again.', 409)
            throw error
          }
          const receipt = created || await existing()
          if (!receipt) throw new ApiHttpError('This request was already used. Reload costs to check the saved expense.', 409)
          return json({ receipt }, request, env, created ? 201 : 200)
        }
        if (receiptsMatch[2]) {
          const id = decodeURIComponent(receiptsMatch[2])
          const [inventoryReceipt] = await sql.query("select inventory_usage_id, (content_hash like 'manual:%') as is_manual from parts_receipts where id=$1 and job_id=$2",[id,job.id])
          if (inventoryReceipt?.inventory_usage_id) throw new ApiHttpError('Manage this expense through the inventory usage entry.',409)
          if (inventoryReceipt?.is_manual && ['restore', 'confirm', 'discard'].includes(receiptsMatch[3])) throw new ApiHttpError('Manual part expenses can only be voided.', 409)
          if (receiptsMatch[3] === 'restore') {
            const receipt = await restoreReceipt(sql, job.id, id, user.id)
            if (!receipt) throw new ApiHttpError('Only voided receipts can be returned to review', 409)
            return json({ receipt }, request, env)
          }
          if (receiptsMatch[3] === 'discard') {
            const rows = await sql.query(`update parts_receipts set deleted_at=coalesce(deleted_at,now()), deleted_by=$3, updated_at=now()
              where id=$1 and job_id=$2 and status in ('draft','failed','voided') returning id`, [id, job.id, user.id])
            if (!rows.length) throw new ApiHttpError('Void confirmed expenses before deleting. Wait for scans to finish.', 409)
            return json({ ok: true }, request, env)
          }
          if (receiptsMatch[3] === 'void') {
            const rows = await sql.query(`update parts_receipts set status='voided', voided_by=$3, updated_at=now() where id=$1 and job_id=$2 and status='confirmed' returning ${fields}`, [id, job.id, user.id])
            const existing = rows.length ? rows : await sql.query(`select ${fields} from parts_receipts where id=$1 and job_id=$2 and status='voided'`, [id, job.id])
            if (!existing.length) throw new ApiHttpError('Expense cannot be voided', 409)
            return json({ receipt: existing[0] }, request, env)
          }
          let data
          try { data = validateReceipt(payload.data, true) } catch (e) { throw new ApiHttpError((e as Error).message, 400) }
          const rows = await sql.query(`update parts_receipts set status='confirmed', data=$3::jsonb, confirmed_by=$4, confirmed_at=now(), updated_at=now() where id=$1 and job_id=$2 and status='draft' and deleted_at is null returning ${fields}`, [id, job.id, JSON.stringify(data), user.id])
          if (rows.length) return json({ receipt: rows[0] }, request, env)
          const existing = await sql.query(`select ${fields} from parts_receipts where id=$1 and job_id=$2 and status='confirmed'`, [id, job.id])
          if (!existing.length) throw new ApiHttpError('Receipt is not ready for confirmation', 409)
          return json({ receipt: existing[0] }, request, env)
        }
        if (!env.OPENAI_API_KEY) throw new ApiHttpError('Receipt scanning needs an OpenAI API key configured by the administrator.', 503)
        requireR2AttachmentsEnabled(env)
        const attachment = await requireAttachmentAccess(sql, user, String(payload.attachmentId || ''))
        requireAttachmentBelongsToJob(attachment, job.id)
        if (attachment.upload_status !== 'ready' || attachment.deleted_at) throw new ApiHttpError('Receipt photo is not ready', 409)
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(attachment.mime_type) || attachment.size_bytes > 10000000) throw new ApiHttpError('Use a JPG, PNG or WebP receipt photo under 10 MB', 400)
        const object = await env.ATTACHMENTS_BUCKET!.get(attachment.object_key)
        if (!object || object.size > 10000000) throw new ApiHttpError('Receipt photo is unavailable or too large', 400)
        const bytes = await object.arrayBuffer()
        const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('')
        const cached = await sql.query(`select ${fields}, deleted_at from parts_receipts where job_id=$1 and content_hash=$2`, [job.id, hash])
        if (cached[0]?.status === 'voided') {
          const receipt = await restoreReceipt(sql, job.id, String(cached[0].id), user.id, String(attachment.id))
          if (!receipt) throw new ApiHttpError('Receipt changed. Reload receipts and try again.', 409)
          return json({ receipt }, request, env)
        }
        if (cached[0] && !cached[0].deleted_at && ['draft', 'confirmed', 'voided'].includes(cached[0].status)) return json({ receipt: cached[0] }, request, env)
        const claimed = await sql.query(`insert into parts_receipts (id,job_id,attachment_id,content_hash,status,created_by) values ($1,$2,$3,$4,'processing',$5)
          on conflict (job_id,content_hash) do update set status='processing', updated_at=now(), deleted_at=null, deleted_by=null, data=null, attachment_id=excluded.attachment_id
          where (parts_receipts.deleted_at is not null and parts_receipts.confirmed_at is null) or parts_receipts.status='failed' or (parts_receipts.status='processing' and parts_receipts.updated_at < now()-interval '2 minutes') returning id`, [crypto.randomUUID(), job.id, attachment.id, hash, user.id])
        if (!claimed.length) throw new ApiHttpError('This receipt is already being scanned. Please retry shortly.', 409)
        const scanId = claimed[0].id
        try {
          const quota = await sql.query(`insert into receipt_ai_usage(user_id,day,calls) values($1,current_date,1)
            on conflict(user_id,day) do update set calls=receipt_ai_usage.calls+1 where receipt_ai_usage.calls < 20 returning calls`, [user.id])
          if (!quota.length) throw new ApiHttpError('Daily receipt scan limit reached (20). Try again tomorrow.', 429)
          const data = await recognizeReceipt(env.OPENAI_API_KEY, env.OPENAI_RECEIPT_MODEL || 'gpt-4.1-mini', bytes, attachment.mime_type)
          const rows = await sql.query(`update parts_receipts set status='draft', data=$2::jsonb, updated_at=now() where id=$1 returning ${fields}`, [scanId, JSON.stringify(data)])
          return json({ receipt: rows[0] }, request, env)
        } catch (error) {
          await sql.query(`update parts_receipts set status='failed', updated_at=now() where id=$1 and status='processing'`, [scanId])
          if (error instanceof ApiHttpError) throw error
          throw new ApiHttpError(error instanceof Error && error.name !== 'TimeoutError' ? error.message : 'Receipt scan timed out. Please retry.', 502)
        }
      }

      const attachmentsMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/attachments$/)
      if (attachmentsMatch && request.method === 'GET') {
        requireR2AttachmentsEnabled(env)
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        await ensureJobAttachmentsTable(sql)
        const user = await requireAuth(request, sql)
        const job = await requireJobAccess(sql, user, decodeURIComponent(attachmentsMatch[1]))
        const rows = (await sql.query(
          `select id, job_id, object_key, thumbnail_key, original_filename, display_name, mime_type, kind,
                  size_bytes, width, height, duration_ms, uploaded_by, upload_status, checksum,
                  idempotency_key, created_at, updated_at, deleted_at, hidden_at
           from job_attachments
           where job_id = $1 and deleted_at is null
           order by created_at desc, id desc`,
          [job.id],
        )) as JobAttachmentPayload[]
        const legacy = legacyAttachmentRecords(job.model_photo_attachments)
          .map((attachment, index) => legacyAttachmentMetadata(job.id, attachment as Record<string, unknown>, index))
        return json({
          attachments: [...rows.filter(row => !row.hidden_at).map(publicAttachmentMetadata), ...legacy],
          archivedAttachments: rows.filter(row => row.hidden_at).map(publicAttachmentMetadata),
        }, request, env)
      }

      const attachmentUploadsMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/attachments\/uploads$/)
      if (attachmentUploadsMatch && request.method === 'POST') {
        requireR2AttachmentsEnabled(env)
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        await ensureJobAttachmentsTable(sql)
        const user = await requireAuth(request, sql)
        const job = await requireJobAccess(sql, user, decodeURIComponent(attachmentUploadsMatch[1]))
        const upload = normalizeAttachmentUploadRequest((await request.json()) as Record<string, unknown>)
        const activeCount = await countRows(
          sql,
          `select count(*)::int as count
           from job_attachments
           where job_id = $1 and deleted_at is null and upload_status in ('pending', 'ready')`,
          [job.id],
        )
        const legacyCount = legacyAttachmentRecords(job.model_photo_attachments).length
        if (activeCount + legacyCount >= maxAttachmentFilesPerJob) {
          return json({ error: 'Attachment limit reached for this job' }, request, env, 409)
        }

        const existing = upload.idempotencyKey
          ? ((await sql.query(
              `select id, job_id, object_key, thumbnail_key, original_filename, display_name, mime_type, kind,
                      size_bytes, width, height, duration_ms, uploaded_by, upload_status, checksum,
                      idempotency_key, created_at, updated_at, deleted_at
               from job_attachments
               where job_id = $1 and uploaded_by = $2 and idempotency_key = $3 and deleted_at is null
               limit 1`,
              [job.id, user.id, upload.idempotencyKey],
            )) as JobAttachmentPayload[])
          : []
        const attachmentId = existing[0]?.id || crypto.randomUUID()
        const objectKey = existing[0]?.object_key || createPendingAttachmentObjectKey(job.id, attachmentId, upload.extension)

        if (!existing.length) {
          await sql.query(
            `insert into job_attachments (
               id, job_id, object_key, original_filename, display_name, mime_type, kind, size_bytes,
               uploaded_by, upload_status, checksum, idempotency_key
             ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending', $10, $11)`,
            [
              attachmentId,
              job.id,
              objectKey,
              upload.originalFilename,
              upload.displayName,
              upload.mimeType,
              upload.kind,
              upload.sizeBytes,
              user.id,
              upload.checksum,
              upload.idempotencyKey,
            ],
          )
        }
        const uploadUrl = await createAttachmentUploadUrl(env, objectKey, upload.mimeType)

        return json({
          attachment: publicAttachmentMetadata({
            ...(existing[0] || {}),
            id: attachmentId,
            job_id: job.id,
            object_key: objectKey,
            original_filename: upload.originalFilename,
            display_name: upload.displayName,
            mime_type: upload.mimeType,
            kind: upload.kind,
            size_bytes: upload.sizeBytes,
            upload_status: existing[0]?.upload_status || 'pending',
            created_at: existing[0]?.created_at || new Date().toISOString(),
          }),
          upload: {
            method: 'PUT',
            url: uploadUrl,
            expires_in_seconds: attachmentUploadUrlTtlSeconds,
            headers: {
              'Content-Type': upload.mimeType,
            },
          },
        }, request, env, existing.length ? 200 : 201)
      }

      const attachmentCompleteMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/attachments\/([^/]+)\/complete$/)
      if (attachmentCompleteMatch && request.method === 'POST') {
        requireR2AttachmentsEnabled(env)
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        await ensureJobAttachmentsTable(sql)
        const user = await requireAuth(request, sql)
        const job = await requireJobAccess(sql, user, decodeURIComponent(attachmentCompleteMatch[1]))
        const attachment = await requireAttachmentAccess(sql, user, decodeURIComponent(attachmentCompleteMatch[2]))
        requireAttachmentBelongsToJob(attachment, job.id)
        if (attachment.upload_status === 'deleted' || attachment.deleted_at) {
          return json({ error: 'Attachment not found' }, request, env, 404)
        }
        if (attachment.upload_status === 'failed') return json({ error: 'Attachment upload failed' }, request, env, 409)
        if (attachment.upload_status === 'ready') return json({ attachment: publicAttachmentMetadata(attachment) }, request, env)
        if (new Date(attachment.created_at).getTime() < Date.now() - attachmentUploadUrlTtlSeconds * 1000) {
          await failPendingAttachment(sql, env, attachment)
          return json({ error: 'Attachment upload session expired' }, request, env, 409)
        }
        if (!attachment.object_key.startsWith('pending/')) {
          await failPendingAttachment(sql, env, attachment)
          return json({ error: 'Attachment upload key is invalid' }, request, env, 409)
        }

        const objectSize = await headAttachmentObject(env, attachment.object_key)
        if (objectSize === null || objectSize !== Number(attachment.size_bytes)) {
          await failPendingAttachment(sql, env, attachment)
          return json({ error: 'Uploaded attachment size does not match' }, request, env, 409)
        }
        try {
          const signatureBytes = await readAttachmentSignatureBytes(env, attachment.object_key)
          validateAttachmentSignature(attachment.mime_type, extensionFromObjectKey(attachment.object_key), signatureBytes)
        } catch (error) {
          await failPendingAttachment(sql, env, attachment)
          return json({ error: error instanceof Error ? error.message : 'Attachment validation failed' }, request, env, 400)
        }

        const permanentKey = createPermanentAttachmentObjectKey(job.id, attachment.id, extensionFromObjectKey(attachment.object_key))
        await copyAttachmentObject(env, attachment.object_key, permanentKey, attachment.mime_type)
        const permanentSize = await headAttachmentObject(env, permanentKey)
        if (permanentSize !== objectSize) {
          return json({ error: 'Unable to verify stored attachment' }, request, env, 502)
        }
        await deleteAttachmentObject(env, attachment.object_key)

        const rows = (await sql.query(
          `update job_attachments
           set object_key = $2, upload_status = 'ready', updated_at = now()
           where id = $1
           returning id, job_id, object_key, thumbnail_key, original_filename, display_name, mime_type, kind,
                     size_bytes, width, height, duration_ms, uploaded_by, upload_status, checksum,
                     idempotency_key, created_at, updated_at, deleted_at`,
          [attachment.id, permanentKey],
        )) as JobAttachmentPayload[]
        return json({ attachment: publicAttachmentMetadata(rows[0]) }, request, env)
      }

      const downloadLinkMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/attachments\/([^/]+)\/download-url$/)
      if (request.method === 'GET' && (downloadLinkMatch || url.pathname === '/api/attachment-download')) {
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const secret = String(env.R2_SECRET_ACCESS_KEY || '')
        const ticket = downloadLinkMatch ? null : await verifyDownload(url.searchParams.get('ticket') || '', secret)
        if (!downloadLinkMatch && !ticket) return new Response('Download link expired. Please tap Download in the app again.', { status: 403, headers: { 'Cache-Control': 'no-store' } })
        const sessionHash = ticket?.sessionHash || await authTokenHashFromRequest(request)
        const users = await sql.query(`select users.id, users.email, users.name, users.provider, users.role, users.phone
          from auth_sessions join users on users.id = auth_sessions.user_id
          where auth_sessions.token_hash = $1 and auth_sessions.expires_at > now() limit 1`, [sessionHash])
        if (!users[0]) throw new ApiHttpError('Session expired. Please sign in again.', 401)
        const user = users[0] as AuthUser
        const jobId = ticket?.jobId || decodeURIComponent(downloadLinkMatch![1])
        const attachmentId = ticket?.attachmentId || decodeURIComponent(downloadLinkMatch![2])
        const job = await requireJobAccess(sql, user, jobId)
        let filename: string
        let fingerprint: string
        let content = ''
        let objectKey = ''
        if (attachmentId.startsWith('legacy:')) {
          const index = /^legacy:(\d+)$/.exec(attachmentId)
          const photos = legacyAttachmentRecords(job.model_photo_attachments).filter(a => String(a.content || a.data || a.base64 || '').trim())
          const photo = index ? photos[Number(index[1])] : undefined
          if (!photo) throw new ApiHttpError('Attachment not found', 404)
          content = String(photo.content || photo.data || photo.base64 || '').replace(/^data:[^,]*,/, '')
          filename = String(photo.filename || 'attachment')
          fingerprint = await sha256Hex(content)
        } else {
          requireR2AttachmentsEnabled(env)
          await ensureJobAttachmentsTable(sql)
          const attachment = await requireAttachmentAccess(sql, user, attachmentId)
          requireAttachmentBelongsToJob(attachment, job.id)
          if (attachment.upload_status !== 'ready' || attachment.deleted_at) throw new ApiHttpError('Attachment is not ready', 409)
          objectKey = attachment.object_key
          filename = attachment.original_filename || attachment.display_name || 'attachment'
          fingerprint = await sha256Hex(objectKey)
        }
        if (downloadLinkMatch) {
          const grant = await signDownload({ jobId, attachmentId, sessionHash, fingerprint }, secret)
          const link = new URL('/api/attachment-download', request.url)
          link.searchParams.set('ticket', grant)
          return json({ url: link.href, expires_in_seconds: 300 }, request, env)
        }
        if (ticket!.fingerprint !== fingerprint) throw new ApiHttpError('Attachment changed. Please request a new download.', 409)
        const headers = downloadHeaders(filename)
        if (!objectKey) return new Response(Uint8Array.from(atob(content), c => c.charCodeAt(0)), { headers })
        if (env.ATTACHMENTS_BUCKET) {
          const object = await env.ATTACHMENTS_BUCKET.get(objectKey)
          if (!object) throw new ApiHttpError('Attachment not found', 404)
          return new Response(object.body, { headers })
        }
        const original = await fetch(await createAttachmentViewUrl(env, objectKey))
        if (!original.ok) throw new ApiHttpError('Unable to download attachment', 502)
        return new Response(original.body, { headers })
      }

      const attachmentUrlMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/attachments\/([^/]+)\/url$/)
      if (attachmentUrlMatch && request.method === 'GET') {
        requireR2AttachmentsEnabled(env)
        if (decodeURIComponent(attachmentUrlMatch[2]).startsWith('legacy:')) {
          return json({ error: 'Legacy attachments are available from full job details until migration to R2 is complete' }, request, env, 409)
        }
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        await ensureJobAttachmentsTable(sql)
        const user = await requireAuth(request, sql)
        const job = await requireJobAccess(sql, user, decodeURIComponent(attachmentUrlMatch[1]))
        const attachment = await requireAttachmentAccess(sql, user, decodeURIComponent(attachmentUrlMatch[2]))
        requireAttachmentBelongsToJob(attachment, job.id)
        if (attachment.upload_status !== 'ready' || attachment.deleted_at) {
          return json({ error: 'Attachment is not ready' }, request, env, 409)
        }
        const url = await createAttachmentViewUrl(env, attachment.object_key)
        return json({ url, expires_in_seconds: attachmentViewUrlTtlSeconds }, request, env)
      }

      const attachmentMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/attachments\/([^/]+)$/)
      if (attachmentMatch && (request.method === 'PATCH' || request.method === 'DELETE')) {
        requireR2AttachmentsEnabled(env)
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        await ensureJobAttachmentsTable(sql)
        const user = await requireAuth(request, sql)
        const job = await requireJobAccess(sql, user, decodeURIComponent(attachmentMatch[1]))
        const attachmentId = decodeURIComponent(attachmentMatch[2])
        if (attachmentId.startsWith('legacy:')) {
          return json({ error: 'Legacy attachments cannot be modified from the R2 attachment API' }, request, env, 409)
        }
        const attachment = await requireAttachmentAccess(sql, user, attachmentId)
        requireAttachmentBelongsToJob(attachment, job.id)

        if (request.method === 'DELETE') {
          if (attachment.upload_status === 'ready' && !attachment.deleted_at) {
            const rows = await sql.query(`update job_attachments
              set hidden_at=coalesce(hidden_at,now()), updated_at=now()
              where id=$1 and upload_status='ready' and deleted_at is null returning *`, [attachmentId])
            return json({ attachment: publicAttachmentMetadata(rows[0]) }, request, env)
          }
          const rows = (await sql.query(
            `update job_attachments
             set upload_status = 'deleted', deleted_at = coalesce(deleted_at, now()), updated_at = now()
             where id = $1
             returning id, job_id, object_key, thumbnail_key, original_filename, display_name, mime_type, kind,
                       size_bytes, width, height, duration_ms, uploaded_by, upload_status, checksum,
                       idempotency_key, created_at, updated_at, deleted_at`,
            [attachmentId],
          )) as JobAttachmentPayload[]
          return json({ attachment: publicAttachmentMetadata(rows[0]) }, request, env)
        }

        const payload = (await request.json()) as { display_name?: string }
        const displayName = sanitizeAttachmentDisplayName(payload.display_name)
        const rows = (await sql.query(
          `update job_attachments
           set display_name = $1, updated_at = now()
           where id = $2 and deleted_at is null
           returning id, job_id, object_key, thumbnail_key, original_filename, display_name, mime_type, kind,
                     size_bytes, width, height, duration_ms, uploaded_by, upload_status, checksum,
                     idempotency_key, created_at, updated_at, deleted_at`,
          [displayName, attachmentId],
        )) as JobAttachmentPayload[]
        return json({ attachment: publicAttachmentMetadata(rows[0]) }, request, env)
      }

      const offlinePaymentMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/payments\/offline$/)
      if (offlinePaymentMatch && request.method === 'POST') {
        const payload = (await request.json()) as Record<string, unknown>
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const user = await requireAuth(request, sql)
        const jobId = decodeURIComponent(offlinePaymentMatch[1])
        const existingJob = await requireJobAccess(sql, user, jobId)
        await releaseOnlineAttempts(onlineInvoiceDeps(env), existingJob.id)
        await ensureNoActiveStripePaymentAttempt(sql, existingJob.id)
        const paymentInput = normalizeOfflinePaymentInput(payload)
        const updatedJob = await createOfflinePaymentForJob(sql, existingJob, user, paymentInput)
        if (dispatchAllowed(env)) ctx.waitUntil(safelyDispatchNestwise(sql, env))
        return json(normalizeJobForResponse(updatedJob, user.role === 'owner'), request, env, 201)
      }

      const voidOfflinePaymentMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/payments\/([^/]+)\/void$/)
      if (voidOfflinePaymentMatch && request.method === 'POST') {
        const payload = (await request.json()) as { reason?: string; disposition?: unknown }
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const user = await requireAuth(request, sql)
        requireOwner(user)
        const jobId = decodeURIComponent(voidOfflinePaymentMatch[1])
        const paymentId = decodeURIComponent(voidOfflinePaymentMatch[2])
        const existingJob = await requireJobAccess(sql, user, jobId)
        const updatedJob = await voidOfflinePaymentForJob(sql, existingJob, user, paymentId, payload.reason, payload.disposition)
        if (dispatchAllowed(env)) ctx.waitUntil(safelyDispatchNestwise(sql, env))
        return json(normalizeJobForResponse(updatedJob, user.role === 'owner'), request, env)
      }

      const jobMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)$/)
      if (jobMatch && request.method === 'GET') {
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const user = await requireAuth(request, sql)
        const job = await requireJobAccess(sql, user, decodeURIComponent(jobMatch[1]))
        await restoreOfflinePaymentTimes(sql, job)
        return json(normalizeJobForResponse(job, user.role === 'owner'), request, env)
      }

      if (jobMatch && request.method === 'PATCH') {
        const patch = (await request.json()) as Partial<Pick<JobPayload, 'customer' | 'phone' | 'email' | 'address' | 'appliance' | 'issue' | 'details' | 'job_text' | 'paid' | 'status' | 'invoice' | 'finance_items' | 'payments' | 'model_photo_attachments' | 'service_date' | 'service_window' | 'created_by_user_id'>>
        const updates: string[] = []
        const values: unknown[] = []
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        const user = await requireAuth(request, sql)
        const existingJob = await requireJobAccess(sql, user, decodeURIComponent(jobMatch[1]))

        if (patch.finance_items !== undefined) {
          const previousItems = Array.isArray(existingJob.finance_items) ? existingJob.finance_items : []
          try {
            patch.finance_items = normalizeFinanceItems((Array.isArray(patch.finance_items) ? patch.finance_items : []).map((item) =>
              prepareItemPricing(item, previousItems.find((previous) => previous.id === item.id)),
            ))
          } catch {
            return json({ error: 'Valid base unit price in integer cents is required' }, request, env, 400)
          }
          patch.invoice = centsToMoney(patch.finance_items.reduce((sum, item) => sum + (item.lineTotalCents || 0), 0))
        }

        if (patch.service_date !== undefined || patch.service_window !== undefined || patch.status !== undefined) {
          await ensureAvailabilityBlocksTable(sql)
          const nextDate = patch.service_date !== undefined
            ? String(patch.service_date || '').trim()
            : normalizeServiceDateValue(existingJob.service_date)
          const nextWindow = patch.service_window !== undefined
            ? normalizeServiceWindowValue(patch.service_window)
            : normalizeServiceWindowValue(existingJob.service_window)
          const nextStatus = patch.status !== undefined ? patch.status : existingJob.status

          if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) return json({ error: 'Valid appointment date is required' }, request, env, 400)
          if (!parseServiceWindows(nextWindow).length) return json({ error: 'Valid appointment time is required' }, request, env, 400)
          if (isActiveBookingStatus(nextStatus)) {
            await requireAvailableBookingWindow(sql, nextDate, nextWindow, existingJob.id)
          }
        }

        if (patch.created_by_user_id !== undefined) {
          requireOwner(user)
          const technicianId = String(patch.created_by_user_id || '').trim()

          if (technicianId) {
            const technicianRows = await sql.query(
              `select users.id
               from users
               join approved_users on approved_users.email = users.email
               where users.id = $1 and approved_users.role in ('technician','owner') and users.role in ('technician','owner')
               limit 1`,
              [technicianId],
            )

            if (!technicianRows.length) {
              return json({ error: 'Approved technician not found' }, request, env, 400)
            }
          }

          values.push(technicianId || null)
          updates.push(`created_by_user_id = $${values.length}`)
        }

        const fields = ['customer', 'phone', 'email', 'address', 'appliance', 'issue', 'details', 'job_text', 'service_date', 'service_window', 'status', 'paid', 'invoice', 'finance_items', 'payments', 'model_photo_attachments'] as const

        for (const field of fields) {
          if (patch[field] === undefined) continue

          if (field === 'invoice') {
            values.push(normalizeInvoiceValue(patch[field]))
          } else if (field === 'finance_items') {
            values.push(JSON.stringify(normalizeFinanceItems(patch[field])))
            updates.push(`${field} = $${values.length}::jsonb`)
            continue
          } else if (field === 'payments') {
            values.push(JSON.stringify(normalizePayments(patch[field])))
            updates.push(`${field} = $${values.length}::jsonb`)
            continue
          } else if (field === 'model_photo_attachments') {
            values.push(JSON.stringify(normalizeStoredModelPhotoAttachments(patch[field])))
            updates.push(`${field} = $${values.length}::jsonb`)
            continue
          } else if (field === 'service_date') {
            const date = String(patch[field] || '').trim()
            if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ error: 'Valid appointment date is required' }, request, env, 400)
            values.push(date)
          } else if (field === 'service_window') {
            const window = normalizeServiceWindowValue(patch[field])
            if (!parseServiceWindows(window).length) return json({ error: 'Valid appointment time is required' }, request, env, 400)
            values.push(window)
          } else if (field === 'details' || field === 'job_text') {
            values.push(normalizeNullableJobText(patch[field]))
          } else {
            values.push(patch[field])
          }
          updates.push(`${field} = $${values.length}`)
        }

        if (!updates.length) {
          return json({ error: 'No valid fields to update' }, request, env, 400)
        }

        values.push(decodeURIComponent(jobMatch[1]))
        const jobIdIndex = values.length
        let query = `update jobs set ${updates.join(', ')} where id = $${jobIdIndex} returning *`

        if (user.role !== 'owner') {
          values.push(user.id)
          query = `update jobs set ${updates.join(', ')} where id = $${jobIdIndex} and created_by_user_id = $${values.length} returning *`
        }

        const rows = await sql.query(
          query,
          values,
        )

        if (!rows.length) {
          return json({ error: 'Job not found' }, request, env, 404)
        }

        const updatedRows = await sql.query(
          `select jobs.*, users.name as technician_name, users.email as technician_email
           from jobs
           left join users on users.id = jobs.created_by_user_id
           where jobs.id = $1
           limit 1`,
          [(rows[0] as JobPayload).id],
        )
        const updatedJob = (updatedRows[0] || rows[0]) as JobPayload
        if (dispatchAllowed(env) && ['finance_items', 'payments', 'paid', 'status'].some(field => field in patch))
          ctx.waitUntil(safelyDispatchNestwise(sql, env))
        if (patch.created_by_user_id !== undefined &&
            updatedJob.created_by_user_id &&
            updatedJob.created_by_user_id !== existingJob.created_by_user_id) {
          ctx.waitUntil(
            sendJobPush(env, {
              job: updatedJob,
              title: 'New job assigned to you',
              body: `${updatedJob.customer} - ${updatedJob.appliance}`,
              event: 'assigned',
            }).catch((error) => console.error('Push notification failed', error)),
          )
        }

        return json(normalizeJobForResponse(updatedJob, user.role === 'owner'), request, env)
      }

      if (jobMatch && request.method === 'DELETE') {
        const sql = getSql(env)
        await ensureAuthTables(sql, env)
        await ensureJobAttachmentsTable(sql)
        const user = await requireAuth(request, sql)
        const jobId = decodeURIComponent(jobMatch[1])
        const existingJob = await requireJobAccess(sql, user, jobId)
        if (await jobHasOfflinePaymentAuditRows(sql, existingJob.id)) {
          return json({ error: 'Orders with offline payment audit records cannot be deleted' }, request, env, 409)
        }

        let rows: unknown[]
        try {
          rows =
            user.role === 'owner'
              ? await sql.query('delete from jobs where id = $1 returning *', [jobId])
              : await sql.query('delete from jobs where id = $1 and created_by_user_id = $2 returning *', [
                  jobId,
                  user.id,
                ])
        } catch (error) {
          if (isPostgresErrorCode(error, '23503')) {
            return json({ error: 'Order cannot be deleted because related financial audit records exist' }, request, env, 409)
          }
          throw error
        }
        if (!rows.length) {
          return json({ error: 'Job not found' }, request, env, 404)
        }
        await retireJobAttachmentsForDeletedJob(sql, env, existingJob.id)

        return json({ ok: true }, request, env)
      }

      return json({ error: 'Not found' }, request, env, 404)
    } catch (error) {
      console.error(error)
      if (error instanceof ApiHttpError || error instanceof OnlineInvoiceError) {
        return json({ error: error.message }, request, env, error.status)
      }
      if (isNeonTransferQuotaError(error)) {
        return json({ error: 'Database transfer quota exceeded. Upgrade or wait for Neon quota reset.' }, request, env, 503)
      }
      return json({ error: 'Server error' }, request, env, 500)
    }
  },
}

function isNeonTransferQuotaError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error || '')
  return message.includes('exceeded the data transfer quota') || message.includes('HTTP status 402')
}

function postgresErrorCode(error: unknown) {
  const direct = error as { code?: unknown; cause?: { code?: unknown } }
  const code = direct?.code || direct?.cause?.code
  return typeof code === 'string' ? code : ''
}

function isPostgresErrorCode(error: unknown, code: string) {
  return postgresErrorCode(error) === code
}

function isRetryableTransactionError(error: unknown) {
  const code = postgresErrorCode(error)
  return code === '40001' || code === '40P01'
}

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

async function runSerializablePaymentTransaction<T>(action: () => Promise<T>) {
  let lastError: unknown
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await action()
    } catch (error) {
      lastError = error
      if (!isRetryableTransactionError(error) || attempt === 3) break
      await sleep(25 * attempt)
    }
  }

  if (isRetryableTransactionError(lastError)) {
    throw new ApiHttpError('Payment could not be saved safely. Please retry.', 409)
  }
  throw lastError
}

class ApiHttpError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function readPublicBookingRequest(request: Request) {
  const contentType = request.headers.get('content-type') || ''

  if (!contentType.toLowerCase().includes('multipart/form-data')) {
    const payload = (await request.json()) as PublicBookingPayload
    const photos = normalizePublicBookingPhotos(payload.model_photo_attachments || [])
    const modelPhotoNames = photos.length ? photos.map((photo) => photo.filename) : normalizePhotoNames(payload.model_photo_names)
    return { payload: { ...payload, model_photo_names: modelPhotoNames }, photos }
  }

  const formData = await request.formData()
  const rawBooking = formData.get('booking')
  if (typeof rawBooking !== 'string') throw new ApiHttpError('Booking information is missing', 400)

  let payload: PublicBookingPayload
  try {
    payload = JSON.parse(rawBooking) as PublicBookingPayload
  } catch {
    throw new ApiHttpError('Booking information is invalid', 400)
  }

  const files = formData.getAll('model_photos').filter((value): value is File => typeof value !== 'string')
  const fallbackNames = normalizePhotoNames(payload.model_photo_names)
  if (!files.length && !fallbackNames.length) throw new ApiHttpError('Model number sticker photo is required', 400)
  if (files.length > 5) throw new ApiHttpError('Upload no more than 5 model sticker photos', 400)

  const photos: PublicBookingPhoto[] = []
  let totalSize = 0
  for (const file of files) {
    totalSize += file.size
    if (!file.type.startsWith('image/')) throw new ApiHttpError('Model sticker upload must be an image file', 400)
    if (file.size > 8 * 1024 * 1024) throw new ApiHttpError('Each model sticker photo must be under 8 MB', 400)
    if (totalSize > 16 * 1024 * 1024) throw new ApiHttpError('Model sticker photos must be under 16 MB total', 400)

    photos.push({
      filename: sanitizeFileName(file.name || 'model-sticker.jpg'),
      contentType: file.type || 'application/octet-stream',
      content: arrayBufferToBase64(await file.arrayBuffer()),
      size: file.size,
    })
  }

  return {
    payload: {
      ...payload,
      model_photo_names: photos.length ? photos.map((photo) => photo.filename) : fallbackNames,
    },
    photos,
  }
}

function normalizePublicBookingPhotos(photos: PublicBookingPhoto[]) {
  if (!Array.isArray(photos)) return []
  if (photos.length > 5) throw new ApiHttpError('Upload no more than 5 model sticker photos', 400)

  let totalSize = 0
  return photos.map((photo) => {
    const filename = sanitizeFileName(photo.filename || 'model-sticker.jpg')
    const contentType = String(photo.contentType || 'application/octet-stream')
    const content = String(photo.content || '').trim()
    const size = Number(photo.size || Math.ceil((content.length * 3) / 4))
    totalSize += size
    if (!contentType.startsWith('image/')) throw new ApiHttpError('Model sticker upload must be an image file', 400)
    if (!/^[A-Za-z0-9+/=]+$/.test(content)) throw new ApiHttpError('Model sticker photo is invalid', 400)
    if (size > 8 * 1024 * 1024) throw new ApiHttpError('Each model sticker photo must be under 8 MB', 400)
    if (totalSize > 16 * 1024 * 1024) throw new ApiHttpError('Model sticker photos must be under 16 MB total', 400)
    return { filename, contentType, content, size }
  })
}

function normalizeStoredModelPhotoAttachments(photos?: PublicBookingPhoto[]) {
  if (!Array.isArray(photos)) return []
  return normalizePublicBookingPhotos(photos)
}

function normalizeNullableJobText(value: unknown) {
  if (value === undefined || value === null) return null
  return String(value).trim()
}

function normalizePhotoNames(names?: string[]) {
  return Array.isArray(names) ? names.map((name) => sanitizeFileName(name)).filter(Boolean).slice(0, 8) : []
}

async function ensureAuthTables(sql: ReturnType<typeof neon>, env?: Env) {
  if (authTablesReady) return

  await sql.query(`
    create table if not exists users (
      id text primary key,
      email text not null unique,
      name text not null,
      provider text not null default 'password',
      role text not null default 'technician',
      phone text,
      password_hash text,
      password_salt text,
      google_sub text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )
  `)

  await sql.query(`alter table users add column if not exists role text not null default 'technician'`)
  await sql.query(`alter table users add column if not exists phone text`)

  await sql.query(`
    create table if not exists auth_sessions (
      id text primary key,
      user_id text not null references users(id) on delete cascade,
      token_hash text not null unique,
      created_at timestamptz not null default now(),
      expires_at timestamptz not null,
      last_seen_at timestamptz not null default now(),
      online_until timestamptz
    )
  `)

  await sql.query(`alter table auth_sessions add column if not exists online_until timestamptz`)

  await sql.query(`
    create table if not exists approved_users (
      email text primary key,
      role text not null default 'technician',
      phone text,
      invited_by_user_id text references users(id) on delete set null,
      created_at timestamptz not null default now()
    )
  `)

  await sql.query(`alter table approved_users add column if not exists phone text`)

  await sql.query(`
    create table if not exists auth_sms_challenges (
      id text primary key,
      user_id text not null references users(id) on delete cascade,
      code_hash text not null,
      phone text not null,
      created_at timestamptz not null default now(),
      expires_at timestamptz not null,
      used_at timestamptz
    )
  `)

  await sql.query(`
    create table if not exists auth_trusted_devices (
      id text primary key,
      user_id text not null references users(id) on delete cascade,
      device_hash text not null,
      created_at timestamptz not null default now(),
      last_verified_at timestamptz not null default now(),
      expires_at timestamptz not null,
      unique (user_id, device_hash)
    )
  `)

  const jobTable = (await sql.query(`select to_regclass('public.jobs') as table_name`)) as Array<{ table_name: string | null }>
  if (jobTable[0]?.table_name) {
    await sql.query(`alter table jobs add column if not exists created_by_user_id text references users(id) on delete set null`)
    await sql.query(`alter table jobs add column if not exists finance_items jsonb not null default '[]'::jsonb`)
    await sql.query(`alter table jobs add column if not exists payments jsonb not null default '[]'::jsonb`)
    await sql.query(`alter table jobs add column if not exists model_photo_attachments jsonb not null default '[]'::jsonb`)
    await sql.query(`alter table jobs add column if not exists email text`)
    await ensureJobsStatusConstraint(sql)
    await migrateJobDetails(sql)
  }

  if (env) await seedApprovedOwners(sql, env)
  authTablesReady = true
}

async function ensureJobsStatusConstraint(sql: ReturnType<typeof neon>) {
  await sql.query(`
    do $$
    declare
      constraint_name text;
      constraint_definition text;
    begin
      select c.conname, pg_get_constraintdef(c.oid)
      into constraint_name, constraint_definition
      from pg_constraint c
      join pg_class t on t.oid = c.conrelid
      join pg_namespace n on n.oid = t.relnamespace
      where n.nspname = 'public'
        and t.relname = 'jobs'
        and c.contype = 'c'
        and pg_get_constraintdef(c.oid) ilike '%status%'
      limit 1;

      if constraint_name is null then
        alter table public.jobs add constraint jobs_status_check
          check (status in ('new', 'scheduled', 'in_progress', 'complete', 'canceled'));
      elsif constraint_definition not ilike '%canceled%' then
        execute format('alter table public.jobs drop constraint %I', constraint_name);
        alter table public.jobs add constraint jobs_status_check
          check (status in ('new', 'scheduled', 'in_progress', 'complete', 'canceled'));
      end if;
    exception
      when duplicate_object then null;
    end $$;
  `)
}

async function ensureBookingTables(sql: ReturnType<typeof neon>) {
  if (bookingTablesReady) return

  await sql.query(`
    create table if not exists booking_sessions (
      id text primary key,
      device_hash text not null,
      ip_hash text not null,
      user_agent text,
      country text,
      asn text,
      ray_id text,
      referrer text,
      source text,
      started_at timestamptz,
      turnstile_success boolean not null default false,
      turnstile_error text,
      phone text,
      phone_verified_at timestamptz,
      risk_score integer not null default 0,
      risk_decision text not null default 'ACCEPT',
      risk_reasons jsonb not null default '[]'::jsonb,
      job_id text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )
  `)

  await sql.query(`alter table booking_sessions add column if not exists job_id text`)

  await sql.query(`
    create table if not exists booking_sms_challenges (
      id text primary key,
      session_id text not null references booking_sessions(id) on delete cascade,
      code_hash text not null,
      phone text not null,
      attempts integer not null default 0,
      created_at timestamptz not null default now(),
      expires_at timestamptz not null,
      used_at timestamptz
    )
  `)

  await sql.query(`
    create table if not exists booking_watchlist (
      id text primary key,
      kind text not null,
      value_hash text not null,
      action text not null default 'review',
      reason text,
      created_at timestamptz not null default now(),
      unique (kind, value_hash)
    )
  `)

  await sql.query(`
    create table if not exists booking_risk_events (
      id text primary key,
      session_id text references booking_sessions(id) on delete set null,
      job_id text,
      event text not null,
      risk_score integer not null,
      decision text not null,
      reasons jsonb not null default '[]'::jsonb,
      created_at timestamptz not null default now()
    )
  `)
  bookingTablesReady = true
}

async function ensureAvailabilityBlocksTable(sql: ReturnType<typeof neon>) {
  await sql.query(`
    create table if not exists availability_blocks (
      id text primary key,
      blocked_date date not null,
      service_window text,
      all_day boolean not null default false,
      reason text,
      created_by_user_id text references users(id) on delete set null,
      created_at timestamptz not null default now(),
      unique (blocked_date, service_window, all_day)
    )
  `)
}

async function registerPasswordUser(sql: ReturnType<typeof neon>, env: Env, payload: AuthPayload) {
  const email = normalizeEmail(payload.email)
  const password = payload.password || ''
  const name = (payload.name || '').trim()

  if (!email || !name || password.length < 8) {
    throw new ApiHttpError('Name, valid email, and password with 8+ characters are required', 400)
  }

  const existing = await sql.query('select id from users where email = $1', [email])
  if (existing.length) {
    throw new ApiHttpError('Account already exists', 409)
  }

  const approved = await findApprovedEmail(sql, env, email)
  const passwordSalt = randomToken()
  const passwordHash = await hashPassword(password, passwordSalt)
  const phone = normalizeSmsPhone(approved?.phone) || normalizeSmsPhone(payload.phone)
  const role: UserRole = approved?.role || 'technician'
  const user = {
    id: crypto.randomUUID(),
    email,
    name,
    provider: 'password',
    role,
    phone,
  }

  if (user.role === 'technician' && !user.phone) {
    throw new ApiHttpError('Technician phone is required for SMS verification', 400)
  }

  await sql.query(
    `insert into users (id, email, name, provider, role, phone, password_hash, password_salt)
     values ($1, $2, $3, 'password', $4, $5, $6, $7)`,
    [user.id, user.email, user.name, user.role, user.phone, passwordHash, passwordSalt],
  )

  if (!approved && user.role === 'technician') {
    return {
      pendingApproval: true,
      email: user.email,
      message: 'Account created. The owner must approve this technician before app access is enabled.',
    }
  }

  if (shouldRequireSmsForLogin(user, payload) && user.phone && isSmsConfigured(env)) {
    return createSmsChallenge(sql, env, user, user.phone)
  }

  return createSession(sql, user)
}

async function loginPasswordUser(sql: ReturnType<typeof neon>, env: Env, payload: AuthPayload) {
  const email = normalizeEmail(payload.email)
  const password = payload.password || ''

  if (!email || !password) {
    throw new ApiHttpError('Email and password are required', 400)
  }

  const approved = await requireApprovedEmail(sql, env, email)

  const rows = (await sql.query(
    'select id, email, name, provider, role, phone, password_hash, password_salt from users where email = $1',
    [email],
  )) as Array<AuthUser & { password_hash: string | null; password_salt: string | null }>

  const row = rows[0]
  if (!row?.password_hash || !row.password_salt) {
    throw new ApiHttpError('Invalid email or password', 401)
  }

  const passwordHash = await hashPassword(password, row.password_salt)
  if (passwordHash !== row.password_hash) {
    throw new ApiHttpError('Invalid email or password', 401)
  }

  if (row.role !== approved.role) {
    await sql.query('update users set role = $1, updated_at = now() where id = $2', [approved.role, row.id])
  }

  const user = {
    id: row.id,
    email: row.email,
    name: row.name,
    provider: row.provider,
    role: approved.role,
    phone: row.phone || approved.phone || null,
  }

  if (user.phone && user.phone !== row.phone) {
    await sql.query('update users set phone = $1, updated_at = now() where id = $2', [user.phone, row.id])
  }

  if (await isTrustedDevice(sql, user.id, payload.trustedDeviceId)) {
    return createSession(sql, user)
  }

  if (shouldRequireSmsForLogin(user, payload)) {
    if (!user.phone) {
      throw new ApiHttpError('Technician phone is required for SMS verification', 400)
    }

    if (isSmsConfigured(env)) {
      return createSmsChallenge(sql, env, user, user.phone)
    }
  }

  return createSession(sql, user)
}

async function requestSmsLogin(sql: ReturnType<typeof neon>, env: Env, payload: AuthPayload) {
  const email = normalizeEmail(payload.email)
  if (!email) {
    throw new ApiHttpError('Valid technician email is required', 400)
  }

  const approved = await requireApprovedEmail(sql, env, email)
  if (approved.role !== 'technician') {
    throw new ApiHttpError('SMS login is available for technicians only', 403)
  }

  const rows = (await sql.query('select id, email, name, provider, role, phone from users where email = $1', [
    email,
  ])) as AuthUser[]
  const row = rows[0]
  if (!row) {
    throw new ApiHttpError('Technician account is not registered yet', 404)
  }

  const phone = normalizeSmsPhone(row.phone) || normalizeSmsPhone(approved.phone)
  if (!phone) {
    throw new ApiHttpError('A valid technician phone number is required for SMS login', 400)
  }

  if (!isSmsConfigured(env)) {
    throw new ApiHttpError('SMS login is not configured', 503)
  }

  const user = {
    id: row.id,
    email: row.email,
    name: row.name,
    provider: row.provider,
    role: 'technician' as const,
    phone,
  }

  if (row.role !== 'technician' || row.phone !== phone) {
    await sql.query('update users set role = $1, phone = $2, updated_at = now() where id = $3', [
      'technician',
      phone,
      row.id,
    ])
  }

  return createSmsChallenge(sql, env, user, phone)
}

async function loginGoogleUser(sql: ReturnType<typeof neon>, env: Env, payload: AuthPayload) {
  if (!env.GOOGLE_CLIENT_ID) {
    throw new ApiHttpError('Google sign in is not configured', 503)
  }

  if (!payload.idToken) {
    throw new ApiHttpError('Google token is required', 400)
  }

  const tokenInfo = await verifyGoogleToken(payload.idToken, env.GOOGLE_CLIENT_ID)
  const email = normalizeEmail(tokenInfo.email)
  const name = (tokenInfo.name || email).trim()

  if (!email || !tokenInfo.sub) {
    throw new ApiHttpError('Google account is missing required profile data', 400)
  }

  const approved = await requireApprovedEmail(sql, env, email)
  if (payload.ownerOnly && approved.role !== 'owner') {
    throw new ApiHttpError('Owner Google sign in is only available for the owner account', 403)
  }

  const rows = (await sql.query('select id, email, name, provider, role, phone from users where email = $1', [email])) as AuthUser[]
  let user = rows[0]

  if (!user) {
    user = {
      id: crypto.randomUUID(),
      email,
      name,
      provider: 'google',
      role: approved.role,
      phone: approved.phone || null,
    }

    await sql.query(
      `insert into users (id, email, name, provider, role, phone, google_sub)
       values ($1, $2, $3, 'google', $4, $5, $6)`,
      [user.id, user.email, user.name, user.role, user.phone, tokenInfo.sub],
    )
  } else {
    await sql.query(
      `update users
       set name = $1, google_sub = $2, role = $3, phone = coalesce(phone, $4), updated_at = now()
       where id = $5`,
      [name, tokenInfo.sub, approved.role, approved.phone || null, user.id],
    )
    user = { ...user, name, role: approved.role, phone: user.phone || approved.phone || null }
  }

  return createSession(sql, user)
}

async function verifyGoogleToken(idToken: string, googleClientId: string) {
  const response = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`)
  if (!response.ok) {
    throw new ApiHttpError('Google token could not be verified', 401)
  }

  const tokenInfo = (await response.json()) as GoogleTokenInfo
  const emailVerified = tokenInfo.email_verified === true || tokenInfo.email_verified === 'true'

  if (tokenInfo.aud !== googleClientId || !emailVerified) {
    throw new ApiHttpError('Google token is not valid for this app', 401)
  }

  return tokenInfo
}

async function createSession(sql: ReturnType<typeof neon>, user: AuthUser) {
  const token = randomToken()
  const tokenHash = await sha256Hex(token)

  await sql.query(
    `insert into auth_sessions (id, user_id, token_hash, expires_at, online_until)
     values ($1, $2, $3, now() + interval '30 days', now() + interval '12 seconds')`,
    [crypto.randomUUID(), user.id, tokenHash],
  )

  return { token, user }
}

async function createSmsChallenge(sql: ReturnType<typeof neon>, env: Env, user: AuthUser, phone: string) {
  const code = createSmsCode()
  const challengeId = crypto.randomUUID()
  const useTwilioVerify = isTwilioVerifyConfigured(env)
  const codeHash = useTwilioVerify ? 'twilio-verify' : await hashSmsCode(challengeId, code)

  await sql.query(
    `insert into auth_sms_challenges (id, user_id, code_hash, phone, expires_at)
     values ($1, $2, $3, $4, now() + interval '10 minutes')`,
    [challengeId, user.id, codeHash, phone],
  )

  if (useTwilioVerify) {
    await sendTwilioVerifyCode(env, phone)
  } else {
    await sendSmsCode(env, phone, code)
  }

  return {
    requiresTwoFactor: true,
    challengeId,
    maskedPhone: maskPhone(phone),
    expiresInSeconds: 600,
  }
}

async function verifySmsCode(sql: ReturnType<typeof neon>, env: Env, payload: AuthPayload) {
  const challengeId = (payload.challengeId || '').trim()
  const code = (payload.code || '').trim()

  if (!challengeId || !/^\d{6}$/.test(code)) {
    throw new ApiHttpError('Valid 6 digit code is required', 400)
  }

  const rows = (await sql.query(
    `select auth_sms_challenges.id, auth_sms_challenges.code_hash,
            users.id as user_id, users.email, users.name, users.provider, users.role, users.phone
     from auth_sms_challenges
     join users on users.id = auth_sms_challenges.user_id
     where auth_sms_challenges.id = $1
       and auth_sms_challenges.used_at is null
       and auth_sms_challenges.expires_at > now()
     limit 1`,
    [challengeId],
  )) as Array<AuthUser & { user_id: string; code_hash: string }>

  const row = rows[0]
  if (!row) {
    throw new ApiHttpError('Invalid or expired code', 401)
  }

  if (row.code_hash === 'twilio-verify') {
    await verifyTwilioCode(env, row.phone || '', code)
  } else if (row.code_hash !== (await hashSmsCode(challengeId, code))) {
    throw new ApiHttpError('Invalid or expired code', 401)
  }

  await sql.query('update auth_sms_challenges set used_at = now() where id = $1', [challengeId])
  await trustDevice(sql, row.user_id, payload.trustedDeviceId)

  return createSession(sql, {
    id: row.user_id,
    email: row.email,
    name: row.name,
    provider: row.provider,
    role: row.role,
    phone: row.phone,
  })
}

async function isTrustedDevice(sql: ReturnType<typeof neon>, userId: string, trustedDeviceId?: string) {
  const deviceId = normalizeTrustedDeviceId(trustedDeviceId)
  if (!deviceId) return false

  const deviceHash = await sha256Hex(deviceId)
  const rows = await sql.query(
    `select id from auth_trusted_devices
     where user_id = $1 and device_hash = $2 and expires_at > now()
     limit 1`,
    [userId, deviceHash],
  )

  return rows.length > 0
}

async function trustDevice(sql: ReturnType<typeof neon>, userId: string, trustedDeviceId?: string) {
  const deviceId = normalizeTrustedDeviceId(trustedDeviceId)
  if (!deviceId) return

  const deviceHash = await sha256Hex(deviceId)
  await sql.query(
    `insert into auth_trusted_devices (id, user_id, device_hash, expires_at)
     values ($1, $2, $3, now() + interval '14 days')
     on conflict (user_id, device_hash) do update set
       last_verified_at = now(),
       expires_at = now() + interval '14 days'`,
    [crypto.randomUUID(), userId, deviceHash],
  )
}

function shouldRequireSmsForLogin(user: AuthUser, payload: AuthPayload) {
  return user.role === 'technician' && payload.platform === 'android'
}

async function requireAuth(request: Request, sql: ReturnType<typeof neon>) {
  await ensureAuthTables(sql)

  const tokenHash = await authTokenHashFromRequest(request)
  const rows = (await sql.query(
    `select users.id, users.email, users.name, users.provider, users.role, users.phone
     from auth_sessions
     join users on users.id = auth_sessions.user_id
     where auth_sessions.token_hash = $1 and auth_sessions.expires_at > now()
     limit 1`,
    [tokenHash],
  )) as AuthUser[]

  const user = rows[0]
  if (!user) {
    throw new ApiHttpError('Session expired. Please sign in again.', 401)
  }
  if (!['owner','technician'].includes(user.role)) throw new ApiHttpError('Account access has been removed',403)

  await sql.query('update auth_sessions set last_seen_at = now() where token_hash = $1', [tokenHash])
  return user
}

async function authTokenHashFromRequest(request: Request) {
  const header = request.headers.get('Authorization') || ''
  const match = header.match(/^Bearer\s+(.+)$/i)
  if (!match) {
    throw new ApiHttpError('Authorization is required', 401)
  }

  return sha256Hex(match[1])
}

async function authTokenHashFromOfflineRequest(request: Request) {
  const header = request.headers.get('Authorization') || ''
  const match = header.match(/^Bearer\s+(.+)$/i)
  if (match) return sha256Hex(match[1])

  let token = ''
  try {
    const text = await request.text()
    const data = JSON.parse(text) as { token?: string }
    token = data.token || ''
  } catch {
    token = ''
  }

  if (!token) {
    throw new ApiHttpError('Authorization is required', 401)
  }

  return sha256Hex(token)
}

function normalizeEmail(email?: string) {
  return (email || '').trim().toLowerCase()
}

function normalizePhone(phone?: string | null) {
  const value = (phone || '').trim()
  if (!value) return null

  const digits = value.replace(/[^\d+]/g, '')
  if (!digits) return null
  if (digits.startsWith('+') && digits.length >= 10) return digits
  if (/^\d{10}$/.test(digits)) return `+1${digits}`
  if (/^1\d{10}$/.test(digits)) return `+${digits}`

  return value.length >= 10 ? value : null
}

function normalizeSmsPhone(phone?: string | null) {
  const digits = (phone || '').replace(/\D/g, '')
  const national = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(national)) return null
  return `+1${national}`
}

function normalizeInvoiceValue(value: unknown) {
  const amount = Number(value)
  if (!Number.isFinite(amount) || amount < 0) return 0
  return Math.round(amount * 100) / 100
}

const maxFinanceCents = 99_999_999
const maxFinanceQuantity = 9999.999
const maxTaxRateBps = 10000

function moneyToCents(value: unknown) {
  const amount = Number(value || 0)
  if (!Number.isFinite(amount) || amount < 0) return 0
  return Math.min(maxFinanceCents, Math.round(amount * 100))
}

function centsToMoney(value: unknown) {
  const cents = Number(value || 0)
  if (!Number.isFinite(cents) || cents < 0) return 0
  return Math.round(cents) / 100
}

function normalizeQuantity(value: unknown) {
  const quantity = Number(value || 0)
  if (!Number.isFinite(quantity) || quantity < 0) return 0
  return Math.min(maxFinanceQuantity, Math.round(quantity * 1000) / 1000)
}

function calculateFinanceItemCents(row: Partial<FinanceItemPayload>) {
  const quantity = normalizeQuantity(row.quantity ?? 1)
  const unitPriceCents = clampFinanceCents(itemSalePrice(row) ?? moneyToCents(row.amount))
  const discountCents = clampFinanceCents(row.discountCents || 0)
  const taxRateBps = Math.min(maxTaxRateBps, Math.max(0, Math.round(Number(row.taxRateBps || 0))))
  const subtotalCents = clampFinanceCents(unitPriceCents * quantity)
  const discountedCents = Math.max(0, subtotalCents - Math.min(discountCents, subtotalCents))
  const taxCents = row.taxable ? clampFinanceCents((discountedCents * taxRateBps) / 10000) : 0
  return { quantity, unitPriceCents, discountCents, taxRateBps, lineTotalCents: clampFinanceCents(discountedCents + taxCents) }
}

function clampFinanceCents(value: unknown) {
  const cents = Math.round(Number(value || 0))
  if (!Number.isFinite(cents) || cents < 0) return 0
  return Math.min(maxFinanceCents, cents)
}

function normalizeFinanceItems(value: unknown): FinanceItemPayload[] {
  if (!Array.isArray(value)) return []

  return value
    .map((item) => {
      const row = item as Partial<FinanceItemPayload>
      const cents = calculateFinanceItemCents(row)
      return {
        id: cleanFinanceId(row.id, 'item'),
        label: String(row.label || '').trim().slice(0, 80),
        description: row.description ? String(row.description).trim().slice(0, 500) : '',
        quantity: cents.quantity,
        unitPriceCents: cents.unitPriceCents,
        ...(isItemPricingVersion(row.pricingVersion) && row.baseUnitPriceCents !== undefined
          ? { baseUnitPriceCents: row.baseUnitPriceCents, pricingVersion: row.pricingVersion } : {}),
        discountCents: cents.discountCents,
        taxable: Boolean(row.taxable),
        taxRateBps: cents.taxRateBps,
        lineTotalCents: cents.lineTotalCents,
        priceBookItemId: row.priceBookItemId ? String(row.priceBookItemId).trim().slice(0, 80) : null,
        amount: centsToMoney(cents.lineTotalCents),
      }
    })
    .filter((item) => item.label || item.amount > 0)
}

function normalizePriceBookInput(payload: Partial<PriceBookItemPayload>) {
  const name = String(payload.name || '').trim().slice(0, 120)
  if (!name) throw new ApiHttpError('Price book item name is required', 400)
  return {
    name,
    description: payload.description ? String(payload.description).trim().slice(0, 1000) : null,
    category: payload.category ? String(payload.category).trim().slice(0, 80) : null,
    unit_price_cents: clampFinanceCents(payload.unit_price_cents || 0),
    taxable: Boolean(payload.taxable),
    active: payload.active !== false,
  }
}

function normalizePriceBookItemForResponse(row: PriceBookItemPayload) {
  return {
    id: String(row.id),
    name: String(row.name || ''),
    description: row.description || '',
    category: row.category || '',
    unit_price_cents: Math.max(0, Math.round(Number(row.unit_price_cents || 0))),
    taxable: Boolean(row.taxable),
    active: row.active !== false,
    created_by: row.created_by || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

const offlinePaymentMethods: OfflinePaymentMethod[] = [
  'cash',
  'check',
  'zelle',
  'venmo',
  'cash_app',
  'bank_transfer',
  'credit_offline',
  'debit_offline',
  'other',
]

type OfflinePaymentInput = {
  amountCents: number
  method: OfflinePaymentMethod
  paymentDate: string
  reference: string | null
  note: string | null
  idempotencyKey: string
}

function normalizeOfflinePaymentInput(payload: Record<string, unknown>): OfflinePaymentInput {
  const amountCents = Math.round(Number(payload.amountCents))
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > maxFinanceCents) {
    throw new ApiHttpError('Enter a valid payment amount', 400)
  }

  const method = String(payload.method || '').trim() as OfflinePaymentMethod
  if (!offlinePaymentMethods.includes(method)) throw new ApiHttpError('Select a valid offline payment method', 400)

  const paymentDate = String(payload.paymentDate || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) throw new ApiHttpError('Payment date is required', 400)
  if (paymentDate < '2000-01-01' || paymentDate > currentBusinessDate()) {
    throw new ApiHttpError('Payment date must be today or earlier', 400)
  }

  const reference = cleanNullableText(payload.reference, 120)
  if (method === 'check' && !reference) throw new ApiHttpError('Check number is required', 400)

  const idempotencyKey = String(payload.idempotencyKey || '').trim()
  if (!/^[a-z0-9:_-]{12,120}$/i.test(idempotencyKey)) throw new ApiHttpError('Payment request id is required', 400)

  return {
    amountCents,
    method,
    paymentDate,
    reference,
    note: cleanNullableText(payload.note, 1000),
    idempotencyKey,
  }
}

function cleanNullableText(value: unknown, maxLength: number) {
  const text = String(value || '').trim()
  return text ? text.slice(0, maxLength) : null
}

function currentBusinessDate() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Indiana/Indianapolis',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}

function formatOfflinePaymentDate(value: unknown) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10)
  const text = String(value || '').trim()
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : ''
}

function jobBalanceCents(job: JobPayload) {
  const totalCents = moneyToCents(invoiceTotal(job))
  const paidCents = moneyToCents(paymentsTotal(job.payments))
  return clampFinanceCents(Math.max(0, totalCents - paidCents))
}

function requireStripePaymentAttemptsEnabled(env: Env) {
  if (env.STRIPE_PAYMENT_ATTEMPTS_ENABLED !== 'true') {
    throw new ApiHttpError('Stripe payment attempts are not enabled', 503)
  }
}

function normalizeStripePaymentAttemptInput(payload: Record<string, unknown>, env: Env): StripePaymentAttemptInput {
  const jobId = String(payload.jobId || '').trim()
  if (!jobId) throw new ApiHttpError('Job is required', 400)

  const amountCents = normalizeStripeAmount(payload.amountCents ?? payload.amount)
  const currency = stripeCurrency(env, typeof payload.currency === 'string' ? payload.currency : undefined)
  const idempotencyKey = String(payload.idempotencyKey || '').trim()
  if (!/^[a-z0-9:_-]{12,255}$/i.test(idempotencyKey)) {
    throw new ApiHttpError('Payment attempt id is required', 400)
  }

  return { jobId, amountCents, currency, idempotencyKey }
}

function publicStripePaymentAttempt(row: StripePaymentAttemptRow) {
  return {
    id: row.id,
    jobId: row.job_id,
    paymentIntentId: row.stripe_payment_intent_id || undefined,
    internalStatus: row.internal_status,
    stripeStatus: row.stripe_status || undefined,
    desiredNetCents: Number(row.desired_net_cents || 0),
    chargeAmountCents: Number(row.charge_amount_cents || 0),
    expectedFeeCents: row.expected_fee_cents == null ? null : Number(row.expected_fee_cents),
    actualFeeCents: row.actual_fee_cents == null ? null : Number(row.actual_fee_cents),
    actualNetCents: row.actual_net_cents == null ? null : Number(row.actual_net_cents),
    currency: row.currency,
    cardFunding: row.card_funding || undefined,
    cardType: row.card_type || undefined,
    cardBrand: row.card_brand || undefined,
    chargeId: row.charge_id || undefined,
    balanceTransactionId: row.balance_transaction_id || undefined,
    failureCode: row.failure_code || undefined,
    failureMessage: row.failure_message || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at || undefined,
    canceledAt: row.canceled_at || undefined,
  }
}

async function reserveStripePaymentAttempt(
  sql: ReturnType<typeof neon>,
  user: AuthUser,
  input: StripePaymentAttemptInput,
) {
  try {
    const [lockedRows, existingRows, insertedRows] = await runSerializablePaymentTransaction(() => sql.transaction((tx) => [
      tx.query(
        user.role === 'owner'
          ? `select jobs.*, users.name as technician_name, users.email as technician_email
             from jobs
             left join users on users.id = jobs.created_by_user_id
             where jobs.id = $1::text
             for update of jobs`
          : `select jobs.*, users.name as technician_name, users.email as technician_email
             from jobs
             left join users on users.id = jobs.created_by_user_id
             where jobs.id = $1::text and jobs.created_by_user_id = $2::text
             for update of jobs`,
        user.role === 'owner' ? [input.jobId] : [input.jobId, user.id],
      ),
      tx.query(
        `select *
         from stripe_payment_attempts
         where job_id = $1::text and idempotency_key = $2::text
         limit 1`,
        [input.jobId, input.idempotencyKey],
      ),
      tx.query(
        `insert into stripe_payment_attempts (
           id, job_id, created_by, idempotency_key, internal_status,
           desired_net_cents, charge_amount_cents, expected_fee_cents, currency, metadata
         )
         with locked_job as (
           select * from jobs where id = $1::text for update
         ),
         totals as (
           select greatest(0,
             (
               case
                 when coalesce((
                   select sum(greatest(0, round((item.value->>'lineTotalCents')::numeric)))
                   from jsonb_array_elements(coalesce(locked_job.finance_items, '[]'::jsonb)) as item(value)
                   where item.value ? 'lineTotalCents'
                 ), 0) > 0
                 then coalesce((
                   select sum(greatest(0, round((item.value->>'lineTotalCents')::numeric)))
                   from jsonb_array_elements(coalesce(locked_job.finance_items, '[]'::jsonb)) as item(value)
                   where item.value ? 'lineTotalCents'
                 ), 0)
                 else greatest(0, round(coalesce(locked_job.invoice, 0) * 100))
               end
             )
             - coalesce((
               select sum(greatest(0, round((payment.value->>'amount')::numeric * 100)))
               from jsonb_array_elements(coalesce(locked_job.payments, '[]'::jsonb)) as payment(value)
             where lower(coalesce(payment.value->>'status', '')) in ('', 'succeeded', 'completed', 'paid')
             ), 0)
           ) as balance_cents
           from locked_job
         )
         select $2::uuid, $1::text, $3::text, $4::text, 'reserved'::text,
                $5::integer, $5::integer, null::integer, $6::text, $7::jsonb
         from totals
         where totals.balance_cents > 0
           and $5::integer <= totals.balance_cents
           and not exists (
             select 1 from stripe_payment_attempts where job_id = $1::text and idempotency_key = $4::text
           )
         on conflict do nothing
         returning *`,
        [input.jobId, crypto.randomUUID(), user.id || null, input.idempotencyKey, input.amountCents, input.currency, JSON.stringify(input.metadata || {})],
      ),
    ], { isolationLevel: 'Serializable' }) as Promise<[JobPayload[], StripePaymentAttemptRow[], StripePaymentAttemptRow[]]>)

    const lockedJob = lockedRows[0]
    if (!lockedJob) throw new ApiHttpError('Job not found', 404)
    const existing = existingRows[0]
    if (existing) {
      if (
        Number(existing.charge_amount_cents) !== input.amountCents
        || existing.currency !== input.currency
        || existing.job_id !== input.jobId
      ) {
        throw new ApiHttpError('Payment attempt id was already used for a different payment', 409)
      }
      return { attempt: existing, job: lockedJob, reused: true }
    }

    const inserted = insertedRows[0]
    if (!inserted) {
      const balanceCents = jobBalanceCents(lockedJob)
      if (balanceCents <= 0) throw new ApiHttpError('Order balance is already paid', 409)
      if (input.amountCents > balanceCents) throw new ApiHttpError('Payment amount cannot exceed balance', 409)
      throw new ApiHttpError('Another Stripe payment attempt is already active for this order', 409)
    }
    return { attempt: inserted, job: lockedJob, reused: false }
  } catch (error) {
    if (isPostgresErrorCode(error, '23505')) {
      throw new ApiHttpError('Another Stripe payment attempt is already active for this order', 409)
    }
    throw error
  }
}

async function createOrReuseStripePaymentAttempt(
  sql: ReturnType<typeof neon>,
  env: Env,
  user: AuthUser,
  input: StripePaymentAttemptInput,
) {
  const reserved = await reserveStripePaymentAttempt(sql, user, input)
  if (reserved.attempt.stripe_payment_intent_id) {
    return { attempt: publicStripePaymentAttempt(reserved.attempt), reused: true }
  }

  try {
    const intent = await createStripePaymentIntentForAttempt(env, reserved.job, user, reserved.attempt, input)
    const rows = (await sql.query(
      `update stripe_payment_attempts
       set stripe_payment_intent_id = $2::text,
           stripe_status = $3::text,
           internal_status = coalesce($3::text, 'requires_payment_method'),
           updated_at = now()
       where id = $1::uuid and stripe_payment_intent_id is null
       returning *`,
      [reserved.attempt.id, intent.id, intent.status || 'requires_payment_method'],
    )) as StripePaymentAttemptRow[]
    const attempt = rows[0] || reserved.attempt
    return {
      attempt: publicStripePaymentAttempt(attempt),
      clientSecret: intent.client_secret,
      reused: reserved.reused,
    }
  } catch (error) {
    await markStripeAttemptFailed(sql, reserved.attempt.id, error)
    throw error
  }
}

async function requireStripePaymentAttemptAccess(sql: ReturnType<typeof neon>, user: AuthUser, attemptId: string) {
  const id = String(attemptId || '').trim()
  if (!id) throw new ApiHttpError('Payment attempt is required', 400)

  const rows = (await sql.query(
    user.role === 'owner'
      ? `select stripe_payment_attempts.*
         from stripe_payment_attempts
         join jobs on jobs.id = stripe_payment_attempts.job_id
         where stripe_payment_attempts.id = $1::uuid
         limit 1`
      : `select stripe_payment_attempts.*
         from stripe_payment_attempts
         join jobs on jobs.id = stripe_payment_attempts.job_id
         where stripe_payment_attempts.id = $1::uuid and jobs.created_by_user_id = $2::text
         limit 1`,
    user.role === 'owner' ? [id] : [id, user.id],
  )) as StripePaymentAttemptRow[]
  if (!rows[0]) throw new ApiHttpError('Payment attempt not found', 404)
  return rows[0]
}

async function verifyStripePaymentAttempt(
  sql: ReturnType<typeof neon>,
  env: Env,
  user: AuthUser,
  attempt: StripePaymentAttemptRow,
) {
  if (!attempt.stripe_payment_intent_id) throw new ApiHttpError('Stripe PaymentIntent is not ready', 409)
  const intent = await retrieveStripePaymentIntent(env, attempt.stripe_payment_intent_id)
  validateStripeIntentMatchesAttempt(intent, attempt)
  const stripeDetails = stripePaymentDetailsFromIntent(intent)

  if (intent.status !== 'succeeded') {
    const rows = (await sql.query(
      `update stripe_payment_attempts
       set stripe_status = $2::text,
           internal_status = case
             when $2::text = 'canceled' then 'canceled'
             when $2::text = 'requires_payment_method' then 'requires_payment_method'
             when $2::text = 'processing' then 'processing'
             when $2::text = 'requires_capture' then 'requires_capture'
             when $2::text = 'requires_confirmation' then 'requires_confirmation'
             else internal_status
           end,
           failure_code = $3::text,
           failure_message = $4::text,
           canceled_at = case when $2::text = 'canceled' then coalesce(canceled_at, now()) else canceled_at end,
           updated_at = now()
       where id = $1::uuid and internal_status not in ('recorded', 'succeeded', 'reconciliation_required')
       returning *`,
      [attempt.id, intent.status || 'unknown', intent.last_payment_error?.code || null, intent.last_payment_error?.message || null],
    )) as StripePaymentAttemptRow[]
    return { attempt: publicStripePaymentAttempt(rows[0] || attempt), recorded: false }
  }

  const updatedJob = await recordSucceededStripePaymentAttempt(sql, user, attempt, intent, stripeDetails)
  const rows = (await sql.query('select * from stripe_payment_attempts where id = $1::uuid limit 1', [attempt.id])) as StripePaymentAttemptRow[]
  return { attempt: publicStripePaymentAttempt(rows[0] || attempt), job: normalizeJobForResponse(updatedJob), recorded: true }
}

async function cancelStripePaymentAttempt(sql: ReturnType<typeof neon>, env: Env, attempt: StripePaymentAttemptRow) {
  if (['succeeded', 'recorded', 'canceled'].includes(attempt.internal_status)) {
    throw new ApiHttpError('Payment attempt cannot be canceled', 409)
  }

  if (!attempt.stripe_payment_intent_id) {
    const rows = (await sql.query(
      `update stripe_payment_attempts
       set internal_status = 'abandoned',
           stripe_status = coalesce(stripe_status, 'not_created'),
           canceled_at = coalesce(canceled_at, now()),
           updated_at = now()
       where id = $1::uuid and stripe_payment_intent_id is null
       returning *`,
      [attempt.id],
    )) as StripePaymentAttemptRow[]
    return { attempt: publicStripePaymentAttempt(rows[0] || attempt) }
  }

  const canceled = await cancelStripePaymentIntent(env, attempt.stripe_payment_intent_id)
  if (canceled.status !== 'canceled') {
    throw new ApiHttpError('Stripe did not confirm cancellation', 409)
  }

  const rows = (await sql.query(
    `update stripe_payment_attempts
     set internal_status = 'canceled',
         stripe_status = $2::text,
         canceled_at = coalesce(canceled_at, now()),
         updated_at = now()
     where id = $1::uuid
     returning *`,
    [attempt.id, canceled.status],
  )) as StripePaymentAttemptRow[]
  return { attempt: publicStripePaymentAttempt(rows[0] || attempt) }
}

async function recordSucceededStripePaymentAttempt(
  sql: ReturnType<typeof neon>,
  user: AuthUser,
  attempt: StripePaymentAttemptRow,
  intent: StripePaymentIntentResponse,
  details: ReturnType<typeof stripePaymentDetailsFromIntent>,
) {
  if (intent.status !== 'succeeded') throw new ApiHttpError('Stripe payment is not confirmed', 409)
  const paymentId = crypto.randomUUID()
  const [attemptRows, updatedJobRows] = await runSerializablePaymentTransaction(() => sql.transaction((tx) => [
    tx.query(
      `update stripe_payment_attempts
       set internal_status = 'recorded',
           stripe_status = $2::text,
           charge_id = coalesce($3::text, charge_id),
           balance_transaction_id = coalesce($4::text, balance_transaction_id),
           actual_fee_cents = coalesce($5::integer, actual_fee_cents),
           actual_net_cents = coalesce($6::integer, actual_net_cents),
           card_funding = coalesce(nullif($7::text, 'unknown'), card_funding, $7::text),
           card_type = coalesce($8::text, card_type),
           card_brand = coalesce($9::text, card_brand),
           completed_at = coalesce(completed_at, now()),
           updated_at = now()
       where id = $1::uuid
         and stripe_payment_intent_id = $10::text
       returning *`,
      [
        attempt.id,
        intent.status || 'succeeded',
        details.chargeId,
        details.balanceTransactionId,
        details.actualFeeCents,
        details.actualNetCents,
        details.cardFunding,
        details.cardType,
        details.cardBrand,
        intent.id,
      ],
    ),
    tx.query(
      `with target as (
         select *
         from stripe_payment_attempts
         where id = $1::uuid and stripe_payment_intent_id = $2::text
         limit 1
       ),
       locked_job as (
         select jobs.*
         from jobs
         where jobs.id = (select job_id from target)
         for update of jobs
       ),
       current_totals as (
         select locked_job.id,
           case
             when coalesce((
               select sum(greatest(0, round((item.value->>'lineTotalCents')::numeric)))
               from jsonb_array_elements(coalesce(locked_job.finance_items, '[]'::jsonb)) as item(value)
               where item.value ? 'lineTotalCents'
             ), 0) > 0
             then coalesce((
               select sum(greatest(0, round((item.value->>'lineTotalCents')::numeric)))
               from jsonb_array_elements(coalesce(locked_job.finance_items, '[]'::jsonb)) as item(value)
               where item.value ? 'lineTotalCents'
             ), 0)
             else greatest(0, round(coalesce(locked_job.invoice, 0) * 100))
           end as total_cents,
           coalesce((
             select sum(greatest(0, round((payment.value->>'amount')::numeric * 100)))
             from jsonb_array_elements(coalesce(locked_job.payments, '[]'::jsonb)) as payment(value)
             where lower(coalesce(payment.value->>'status', '')) in ('', 'succeeded', 'completed', 'paid')
               and coalesce(payment.value->>'paymentIntentId', '') <> $2::text
           ), 0) as paid_cents
         from locked_job
       ),
       payment_json as (
         select jsonb_build_object(
           'id', $3::uuid,
           'amount', round(target.charge_amount_cents::numeric / 100, 2),
           'createdAt', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
           'method', case when target.metadata->>'channel' = 'online_invoice' then 'Card online' else 'Tap to Pay' end,
           'reference', target.charge_id,
           'receivedBy', $4::text,
           'source', 'stripe_terminal',
           'processingFeeCents', target.actual_fee_cents,
           'paymentIntentId', target.stripe_payment_intent_id,
           'status', 'succeeded'
         ) as value
         from target
         cross join current_totals
         where target.internal_status = 'recorded'
           and (target.charge_amount_cents <= greatest(0, current_totals.total_cents - current_totals.paid_cents)
             or exists (
               select 1 from locked_job,
                 jsonb_array_elements(coalesce(locked_job.payments, '[]'::jsonb)) as payment(value)
               where payment.value->>'paymentIntentId' = $2::text
             ))
       ),
       next_payments as (
         select case when exists (
           select 1 from jsonb_array_elements(coalesce(locked_job.payments, '[]'::jsonb)) as payment(value)
           where payment.value->>'paymentIntentId' = $2::text
         ) then locked_job.payments
           else coalesce(locked_job.payments, '[]'::jsonb) || jsonb_build_array(payment_json.value)
         end as payments
         from locked_job
         cross join payment_json
       ),
       item_totals as (
         select jobs.id,
           case
             when coalesce((
               select sum(greatest(0, round((item.value->>'lineTotalCents')::numeric)))
               from jsonb_array_elements(coalesce(jobs.finance_items, '[]'::jsonb)) as item(value)
               where item.value ? 'lineTotalCents'
             ), 0) > 0
             then coalesce((
               select sum(greatest(0, round((item.value->>'lineTotalCents')::numeric)))
               from jsonb_array_elements(coalesce(jobs.finance_items, '[]'::jsonb)) as item(value)
               where item.value ? 'lineTotalCents'
             ), 0)
             else greatest(0, round(coalesce(jobs.invoice, 0) * 100))
           end as total_cents
         from jobs
         where jobs.id = (select job_id from target)
       ),
       payment_totals as (
         select coalesce(sum(greatest(0, round((payment.value->>'amount')::numeric * 100))), 0) as paid_cents
         from next_payments
         left join lateral jsonb_array_elements(next_payments.payments) as payment(value) on true
             where lower(coalesce(payment.value->>'status', '')) in ('', 'succeeded', 'completed', 'paid')
       )
       update jobs
       set payments = next_payments.payments,
           paid = item_totals.total_cents > 0 and payment_totals.paid_cents >= item_totals.total_cents
       from next_payments, item_totals, payment_totals
       where jobs.id = item_totals.id
       returning jobs.*`,
      [attempt.id, intent.id, paymentId, user.id],
    ),
  ], { isolationLevel: 'Serializable' }) as Promise<[StripePaymentAttemptRow[], JobPayload[]]>)

  if (!attemptRows.length) throw new ApiHttpError('Stripe payment attempt changed during recording', 409)
  if (!updatedJobRows.length) {
    await sql.query(
      `update stripe_payment_attempts
       set internal_status = 'reconciliation_required',
           failure_message = 'Stripe payment succeeded but order balance changed before CRM recording',
           updated_at = now()
       where id = $1::uuid and internal_status = 'recorded'`,
      [attempt.id],
    )
    throw new ApiHttpError('Stripe payment needs manual reconciliation because order balance changed', 409)
  }
  return loadFullJob(sql, attempt.job_id)
}

function validateStripeIntentMatchesAttempt(intent: StripePaymentIntentResponse, attempt: StripePaymentAttemptRow) {
  if (intent.id !== attempt.stripe_payment_intent_id) {
    throw new ApiHttpError('Stripe PaymentIntent does not match payment attempt', 409)
  }
  if (Number(intent.amount || 0) !== Number(attempt.charge_amount_cents || 0)) {
    throw new ApiHttpError('Stripe PaymentIntent amount does not match payment attempt', 409)
  }
  if (String(intent.currency || '').toLowerCase() !== String(attempt.currency || '').toLowerCase()) {
    throw new ApiHttpError('Stripe PaymentIntent currency does not match payment attempt', 409)
  }
  if (intent.metadata?.payment_attempt_id && intent.metadata.payment_attempt_id !== attempt.id) {
    throw new ApiHttpError('Stripe PaymentIntent metadata does not match payment attempt', 409)
  }
  if (intent.metadata?.job_id && intent.metadata.job_id !== attempt.job_id) {
    throw new ApiHttpError('Stripe PaymentIntent job metadata does not match payment attempt', 409)
  }
}

function stripePaymentDetailsFromIntent(intent: StripePaymentIntentResponse) {
  const charge = typeof intent.latest_charge === 'object' && intent.latest_charge ? intent.latest_charge : null
  const balanceTransaction = typeof charge?.balance_transaction === 'object' && charge.balance_transaction
    ? charge.balance_transaction
    : null
  const card = charge?.payment_method_details?.card_present || charge?.payment_method_details?.card
  return {
    chargeId: charge?.id || (typeof intent.latest_charge === 'string' ? intent.latest_charge : null),
    balanceTransactionId: balanceTransaction?.id || (typeof charge?.balance_transaction === 'string' ? charge.balance_transaction : null),
    actualFeeCents: Number.isSafeInteger(balanceTransaction?.fee) ? Number(balanceTransaction?.fee) : null,
    actualNetCents: Number.isSafeInteger(balanceTransaction?.net) ? Number(balanceTransaction?.net) : null,
    cardFunding: normalizeStripeCardFunding(card?.funding),
    cardType: charge?.payment_method_details?.type || 'card_present',
    cardBrand: card?.brand || null,
  }
}

function normalizeStripeCardFunding(value: unknown) {
  const funding = String(value || '').trim().toLowerCase()
  return ['credit', 'debit', 'prepaid'].includes(funding) ? funding : 'unknown'
}

async function markStripeAttemptFailed(sql: ReturnType<typeof neon>, attemptId: string, error: unknown) {
  await sql.query(
    `update stripe_payment_attempts
     set internal_status = 'failed',
         failure_message = $2::text,
         updated_at = now()
     where id = $1::uuid and internal_status <> 'recorded'`,
    [attemptId, error instanceof Error ? error.message.slice(0, 1000) : 'Stripe request failed'],
  ).catch(() => undefined)
}

function offlinePaymentMatchesInput(row: OfflinePaymentRow, input: OfflinePaymentInput) {
  return Number(row.amount_cents) === input.amountCents
    && row.method === input.method
    && formatOfflinePaymentDate(row.payment_date) === input.paymentDate
    && String(row.reference || '') === String(input.reference || '')
    && String(row.note || '') === String(input.note || '')
}

async function loadFullJob(sql: ReturnType<typeof neon>, jobId: string) {
  const rows = await sql.query(
    `select jobs.*, users.name as technician_name, users.email as technician_email
     from jobs
     left join users on users.id = jobs.created_by_user_id
     where jobs.id = $1
     limit 1`,
    [jobId],
  )
  if (!rows.length) throw new ApiHttpError('Job not found', 404)
  return rows[0] as JobPayload
}

async function restoreOfflinePaymentTimes(sql: ReturnType<typeof neon>, job: JobPayload) {
  if (!job.payments?.some(payment => payment.source === 'offline')) return
  const rows = await sql.query(
    `select id::text, created_at from offline_payments where job_id = $1::text`,
    [job.id],
  ) as { id: string; created_at: string }[]
  const times = new Map(rows.map(row => [row.id, new Date(row.created_at).toISOString()]))
  // Read from the audit ledger without rewriting historical amounts or dates.
  job.payments = job.payments.map(payment => payment.source === 'offline' && times.has(payment.id)
    ? { ...payment, createdAt: times.get(payment.id)! }
    : payment)
}

async function jobHasOfflinePaymentAuditRows(sql: ReturnType<typeof neon>, jobId: string) {
  const tableRows = (await sql.query(
    `select to_regclass('public.offline_payments') as table_name`,
  )) as { table_name?: string | null }[]
  if (!tableRows[0]?.table_name) return false
  const rows = (await sql.query(
    `select 1 from offline_payments where job_id = $1 limit 1`,
    [jobId],
  )) as unknown[]
  return rows.length > 0
}

async function ensureNoActiveStripePaymentAttempt(sql: ReturnType<typeof neon>, jobId: string) {
  const tableRows = (await sql.query(
    `select to_regclass('public.stripe_payment_attempts') as table_name`,
  )) as { table_name?: string | null }[]
  if (!tableRows[0]?.table_name) return

  const rows = (await sql.query(
    `select 1
     from stripe_payment_attempts
     where job_id = $1::text
       and internal_status in (
         'reserved',
         'requires_payment_method',
         'requires_confirmation',
         'requires_capture',
         'processing'
       )
     limit 1`,
    [jobId],
  )) as unknown[]
  if (rows.length) {
    throw new ApiHttpError('A Stripe payment attempt is already active for this order', 409)
  }
}

async function createOfflinePaymentForJob(
  sql: ReturnType<typeof neon>,
  job: JobPayload,
  user: AuthUser,
  paymentInput: OfflinePaymentInput,
) {
  const paymentId = crypto.randomUUID()
  const [lockedRows, existingRows, insertedRows, updatedJobRows] = await runSerializablePaymentTransaction(() => sql.transaction((tx) => [
    tx.query(
      `select jobs.*, users.name as technician_name, users.email as technician_email
       from jobs
       left join users on users.id = jobs.created_by_user_id
       where jobs.id = $1::text
       for update of jobs`,
      [job.id],
    ),
    tx.query(
      `select id, job_id, amount_cents, method, status, payment_date, reference, note, received_by, created_by,
              idempotency_key, processing_fee_cents, source, created_at, updated_at, voided_at, voided_by, void_reason
       from offline_payments
       where job_id = $1::text and idempotency_key = $2::text
       limit 1`,
      [job.id, paymentInput.idempotencyKey],
    ),
    tx.query(
      `insert into offline_payments (
         id, job_id, amount_cents, method, status, payment_date, reference, note, received_by, created_by,
         idempotency_key, processing_fee_cents, source
       )
       with locked_job as (
         select * from jobs where id = $1::text for update
       ),
       totals as (
         select greatest(0,
           (
             case
               when coalesce((
                 select sum(greatest(0, round((item.value->>'lineTotalCents')::numeric)))
                 from jsonb_array_elements(coalesce(locked_job.finance_items, '[]'::jsonb)) as item(value)
                 where item.value ? 'lineTotalCents'
               ), 0) > 0
               then coalesce((
                 select sum(greatest(0, round((item.value->>'lineTotalCents')::numeric)))
                 from jsonb_array_elements(coalesce(locked_job.finance_items, '[]'::jsonb)) as item(value)
                 where item.value ? 'lineTotalCents'
               ), 0)
               else greatest(0, round(coalesce(locked_job.invoice, 0) * 100))
             end
           )
           - coalesce((
             select sum(greatest(0, round((payment.value->>'amount')::numeric * 100)))
             from jsonb_array_elements(coalesce(locked_job.payments, '[]'::jsonb)) as payment(value)
             where lower(coalesce(payment.value->>'status', '')) in ('', 'succeeded', 'completed', 'paid')
           ), 0)
         ) as balance_cents
         from locked_job
       )
       select $2::uuid, $1::text, $3::integer, $4::text, 'succeeded'::text, $5::date,
              $6::text, $7::text, $8::text, $8::text, $9::text, 0::integer, 'offline'::text
       from totals
       where totals.balance_cents > 0
         and $3::integer <= totals.balance_cents
         and not exists (
           select 1 from offline_payments where job_id = $1::text and idempotency_key = $9::text
         )
       on conflict (job_id, idempotency_key) do nothing
       returning id, job_id, amount_cents, method, status, payment_date, reference, note, received_by, created_by,
                 idempotency_key, processing_fee_cents, source, created_at, updated_at, voided_at, voided_by, void_reason`,
      [
        job.id,
        paymentId,
        paymentInput.amountCents,
        paymentInput.method,
        paymentInput.paymentDate,
        paymentInput.reference,
        paymentInput.note,
        user.id,
        paymentInput.idempotencyKey,
      ],
    ),
    tx.query(
      `with target as (
         select id, job_id, amount_cents, method, status, payment_date, reference, note, received_by, created_by,
                idempotency_key, processing_fee_cents, source, created_at, updated_at, voided_at, voided_by, void_reason
         from offline_payments
         where job_id = $1::text and idempotency_key = $2::text
         limit 1
       ),
       conflict as (
         select 1 from target
         where amount_cents <> $3::integer
            or method <> $4::text
            or payment_date <> $5::date
            or coalesce(reference, '') <> coalesce($6::text, '')
            or coalesce(note, '') <> coalesce($7::text, '')
       ),
       payment_json as (
         select jsonb_build_object(
           'id', target.id,
           'amount', round(target.amount_cents::numeric / 100, 2),
           'createdAt', to_char(target.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
           'method', case target.method
             when 'cash' then 'Cash'
             when 'check' then 'Check'
             when 'zelle' then 'Zelle'
             when 'venmo' then 'Venmo'
             when 'cash_app' then 'Cash App'
             when 'bank_transfer' then 'Bank transfer'
             when 'credit_offline' then 'Credit offline'
             when 'debit_offline' then 'Debit offline'
             else 'Other'
           end,
           'reference', target.reference,
           'note', target.note,
           'receivedBy', target.received_by,
           'source', 'offline',
           'processingFeeCents', 0,
           'status', target.status,
           'voidedAt', target.voided_at,
           'voidReason', target.void_reason
         ) as value
         from target
         where not exists (select 1 from conflict)
       ),
       next_payments as (
         select coalesce(jsonb_agg(payment.value) filter (where payment.value is not null and payment.value->>'id' <> target.id::text), '[]'::jsonb)
           || jsonb_build_array(payment_json.value) as payments
         from jobs
         cross join target
         cross join payment_json
         left join lateral jsonb_array_elements(coalesce(jobs.payments, '[]'::jsonb)) as payment(value) on true
         where jobs.id = $1::text
         group by payment_json.value
       ),
       item_totals as (
         select jobs.id,
           case
             when coalesce((
               select sum(greatest(0, round((item.value->>'lineTotalCents')::numeric)))
               from jsonb_array_elements(coalesce(jobs.finance_items, '[]'::jsonb)) as item(value)
               where item.value ? 'lineTotalCents'
             ), 0) > 0
             then coalesce((
               select sum(greatest(0, round((item.value->>'lineTotalCents')::numeric)))
               from jsonb_array_elements(coalesce(jobs.finance_items, '[]'::jsonb)) as item(value)
               where item.value ? 'lineTotalCents'
             ), 0)
             else greatest(0, round(coalesce(jobs.invoice, 0) * 100))
           end as total_cents
         from jobs
         where jobs.id = $1::text
       ),
       payment_totals as (
         select coalesce(sum(greatest(0, round((payment.value->>'amount')::numeric * 100))), 0) as paid_cents
         from next_payments
         left join lateral jsonb_array_elements(next_payments.payments) as payment(value) on true
             where lower(coalesce(payment.value->>'status', '')) in ('', 'succeeded', 'completed', 'paid')
       )
       update jobs
       set payments = next_payments.payments,
           paid = item_totals.total_cents > 0 and payment_totals.paid_cents >= item_totals.total_cents
       from next_payments, item_totals, payment_totals
       where jobs.id = $1::text
       returning jobs.*`,
      [
        job.id,
        paymentInput.idempotencyKey,
        paymentInput.amountCents,
        paymentInput.method,
        paymentInput.paymentDate,
        paymentInput.reference,
        paymentInput.note,
      ],
    ),
  ], { isolationLevel: 'Serializable' }) as Promise<[JobPayload[], OfflinePaymentRow[], OfflinePaymentRow[], JobPayload[]]>)

  const lockedJob = lockedRows[0]
  if (!lockedJob) throw new ApiHttpError('Job not found', 404)
  const existing = existingRows[0]
  if (existing && !offlinePaymentMatchesInput(existing, paymentInput)) {
    throw new ApiHttpError('Payment request id was already used for a different payment', 409)
  }

  const row = existing || insertedRows[0]
  if (!row) {
    const balanceCents = jobBalanceCents(lockedJob)
    if (balanceCents <= 0) throw new ApiHttpError('Order balance is already paid', 409)
    if (paymentInput.amountCents > balanceCents) throw new ApiHttpError('Payment amount cannot exceed balance', 409)
    throw new ApiHttpError('Unable to save offline payment', 409)
  }
  if (!updatedJobRows.length) throw new ApiHttpError('Unable to save offline payment', 409)
  return loadFullJob(sql, job.id)
}

async function voidOfflinePaymentForJob(
  sql: ReturnType<typeof neon>,
  job: JobPayload,
  user: AuthUser,
  paymentId: string,
  reason: unknown,
  disposition: unknown,
) {
  const voidReason = cleanNullableText(reason, 500)
  if (!voidReason) throw new ApiHttpError('Void reason is required', 400)
  if (disposition !== undefined && disposition !== 'entry_error' && disposition !== 'returned') {
    throw new ApiHttpError('Invalid payment correction type', 400)
  }

  const [lockedJobs, rows, updatedRows, updatedJobRows] = await runSerializablePaymentTransaction(() => sql.transaction((tx) => [
    tx.query(
      `select jobs.*, users.name as technician_name, users.email as technician_email
       from jobs
       left join users on users.id = jobs.created_by_user_id
       where jobs.id = $1::text
       for update of jobs`,
      [job.id],
    ),
    tx.query(
      `select id, job_id, amount_cents, method, status, payment_date, reference, note, received_by, created_by,
              idempotency_key, processing_fee_cents, source, created_at, updated_at, voided_at, voided_by, void_reason
       from offline_payments
       where job_id = $1::text and id = $2::uuid
       limit 1`,
      [job.id, paymentId],
    ),
    tx.query(
      `update offline_payments
       set status = 'voided', voided_at = now(), voided_by = $3::text, void_reason = $4::text, updated_at = now()
       ${disposition === undefined ? '' : ", void_disposition = $5::text"}
       where job_id = $1::text and id = $2::uuid and status <> 'voided'
       returning id, job_id, amount_cents, method, status, payment_date, reference, note, received_by, created_by,
                 idempotency_key, processing_fee_cents, source, created_at, updated_at, voided_at, voided_by, void_reason`,
      [job.id, paymentId, user.id, voidReason, ...(disposition === undefined ? [] : [disposition])],
    ),
    tx.query(
      `with target as (
         select id, job_id, amount_cents, method, status, payment_date, reference, note, received_by, created_by,
                idempotency_key, processing_fee_cents, source, created_at, updated_at, voided_at, voided_by, void_reason
         from offline_payments
         where job_id = $1::text and id = $2::uuid and status = 'voided'
         limit 1
       ),
       payment_json as (
         select jsonb_build_object(
           'id', target.id,
           'amount', round(target.amount_cents::numeric / 100, 2),
           'createdAt', to_char(target.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
           'method', case target.method
             when 'cash' then 'Cash'
             when 'check' then 'Check'
             when 'zelle' then 'Zelle'
             when 'venmo' then 'Venmo'
             when 'cash_app' then 'Cash App'
             when 'bank_transfer' then 'Bank transfer'
             when 'credit_offline' then 'Credit offline'
             when 'debit_offline' then 'Debit offline'
             else 'Other'
           end,
           'reference', target.reference,
           'note', target.note,
           'receivedBy', target.received_by,
           'source', 'offline',
           'processingFeeCents', 0,
           'status', target.status,
           'voidedAt', target.voided_at,
           'voidReason', target.void_reason
         ) as value
         from target
       ),
       next_payments as (
         select coalesce(jsonb_agg(payment.value) filter (where payment.value is not null and payment.value->>'id' <> target.id::text), '[]'::jsonb)
           || jsonb_build_array(payment_json.value) as payments
         from jobs
         cross join target
         cross join payment_json
         left join lateral jsonb_array_elements(coalesce(jobs.payments, '[]'::jsonb)) as payment(value) on true
         where jobs.id = $1::text
         group by payment_json.value
       ),
       item_totals as (
         select jobs.id,
           case
             when coalesce((
               select sum(greatest(0, round((item.value->>'lineTotalCents')::numeric)))
               from jsonb_array_elements(coalesce(jobs.finance_items, '[]'::jsonb)) as item(value)
               where item.value ? 'lineTotalCents'
             ), 0) > 0
             then coalesce((
               select sum(greatest(0, round((item.value->>'lineTotalCents')::numeric)))
               from jsonb_array_elements(coalesce(jobs.finance_items, '[]'::jsonb)) as item(value)
               where item.value ? 'lineTotalCents'
             ), 0)
             else greatest(0, round(coalesce(jobs.invoice, 0) * 100))
           end as total_cents
         from jobs
         where jobs.id = $1::text
       ),
       payment_totals as (
         select coalesce(sum(greatest(0, round((payment.value->>'amount')::numeric * 100))), 0) as paid_cents
         from next_payments
         left join lateral jsonb_array_elements(next_payments.payments) as payment(value) on true
             where lower(coalesce(payment.value->>'status', '')) in ('', 'succeeded', 'completed', 'paid')
       )
       update jobs
       set payments = next_payments.payments,
           paid = item_totals.total_cents > 0 and payment_totals.paid_cents >= item_totals.total_cents
       from next_payments, item_totals, payment_totals
       where jobs.id = $1::text
       returning jobs.*`,
      [job.id, paymentId],
    ),
  ], { isolationLevel: 'Serializable' }) as Promise<[JobPayload[], OfflinePaymentRow[], OfflinePaymentRow[], JobPayload[]]>)

  const lockedJob = lockedJobs[0]
  if (!lockedJob) throw new ApiHttpError('Job not found', 404)
  const payment = rows[0]
  if (!payment) throw new ApiHttpError('Offline payment not found', 404)
  if (payment.status === 'voided') throw new ApiHttpError('Offline payment is already voided', 409)
  if (!updatedRows.length || !updatedJobRows.length) throw new ApiHttpError('Unable to void offline payment', 409)
  return loadFullJob(sql, job.id)
}

function normalizePayments(value: unknown): PaymentPayload[] {
  if (!Array.isArray(value)) return []

  return value
    .map((payment) => {
      const row = payment as Partial<PaymentPayload>
      return {
        id: cleanFinanceId(row.id, 'payment'),
        amount: normalizeInvoiceValue(row.amount),
        createdAt: validIsoDate(row.createdAt) || new Date().toISOString(),
        method: row.method ? String(row.method).trim().slice(0, 40) : undefined,
        reference: row.reference ? String(row.reference).trim().slice(0, 120) : undefined,
        note: row.note ? String(row.note).trim().slice(0, 1000) : undefined,
        receivedBy: row.receivedBy ? String(row.receivedBy).trim().slice(0, 120) : undefined,
        source: row.source ? String(row.source).trim().slice(0, 40) : undefined,
        processingFeeCents: row.source === 'stripe_terminal' && row.processingFeeCents == null
          ? undefined
          : clampFinanceCents(row.processingFeeCents || 0),
        voidedAt: row.voidedAt ? String(row.voidedAt).trim().slice(0, 80) : undefined,
        voidReason: row.voidReason ? String(row.voidReason).trim().slice(0, 500) : undefined,
        paymentIntentId: row.paymentIntentId ? String(row.paymentIntentId).trim().slice(0, 120) : undefined,
        status: row.status ? String(row.status).trim().slice(0, 80) : undefined,
      }
    })
    .filter((payment) => payment.amount > 0)
}

async function createBookingSession(
  sql: ReturnType<typeof neon>,
  env: Env,
  request: Request,
  payload: PublicBookingPayload,
) {
  const deviceId = String(payload.device_id || '').trim()
  const startedAt = Number(payload.started_at)
  const elapsedMs = Date.now() - startedAt
  const botField = String(payload.website || '').trim()

  if (botField) throw new ApiHttpError('Unable to confirm this appointment. Please call us to schedule service.', 400)
  if (!/^[a-z0-9_-]{12,160}$/i.test(deviceId)) {
    throw new ApiHttpError('Unable to verify this booking session. Please refresh and try again.', 400)
  }
  if (!Number.isFinite(startedAt) || elapsedMs < 4000) {
    throw new ApiHttpError('Please review the appointment details and try again.', 400)
  }

  const deviceHash = await sha256Hex(deviceId)
  const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('x-forwarded-for') || 'unknown'
  const ipHash = await sha256Hex(ip)
  const turnstile = await verifyTurnstile(env, payload.turnstile_token, ip)
  const risk = await calculateBookingRisk(sql, {
    deviceHash,
    ipHash,
    phone: null,
    address: null,
    turnstile,
    elapsedMs,
  })

  if (risk.decision === 'BLOCK') {
    await recordBookingRiskEvent(sql, null, null, 'blocked_start', risk)
    throw new ApiHttpError('We could not automatically confirm this appointment. Please call us to schedule service.', 429)
  }

  const sessionId = crypto.randomUUID()
  await sql.query(
    `insert into booking_sessions (
       id, device_hash, ip_hash, user_agent, country, asn, ray_id, referrer, source,
       started_at, turnstile_success, turnstile_error, risk_score, risk_decision, risk_reasons
     )
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, to_timestamp($10 / 1000.0), $11, $12, $13, $14, $15::jsonb)`,
    [
      sessionId,
      deviceHash,
      ipHash,
      (request.headers.get('User-Agent') || '').slice(0, 300),
      String(request.cf?.country || ''),
      String(request.cf?.asn || ''),
      request.headers.get('CF-Ray') || '',
      String(payload.referrer || request.headers.get('Referer') || '').slice(0, 500),
      String(payload.source || '').slice(0, 120),
      startedAt,
      turnstile.success,
      turnstile.error || null,
      risk.score,
      risk.decision,
      JSON.stringify(risk.reasons),
    ],
  )

  await recordBookingRiskEvent(sql, sessionId, null, 'started', risk)

  return {
    sessionId,
    riskScore: risk.score,
    decision: risk.decision,
  }
}

async function sendBookingOtp(
  sql: ReturnType<typeof neon>,
  env: Env,
  payload: { sessionId?: string; phone?: string; sms_domain?: string },
) {
  const sessionId = String(payload.sessionId || '').trim()
  const phone = normalizeSmsPhone(payload.phone) || normalizePhone(payload.phone)
  if (!sessionId || !phone) throw new ApiHttpError('Valid booking session and phone number are required', 400)
  if (!isSmsConfigured(env)) throw new ApiHttpError('SMS verification is not configured yet', 503)

  const sessions = (await sql.query(
    `select id, device_hash, ip_hash, phone, phone_verified_at, risk_score, risk_decision, risk_reasons
     from booking_sessions
     where id = $1 and created_at > now() - interval '30 minutes'
     limit 1`,
    [sessionId],
  )) as BookingSession[]
  const session = sessions[0]
  if (!session) throw new ApiHttpError('Booking session expired. Please refresh and try again.', 401)

  const phoneHash = await sha256Hex(phone)
  const otpLimit = await countRows(
    sql,
    `select count(*)::int as count
     from booking_sms_challenges
     where phone = $1 and created_at > now() - interval '10 minutes'`,
    [phone],
  )
  const deviceOtpLimit = await countRows(
    sql,
    `select count(*)::int as count
     from booking_sms_challenges
     join booking_sessions on booking_sessions.id = booking_sms_challenges.session_id
     where booking_sessions.device_hash = $1
       and booking_sms_challenges.created_at > now() - interval '1 hour'`,
    [session.device_hash],
  )

  if (otpLimit >= 2 || deviceOtpLimit >= 5) {
    await recordBookingRiskEvent(sql, sessionId, null, 'otp_rate_limited', {
      score: 75,
      decision: 'BLOCK',
      reasons: ['Too many SMS verification requests.'],
    })
    throw new ApiHttpError('Too many SMS requests. Please try again later or call us to schedule service.', 429)
  }

  const challengeId = crypto.randomUUID()
  const code = createSmsCode()
  const useTwilioVerify = isTwilioVerifyConfigured(env)
  const codeHash = useTwilioVerify ? 'twilio-verify' : await hashSmsCode(challengeId, code)

  await sql.query(
    `insert into booking_sms_challenges (id, session_id, code_hash, phone, expires_at)
     values ($1, $2, $3, $4, now() + interval '10 minutes')`,
    [challengeId, sessionId, codeHash, phone],
  )
  await sql.query('update booking_sessions set phone = $1, updated_at = now() where id = $2', [phone, sessionId])

  try {
    if (useTwilioVerify) {
      await sendTwilioVerifyCode(env, phone)
    } else {
      await sendSmsCode(env, phone, code, normalizeSmsDomain(payload.sms_domain))
    }
  } catch (error) {
    await sql.query(
      `update booking_sessions
       set phone = $1, phone_verified_at = now(), updated_at = now()
       where id = $2`,
      [phone, sessionId],
    )
    await recordBookingRiskEvent(sql, sessionId, null, 'otp_send_failed_bypass', {
      score: 50,
      decision: 'REVIEW',
      reasons: [
        'SMS provider could not send the booking verification code.',
        error instanceof Error ? error.message : 'Unknown SMS provider error.',
      ],
    })

    return {
      challengeId,
      maskedPhone: maskPhone(phone),
      expiresInSeconds: 0,
      smsUnavailable: true,
    }
  }

  await recordBookingRiskEvent(sql, sessionId, null, 'otp_sent', {
    score: session.risk_score,
    decision: session.risk_decision,
    reasons: [`Phone hash ${phoneHash.slice(0, 8)} queued for verification.`],
  })

  return {
    challengeId,
    maskedPhone: maskPhone(phone),
    expiresInSeconds: 600,
  }
}

async function verifyBookingOtp(
  sql: ReturnType<typeof neon>,
  env: Env,
  payload: { sessionId?: string; challengeId?: string; code?: string },
) {
  const sessionId = String(payload.sessionId || '').trim()
  const challengeId = String(payload.challengeId || '').trim()
  const code = String(payload.code || '').trim()

  if (!sessionId || !challengeId || !/^\d{6}$/.test(code)) {
    throw new ApiHttpError('Valid 6 digit code is required', 400)
  }

  const rows = (await sql.query(
    `select booking_sms_challenges.id, booking_sms_challenges.code_hash, booking_sms_challenges.phone,
            booking_sms_challenges.attempts, booking_sessions.id as session_id
     from booking_sms_challenges
     join booking_sessions on booking_sessions.id = booking_sms_challenges.session_id
     where booking_sms_challenges.id = $1
       and booking_sms_challenges.session_id = $2
       and booking_sms_challenges.used_at is null
       and booking_sms_challenges.expires_at > now()
     limit 1`,
    [challengeId, sessionId],
  )) as Array<{ id: string; code_hash: string; phone: string; attempts: number; session_id: string }>

  const row = rows[0]
  if (!row) throw new ApiHttpError('Invalid or expired code', 401)
  if (row.attempts >= 5) throw new ApiHttpError('Too many code attempts. Please request a new code.', 429)

  await sql.query('update booking_sms_challenges set attempts = attempts + 1 where id = $1', [challengeId])

  if (row.code_hash === 'twilio-verify') {
    await verifyTwilioCode(env, row.phone, code)
  } else if (row.code_hash !== (await hashSmsCode(challengeId, code))) {
    throw new ApiHttpError('Invalid or expired code', 401)
  }

  await sql.query('update booking_sms_challenges set used_at = now() where id = $1', [challengeId])
  await sql.query(
    `update booking_sessions
     set phone = $1, phone_verified_at = now(), updated_at = now()
     where id = $2`,
    [row.phone, sessionId],
  )
  await recordBookingRiskEvent(sql, sessionId, null, 'phone_verified', {
    score: 0,
    decision: 'ACCEPT',
    reasons: ['Phone ownership verified by SMS OTP.'],
  })
}

async function requireVerifiedBookingSession(sql: ReturnType<typeof neon>, payload: PublicBookingPayload) {
  const sessionId = String(payload.session_id || '').trim()
  if (!sessionId) throw new ApiHttpError('Verified booking session is required', 401)

  const rows = (await sql.query(
    `select id, device_hash, ip_hash, phone, phone_verified_at, risk_score, risk_decision, risk_reasons
     from booking_sessions
     where id = $1 and created_at > now() - interval '45 minutes'
     limit 1`,
    [sessionId],
  )) as BookingSession[]
  const session = rows[0]
  if (!session) throw new ApiHttpError('Booking session expired. Please refresh and try again.', 401)

  const phone = normalizeSmsPhone(payload.phone) || normalizePhone(payload.phone)
  if (!phone) {
    throw new ApiHttpError('Valid phone number is required', 400)
  }
  await sql.query('update booking_sessions set phone = $1, updated_at = now() where id = $2', [phone, sessionId])

  return session
}

async function normalizePublicBooking(
  sql: ReturnType<typeof neon>,
  payload: PublicBookingPayload,
  session: BookingSession,
  photos: PublicBookingPhoto[],
): Promise<JobPayload> {
  const customer = String(payload.customer || '').trim()
  const phone = normalizeSmsPhone(payload.phone) || normalizePhone(payload.phone)
  const email = normalizeEmail(payload.email || undefined)
  const address = String(payload.address || '').trim()
  const appliance = String(payload.appliance || '').trim()
  const issue = String(payload.issue || '').trim()
  const modelPhotoNames = Array.isArray(payload.model_photo_names)
    ? payload.model_photo_names.map((name) => String(name || '').trim()).filter(Boolean).slice(0, 8)
    : []
  const serviceDate = String(payload.service_date || '').trim()
  const serviceWindow = String(payload.service_window || '').trim()
  const lat = Number(payload.lat)
  const lng = Number(payload.lng)

  if (!customer) throw new ApiHttpError('Customer name is required', 400)
  if (!phone) throw new ApiHttpError('Valid phone number is required', 400)
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiHttpError('Valid email is required', 400)
  if (address.length < 6) throw new ApiHttpError('Service address is required', 400)
  if (!bookingServices().includes(appliance)) throw new ApiHttpError('Valid service is required', 400)
  if (!issue) throw new ApiHttpError('Problem description is required', 400)
  if (!modelPhotoNames.length) throw new ApiHttpError('Model number sticker photo is required', 400)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(serviceDate)) throw new ApiHttpError('Valid appointment date is required', 400)
  if (!bookingWindows().includes(serviceWindow)) throw new ApiHttpError('Valid appointment time is required', 400)

  const risk = await calculateBookingRisk(sql, {
    deviceHash: session.device_hash,
    ipHash: session.ip_hash,
    phone,
    address,
    turnstile: { success: true },
    elapsedMs: 10000,
  })
  const combinedRisk = {
    score: Math.max(risk.score, session.risk_score),
    decision: highestRiskDecision(risk.decision, session.risk_decision),
    reasons: [...normalizeRiskReasons(session.risk_reasons), ...risk.reasons],
  }

  await sql.query(
    `update booking_sessions
     set risk_score = $1, risk_decision = $2, risk_reasons = $3::jsonb, updated_at = now()
     where id = $4`,
    [combinedRisk.score, combinedRisk.decision, JSON.stringify(combinedRisk.reasons), session.id],
  )
  await recordBookingRiskEvent(sql, session.id, null, 'scored_submit', combinedRisk)

  if (combinedRisk.decision === 'BLOCK') {
    throw new ApiHttpError('We could not automatically confirm this appointment. Please call us to schedule service.', 429)
  }

  const bookingIssue = issue

  return {
    id: createJobId(),
    created_by_user_id: null,
    booking_source: normalizeBookingSource(payload.booking_source) || 'website',
    customer,
    phone,
    email,
    address,
    appliance,
    issue: combinedRisk.decision === 'REVIEW'
      ? `Suspicious lead - manual confirmation required. ${combinedRisk.reasons.join(' ')} ${bookingIssue}`.slice(0, 1200)
      : bookingIssue,
    details: '',
    job_text: '',
    service_date: serviceDate,
    service_window: serviceWindow,
    status: combinedRisk.decision === 'REVIEW' ? 'new' : 'scheduled',
    invoice: 0,
    paid: false,
    finance_items: [],
    payments: [],
    model_photo_attachments: photos,
    lat: Number.isFinite(lat) ? lat : 39.7684,
    lng: Number.isFinite(lng) ? lng : -86.1581,
  }
}

function bookingServices() {
  return ['Dryer repair', 'Washer repair', 'Dishwasher repair', 'Oven repair', 'Refrigerator repair']
}

function bookingWindows() {
  return ['9:00 AM - 11:00 AM', '11:00 AM - 1:00 PM', '1:00 PM - 3:00 PM', '3:00 PM - 5:00 PM']
}

function normalizeServiceWindowValue(value: unknown) {
  const text = String(value || '').trim()
  if (!text) return ''

  const compact = text.replace(/\s+/g, '').replace(/[–—]/g, '-').toLowerCase()
  const normalized = bookingWindows().find((window) => window.replace(/\s+/g, '').toLowerCase() === compact) || text
  const intervals = parseServiceWindows(normalized)
  return intervals.length ? intervals.join('; ') : normalized
}

function isActiveBookingStatus(value: unknown) {
  const status = String(value || '').trim().toLowerCase()
  return status !== 'complete' && status !== 'canceled'
}

const publicBookingLeadTimeMinutes = 120
const businessTimeZone = 'America/Indianapolis'

function getLeadTimeUnavailableBookingWindows(date: string) {
  return bookingWindows().filter((window) => !isPublicBookingWindowInLeadTime(date, window))
}

function requirePublicBookingLeadTime(date: string, window: string) {
  if (!isPublicBookingWindowInLeadTime(date, window)) {
    throw new ApiHttpError('Please choose a time at least 2 hours from now.', 409)
  }
}

function isPublicBookingWindowInLeadTime(date: string, window: string) {
  const normalizedDate = normalizeServiceDateValue(date)
  const now = businessNow()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalizedDate)) return false
  if (normalizedDate < now.date) return false
  if (normalizedDate > now.date) return true

  const startMinutes = bookingWindowStartMinutes(window)
  if (startMinutes === null) return false
  return startMinutes - now.minutes >= publicBookingLeadTimeMinutes
}

function bookingWindowStartMinutes(window: string) {
  const normalizedWindow = normalizeServiceWindowValue(window)
  const match = normalizedWindow.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)/i)
  if (!match) return null

  let hour = Number(match[1])
  if (match[3].toUpperCase() === 'PM' && hour !== 12) hour += 12
  if (match[3].toUpperCase() === 'AM' && hour === 12) hour = 0
  return hour * 60 + Number(match[2])
}

function businessNow() {
  const parts = new Intl.DateTimeFormat('en-US', {
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
    minute: '2-digit',
    month: '2-digit',
    timeZone: businessTimeZone,
    year: 'numeric',
  }).formatToParts(new Date())
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value || ''
  return {
    date: `${part('year')}-${part('month')}-${part('day')}`,
    minutes: Number(part('hour')) * 60 + Number(part('minute')),
  }
}

async function getBookedBookingWindows(sql: ReturnType<typeof neon>, date: string, excludeJobId = '', exact = false) {
  const jobRows = (await sql.query(
    `select distinct service_window
     from jobs
     where left(service_date::text, 10) = $1
       and coalesce(status, '') not in ('complete', 'canceled')
       and ($2 = '' or id <> $2)
     order by service_window asc`,
    [date, excludeJobId],
  )) as Array<{ service_window: string }>

  const blockRows = (await sql.query(
    `select service_window, all_day
     from availability_blocks
     where blocked_date = $1`,
    [date],
  )) as Array<{ service_window: string | null; all_day: boolean }>

  const windows = new Set(
    jobRows
      .flatMap((row) => parseServiceWindows(normalizeServiceWindowValue(row.service_window))),
  )
  for (const row of blockRows) {
    if (row.all_day) {
      windows.add('12:00 AM - 11:59 PM')
    } else if (row.service_window) {
      const window = normalizeServiceWindowValue(row.service_window)
      parseServiceWindows(window).forEach(interval => windows.add(interval))
    }
  }

  return exact ? [...windows] : bookingWindows().filter(window => [...windows].some(busy => serviceWindowsOverlap(window, busy)))
}

async function saveAvailabilityBlocks(
  sql: ReturnType<typeof neon>,
  user: AuthUser,
  payload: {
    blocked_date?: string
    service_windows?: string[]
    all_day?: boolean
    reason?: string
  },
) {
  const date = String(payload.blocked_date || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ApiHttpError('Valid time off date is required', 400)

  const allDay = Boolean(payload.all_day)
  const reason = String(payload.reason || 'Time off').trim().slice(0, 120)
  const windows = allDay ? [null] : [...new Set((payload.service_windows || []).map((window) => parseServiceWindows(window).join('; ')))]

  if (!allDay && (!windows.length || windows.some((window) => !window || parseServiceWindows(window).length !== 1))) {
    throw new ApiHttpError('Choose at least one valid time off slot', 400)
  }

  const saved: AvailabilityBlockPayload[] = []
  for (const window of windows) {
    const rows = (await sql.query(
      `insert into availability_blocks (id, blocked_date, service_window, all_day, reason, created_by_user_id)
       values ($1, $2, $3, $4, $5, $6)
       on conflict do nothing
       returning id, blocked_date, service_window, all_day, reason, created_at`,
      [crypto.randomUUID(), date, window, allDay, reason || null, user.id],
    )) as AvailabilityBlockPayload[]
    if (rows[0]) saved.push(rows[0])
  }

  if (saved.length) return saved

  const existing = (await sql.query(
    `select id, blocked_date, service_window, all_day, reason, created_at
     from availability_blocks
     where blocked_date = $1 and (all_day = $2 or service_window = any($3::text[]))
     order by all_day desc, service_window asc`,
    [date, allDay, windows],
  )) as AvailabilityBlockPayload[]
  return existing
}

function normalizeAvailabilityBlock(block: AvailabilityBlockPayload) {
  return {
    ...block,
    blocked_date: normalizeServiceDateValue(block.blocked_date),
  }
}

async function requireAvailableBookingWindow(sql: ReturnType<typeof neon>, date: string, window: string, excludeJobId = '') {
  const bookedWindows = await getBookedBookingWindows(sql, date, excludeJobId, true)
  if (parseServiceWindows(window).some(selected => bookedWindows.some(busy => serviceWindowsOverlap(selected, busy)))) {
    throw new ApiHttpError('This appointment time is already booked. Please choose another time.', 409)
  }
}

async function verifyTurnstile(env: Env, token?: string, remoteIp?: string) {
  if (!env.TURNSTILE_SECRET_KEY) {
    return { success: false, error: 'Turnstile is not configured.' }
  }

  if (!token) {
    return { success: false, error: 'Turnstile token is missing.' }
  }

  const body = new URLSearchParams({
    secret: env.TURNSTILE_SECRET_KEY,
    response: token,
  })
  if (remoteIp && remoteIp !== 'unknown') body.set('remoteip', remoteIp)

  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body,
  })
  const result = (await response.json().catch(() => ({}))) as {
    success?: boolean
    'error-codes'?: string[]
  }

  return {
    success: Boolean(response.ok && result.success),
    error: result['error-codes']?.join(', ') || (response.ok ? '' : 'Turnstile verification failed.'),
  }
}

async function calculateBookingRisk(
  sql: ReturnType<typeof neon>,
  {
    deviceHash,
    ipHash,
    phone,
    address,
    turnstile,
    elapsedMs,
  }: {
    deviceHash: string
    ipHash: string
    phone: string | null
    address: string | null
    turnstile: { success: boolean; error?: string }
    elapsedMs: number
  },
) {
  let score = 0
  const reasons: string[] = []

  if (!turnstile.success) {
    score += 25
    reasons.push(turnstile.error || 'Turnstile verification was not completed.')
  }

  if (elapsedMs < 10000) {
    score += 15
    reasons.push('Booking form was submitted unusually fast.')
  }

  const recentIpBookings = await countRows(
    sql,
    `select count(*)::int as count
     from booking_sessions
     where ip_hash = $1 and created_at > now() - interval '1 hour'`,
    [ipHash],
  )
  if (recentIpBookings >= 3) {
    score += 20
    reasons.push('Multiple booking attempts came from the same network recently.')
  }

  const recentDeviceSessions = await countRows(
    sql,
    `select count(*)::int as count
     from booking_sessions
     where device_hash = $1 and created_at > now() - interval '1 hour'`,
    [deviceHash],
  )
  if (recentDeviceSessions >= 5) {
    score += 25
    reasons.push('This device created too many booking sessions recently.')
  }

  if (phone) {
    const phonesFromDevice = await countDistinctRows(
      sql,
      `select count(distinct phone)::int as count
       from booking_sessions
       where device_hash = $1
         and phone is not null
         and created_at > now() - interval '24 hours'`,
      [deviceHash],
    )
    if (phonesFromDevice >= 3) {
      score += 30
      reasons.push('Several phone numbers were used from the same device.')
    }

    const phoneHash = await sha256Hex(phone)
    const phoneWatchlist = await watchlistAction(sql, 'phone', phoneHash)
    if (phoneWatchlist === 'block') {
      score += 80
      reasons.push('Phone number is blocked by the booking watchlist.')
    } else if (phoneWatchlist === 'review') {
      score += 35
      reasons.push('Phone number is on the booking watchlist.')
    }
  }

  if (address) {
    const addressHash = await sha256Hex(normalizeAddressForRisk(address))
    const addressWatchlist = await watchlistAction(sql, 'address', addressHash)
    if (addressWatchlist === 'block') {
      score += 80
      reasons.push('Service address is blocked by the booking watchlist.')
    } else if (addressWatchlist === 'review') {
      score += 30
      reasons.push('Service address is on the booking watchlist.')
    }

    const addressesFromDevice = await countDistinctRows(
      sql,
      `select count(distinct jobs.address)::int as count
       from jobs
       join booking_sessions on booking_sessions.job_id = jobs.id
       where booking_sessions.device_hash = $1
         and jobs.created_at > now() - interval '30 days'`,
      [deviceHash],
    )
    if (addressesFromDevice >= 5) {
      score += 25
      reasons.push('This device has submitted many service addresses.')
    }
  }

  const deviceWatchlist = await watchlistAction(sql, 'device', deviceHash)
  if (deviceWatchlist === 'block') {
    score += 80
    reasons.push('Device is blocked by the booking watchlist.')
  } else if (deviceWatchlist === 'review') {
    score += 35
    reasons.push('Device is on the booking watchlist.')
  }

  const ipWatchlist = await watchlistAction(sql, 'ip', ipHash)
  if (ipWatchlist === 'block') {
    score += 80
    reasons.push('Network is blocked by the booking watchlist.')
  } else if (ipWatchlist === 'review') {
    score += 35
    reasons.push('Network is on the booking watchlist.')
  }

  return {
    score,
    decision: riskDecision(score),
    reasons,
  }
}

async function countRows(sql: ReturnType<typeof neon>, query: string, values: unknown[]) {
  const rows = (await sql.query(query, values)) as Array<{ count: number | string }>
  return Number(rows[0]?.count || 0)
}

async function countDistinctRows(sql: ReturnType<typeof neon>, query: string, values: unknown[]) {
  return countRows(sql, query, values)
}

async function watchlistAction(sql: ReturnType<typeof neon>, kind: string, valueHash: string) {
  const rows = (await sql.query(
    `select action from booking_watchlist
     where kind = $1 and value_hash = $2
     limit 1`,
    [kind, valueHash],
  )) as Array<{ action: string }>
  const action = rows[0]?.action
  return action === 'block' || action === 'review' ? action : ''
}

function normalizeAddressForRisk(address: string) {
  return address.toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim()
}

function riskDecision(score: number): 'ACCEPT' | 'REVIEW' | 'BLOCK' {
  if (score >= 60) return 'BLOCK'
  if (score >= 30) return 'REVIEW'
  return 'ACCEPT'
}

function highestRiskDecision(
  first: 'ACCEPT' | 'REVIEW' | 'BLOCK',
  second: 'ACCEPT' | 'REVIEW' | 'BLOCK',
) {
  if (first === 'BLOCK' || second === 'BLOCK') return 'BLOCK'
  if (first === 'REVIEW' || second === 'REVIEW') return 'REVIEW'
  return 'ACCEPT'
}

function normalizeRiskReasons(value: string[] | string) {
  if (Array.isArray(value)) return value.map((reason) => String(reason)).filter(Boolean)
  try {
    const parsed = JSON.parse(value || '[]') as unknown
    return Array.isArray(parsed) ? parsed.map((reason) => String(reason)).filter(Boolean) : []
  } catch {
    return []
  }
}

function requireMatchingBookingReceipt(rows: Record<string, unknown>[], receipt: BookingReceipt): JobPayload {
  const row = rows[0]
  if (rows.length !== 1 || row.request_id !== receipt.requestId || row.session_id !== receipt.sessionId ||
      row.payload_hash !== receipt.payloadHash || !row.job) {
    throw new ApiHttpError('Booking request already used or expired. Reopen the booking before changing its details.', 409)
  }
  return row.job as JobPayload
}

async function recordBookingRiskEvent(
  sql: ReturnType<typeof neon>,
  sessionId: string | null,
  jobId: string | null,
  event: string,
  risk: { score: number; decision: 'ACCEPT' | 'REVIEW' | 'BLOCK'; reasons: string[] },
) {
  await sql.query(
    `insert into booking_risk_events (id, session_id, job_id, event, risk_score, decision, reasons)
     values ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [crypto.randomUUID(), sessionId, jobId, event, risk.score, risk.decision, JSON.stringify(risk.reasons)],
  )
}

function cleanFinanceId(value: unknown, prefix: string) {
  const id = String(value || '').trim()
  if (/^[a-z0-9_-]{6,80}$/i.test(id)) return id
  return `${prefix}-${crypto.randomUUID()}`
}

function validIsoDate(value: unknown) {
  const text = String(value || '')
  const date = new Date(text)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function normalizeServiceDateValue(value: unknown) {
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

function normalizeJobForResponse<T extends { service_date?: unknown; service_window?: unknown; address?: unknown; issue?: unknown; finance_items?: FinanceItemPayload[] }>(job: T, includeBasePrices = false): T {
  return {
    ...job,
    ...(typeof job.address === 'string' ? { address: singleZipAddress(job.address) } : {}),
    ...(typeof job.issue === 'string' ? { issue: customerDescription(job.issue) } : {}),
    ...(Array.isArray(job.finance_items) && !includeBasePrices ? {
      finance_items: job.finance_items.map((item) => {
        const visible = { ...item }
        delete visible.baseUnitPriceCents
        return visible
      }),
    } : {}),
    service_date: normalizeServiceDateValue(job.service_date),
    service_window: normalizeServiceWindowValue(job.service_window),
  }
}

function normalizeStripeAmount(value: unknown) {
  const amount = Number(value)
  if (!Number.isInteger(amount) || amount < 50) {
    throw new ApiHttpError('Payment amount must be at least $0.50', 400)
  }
  return amount
}

function dollarsToCents(value: number) {
  return Math.round(Number(value || 0) * 100)
}

function stripeCurrency(env: Env, requested?: string) {
  const value = (requested || env.STRIPE_CURRENCY || 'usd').trim().toLowerCase()
  if (!/^[a-z]{3}$/.test(value)) throw new ApiHttpError('Valid currency is required', 400)
  return value
}

async function requireJobAccess(sql: ReturnType<typeof neon>, user: AuthUser, jobId?: string) {
  const id = (jobId || '').trim()
  if (!id) throw new ApiHttpError('Job is required', 400)

  const rows =
    user.role === 'owner'
      ? await sql.query('select * from jobs where id = $1 limit 1', [id])
      : await sql.query('select * from jobs where id = $1 and created_by_user_id = $2 limit 1', [id, user.id])
  const job = rows[0] as JobPayload | undefined
  if (!job) throw new ApiHttpError('Job not found', 404)
  return job
}

async function ensureJobAttachmentsTable(sql: ReturnType<typeof neon>) {
  await sql.query(`
    create table if not exists job_attachments (
      id uuid primary key default gen_random_uuid(),
      job_id text not null references jobs(id) on delete cascade,
      object_key text not null unique,
      thumbnail_key text unique,
      original_filename text,
      display_name text,
      mime_type text not null,
      kind text not null check (kind in ('image', 'video', 'document')),
      size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 104857600),
      width integer check (width is null or width > 0),
      height integer check (height is null or height > 0),
      duration_ms integer check (duration_ms is null or duration_ms >= 0),
      uploaded_by text references users(id) on delete set null,
      upload_status text not null default 'pending' check (upload_status in ('pending', 'ready', 'failed', 'deleted')),
      checksum text,
      idempotency_key text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      deleted_at timestamptz,
      unique (job_id, uploaded_by, idempotency_key)
    )
  `)
  await sql.query('alter table job_attachments add column if not exists hidden_at timestamptz')
  await sql.query(`
    create index if not exists job_attachments_job_active_idx
    on job_attachments(job_id, created_at desc)
    where deleted_at is null and upload_status <> 'deleted'
  `)
  await sql.query(`
    create index if not exists job_attachments_pending_cleanup_idx
    on job_attachments(created_at)
    where upload_status = 'pending'
  `)
  await sql.query(`
    create index if not exists job_attachments_uploaded_by_idx
    on job_attachments(uploaded_by)
  `)
}

async function requireAttachmentAccess(sql: ReturnType<typeof neon>, user: AuthUser, attachmentId: string) {
  const id = String(attachmentId || '').trim()
  if (!id) throw new ApiHttpError('Attachment is required', 400)

  const rows = (await sql.query(
    user.role === 'owner'
      ? `select job_attachments.*
         from job_attachments
         join jobs on jobs.id = job_attachments.job_id
         where job_attachments.id = $1
         limit 1`
      : `select job_attachments.*
         from job_attachments
         join jobs on jobs.id = job_attachments.job_id
         where job_attachments.id = $1 and jobs.created_by_user_id = $2
         limit 1`,
    user.role === 'owner' ? [id] : [id, user.id],
  )) as JobAttachmentPayload[]
  const attachment = rows[0]
  if (!attachment) throw new ApiHttpError('Attachment not found', 404)
  return attachment
}

function sanitizeAttachmentDisplayName(value: unknown) {
  const displayName = String(value || '')
    .replace(/[^\x20-\x7E]/g, '')
    .trim()
    .slice(0, 180)
  return displayName || 'Mobile upload'
}

function normalizeAttachmentUploadRequest(payload: Record<string, unknown>) {
  try {
    return normalizeAttachmentUploadInput(payload)
  } catch (error) {
    throw new ApiHttpError(error instanceof Error ? error.message : 'Attachment upload request is invalid', 400)
  }
}

function legacyAttachmentRecords(attachments: unknown) {
  return Array.isArray(attachments) ? attachments.filter((attachment) => attachment && typeof attachment === 'object') : []
}

function requireAttachmentBelongsToJob(attachment: JobAttachmentPayload, jobId: string) {
  if (attachment.job_id !== jobId) throw new ApiHttpError('Attachment not found', 404)
}

function requireR2AttachmentsEnabled(env: Env) {
  if (env.ATTACHMENTS_R2_ENABLED !== 'true') {
    throw new ApiHttpError('Attachments storage is not enabled', 503)
  }
}

async function createAttachmentUploadUrl(env: Env, objectKey: string, contentType: string) {
  const signer = requireR2SignerEnv(env)
  return createR2PresignedUrl({
    ...signer,
    key: objectKey,
    method: 'PUT',
    expiresSeconds: attachmentUploadUrlTtlSeconds,
    headers: {
      'Content-Type': contentType,
    },
  })
}

async function createAttachmentViewUrl(env: Env, objectKey: string) {
  const signer = requireR2SignerEnv(env)
  return createR2PresignedUrl({
    ...signer,
    key: objectKey,
    method: 'GET',
    expiresSeconds: attachmentViewUrlTtlSeconds,
  })
}

async function headAttachmentObject(env: Env, objectKey: string) {
  if (env.ATTACHMENTS_BUCKET) {
    const object = await env.ATTACHMENTS_BUCKET.head(objectKey)
    if (!object) throw new ApiHttpError('Uploaded attachment was not found in storage', 409)
    return object.size
  }

  const signer = requireR2SignerEnv(env)
  const url = await createR2PresignedUrl({
    ...signer,
    key: objectKey,
    method: 'HEAD',
    expiresSeconds: 60,
  })
  const response = await fetch(url, { method: 'HEAD' })
  if (response.status === 404) throw new ApiHttpError('Uploaded attachment was not found in storage', 409)
  if (!response.ok) throw new ApiHttpError('Unable to verify uploaded attachment', 502)
  const size = Number(response.headers.get('Content-Length') || 0)
  return Number.isFinite(size) && size > 0 ? size : null
}

async function readAttachmentSignatureBytes(env: Env, objectKey: string) {
  if (env.ATTACHMENTS_BUCKET) {
    const object = await env.ATTACHMENTS_BUCKET.get(objectKey, { range: { offset: 0, length: 512 } })
    if (!object) throw new ApiHttpError('Uploaded attachment was not found in storage', 409)
    return new Uint8Array(await object.arrayBuffer())
  }

  const signer = requireR2SignerEnv(env)
  const url = await createR2PresignedUrl({
    ...signer,
    key: objectKey,
    method: 'GET',
    expiresSeconds: 60,
  })
  const response = await fetch(url, { headers: { Range: 'bytes=0-511' } })
  if (!response.ok) throw new ApiHttpError('Unable to inspect uploaded attachment', 502)
  return new Uint8Array(await response.arrayBuffer())
}

async function copyAttachmentObject(env: Env, fromKey: string, toKey: string, contentType: string) {
  if (!env.ATTACHMENTS_BUCKET) throw new ApiHttpError('R2 bucket binding is not configured', 503)
  const object = await env.ATTACHMENTS_BUCKET.get(fromKey)
  if (!object) throw new ApiHttpError('Uploaded attachment was not found in storage', 409)
  await env.ATTACHMENTS_BUCKET.put(toKey, object.body, {
    httpMetadata: { contentType },
    customMetadata: { source: 'alex-crm-attachment' },
  })
}

async function deleteAttachmentObject(env: Env, objectKey: string) {
  if (!env.ATTACHMENTS_BUCKET) throw new ApiHttpError('R2 bucket binding is not configured', 503)
  await env.ATTACHMENTS_BUCKET.delete(objectKey)
}

async function failPendingAttachment(sql: ReturnType<typeof neon>, env: Env, attachment: JobAttachmentPayload) {
  if (attachment.object_key.startsWith('pending/') && env.ATTACHMENTS_BUCKET) {
    await env.ATTACHMENTS_BUCKET.delete(attachment.object_key).catch(() => undefined)
  }
  await sql.query(
    `update job_attachments
     set upload_status = 'failed', updated_at = now()
     where id = $1 and upload_status = 'pending'`,
    [attachment.id],
  )
}

async function moveAttachmentObjectToDeletedPrefix(env: Env, attachment: JobAttachmentPayload) {
  if (!attachment.object_key || attachment.object_key.startsWith('deleted/')) return
  const deletedKey = createDeletedAttachmentObjectKey(attachment.job_id, attachment.id, extensionFromObjectKey(attachment.object_key))
  await copyAttachmentObject(env, attachment.object_key, deletedKey, attachment.mime_type)
  const copiedSize = await headAttachmentObject(env, deletedKey)
  if (copiedSize !== Number(attachment.size_bytes)) {
    throw new ApiHttpError('Unable to verify deleted attachment retention copy', 502)
  }
  await deleteAttachmentObject(env, attachment.object_key)
}

async function retireJobAttachmentsForDeletedJob(sql: ReturnType<typeof neon>, env: Env, jobId: string) {
  const rows = (await sql.query(
    `select id, job_id, object_key, thumbnail_key, original_filename, display_name, mime_type, kind,
            size_bytes, width, height, duration_ms, uploaded_by, upload_status, checksum,
            idempotency_key, created_at, updated_at, deleted_at
     from job_attachments
     where job_id = $1 and deleted_at is null and upload_status = 'ready'`,
    [jobId],
  )) as JobAttachmentPayload[]

  for (const attachment of rows) {
    await moveAttachmentObjectToDeletedPrefix(env, attachment)
  }

  if (rows.length) {
    await sql.query(
      `update job_attachments
       set upload_status = 'deleted', deleted_at = coalesce(deleted_at, now()), updated_at = now()
       where job_id = $1 and deleted_at is null`,
      [jobId],
    )
  }
}

function requireR2SignerEnv(env: Env) {
  const accountId = String(env.R2_ACCOUNT_ID || '').trim()
  const accessKeyId = String(env.R2_ACCESS_KEY_ID || '').trim()
  const secretAccessKey = String(env.R2_SECRET_ACCESS_KEY || '').trim()
  const bucketName = String(env.R2_BUCKET_NAME || 'alex-crm-attachments-production').trim()
  if (!accountId || !accessKeyId || !secretAccessKey || !bucketName) {
    throw new ApiHttpError('R2 attachment signing is not configured', 503)
  }
  return { accountId, accessKeyId, secretAccessKey, bucketName }
}

async function invoiceOrderNumber(sql: ReturnType<typeof neon>, user: AuthUser, job: JobPayload) {
  const rows =
    user.role === 'owner'
      ? await sql.query('select id from jobs order by created_at asc, id asc')
      : await sql.query('select id from jobs where created_by_user_id = $1 order by created_at asc, id asc', [user.id])
  const index = (rows as Array<{ id: string }>).findIndex((row) => row.id === job.id)
  return index >= 0 ? formatOrderIndex(index + 1) : fallbackInvoiceNumber(job.id)
}

function requireStripeEnv(env: Env) {
  if (!env.STRIPE_SECRET_KEY) {
    throw new ApiHttpError('Stripe secret key is not configured', 503)
  }
  if (!env.STRIPE_TERMINAL_LOCATION_ID) {
    throw new ApiHttpError('Stripe Terminal location is not configured', 503)
  }
}

async function createStripeConnectionToken(env: Env) {
  requireStripeEnv(env)
  return stripePost<{ secret: string }>(env, '/v1/terminal/connection_tokens', new URLSearchParams())
}

async function handleStripeWebhook(request: Request, env: Env) {
  if (env.STRIPE_WEBHOOK_ENABLED !== 'true') {
    return json({ error: 'Stripe webhook processing is not enabled' }, request, env, 503)
  }
  if (!env.STRIPE_WEBHOOK_SECRET) {
    return json({ error: 'Stripe webhook secret is not configured' }, request, env, 503)
  }

  const signature = request.headers.get('stripe-signature') || ''
  const rawBody = await request.text()
  const verified = await verifyStripeWebhookSignature(rawBody, signature, env.STRIPE_WEBHOOK_SECRET)
  if (!verified) return json({ error: 'Invalid Stripe webhook signature' }, request, env, 400)

  const event = JSON.parse(rawBody) as { type?: string; data?: { object?: StripePaymentIntentResponse } }
  if (!event.type?.startsWith('payment_intent.')) {
    return json({ received: true, ignored: true }, request, env)
  }

  const intent = event.data?.object
  if (!intent?.id) return json({ received: true, ignored: true }, request, env)
  const sql = getSql(env)
  const rows = (await sql.query(
    `select * from stripe_payment_attempts where stripe_payment_intent_id = $1::text limit 1`,
    [intent.id],
  )) as StripePaymentAttemptRow[]
  const attempt = rows[0]
  if (!attempt) return json({ received: true, ignored: true }, request, env)
  validateStripeIntentMatchesAttempt(intent, attempt)

  if (['payment_intent.succeeded', 'payment_intent.payment_failed', 'payment_intent.canceled'].includes(event.type)) {
    const fullIntent = await retrieveStripePaymentIntent(env, intent.id)
    validateStripeIntentMatchesAttempt(fullIntent, attempt)
    if (fullIntent.status === 'succeeded') {
      const user = await systemUserForStripeAttempt(sql, attempt)
      await recordSucceededStripePaymentAttempt(sql, user, attempt, fullIntent, stripePaymentDetailsFromIntent(fullIntent))
    } else {
      // Only a freshly confirmed cancellation releases a Terminal reservation.
      await sql.query(
        `update stripe_payment_attempts
       set stripe_status = $2::text,
           internal_status = case
             when $2::text = 'canceled' then 'canceled'
             when $2::text in ('requires_payment_method', 'requires_confirmation', 'requires_capture', 'processing') then $2::text
             else internal_status
           end,
           failure_code = $3::text,
           failure_message = $4::text,
           canceled_at = case when $2::text = 'canceled' then coalesce(canceled_at, now()) else canceled_at end,
           updated_at = now()
       where stripe_payment_intent_id = $1::text
         and internal_status not in ('recorded', 'succeeded', 'reconciliation_required')`,
        [fullIntent.id, fullIntent.status || 'unknown', fullIntent.last_payment_error?.code || null, fullIntent.last_payment_error?.message || null],
      )
    }
  }

  return json({ received: true }, request, env)
}

async function systemUserForStripeAttempt(sql: ReturnType<typeof neon>, attempt: StripePaymentAttemptRow): Promise<AuthUser> {
  const rows = (await sql.query(
    `select id, email, name, provider, role, phone
     from users
     where id = $1::text
     limit 1`,
    [attempt.created_by || ''],
  )) as AuthUser[]
  const user = rows[0]
  if (user) return { ...user, role: normalizeRole(user.role) }
  return {
    id: attempt.created_by || 'stripe-webhook',
    email: 'stripe-webhook@alex.local',
    name: 'Stripe webhook',
    provider: 'stripe',
    role: 'owner',
  }
}

async function verifyStripeWebhookSignature(rawBody: string, signatureHeader: string, secret: string) {
  const timestamp = signatureHeader.match(/(?:^|,)t=([^,]+)/)?.[1]
  const signatures = [...signatureHeader.matchAll(/(?:^|,)v1=([^,]+)/g)].map((match) => match[1])
  if (!timestamp || signatures.length === 0) return false
  const timestampSeconds = Number(timestamp)
  if (!Number.isSafeInteger(timestampSeconds)) return false
  const toleranceSeconds = 300
  const nowSeconds = Math.floor(Date.now() / 1000)
  if (Math.abs(nowSeconds - timestampSeconds) > toleranceSeconds) return false

  const payload = `${timestamp}.${rawBody}`
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload))
  const expected = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return signatures.some((signature) => timingSafeEqual(signature, expected))
}

function timingSafeEqual(left: string, right: string) {
  if (left.length !== right.length) return false
  let mismatch = 0
  for (let index = 0; index < left.length; index += 1) {
    mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index)
  }
  return mismatch === 0
}

async function createStripePaymentIntent(
  env: Env,
  job: JobPayload,
  user: AuthUser,
  amount: number,
  currency: string,
) {
  requireStripeEnv(env)

  const body = new URLSearchParams({
    amount: String(amount),
    currency,
    capture_method: 'automatic',
    description: `Alex Appliance Repair ${job.id}`,
    'payment_method_types[]': 'card_present',
    'metadata[job_id]': job.id,
    'metadata[customer]': job.customer.slice(0, 120),
    'metadata[created_by_user_id]': job.created_by_user_id || '',
    'metadata[requested_by_user_id]': user.id,
  })

  return stripePost<{ id: string; client_secret: string }>(env, '/v1/payment_intents', body)
}

const STRIPE_ATTEMPTS_API_VERSION = '2026-07-29.dahlia'

async function createStripePaymentIntentForAttempt(
  env: Env,
  job: JobPayload,
  user: AuthUser,
  attempt: StripePaymentAttemptRow,
  input: StripePaymentAttemptInput,
) {
  requireStripeEnv(env)

  const body = new URLSearchParams({
    amount: String(input.amountCents),
    currency: input.currency,
    capture_method: 'automatic',
    description: `Alex Appliance Repair ${job.id}`,
    'payment_method_types[]': 'card_present',
    'metadata[job_id]': job.id,
    'metadata[payment_attempt_id]': attempt.id,
    'metadata[created_by_user_id]': job.created_by_user_id || '',
    'metadata[requested_by_user_id]': user.id,
  })

  return stripePost<StripePaymentIntentResponse>(
    env,
    '/v1/payment_intents',
    body,
    { idempotencyKey: input.idempotencyKey, apiVersion: STRIPE_ATTEMPTS_API_VERSION },
  )
}

async function retrieveStripePaymentIntent(env: Env, paymentIntentId: string) {
  return stripeGet<StripePaymentIntentResponse>(
    env,
    `/v1/payment_intents/${encodeURIComponent(paymentIntentId)}?expand[]=latest_charge.balance_transaction`,
    { apiVersion: STRIPE_ATTEMPTS_API_VERSION },
  )
}

async function cancelStripePaymentIntent(env: Env, paymentIntentId: string) {
  return stripePost<StripePaymentIntentResponse>(
    env,
    `/v1/payment_intents/${encodeURIComponent(paymentIntentId)}/cancel`,
    new URLSearchParams(),
    { apiVersion: STRIPE_ATTEMPTS_API_VERSION },
  )
}

async function stripePost<T>(
  env: Env,
  path: string,
  body: URLSearchParams,
  options: { idempotencyKey?: string; apiVersion?: string } = {},
) {
  if (!env.STRIPE_SECRET_KEY) {
    throw new ApiHttpError('Stripe secret key is not configured', 503)
  }

  const response = await fetch(`https://api.stripe.com${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      ...(options.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : {}),
      ...(options.apiVersion ? { 'Stripe-Version': options.apiVersion } : {}),
    },
    body,
  })

  const data = (await response.json().catch(() => ({}))) as T & { error?: { message?: string } }
  if (!response.ok) {
    throw new ApiHttpError(data.error?.message || 'Stripe request failed', response.status >= 500 ? 502 : 400)
  }
  return data
}

async function stripeAccountDiagnostics(env: Env) {
  if (!env.STRIPE_SECRET_KEY) throw new ApiHttpError('Stripe is not configured', 503)
  const results: { data: Record<string, unknown>; version: string | null }[] = []
  for (const path of ['/v1/account', '/v1/balance']) {
    const response = await fetch(`https://api.stripe.com${path}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` },
    }).catch(() => { throw new ApiHttpError('Stripe diagnostics unavailable', 502) })
    if (!response.ok) throw new ApiHttpError('Stripe diagnostics unavailable', 502)
    const data = await response.json().catch(() => null) as Record<string, unknown> | null
    if (!data) throw new ApiHttpError('Stripe diagnostics unavailable', 502)
    results.push({ data, version: response.headers.get('stripe-version') })
  }
  const [account, balance] = results
  if (typeof account.data.id !== 'string' || !/^acct_[a-zA-Z0-9]+$/.test(account.data.id)
    || typeof balance.data.livemode !== 'boolean') {
    throw new ApiHttpError('Stripe diagnostics unavailable', 502)
  }
  // Report an observed version only; never infer it from the Dashboard default.
  const version = account.version && account.version === balance.version
    && /^\d{4}-\d{2}-\d{2}(?:\.[a-z]+)?$/.test(account.version) ? account.version : 'unknown'
  return { accountId: account.data.id, livemode: balance.data.livemode, apiVersion: version }
}

async function stripeGet<T>(env: Env, path: string, options: { apiVersion?: string } = {}) {
  if (!env.STRIPE_SECRET_KEY) {
    throw new ApiHttpError('Stripe secret key is not configured', 503)
  }

  const response = await fetch(`https://api.stripe.com${path}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      ...(options.apiVersion ? { 'Stripe-Version': options.apiVersion } : {}),
    },
  })

  const data = (await response.json().catch(() => ({}))) as T & { error?: { message?: string } }
  if (!response.ok) {
    throw new ApiHttpError(data.error?.message || 'Stripe request failed', response.status >= 500 ? 502 : 400)
  }
  return data
}

async function seedApprovedOwners(sql: ReturnType<typeof neon>, env: Env) {
  const approvedEmails = parseApprovedEmails(env.APPROVED_EMAILS)
  if (!approvedEmails.length) return

  for (const email of approvedEmails) {
    const phone = approvedPhoneForEmail(email, env) || normalizePhone(env.OWNER_PHONE)
    await sql.query(
      `insert into approved_users (email, role, phone)
       values ($1, 'owner', $2)
       on conflict (email) do update set
         role = 'owner',
         phone = coalesce(excluded.phone, approved_users.phone)`,
      [email, phone],
    )
    await sql.query('update users set role = $1, phone = coalesce(phone, $2), updated_at = now() where email = $3', [
      'owner',
      phone,
      email,
    ])
  }
}

async function requireApprovedEmail(sql: ReturnType<typeof neon>, env: Env, email: string) {
  const approved = await findApprovedEmail(sql, env, email)
  if (approved) return approved

  throw new ApiHttpError('This email is not approved by the owner yet', 403)
}

async function findApprovedEmail(sql: ReturnType<typeof neon>, env: Env, email: string) {
  const rows = (await sql.query('select email, role, phone from approved_users where email = $1', [email])) as ApprovedUser[]
  const approved = rows[0]
  if (approved && !['owner','technician'].includes(approved.role)) return null
  if (approved) return { ...approved, role: normalizeRole(approved.role), phone: normalizePhone(approved.phone) }

  const ownerEmails = parseApprovedEmails(env.APPROVED_EMAILS)
  if (ownerEmails.includes(email)) return { email, role: 'owner' as const, phone: approvedPhoneForEmail(email, env) || normalizePhone(env.OWNER_PHONE) }

  return null
}

function requireOwner(user: AuthUser) {
  if (user.role !== 'owner') {
    throw new ApiHttpError('Owner access is required', 403)
  }
}

function normalizeRole(role: string): UserRole {
  return role === 'owner' ? 'owner' : 'technician'
}

function approvedPhoneForEmail(email: string, env: Env) {
  const pairs = (env.APPROVED_USER_PHONES || '')
    .split(',')
    .map((pair) => pair.trim())
    .filter(Boolean)

  for (const pair of pairs) {
    const separatorIndex = pair.indexOf(':')
    if (separatorIndex === -1) continue

    const pairEmail = normalizeEmail(pair.slice(0, separatorIndex))
    if (pairEmail === email) return normalizePhone(pair.slice(separatorIndex + 1))
  }

  return null
}

function parseApprovedEmails(value?: string) {
  return (value || '')
    .split(',')
    .map((email) => normalizeEmail(email))
    .filter(Boolean)
}

function createSmsCode() {
  const array = new Uint32Array(1)
  crypto.getRandomValues(array)
  return (array[0] % 1000000).toString().padStart(6, '0')
}

function hashSmsCode(challengeId: string, code: string) {
  return sha256Hex(`${challengeId}:${code}`)
}

function normalizeTrustedDeviceId(value?: string) {
  const id = (value || '').trim()
  return id.length >= 24 && id.length <= 160 ? id : null
}

function isSmsConfigured(env: Env) {
  return isTwilioVerifyConfigured(env) || Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM_PHONE)
}

function isTwilioVerifyConfigured(env: Env) {
  return Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_VERIFY_SERVICE_SID)
}

async function sendTwilioVerifyCode(env: Env, phone: string) {
  if (!isTwilioVerifyConfigured(env)) {
    throw new ApiHttpError('SMS verification is not configured yet', 503)
  }

  const response = await fetch(`https://verify.twilio.com/v2/Services/${env.TWILIO_VERIFY_SERVICE_SID}/Verifications`, {
    method: 'POST',
    headers: twilioHeaders(env),
    body: new URLSearchParams({
      To: phone,
      Channel: 'sms',
    }),
  })

  if (!response.ok) {
    const errorText = await response.text().catch(() => '')
    console.error('Twilio Verify send failed', response.status, errorText)
    throw new ApiHttpError('SMS code could not be sent', 502)
  }
}

async function verifyTwilioCode(env: Env, phone: string, code: string) {
  if (!isTwilioVerifyConfigured(env)) {
    throw new ApiHttpError('SMS verification is not configured yet', 503)
  }

  const response = await fetch(`https://verify.twilio.com/v2/Services/${env.TWILIO_VERIFY_SERVICE_SID}/VerificationCheck`, {
    method: 'POST',
    headers: twilioHeaders(env),
    body: new URLSearchParams({
      To: phone,
      Code: code,
    }),
  })

  if (!response.ok) {
    throw new ApiHttpError('Invalid or expired code', 401)
  }

  const result = (await response.json()) as { status?: string }
  if (result.status !== 'approved') {
    throw new ApiHttpError('Invalid or expired code', 401)
  }
}

function twilioHeaders(env: Env) {
  const accountSid = env.TWILIO_ACCOUNT_SID as string
  const authToken = env.TWILIO_AUTH_TOKEN as string
  return {
    Authorization: `Basic ${btoa(`${accountSid}:${authToken}`)}`,
    'Content-Type': 'application/x-www-form-urlencoded',
  }
}

function normalizeSmsDomain(value?: string) {
  const domain = String(value || '').trim().toLowerCase()
  if (domain === 'alex-repair.com' || domain === 'www.alex-repair.com') return 'alex-repair.com'
  if (domain === 'aleksappliancerepair.com' || domain === 'www.aleksappliancerepair.com') return 'aleksappliancerepair.com'
  return 'aleksappliancerepair.com'
}

async function sendSmsCode(env: Env, phone: string, code: string, smsDomain = 'aleksappliancerepair.com') {
  if (!isSmsConfigured(env)) {
    throw new ApiHttpError('SMS verification is not configured yet', 503)
  }

  const accountSid = env.TWILIO_ACCOUNT_SID as string
  const body = new URLSearchParams({
    To: phone,
    From: env.TWILIO_FROM_PHONE as string,
    Body: `Your Alex CRM code is ${code}. It expires in 10 minutes.\n\n@${smsDomain} #${code}`,
  })

  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
    method: 'POST',
    headers: twilioHeaders(env),
    body,
  })

  if (!response.ok) {
    const errorText = await response.text().catch(() => '')
    console.error('Twilio SMS failed', response.status, errorText)
    throw new ApiHttpError('SMS code could not be sent', 502)
  }
}

async function sendInvoiceEmail(
  env: Env,
  job: JobPayload,
  invoiceNumber?: string,
  { online, signature, dates }: {
    online?: { url: string; dueCents: number; deposit: boolean }
    signature?: InvoiceSignature
    dates?: InvoiceDates | null
  } = {},
) {
  const to = normalizeEmail(job.email || '')
  if (!to) throw new ApiHttpError('Client email is missing', 400)
  if (!env.RESEND_API_KEY || !env.INVOICE_FROM_EMAIL) {
    throw new ApiHttpError('Invoice email is not configured. Add RESEND_API_KEY and INVOICE_FROM_EMAIL secrets in Cloudflare.', 501)
  }

  const total = invoiceTotal(job)
  const paid = paymentsTotal(job.payments)
  const balance = Math.max(0, total - paid)
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: env.INVOICE_FROM_EMAIL,
      to,
      subject: `Alex Appliance Repair invoice ${job.id}`,
      html: `<p>Hello ${escapeHtml(job.customer)},</p><p>Your invoice from Alex Appliance Repair is attached.</p><p>Total: ${formatMoney(total)}<br>Paid: ${formatMoney(paid)}<br>Balance: ${formatMoney(balance)}</p>${online ? onlinePaymentEmailBlock(online) : ''}<p>Thank you for your business!</p>`,
      attachments: [
        {
          filename: `invoice-${job.id}.pdf`,
          content: createInvoicePdf(job, invoiceNumber, signature, dates),
        },
      ],
    }),
  })

  if (!response.ok) {
    const errorText = await response.text().catch(() => '')
    throw new ApiHttpError(`Invoice email failed: ${errorText}`, 502)
  }
}

function onlinePaymentEmailBlock(online: { url: string; dueCents: number; deposit: boolean }) {
  const url = escapeHtml(online.url)
  return `<p>${online.deposit ? `A payment of <strong>${usd(online.dueCents)}</strong> is requested now.` : 'You can pay this invoice online by card.'}</p>`
    + `<p><a href="${url}" style="display:inline-block;padding:14px 24px;border-radius:8px;background:#143a7b;color:#ffffff;font-weight:bold;text-decoration:none">Pay ${usd(online.dueCents)} online</a></p>`
    + `<p style="font-size:13px;color:#555555">Or open this link: <a href="${url}" style="word-break:break-all">${url}</a><br>Questions? Call (463) 248-8429.</p>`
}

function onlineInvoiceDeps(env: Env): OnlineInvoiceDeps {
  const sql = getSql(env)
  const attemptRow = (attempt: OnlineAttempt) => attempt as unknown as StripePaymentAttemptRow
  return {
    sql,
    env,
    currency: stripeCurrency(env),
    figures: async (jobId) => {
      const job = await loadFullJob(sql, jobId)
      const totalCents = moneyToCents(invoiceTotal(job))
      const items = normalizeFinanceItems(job.finance_items)
      return {
        customer: job.customer,
        email: normalizeEmail(job.email || ''),
        service: job.appliance,
        canceled: job.status === 'canceled',
        items: items.length
          ? items.map((item) => ({
              label: item.label || 'Service',
              description: item.description || '',
              quantity: item.quantity || 1,
              amountCents: item.lineTotalCents || 0,
            }))
          : [{ label: 'Service', description: '', quantity: 1, amountCents: totalCents }],
        totalCents,
        paidCents: moneyToCents(paymentsTotal(job.payments)),
        balanceCents: jobBalanceCents(job),
      }
    },
    reserve: async ({ createdBy, ...input }) => {
      const user: AuthUser = { id: createdBy || '', email: '', name: 'Online payment', provider: 'online_invoice', role: 'owner' }
      return (await reserveStripePaymentAttempt(sql, user, input)).attempt as unknown as OnlineAttempt & { idempotency_key: string }
    },
    createIntent: (body, idempotencyKey) => stripePost<StripePaymentIntentResponse>(
      env, '/v1/payment_intents', body, { idempotencyKey, apiVersion: STRIPE_ATTEMPTS_API_VERSION }),
    retrieveIntent: (id) => retrieveStripePaymentIntent(env, id),
    verify: async (attempt) => verifyStripePaymentAttempt(sql, env, await systemUserForStripeAttempt(sql, attemptRow(attempt)), attemptRow(attempt)),
    cancel: (attempt) => cancelStripePaymentAttempt(sql, env, attemptRow(attempt)),
    markFailed: (attemptId, error) => markStripeAttemptFailed(sql, attemptId, error),
  }
}

/** Closes abandoned payment pages, then tells the owner about new online payments. */
async function settleOnlineInvoices(env: Env) {
  if (!onlineInvoicesEnabled(env)) return
  try {
    await finishOnlinePayments(onlineInvoiceDeps(env), (notice) => announceOnlinePayment(env, notice))
    if (dispatchAllowed(env)) await safelyDispatchNestwise(getSql(env), env)
  } catch (error) {
    console.error('Online invoice maintenance failed', error instanceof Error ? error.message : 'unknown error')
  }
}

async function announceOnlinePayment(env: Env, notice: OnlinePaymentNotice) {
  const job = await loadFullJob(getSql(env), notice.jobId)
  const amount = usd(notice.amountCents)
  const title = notice.needsReview ? `Check online payment ${amount}` : `Paid online ${amount}`
  const body = `${job.customer} - ${job.appliance}, invoice #${notice.invoiceNumber}`
  const results = await Promise.allSettled([
    sendJobPush(env, { job, title, body, event: 'paid' }),
    sendOnlinePaymentEmail(env, title, body, notice.needsReview),
  ])
  if (results.some((result) => result.status === 'rejected')) console.error('Online payment notice was only partly delivered')
}

async function sendOnlinePaymentEmail(env: Env, title: string, body: string, needsReview: boolean) {
  const to = normalizeEmail(env.BOOKING_NOTIFY_EMAIL || 'alexeasyrepair@gmail.com')
  if (!env.RESEND_API_KEY || !env.INVOICE_FROM_EMAIL || !to) return
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.INVOICE_FROM_EMAIL,
      to,
      subject: `${title}: ${body}`,
      html: `<p><strong>${escapeHtml(title)}</strong></p><p>${escapeHtml(body)}</p><p>${needsReview
        ? 'Stripe has the money, but the order changed while the client was paying, so the CRM did not add it to the order. Compare the order with Stripe before ordering parts.'
        : 'The payment is recorded in the order. You can order the part.'}</p>`,
    }),
  })
  if (!response.ok) throw new Error('Online payment email was not accepted')
}

async function sendPublicBookingEmail(env: Env, job: JobPayload, photos: PublicBookingPhoto[]) {
  if (!env.RESEND_API_KEY || !env.INVOICE_FROM_EMAIL) {
    console.error('Public booking email is not configured: missing RESEND_API_KEY or INVOICE_FROM_EMAIL')
    return
  }

  const to = normalizeEmail(env.BOOKING_NOTIFY_EMAIL || 'alexeasyrepair@gmail.com')
  if (!to) {
    console.error('Public booking email recipient is invalid')
    return
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: env.INVOICE_FROM_EMAIL,
      to,
      subject: `New booking: ${job.customer} - ${job.appliance}`,
      html: [
        `<p><strong>New booking from Alex Appliance Repair website</strong></p>`,
        `<p><strong>Customer:</strong> ${escapeHtml(job.customer)}<br>`,
        `<strong>Phone:</strong> ${escapeHtml(job.phone)}<br>`,
        `<strong>Email:</strong> ${escapeHtml(job.email || '')}<br>`,
        `<strong>Address:</strong> ${escapeHtml(job.address)}<br>`,
        `<strong>Service:</strong> ${escapeHtml(job.appliance)}<br>`,
        `<strong>Date:</strong> ${escapeHtml(job.service_date)}<br>`,
        `<strong>Window:</strong> ${escapeHtml(job.service_window)}</p>`,
        `<p><strong>Description:</strong><br>${escapeHtml(job.issue).replace(/\n/g, '<br>')}</p>`,
        photos.length ? `<p>Model sticker photo is attached.</p>` : `<p>No model sticker photo was attached.</p>`,
      ].join(''),
      attachments: photos.map((photo) => ({
        filename: photo.filename,
        content: photo.content,
      })),
    }),
  })

  if (!response.ok) {
    const errorText = await response.text().catch(() => '')
    throw new ApiHttpError(`Public booking email failed: ${errorText}`, 502)
  }
}

function createInvoicePdf(job: JobPayload, invoiceNumber?: string, signature?: InvoiceSignature, dates?: InvoiceDates | null) {
  const total = invoiceTotal(job)
  const paid = paymentsTotal(job.payments)
  const balance = Math.max(0, total - paid)
  const items = normalizeFinanceItems(job.finance_items)
  const payments = normalizePayments(job.payments)

  return buildInvoicePdf({
    invoiceNumber: invoiceNumber || fallbackInvoiceNumber(job.id),
    invoiceDate: dates ? invoiceDay(dates.invoiceDate) : formatInvoiceDateOnly(new Date().toISOString()),
    dueDate: dates ? invoiceDay(dates.dueDate) : formatInvoiceDateOnly(job.service_date || new Date().toISOString()),
    customerName: job.customer,
    customerAddress: job.address,
    customerPhone: job.phone,
    customerEmail: job.email || '',
    items: items.length ? items : [{ id: 'service', label: 'Service', amount: total }],
    payments,
    total,
    paid,
    balance,
    signature,
  })
}

const INVOICE_LOGO_JPEG_BASE64 =
  "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCABAAEADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD9U68n+P8A+0z4K/Z00FLzxLetLqNwrGy0i0w1zckdwCcKmertgemTxR+0x8ftL/Z0+GF74mvUS71Bz9m0zTy2DdXLAlVPcIoBZj6DjkjP4+fEXxP4r1bxTpHxG8Z3Vjruta47ahHpuoqZc26nETSQ8KsLHIRMjhOmOvbh6MZtOo97qK6yaTdl20Wr6HJXrOF1Hpu+yva57t40/bz+K3xw1u6sNC8Q6T8MNBSMzM5uxA6xAgZa4ZTI7/MPliVSfTjNfO8WtWXivVtRfx14y1678t8Q3VrCdQa5+YgsTNKhUYAIzyc9BiuV8Q+IdR8V61datqtybvULlg0kpVVyQAAAqgBQAAAAMAACqQ719VSwVTka5/Z3S0hZ8r62lKPvX2u4rTomeFOunK7XNZve+vbRPT5P5ndeAtRj0/XL37F49vvBaRMTY3xiuAZfmIHmeQxMR24ORuGePevob4Nft4/GbwPZTX+qJN8QfCVjMsF3NfREyQ55H+kqNykgZBkDD8a+QlB9DWhpus6horXBsL65sTcwtbzfZ5WTzYmGGRsH5lI7Guqtg51FJqXPflspJWVt7OKUk5Lq3Kz2VtCKdfktpbfVX+V03bT5H7efAT9pPwZ+0PoLXvhu9Md/bqDeaTdYW5tie5UHDLno65B9jxXqtfhJ4M8eJ8LZPDni7wbrV7o/jHT52ju7aUbopV5IkRgAPLYfI8T5PcEg8fsR+zd8eNL/AGhfhlY+JbFVtb5T9n1GwDZNrcqAWX1KkEMp7gjPIIHyuMwXsU6tNNQu1qrNNO3zT3TW6Pcw+J9p7kmua19P637o/PH9ub4mab8W/wBqKXw1rOrtp3g7whbzWztG4DyTLGZJxHnI815AkIzx+7FfGu4sATnpgAnOB6V23iPXdH8Tp471zVHeTxPqWrR3NlkuAEklle5ckfKePLGG9cit+D9m/wAVTWPg66MtjEvia4htoUd33WjzIZIfPG35Q6KSNuffBrq+v4TLJv63V9mtIpS0TcY88pR6u6lZvvGy138+VGritaUeZ7u26u7JP7tPJ39MH4Qx+FR40hu/GdzFFoVlBLcvbyxPL9rkC4jhCLy2WIJGRkKRkZr0fxNonwq8Qad4lTQfEuiaHNfXVlfadLfW1yhtI/JcXNsFVGKjzNpA5GCOTiq9r+yD4uurxoE1PSQpjgeKRhdAyebI8ajZ5O9MNGcllC4IOcc1ysnwN162+IOgeDpbzTk1bWbQXcLCZmijXEpwzBev7lvugjkc187VxuUZpjZYrD5pOEoQTcYtcqjBqo24uD10969/dvFo740MXhqKpTwyak92tW37trp/d56nq2rXvwh8/wAJfYn8IfZInhOsh7ScvJGLYiYABAxYyfdw33tp6A14/wDF2bw1P4u8zwgLNPDrWsP2WK2jdJYxt+ZbjfyZt2dzZIPGK1NO/Z/8T6j4X8Na7HJZpba7d29rDE7v5sAnkaOGWUbcBHZDggk9OOa2Lz9l7xXpr3L319pNnYWsk4m1CWd/s6QRQpK1yGCEtGQ4UYBbdkYGKeV1cjybFKbzOU5RUocs53TalduyWs09E1rbRJ3HiIY3F07LDJJ2d0rdNOuz39TzTwzrs3hnxDp2rQRQzy2U6TiG4jDxyYPKsp4IIyD9a+qv2Bvi23gL9otdIW0m0jwx413wwWUzFkibc7WrKxA34YNEGA53n0rx3Sv2cdY1i01O8tfEOgzWNiYyLuCWaZJ0kiMqOuyMkDAIIYAgg57ViaD4y1vTp/h3rMtr5Vl4evPK07UFUgylLhbhoy2cHYXGAAMB6+xWNwGbVZLByU5WUJ6tNJxlOGj0k7rRbxTk9NU/LVKvhUnVTS3Wzvqk9eit8nZGL4k0zSfCSeOfDmp2rDxNY6xHBZzGMnYkUkyXEbHOAD8h5Bztqx/wvz4hG5ad/Fd/KxlhnVJdjxxvEcxtHGVKx7cfwge+a+jv25/h5afBv9py78Uajo39qeEvGNnPK8SquVmeLy5/LZhhZVkKTBu3mfWvjZ4JbYos0bxsVV8SKVJUjIbB7Ecg9646eEwuOqSeJoqonaSc1GSV0lKMU7tWcItrZtp77VOpVw6tTny2una68033vdpeSN+D4h+I7az1W1j128SLU2jkvcTnfMYyxTL53AAs3AIHPSt+x+PHjjT9M02wt/EjxWumokVooggLQqqlVUMU3YAYjk969N0T4sfDaDwJ4a0m502H+1LGDTPtNxNpCSIZI7rdckEJvaTywBlmKOGIwCOei1X46/C/T73Vr+00mDWQ6QC0sYtEgt+FndpELSwlQDGygnBOBgMDzXyGIzGVWcqU8idT3mleKs7csVK7g0rxe7atGLV7I9Wnh1GKksao6dG9N21a99/vbPErf46+PbZlCeKr1Y444I0tyUMMawlTFsiK7FKlEIIAPHJosvjd43sI7GK38S3Kx2Us80EREbKpmJMoKlSGVtxypyvPAFenp8RfhFP4ZsdJ/sqSxu4LqDWDdR6WrxC4+0+bLbBs+a0QiYxAMNuEU96f43+K/wANtX8Ca7pOl6VEupT29wbSZ9KSNFke9d0IZU8xXWErtbdsHKkcZrohiqE6kaX9gu0p8rbpxso25ed+61blbTV7pXT0IdKcYuX11XSuvee+9t+6PN4vjr47SW+c+IZJTfOsk4mtoJFYqmxcKyEKFXgBQAB0p/h7R/EGvS+APCs9uE07VdRNxpYCjfKZ5kgdiQc43RAAEDoSOtct4S8L3/jTxHY6NpqK13dybQ0h2xxqAS8jt/CiqCzHsAa+qP2A/h1qfxV+Pmm67qU/9oaJ4GtFWKdVHlZXetrGnA43F5QSMnYc8mvuZ4fAYCp/slKnBwSlJKKUrcsoQtZLreKb+ypJLt5MJ1sQkqspO+i1ut05b/e7dbNn6C/tL/ALS/2ivhhfeGb1ktdQQ/adN1Ark2tyoIVj3KkEqw7g8cgEfj58QvCfizTfGmk/DvxybHw/quhh9Pi1HVAUAgJLRK84B3wjpG2MAP1x0/dqvKPj7+zR4K/aK0FLLxLZGPULdWFlq9phbq1J7BiMMhPVGyD7HmvlaFaMLKfS/K7XcW01dX8nqup7Vei56x+a7q97M/DvXNFvPDesXelajEsF9ayGKWNZFkAYejKSGGMHIJ4NVlr7D8ZfsH/Fj4GarfXXh3QdH+Jvh6dPKkjayWd2jByA1uxEiNkdYWJ9+1fOUfh+38HvqNt428G+IIL1zm2CTNYfZzzkMkkTbxkr3BAHvX1dLG1OVvk9pZR+Fq8m9/dk1y2etnJ6dW9Dwp0Emk3y77307apa/ducWtWI7eWaOaSOKSVIQGlZFJEYJwCxHC5JAGe5rrfA2i/2zpl7Y23gTUvFeuXGUtbizmn22+VwCIYkO9g3Iy2OxFfSXwg/Ya+NnxB0C30LXZ38B+C2mM80F9tWaZiQSTAmHcg9BKVA7V1VcbOk2uRRSaV5SSvHq4qPM21taSjr5b5woc9rO910Wz7O9l81c8E8L/DZ/H/iLw14X+H7ahr/AInv4j9umRTBbxlwMxrkbgkalhJIx2nnAwOf2D/Zv+A+l/s9fDKx8M2LLdXpP2jUb8Lg3VywAZvZQAFUdgBnkklPgL+zd4M/Z50FrHw1ZF7+dQLzVrrD3V0R/ebHyqD0RcAe55r1Svk8XjXViqMJNxV3eVrvVvWySsr6JLRHvYfDKm+eSSfZbL+urP/Z"

type InvoicePdfModel = {
  invoiceNumber: string
  invoiceDate: string
  dueDate: string
  customerName: string
  customerAddress: string
  customerPhone: string
  customerEmail: string
  items: FinanceItemPayload[]
  payments: PaymentPayload[]
  total: number
  paid: number
  balance: number
  signature?: InvoiceSignature
}

function buildInvoicePdf(invoice: InvoicePdfModel) {
  const objects: string[] = []
  const addObject = (value: string) => {
    objects.push(value)
    return objects.length
  }
  const content: string[] = []
  const pageWidth = 612
  const left = 42
  const right = 570
  const gray = '0.42'
  const dark = '0.32'
  const light = '0.90'
  const rows = invoice.items.length ? invoice.items : [{ id: 'service', label: 'Service', amount: invoice.total }]
  const roomyRowHeight = Math.max(34, Math.min(58, Math.floor(175 / Math.max(rows.length, 1))))
  // Two or more items used to push the payment history into the terms below it.
  const lastPaymentY = 416 - 52 - roomyRowHeight * rows.length - 14 - 104 - 32 - 22 * Math.max(invoice.payments.length - 1, 0)
  const compact = lastPaymentY < 150
  const rowHeight = compact ? 34 : roomyRowHeight
  const tableTop = compact ? 440 : 416
  const headerY = tableTop - 21
  const bodyTop = tableTop - 52
  const tableBottom = bodyTop - rowHeight * rows.length
  const totalsTop = tableBottom - 14
  const historyTop = Math.max(142, totalsTop - (compact ? 80 : 104))

  const textWidth = (text: string, size: number) => escapePdfText(text).length * size * 0.5
  const drawText = (text: string, x: number, y: number, size = 10, font = 'F1', color = gray, align: 'left' | 'right' | 'center' = 'left') => {
    const safe = escapePdfText(text)
    const tx = align === 'right' ? x - textWidth(safe, size) : align === 'center' ? x - textWidth(safe, size) / 2 : x
    content.push(`BT ${color} g /${font} ${size} Tf ${tx.toFixed(2)} ${y.toFixed(2)} Td (${safe}) Tj ET`)
  }
  const drawLine = (x1: number, y1: number, x2: number, y2: number, width = 1, color = light) => {
    content.push(`q ${color} G ${width} w ${x1} ${y1} m ${x2} ${y2} l S Q`)
  }
  const drawRect = (x: number, y: number, w: number, h: number, width = 1, color = light) => {
    content.push(`q ${color} G ${width} w ${x} ${y} ${w} ${h} re S Q`)
  }
  const drawWrapped = (text: string, x: number, y: number, maxChars: number, lineHeight = 12, size = 10, font = 'F1') => {
    const lines = wrapPdfText(text, maxChars)
    lines.forEach((line, index) => drawText(line, x, y - index * lineHeight, size, font))
    return y - lines.length * lineHeight
  }

  content.push('q 76 0 0 76 42 680 cm /Im1 Do Q')
  drawText('INVOICE', right, 736, 16, 'F1', dark, 'right')

  drawText('Aksenov LLC', left, 660, 9, 'F1')
  drawText('6463 Bayside S Dr Indianapolis IN 46250', left, 648, 9, 'F1')
  drawText('(463) 248-8429', left, 636, 9, 'F1')
  drawText('alexeasyrepair@gmail.com', left, 624, 9, 'F1')

  const metaLabelX = 410
  const metaValueX = right
  ;[
    ['Invoice #', invoice.invoiceNumber],
    ['Date', invoice.invoiceDate],
    ['Balance', formatMoney(invoice.balance)],
    ['Due On', invoice.dueDate],
  ].forEach(([label, value], index) => {
    const y = 606 - index * 15
    drawText(label, metaLabelX, y, 9, 'F1')
    drawText(value, metaValueX, y, 9, 'F1', gray, 'right')
  })

  drawText('Bill To:', left, 535, 10, 'F2')
  let billY = 520
  ;[invoice.customerName, invoice.customerAddress, invoice.customerPhone, invoice.customerEmail].filter(Boolean).forEach((line) => {
    billY = drawWrapped(line, left, billY, 37, 12, 10)
  })

  drawText('Service Location:', 305, 535, 10, 'F2')
  let serviceY = 520
  ;[invoice.customerName, invoice.customerAddress, invoice.customerPhone].filter(Boolean).forEach((line) => {
    serviceY = drawWrapped(line, 305, serviceY, 37, 12, 10)
  })

  drawLine(left, tableTop, right, tableTop, 2, dark)
  drawText('Description', left + 8, headerY, 10, 'F2')
  drawText('QTY', 360, headerY, 10, 'F2', gray, 'center')
  drawText('Price', 448, headerY, 10, 'F2', gray, 'center')
  drawText('Amount', 540, headerY, 10, 'F2', gray, 'center')
  drawLine(left, tableTop - 35, right, tableTop - 35, 2, dark)
  drawLine(350, tableTop - 35, 350, tableBottom, 0.5)
  drawLine(432, tableTop - 35, 432, tableBottom, 0.5)
  drawLine(514, tableTop - 35, 514, tableBottom, 0.5)

  rows.forEach((item, index) => {
    const top = bodyTop - index * rowHeight
    const y = top - 18
    drawText(item.label || 'Service', left + 8, y, 10, 'F2')
    drawText('1.00', 360, y, 10, 'F1', gray, 'center')
    drawText(formatMoney(item.amount), 478, y, 10, 'F1', gray, 'right')
    drawText(formatMoney(item.amount), right - 8, y, 10, 'F1', gray, 'right')
    drawLine(left, top - rowHeight, right, top - rowHeight, 0.5)
  })

  const totals = [
    ['Sub total', formatMoney(invoice.total), 'F1'],
    ['Total', formatMoney(invoice.total), 'F1'],
    ['Balance\\nDue', formatMoney(invoice.balance), 'F2'],
  ]
  totals.forEach(([label, value, font], index) => {
    const y = totalsTop - index * 20
    const labels = String(label).split('\\n')
    labels.forEach((line, labelIndex) => drawText(line, 438, y - labelIndex * 10, 10, font, gray))
    drawText(String(value), 550, y, 10, font, gray, 'right')
  })
  drawLine(420, totalsTop + 12, 420, totalsTop - 60, 0.5)
  drawLine(514, totalsTop + 12, 514, totalsTop - 60, 0.5)

  drawText('Payment history', pageWidth / 2, historyTop, 14, 'F2', dark, 'center')
  const paymentRows = invoice.payments.length ? invoice.payments : [{ id: 'none', amount: 0, createdAt: '', method: 'No payments yet' }]
  paymentRows.forEach((payment, index) => {
    const y = historyTop - 32 - index * 22
    drawText(payment.createdAt ? formatInvoicePaymentDate(payment.createdAt) : '', 292, y, 9, 'F1')
    drawText(payment.method || 'Payment', 434, y, 9, 'F1')
    drawText(payment.amount ? formatMoney(payment.amount) : '', 550, y, 9, 'F1', gray, 'right')
  })
  drawLine(427, historyTop - 20, 427, historyTop - 44 - Math.max(paymentRows.length - 1, 0) * 22, 0.5)
  drawLine(512, historyTop - 20, 512, historyTop - 44 - Math.max(paymentRows.length - 1, 0) * 22, 0.5)

  if (invoice.signature) {
    const scale = 0.13
    const baseline = totalsTop - 50
    drawText('Signed online by the client', left, totalsTop, 9, 'F2')
    invoice.signature.strokes.forEach((stroke) => {
      const path = stroke.map(([x, y], index) => (
        `${(left + x * scale).toFixed(2)} ${(baseline + (signatureHeight - y) * scale).toFixed(2)} ${index ? 'l' : 'm'}`
      ))
      content.push(`q ${dark} G 1 w 1 J 1 j ${path.join(' ')} S Q`)
    })
    drawLine(left, baseline, left + 190, baseline, 0.5)
    drawText(
      `${invoice.signature.signerName.slice(0, 40)}, ${usd(invoice.signature.amountCents)}, ${formatInvoicePaymentDate(invoice.signature.signedAt)}`,
      left, baseline - 11, 8, 'F1',
    )
  }

  drawText('Terms:', left, 152, 10, 'F2')
  drawWrapped(
    'By paying the due balance on invoices provided, the Client hereby acknowledges that all requested service items for this date and/or any other dates listed above in the description section of the table, have been performed and have been tested showing successful satisfactory install/repair, unless otherwise stated on the invoice, in which labor service charges still apply if any repairs have been made. By accepting this invoice, the Client agrees to pay in full the amount listed in the Total section of the invoice.',
    left,
    138,
    104,
    10,
    9,
  )
  drawText('Notes:', left, 62, 10, 'F2')
  drawText('Thank you for your business!', pageWidth / 2, 35, 14, 'F3', dark, 'center')

  drawRect(32, 24, 548, 744, 0.5)
  const streamContent = content.join('\n')
  const logoContent = atob(INVOICE_LOGO_JPEG_BASE64)

  const catalog = addObject('<< /Type /Catalog /Pages 2 0 R >>')
  addObject('<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  addObject('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R >> /XObject << /Im1 7 0 R >> >> /Contents 8 0 R >>')
  addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>')
  addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique >>')
  addObject(`<< /Type /XObject /Subtype /Image /Width 64 /Height 64 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logoContent.length} >>\nstream\n${logoContent}\nendstream`)
  addObject(`<< /Length ${streamContent.length} >>\nstream\n${streamContent}\nendstream`)

  const parts = ['%PDF-1.4\n']
  const offsets = [0]
  objects.forEach((object, index) => {
    offsets.push(parts.join('').length)
    parts.push(`${index + 1} 0 obj\n${object}\nendobj\n`)
  })
  const xrefOffset = parts.join('').length
  parts.push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`)
  for (let index = 1; index < offsets.length; index += 1) {
    parts.push(`${String(offsets[index]).padStart(10, '0')} 00000 n \n`)
  }
  parts.push(`trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`)
  return btoa(parts.join(''))
}

function wrapPdfText(value: string, maxChars: number) {
  const words = String(value || '').split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let current = ''
  words.forEach((word) => {
    if (!current) {
      current = word
      return
    }
    if (`${current} ${word}`.length <= maxChars) {
      current = `${current} ${word}`
    } else {
      lines.push(current)
      current = word
    }
  })
  if (current) lines.push(current)
  return lines.length ? lines : ['']
}

function invoiceTotal(job: JobPayload) {
  const total = normalizeFinanceItems(job.finance_items).reduce((sum, item) => sum + normalizeInvoiceValue(item.amount), 0)
  return total > 0 ? total : normalizeInvoiceValue(job.invoice)
}

function paymentsTotal(payments?: PaymentPayload[]) {
  return normalizePayments(payments).reduce((sum, payment) => (
    ['', 'succeeded', 'completed', 'paid'].includes((payment.status || '').toLowerCase()) ? sum + Math.round(normalizeInvoiceValue(payment.amount) * 100) : sum
  ), 0) / 100
}

function formatMoney(value: number) {
  return `$${normalizeInvoiceValue(value).toFixed(2)}`
}

function formatInvoiceDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

function formatInvoiceDateOnly(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date)
}

function formatInvoicePaymentDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Indiana/Indianapolis',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

function formatOrderIndex(value: number) {
  return value.toString().padStart(2, '0')
}

function fallbackInvoiceNumber(id: string) {
  const match = String(id || '').match(/(\d+)$/)
  return match ? match[1].padStart(2, '0') : String(id || '01')
}

function escapePdfText(value: string) {
  return String(value || '').replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7E]/g, '')
}

function escapeHtml(value: string) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function sanitizeFileName(value: string) {
  const cleaned = String(value || 'model-sticker.jpg')
    .replace(/[\\/:"*?<>|]+/g, '-')
    .replace(/[^\x20-\x7E]/g, '')
    .trim()
  return cleaned || 'model-sticker.jpg'
}

function arrayBufferToBase64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const chunkSize = 0x8000
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.slice(index, index + chunkSize))
  }
  return btoa(binary)
}

function maskPhone(phone: string) {
  const digits = phone.replace(/\D/g, '')
  if (digits.length < 4) return phone
  return `***-***-${digits.slice(-4)}`
}

function randomToken() {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return base64Url(bytes.buffer)
}

async function hashPassword(password: string, salt: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: new TextEncoder().encode(salt),
      iterations: 100000,
    },
    key,
    256,
  )

  return bytesToHex(new Uint8Array(bits))
}

async function sha256Hex(value: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return bytesToHex(new Uint8Array(hash))
}

function bytesToHex(bytes: Uint8Array) {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function insertJob(sql: ReturnType<typeof neon>, job: JobPayload, userId: string | null) {
  const firstAttempt = await insertJobWithId(sql, job, userId)
  if (firstAttempt) return firstAttempt

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const retryJob = { ...job, id: createJobId() }
    const inserted = await insertJobWithId(sql, retryJob, userId)
    if (inserted) return inserted
  }

  throw new Error('Unable to create unique job id')
}

async function insertJobWithId(sql: ReturnType<typeof neon>, job: JobPayload, userId: string | null) {
  const rows = await sql.query(
          `insert into jobs (
            id, customer, phone, email, address, appliance, issue, details, job_text, service_date, service_window,
            status, invoice, paid, finance_items, payments, model_photo_attachments, lat, lng, created_by_user_id, booking_source
          ) values (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16::jsonb, $17::jsonb, $18, $19, $20, $21::text
          )
          on conflict (id) do nothing
          returning *`,
    [
      job.id,
      job.customer,
      job.phone,
      job.email || null,
      job.address,
      job.appliance,
      job.issue,
      normalizeNullableJobText(job.details),
      normalizeNullableJobText(job.job_text),
      job.service_date,
      job.service_window,
      job.status,
      job.invoice,
      job.paid,
      JSON.stringify(normalizeFinanceItems(job.finance_items)),
      JSON.stringify(normalizePayments(job.payments)),
      JSON.stringify(normalizeStoredModelPhotoAttachments(job.model_photo_attachments)),
      job.lat,
      job.lng,
      userId,
      normalizeBookingSource(job.booking_source),
    ],
  )

  return (rows[0] as JobPayload | undefined) || null
}

function getSql(env: Env) {
  return neon(env.DATABASE_URL)
}

function createJobId() {
  return `J-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`
}

function json(body: unknown, request: Request, env: Env, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...corsHeaders(request, env),
    },
  })
}

function corsHeaders(request: Request, env: Env) {
  const origin = request.headers.get('Origin') || ''
  if (['/api/receptionist/web/start', '/api/receptionist/web/result'].includes(new URL(request.url).pathname)) {
    const allowed = (env.RECEPTIONIST_WEB_ORIGINS || '').split(',').map(value => value.trim())
    return {
      'Access-Control-Allow-Origin': origin && allowed.includes(origin) ? origin : 'null',
      'Access-Control-Allow-Methods': 'POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Vary': 'Origin',
    }
  }
  const allowedOrigins = (env.ALLOWED_ORIGIN || '*')
    .split(',')
    .map((allowedOrigin) => allowedOrigin.trim())
    .filter(Boolean)

  const allowOrigin = allowedOrigins.includes('*') || !origin || allowedOrigins.includes(origin) ? origin || '*' : allowedOrigins[0]

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Cache-Control',
  }
}

async function ensurePushTokensTable(sql: ReturnType<typeof neon>) {
  await sql.query(`
    create table if not exists push_tokens (
      token text primary key,
      platform text not null default 'android',
      user_id text references users(id) on delete cascade,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )
  `)

  await sql.query(`alter table push_tokens add column if not exists user_id text references users(id) on delete cascade`)
}

async function sendReceptionistPush(env: Env) {
  if (!env.FIREBASE_PROJECT_ID || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) return
  const sql = getSql(env)
  await processReceptionistPush(sql, async jobId => {
    const [row] = await sql.query('select * from jobs where id=$1', [jobId])
    if (!row) throw new Error('Receptionist job unavailable')
    const tokens = await sql.query(`select distinct p.token from push_tokens p join users u on u.id=p.user_id where u.role='owner'`)
    if (!tokens.length) throw new Error('No owner devices registered')
    const accessToken = await getFirebaseAccessToken(env)
    for (const { token } of tokens) {
      const response = await sendFirebaseMessage(env, accessToken, token, {
        job: normalizeJobForResponse(row), title: 'New phone booking', body: 'AI receptionist created an appointment', event: 'created',
      })
      if (!response.ok) throw new Error('Receptionist push delivery not confirmed')
    }
  })
  await processReceptionistCallPush(sql, async (callId, phase) => {
    const [call] = await sql.query(`select c.id,c.caller_phone,c.duration_ms,c.job_id,c.ended_at,crm_caller.name as customer,case when exists(select 1 from receptionist_web_sessions w where w.provider_call_id=c.provider_call_id) then 'web' else 'phone' end as channel from receptionist_calls c ${crmCallerMatch} where c.id=$1`, [callId])
    if (!call) throw new Error('Call unavailable')
    if (phase === 'started' && call.ended_at) return
    const tokens = await sql.query(`select distinct p.token from push_tokens p join users u on u.id=p.user_id where u.role='owner'`)
    if (!tokens.length) throw new Error('No owner devices registered')
    const accessToken = await getFirebaseAccessToken(env)
    for (const { token } of tokens) {
      const result = await fetch(`https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/messages:send`, {
        method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: phase === 'started'
          ? callStartedPushMessage(token, call as { id: string; caller_phone: string; customer?: string | null; channel?: string })
          : callEndedPushMessage(token, call as { id: string; caller_phone: string; customer?: string | null; channel?: string; duration_ms?: number; job_id?: string }) }),
      })
      if (!result.ok) throw new Error('Call push delivery not confirmed')
    }
  })
  await processReceptionistCallbackPush(sql, async callId => {
    const [callback] = await sql.query('select customer,phone,reason,kind from receptionist_callbacks where call_id=$1', [callId])
    if (!callback) throw new Error('Callback unavailable')
    const tokens = await sql.query(`select distinct p.token from push_tokens p join users u on u.id=p.user_id where u.role='owner'`)
    if (!tokens.length) throw new Error('No owner devices registered')
    const accessToken = await getFirebaseAccessToken(env)
    for (const { token } of tokens) {
      const response = await fetch(`https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/messages:send`, {
        method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: callbackPushMessage(token, callId, callback as { customer: string; phone: string; reason: string }) }),
      })
      if (!response.ok) throw new Error('Receptionist callback push delivery not confirmed')
    }
  })
}

async function sendJobPush(
  env: Env,
  {
    job,
    title,
    body,
    event,
  }: {
    job: JobPayload
    title: string
    body: string
    event: 'created' | 'assigned' | 'canceled' | 'paid'
  },
) {
  if (!env.FIREBASE_PROJECT_ID || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) return

  const sql = getSql(env)
  await ensureAuthTables(sql, env)
  await ensurePushTokensTable(sql)
  const tokens = (await sql.query(
    `select distinct push_tokens.token
     from push_tokens
     join users on users.id = push_tokens.user_id
     where ($2::text = 'created' and users.role = 'owner')
        or ($2::text = 'paid' and users.role = 'owner')
        or (users.role = 'technician' and push_tokens.user_id = $1::text)`,
    [job.created_by_user_id || '', event],
  )) as Array<{ token: string }>
  if (!tokens.length) return

  const accessToken = await getFirebaseAccessToken(env)

  await Promise.all(
    tokens.map(async ({ token }) => {
      const response = await sendFirebaseMessage(env, accessToken, token, { job, title, body, event })
      if (response.ok) return

      const errorText = await response.text()
      console.error('FCM error', response.status, errorText)

      if (response.status === 400 || response.status === 404) {
        await sql.query('delete from push_tokens where token = $1', [token])
      }
    }),
  )
}

function sendFirebaseMessage(
  env: Env,
  accessToken: string,
  token: string,
  {
    job,
    title,
    body,
    event,
  }: {
    job: JobPayload
    title: string
    body: string
    event: 'created' | 'assigned' | 'canceled' | 'paid'
  },
) {
  const presentation = jobPushPresentation(event, job.booking_source, job.booking_source_detail, title)
  title = presentation.title
  return fetch(
    `https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/messages:send`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: {
          token,
          notification: {
            title,
            body,
          },
          data: {
            title,
            body,
            event,
            jobId: job.id,
            address: job.address,
            status: job.status,
            customer: job.customer,
            appliance: job.appliance,
            bookingSource: job.booking_source || '',
            bookingSourceDetail: job.booking_source_detail || '',
            notificationIcon: presentation.icon,
          },
          android: {
            priority: 'HIGH',
            ttl: '60s',
            collapse_key: `job-${event}-${job.id}`,
            notification: {
              channel_id: event === 'created' && job.booking_source === 'website' ? 'alex-website-orders-v1' : 'alex-new-orders-v5',
              icon: presentation.icon,
              color: '#3ACF7D',
              sound: event === 'created' && job.booking_source === 'website' ? 'website_order' : 'nice_melodic_sound',
              tag: `job-${event}-${job.id}`,
              visibility: 'PUBLIC',
              default_vibrate_timings: true,
            },
          },
        },
      }),
    },
  )
}

async function getFirebaseAccessToken(env: Env) {
  const now = Math.floor(Date.now() / 1000)
  const jwt = await signJwt(
    {
      alg: 'RS256',
      typ: 'JWT',
    },
    {
      iss: env.FIREBASE_CLIENT_EMAIL,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    },
    env.FIREBASE_PRIVATE_KEY || '',
  )

  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  })

  if (!response.ok) throw new Error(`Firebase auth failed: ${response.status}`)

  const data = (await response.json()) as { access_token: string }
  return data.access_token
}

async function signJwt(header: Record<string, unknown>, payload: Record<string, unknown>, privateKey: string) {
  const unsigned = `${base64Url(JSON.stringify(header))}.${base64Url(JSON.stringify(payload))}`
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(privateKey),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned))
  return `${unsigned}.${base64Url(signature)}`
}

function pemToArrayBuffer(pem: string) {
  const normalized = pem.replace(/\\n/g, '\n')
  const base64 = normalized
    .replace('-----BEGIN PRIVATE KEY-----', '')
    .replace('-----END PRIVATE KEY-----', '')
    .replace(/\s/g, '')
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes.buffer
}

function base64Url(value: string | ArrayBuffer) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value)
  let binary = ''
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte)
  })
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
