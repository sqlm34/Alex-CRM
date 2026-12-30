import { createClient } from '@supabase/supabase-js'

export type JobRow = {
  recorded_payment_cents?: string
  has_refunded_payment?: boolean
  booking_source_detail?: 'actions_center' | 'voice_assistant' | 'phone_assistant' | 'mcp_assistant' | 'claude_assistant' | null
  booking_source?: import('./bookingSource').BookingSource | null
  id: string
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
  finance_items?: FinanceItemRow[] | null
  payments?: PaymentRow[] | null
  model_photo_attachments?: ModelPhotoAttachmentRow[] | null
  lat: number
  lng: number
  created_at?: string
  created_by_user_id?: string | null
  technician_name?: string | null
  technician_email?: string | null
}

export type JobListRow = Omit<JobRow, 'finance_items' | 'payments' | 'model_photo_attachments' | 'details' | 'job_text'>

export type ModelPhotoAttachmentRow = {
  filename: string
  contentType: string
  content: string
  size: number
}

export type FinanceItemRow = {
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

export type PaymentRow = {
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

export type PriceBookItemRow = {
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

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey)

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl as string, supabaseAnonKey as string)
  : null
