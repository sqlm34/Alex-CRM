import { BottomTabs, Sheet, SideToggle, WeekStrip, closeTopSheet, useMedia } from './crmUi'
import { dayHeading, plainWindows, shortDay } from './crmDates'
import { paymentReview } from './paymentReview'
import { Autocomplete, useJsApiLoader } from '@react-google-maps/api'
import { NestwiseSync } from './NestwiseSync'
import { isHiddenOrder } from '../shared/testOrders'
import { scheduleTimelineRows, withTimeOffDates } from './schedule-time-off'
import { TimeOffDeleteSheet } from './TimeOffDelete'
import { bookingCalendarFile } from '../shared/bookingCalendar'
import { BookingConfirmationDialog } from './BookingConfirmationDialog'
import { useBookingStep } from './useBookingStep'
import { CustomerMessageSheet, useCustomerMessage } from './CustomerMessage'
import { approvalSteps, ClientApprovalHint, ClientApprovalSection, ClientApprovalSheet, useClientApproval } from './ClientApproval'
import { ReceiptCosts } from './ReceiptCosts'
import { PartsVoice } from './PartsVoice'
import { StatisticsPage } from './StatisticsPage'
import { ReceptionistPage } from './ReceptionistPage'
import { InventoryPage } from './InventoryPage'
import { customerIdentity, customerPhone } from '../shared/customerIdentity'
import { PartsSearch } from './PartsSearch'
import { PastOrders } from './PastOrders'
import { AttachmentHistory } from './AttachmentHistory'
import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor, registerPlugin } from '@capacitor/core'
import {
  Archive,
  ArrowLeft,
  Banknote,
  BookOpen,
  CalendarDays,
  CalendarOff,
  Camera,
  ChartNoAxesColumn,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  CreditCard,
  Download,
  Eye,
  FileText,
  Headphones,
  Headset,
  Image as ImageIcon,
  Link2,
  LogOut,
  MapPin,
  MessageSquare,
  MoreHorizontal,
  Navigation,
  Package,
  Paperclip,
  PenLine,
  Pencil,
  Phone,
  Play,
  PlayCircle,
  Plus,
  Power,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Search,
  Send,
  Settings,
  Smartphone,
  Star,
  Trash2,
  Upload,
  UserPlus,
  UserRound,
  UsersRound,
  Video,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Dispatch, FormEvent, PointerEvent as ReactPointerEvent, ReactNode, RefObject, SetStateAction } from 'react'
import { createPortal, flushSync } from 'react-dom'
import './App.css'
import './redesign.css'
import './desktop.css'
import './PartMarks.css'
import './invoice.css'
import { PartMarkButtons, PartMarkTags } from './PartMarks'
import { usePartMarksSync } from './partMarksStore'
import { isItemPricingVersion, itemSalePrice } from './itemPricing'
import { jobSourceLabel, currentBookingSource, normalizeBookingSource, type BookingSource } from './bookingSource'
import { bookingReferrerWithoutGoogleToken, prepareGoogleActionsAttribution } from './googleActionsAttribution'
import { capturePublicGoogleActionsAttribution } from './api'
import { FinanceItemsPanel } from './FinanceItemsPanel'
import { LineTags, PaymentAmountFields, PaymentFor } from './LinePayments'
import { paymentEnd, useLinePayments } from './useLinePayments'
import { compatibleImageBlob, compatibleImageFile } from './heicImages'
import { StripeCapabilitiesDiagnostic } from './StripeCapabilitiesDiagnostic'
import {
  addApprovedUser,
  removeApprovedUser,
  cancelStripePaymentAttempt,
  configuredApiUrl,
  createPublicBooking,
  completeAttachmentUpload,
  createOfflinePayment,
  createPriceBookItem,
  createStripePaymentAttempt,
  createAttachmentUploadSession,
  deleteJobAttachment,
  fetchBookingConfig,
  fetchBookingAvailability,
  fetchCurrentUser,
  fetchJobFromApi,
  fetchJobAttachments,
  fetchAttachmentViewUrl,
  fetchAttachmentDownloadUrl,
  fetchApprovedUsers,
  fetchAvailabilityBlocks,
  fetchStripeTerminalConfig,
  fetchStripeAccountDiagnostic,
  fetchStripePaymentAttempt,
  fetchJobsFromApi,
  fetchJobDrafts,
  fetchDirectoryClients,
  updateDirectoryClientInApi,
  type DirectoryClientRow,
  ApiError,
  fetchPriceBookItems,
  isApiConfigured,
  loginWithGoogle,
  loginWithPassword,
  requestSmsLogin,
  registerWithPassword,
  renameJobAttachment,
  deleteJobFromApi,
  deleteAvailabilityBlock,
  saveJobToApi,
  saveAvailabilityBlock,
  sendInvoiceEmail,
  sendHeartbeat,
  sendOffline,
  startPublicBooking,
  updateJobInApi,
  updatePriceBookItem,
  uploadAttachmentFile,
  verifyStripePaymentAttempt,
  verifySmsCode,
  voidOfflinePayment,
} from './api'
import type { ApprovedUser, AttachmentVariant, AuthLoginResponse, AuthSession, AvailabilityBlock, JobAttachmentMetadata, OfflinePaymentInput, OfflinePaymentMethod, PendingApprovalResponse, PriceBookItemInput, TwoFactorChallenge } from './api'
import { JobCallRecording } from './jobCallRecording'
import { notifyNewOrder, onPushSync, prepareOrderNotifications, unlockWebChime } from './notifications'
import { isSupabaseConfigured, supabase } from './supabase'
import type { JobListRow, JobRow, PriceBookItemRow } from './supabase'
import { parseServiceWindows } from '../shared/serviceWindows'
import { BookingMethodChooser, type BookingMethod } from './BookingMethod'
import { ServiceTimePicker } from './ServiceTimePicker'
import { PullToRefresh } from './PullToRefresh'
import { canUseJobDetails, mergeJobListRows } from './jobMerge'
import {
  attachmentPreviewStateForImageEvent,
  activeAttachmentCount,
  attachmentDateLabel,
  attachmentUploadFailureAction,
  attachmentUploadFailureMessage,
  attachmentToObjectUrl,
  clampNumber,
  constrainAttachmentPan,
  normalizeGalleryAttachments,
  pointerDistance,
  resolveGalleryFileMimeType,
  resolveAttachmentContentType,
  safeAttachmentDownloadUrl,
  shouldFetchSignedUrl,
  stripDataUrlPrefix,
  updateUploadProgress,
  validateGalleryFile,
} from './attachmentUtils'
import type { AttachmentPreviewState } from './attachmentUtils'
import type { AttachmentLike, AttachmentPickerMode, GalleryAttachment, GalleryUploadItem } from './attachmentUtils'

type JobStatus = 'new' | 'scheduled' | 'in_progress' | 'complete' | 'canceled'
type Page = 'dashboard' | 'schedule' | 'clients' | 'clientEdit' | 'job' | 'new' | 'owner' | 'statistics' | 'receptionist' | 'inventory'
// The list that stands beside the open order, client or form on a wide screen.
type SideList = 'schedule' | 'dashboard' | 'clients' | ''
type ReturnPage = Extract<Page, 'dashboard' | 'schedule' | 'clients' | 'receptionist' | 'statistics'>
type Toast = {
  id: number
  message: string
  detail?: string
  type: 'success' | 'error'
}

const jobsPollIntervalMs = 30000
const availabilityBlocksPollIntervalMs = 10000
const authHeartbeatIntervalMs = 30000
const approvedUsersPollIntervalMs = 60000
const bookingAvailabilityPollIntervalMs = 30000
const swipeBackEdgePx = 32
const swipeBackMinDeltaX = 80
const swipeBackMaxDeltaY = 50
const swipeBackMaxMs = 800
type JobsLoadState = {
  loading: boolean
  error: string
}
type AuthMode = 'login' | 'register'
type AuthFormState = {
  name: string
  email: string
  password: string
  phone: string
}

type TwoFactorState = TwoFactorChallenge & {
  email: string
}

type Job = {
  recordedPaymentCents?: string
  hasRefundedPayment?: boolean
  bookingSourceDetail?: 'actions_center' | 'voice_assistant' | 'phone_assistant' | 'mcp_assistant' | 'claude_assistant' | null
  bookingSource?: BookingSource | null
  id: string
  createdAt?: string
  customer: string
  phone: string
  email: string
  address: string
  appliance: string
  issue: string
  details: string
  jobText: string
  date: string
  window: string
  status: JobStatus
  invoice: number
  paid: boolean
  financeItems: FinanceItem[]
  payments: PaymentEntry[]
  modelPhotoAttachments?: ModelPhotoAttachment[]
  lat: number
  lng: number
  createdByUserId?: string | null
  technicianName?: string | null
  technicianEmail?: string | null
  detailsLoaded: boolean
  detailsLoading?: boolean
  detailsError?: string
}

export type FinanceItem = {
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

type FinanceSummary = {
  subtotalCents: number
  discountCents: number
  taxableSubtotalCents: number
  taxCents: number
  totalCents: number
  paidCents: number
  refundedCents: number
  balanceCents: number
}

export type PriceBookItem = {
  id: string
  name: string
  description: string
  category: string
  unitPriceCents: number
  unitPriceInput?: string
  taxable: boolean
  active: boolean
  createdBy?: string | null
  createdAt?: string
  updatedAt?: string
}

type PaymentEntry = {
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

type ModelPhotoAttachment = {
  filename: string
  contentType: string
  content: string
  size: number
}

type JobEditableDraft = Pick<Job, 'customer' | 'phone' | 'email' | 'address' | 'appliance' | 'issue' | 'details' | 'jobText'>

type JobEditablePatch = Partial<Pick<JobRow, 'customer' | 'phone' | 'email' | 'address' | 'appliance' | 'issue' | 'details' | 'job_text'>>
type JobEditableSaveResult = {
  job: Job
  snapshot: JobEditableDraft
}

type StripeTerminalPlugin = {
  getCapabilities(): Promise<{
    stripePaymentProtocolVersion?: number
    supportsExternalClientSecret?: boolean
    supportsStructuredTerminalResult?: boolean
  }>
  enableBluetooth(): Promise<{ enabled: boolean }>
  collectPayment(options: {
    apiUrl: string
    authToken: string
    jobId: string
    amount: number
    currency: string
    locationId: string
    clientSecret?: string
  }): Promise<{ paymentIntentId?: string; status?: string; amount?: number; currency?: string }>
}

const StripeTerminal = registerPlugin<StripeTerminalPlugin>('StripeTerminal')

type FormState = Omit<
  Job,
  | 'id'
  | 'status'
  | 'invoice'
  | 'paid'
  | 'financeItems'
  | 'payments'
  | 'lat'
  | 'lng'
  | 'detailsLoaded'
  | 'detailsLoading'
  | 'detailsError'
>

const googleLibraries: 'places'[] = ['places']
const googleMapsKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined
const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined

const statusLabels: Record<JobStatus, string> = {
  new: 'New lead',
  scheduled: 'Scheduled',
  in_progress: 'On site',
  complete: 'Done',
  canceled: 'Canceled',
}

const bookingServices = ['Dryer repair', 'Washer repair', 'Dishwasher repair', 'Oven repair', 'Refrigerator repair']
const bookingWindows = ['9:00 AM - 11:00 AM', '11:00 AM - 1:00 PM', '1:00 PM - 3:00 PM', '3:00 PM - 5:00 PM']
const bookingSteps = ['Service', 'Schedule', 'Details', 'Summary']
const businessTimeZone = 'America/Indianapolis'
const maxFinanceCents = 99_999_999
const maxFinanceQuantity = 9999.999
const maxTaxRateBps = 10000
const stripeAttemptStorageKey = 'alex-crm-stripe-terminal-attempts'
const offlinePaymentMethods: Array<{ value: OfflinePaymentMethod; label: string; needsReference?: boolean }> = [
  { value: 'check', label: 'Check', needsReference: true },
  { value: 'zelle', label: 'Zelle' },
  { value: 'venmo', label: 'Venmo' },
  { value: 'cash', label: 'Cash' },
  { value: 'cash_app', label: 'Cash App' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'credit_offline', label: 'Credit offline' },
  { value: 'debit_offline', label: 'Debit offline' },
  { value: 'other', label: 'Other' },
]

const starterJobs: Job[] = [
  {
    id: 'J-1042',
    customer: 'Demo Customer 2',
    phone: '',
    email: '',
    address: '',
    appliance: 'Samsung refrigerator',
    issue: 'Not cooling, freezer works sometimes',
    details: 'Samsung refrigerator',
    jobText: 'Not cooling, freezer works sometimes',
    date: '2026-05-23',
    window: '9:00 AM - 11:00 AM',
    status: 'scheduled',
    invoice: 189,
    paid: false,
    financeItems: defaultFinanceItems(189),
    payments: [],
    lat: 0,
    lng: 0,
    detailsLoaded: true,
  },
  {
    id: 'J-1043',
    customer: 'Demo Customer 3',
    phone: '',
    email: '',
    address: '',
    appliance: 'LG washer',
    issue: 'Drain pump noise and leak',
    details: 'LG washer',
    jobText: 'Drain pump noise and leak',
    date: '2026-05-23',
    window: '1:00 PM - 3:00 PM',
    status: 'in_progress',
    invoice: 245,
    paid: false,
    financeItems: defaultFinanceItems(245),
    payments: [],
    lat: 0,
    lng: 0,
    detailsLoaded: true,
  },
  {
    id: 'J-1044',
    customer: 'Demo Customer 4',
    phone: '',
    email: '',
    address: '',
    appliance: 'Whirlpool dryer',
    issue: 'No heat, drum turns',
    details: 'Whirlpool dryer',
    jobText: 'No heat, drum turns',
    date: '2026-05-24',
    window: '9:00 AM - 11:00 AM',
    status: 'new',
    invoice: 0,
    paid: false,
    financeItems: defaultFinanceItems(0),
    payments: [],
    lat: 0,
    lng: 0,
    detailsLoaded: true,
  },
]

const emptyForm: FormState = {
  customer: '',
  phone: '',
  email: '',
  address: '',
  appliance: '',
  issue: '',
  details: '',
  jobText: '',
  date: formatLocalDate(),
  window: '9:00 AM - 11:00 AM',
}
const emptyAuthForm: AuthFormState = {
  name: '',
  email: '',
  password: '',
  phone: '',
}

type JobHistoryFilter = 'all' | 'complete' | 'canceled'

const jobHistoryFilters = [
  { status: 'complete', label: 'Done' },
  { status: 'canceled', label: 'Canceled' },
] as const

function App() {
  const [creatingJob, setCreatingJob] = useState(false)
  const [jobDrafts, setJobDrafts] = useState<Job[]>([])
  const [directoryClients, setDirectoryClients] = useState<Job[]>([])
  const newJobIdRef = useRef('')
  const [bookingConflict, setBookingConflict] = useState(false)
  const creatingJobRef = useRef(false)
  const [auth, setAuth] = useStoredAuth()
  const authToken = auth?.token
  const isNativeApp = Capacitor.isNativePlatform()
  const [jobs, setJobs, jobsLoadState] = useStoredJobs(authToken)
  usePartMarksSync(authToken)
  const [activeId, setActiveId] = useState(jobs[0]?.id ?? '')
  const [page, setPage] = useState<Page>('schedule')
  const [jobHistoryFilter, setJobHistoryFilter] = useState<JobHistoryFilter>('all')
  const [receptionistCallId, setReceptionistCallId] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const wide = useMedia('(min-width: 861px)')
  const split = useMedia('(min-width: 1120px)')
  const [searchOpen, setSearchOpen] = useState(false)
  const [scheduleDay, setScheduleDay] = useState({ day: '', request: 0 })
  // The day the open schedule is scrolled to. It only marks the date above and never moves the list.
  const [viewedDay, setViewedDay] = useState('')
  const [sideList, setSideList] = useState<SideList>('')
  const [newCalls, setNewCalls] = useState(0)
  const callsSeenRef = useRef({ id: '', run: 0, saving: false })
  const [query, setQuery] = useState('')
  const [form, setForm] = useState<FormState>(emptyForm)
  const [toast, setToast] = useState<Toast | null>(null)
  const [paymentBusyId, setPaymentBusyId] = useState<string | null>(null)
  const tapToPayBusyRef = useRef(false)
  const [selectedCoords, setSelectedCoords] = useState({ lat: 39.7684, lng: -86.1581 })
  const [technicians, setTechnicians] = useState<ApprovedUser[]>([])
  const [availabilityBlocks, setAvailabilityBlocks] = useState<AvailabilityBlock[]>([])
  const [priceBookItems, setPriceBookItems] = useState<PriceBookItem[]>([])
  const [priceBookLoading, setPriceBookLoading] = useState(false)
  const [priceBookError, setPriceBookError] = useState('')
  const [timeOffOpen, setTimeOffOpen] = useState(false)
  const [timeOffToDelete, setTimeOffToDelete] = useState<AvailabilityBlock | null>(null)
  const autocompleteRef = useRef<google.maps.places.Autocomplete | null>(null)
  const knownJobIdsRef = useRef(new Set(jobs.map((job) => job.id)))
  const dirtyJobIdsRef = useRef(new Set<string>())
  const emailSaveTimersRef = useRef(new Map<string, number>())
  const emailSavesRef = useRef(new Map<string, Promise<unknown>>())
  const invoiceSendsRef = useRef(new Set<string>())
  const toastTimerRef = useRef<number | null>(null)
  const backSwipeStartRef = useRef<{ x: number; y: number; time: number; handled: boolean; active: boolean } | null>(null)
  const swipeFeedbackRef = useRef<number | null>(null)
  const [statisticsView, setStatisticsView] = useState<import('./statistics').StatisticsView>({ month: '', expanded: false })
  const jobReturnPageRef = useRef<ReturnPage>('schedule')
  const clientReturnPageRef = useRef<ReturnPage>('clients')
  const jobsScrollRef = useRef<{ id: string; top: number; scrollY: number } | null>(null)
  const restoreJobsScrollRef = useRef(false)
  const newJobReturnPageRef = useRef<ReturnPage>('schedule')
  const overlayBackHandlerRef = useRef<(() => boolean) | null>(null)
  const jobDetailControllersRef = useRef(new Map<string, AbortController>())
  const topbarRef = useRef<HTMLElement | null>(null)
  const menuOpenRef = useRef(menuOpen)
  const pageRef = useRef(page)
  const timeOffOpenRef = useRef(timeOffOpen)

  const { isLoaded } = useJsApiLoader({
    googleMapsApiKey: googleMapsKey ?? '',
    libraries: googleLibraries,
    preventGoogleFontsLoading: true,
  })

  const [todayDate, setTodayDate] = useState(() => formatLocalDate())
  useEffect(() => {
    const updateToday = () => setTodayDate(formatLocalDate())
    const timer = window.setInterval(updateToday, 60000)
    window.addEventListener('focus', updateToday)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', updateToday) }
  }, [])
  const todayLabel = useMemo(
    () =>
      new Intl.DateTimeFormat('en-US', {
        day: 'numeric',
        month: 'long',
        weekday: 'long',
      }).format(new Date(`${todayDate}T12:00:00`)),
    [todayDate],
  )
  const orderNumbers = useMemo(() => createOrderNumbers(jobs), [jobs])
  // Numbers are counted from every order; the lists leave the hidden ones out.
  const listedJobs = useMemo(() => jobs.filter((job) => !isHiddenOrder(job)), [jobs])
  const searchedJobs = useMemo(() => {
    const search = query.trim().toLowerCase()
    if (!search) return listedJobs

    return listedJobs.filter((job) => matchesJobSearch(job, search, orderNumbers.get(job.id)))
  }, [listedJobs, orderNumbers, query])

  const activeScheduleJobs = useMemo(() => searchedJobs.filter(isActiveScheduleJob), [searchedJobs])
  const jobHistory = useMemo(() => searchedJobs.filter(isClosedJob).sort(sortJobHistory), [searchedJobs])
  const scheduleGroups = useMemo(() => groupJobsByScheduleDate(activeScheduleJobs), [activeScheduleJobs])

  const activeJob = jobs.find((job) => job.id === activeId) ?? jobs[0]
  // A client from the directory stops being listed on their own once they have an order with the same phone.
  const clientsWithoutOrders = useMemo(() => {
    const phones = new Set(jobs.map(job => customerPhone(job.phone)).filter(Boolean))
    return directoryClients.filter(client => !phones.has(customerPhone(client.phone)))
  }, [directoryClients, jobs])
  const searchableClients = useMemo(() => [...listedJobs, ...clientsWithoutOrders], [clientsWithoutOrders, listedJobs])
  const activeDirectoryClient = directoryClients.find(client => client.id === activeId)
  const activeOrderNumber = activeJob ? orderNumbers.get(activeJob.id) || formatOrderNumber(1) : ''
  const isBookingPage = window.location.pathname.replace(/\/+$/, '') === '/booking'
  const canAssignTechnicians = auth?.user.role === 'owner'
  const isOwner = auth?.user.role === 'owner'
  const resolveReturnPage = useCallback((fallback: ReturnPage = 'schedule'): ReturnPage => {
    const currentPage = pageRef.current
    if (currentPage === 'dashboard' || currentPage === 'schedule' || currentPage === 'clients' || currentPage === 'receptionist' || currentPage === 'statistics') return currentPage
    if (currentPage === 'clientEdit') return 'clients'
    return fallback
  }, [])
  const callDetailBackUntilRef = useRef(0)
  const onCallDetailClosed = useCallback(() => { callDetailBackUntilRef.current = Date.now() + 1200 }, [])
  const handleAppBack = useCallback(() => {
    // WebView dialog dismissal and native back can report the same gesture twice.
    if (pageRef.current === 'receptionist' && Date.now() < callDetailBackUntilRef.current) return true
    const callDetailBack = document.querySelector<HTMLButtonElement>('dialog.receptionist-detail-screen[open] [data-receptionist-detail-back]')
    if (callDetailBack) { callDetailBackUntilRef.current = Date.now() + 1200; callDetailBack.click(); return true }
    const callsBack = document.querySelector<HTMLButtonElement>('.receptionist-page [data-calls-back]')
    if (callsBack && !document.querySelector('dialog[open]')) { callsBack.click(); return true }
    const inventoryPhotoClose=document.querySelector<HTMLButtonElement>('dialog.inventory-photo-viewer[open] [data-inventory-photo-close]')
    if(inventoryPhotoClose){inventoryPhotoClose.click();return true}
    const inventoryClose=document.querySelector<HTMLButtonElement>('dialog.inventory-dialog[open] header button[aria-label]')
    if(inventoryClose){if(!inventoryClose.disabled)inventoryClose.click();return true}
    const timeCancel = document.querySelector<HTMLButtonElement>('dialog.expense-calculator[open] [data-expense-calculator-close], dialog.crm-time-dialog[open] [data-time-cancel]')
    if (timeCancel) { timeCancel.click(); return true }
    if (closeTopSheet()) return true
    if (menuOpenRef.current) {
      setMenuOpen(false)
      return true
    }

    if (timeOffOpenRef.current) {
      setTimeOffOpen(false)
      return true
    }

    if (overlayBackHandlerRef.current?.()) return true

    const currentPage = pageRef.current
    if (currentPage === 'job') {
      restoreJobsScrollRef.current = jobReturnPageRef.current === 'dashboard'
      setPage(jobReturnPageRef.current)
      return true
    }
    if (currentPage === 'clientEdit') {
      setPage(clientReturnPageRef.current)
      return true
    }
    if (currentPage === 'new') {
      setPage(newJobReturnPageRef.current)
      return true
    }
    if (currentPage === 'owner' || currentPage === 'clients' || currentPage === 'statistics' || currentPage === 'receptionist' || currentPage === 'inventory') {
      setPage('schedule')
      return true
    }

    return false
  }, [])
  // Leaving a job from the side navigation asks about unsaved changes, like Back does.
  const leavesOpenJob = () => pageRef.current !== 'job' || !overlayBackHandlerRef.current?.()
  const goToPage = (nextPage: Page) => {
    if (!leavesOpenJob()) return
    setPage(nextPage)
    setMenuOpen(false)
    if (nextPage !== pageRef.current) window.scrollTo({ top: 0, behavior: 'instant' })
  }

  const registerOverlayBackHandler = useCallback((handler: (() => boolean) | null) => {
    overlayBackHandlerRef.current = handler
  }, [])

  useEffect(() => {
    menuOpenRef.current = menuOpen
  }, [menuOpen])

  useEffect(() => {
    pageRef.current = page
  }, [page])

  useLayoutEffect(() => {
    if (page !== 'dashboard' || !restoreJobsScrollRef.current) return
    const position = jobsScrollRef.current
    restoreJobsScrollRef.current = false
    if (!position) return
    const card = document.querySelector<HTMLElement>(`[data-history-job-id="${CSS.escape(position.id)}"]`)
    window.scrollTo({ top: card ? window.scrollY + card.getBoundingClientRect().top - position.top : position.scrollY, behavior: 'instant' })
  }, [page])

  useEffect(() => {
    timeOffOpenRef.current = timeOffOpen
  }, [timeOffOpen])

  useEffect(() => {
    if (!menuOpen) return

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }

    window.addEventListener('keydown', handleKeyDown)

    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [menuOpen])

  useEffect(() => {
    if (!isNativeApp) return

    let backButtonListener: { remove: () => Promise<void> } | undefined
    void CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      if (document.querySelector('dialog.inventory-photo-viewer[open]') || !canGoBack) handleAppBack()
    }).then((listener) => {
      backButtonListener = listener
    })

    return () => {
      void backButtonListener?.remove()
    }
  }, [handleAppBack, isNativeApp])

  useEffect(() => {
    const enabled = !isBookingPage

    const handleNativeBackSwipe = () => {
      if (!enabled) return
      if (document.querySelector('.attachment-preview-backdrop')) return
      handleAppBack()
    }

    const clearSwipeStart = () => {
      backSwipeStartRef.current = null
      if (swipeFeedbackRef.current !== null) {
        document.documentElement.style.setProperty('--swipe-back-offset', '0px')
        window.clearTimeout(swipeFeedbackRef.current)
        swipeFeedbackRef.current = null
      }
    }

    const handlePointerStart = (event: PointerEvent) => {
      if (!enabled) return
      if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return
      if (event.clientX > swipeBackEdgePx) return
      if (isSwipeBackDisabledTarget(event.target)) return

      backSwipeStartRef.current = { x: event.clientX, y: event.clientY, time: Date.now(), handled: false, active: true }
    }

    const handlePointerMove = (event: PointerEvent) => {
      const start = backSwipeStartRef.current
      if (!enabled || !start || start.handled || !start.active) return

      const deltaX = event.clientX - start.x
      const deltaY = Math.abs(event.clientY - start.y)
      const elapsed = Date.now() - start.time
      if (deltaY > swipeBackMaxDeltaY || elapsed > swipeBackMaxMs || deltaX < -12) {
        clearSwipeStart()
        return
      }

      if (deltaX > 12) {
        document.documentElement.style.setProperty('--swipe-back-offset', `${Math.min(deltaX * 0.18, 18)}px`)
      }

      if (deltaX >= swipeBackMinDeltaX) {
        start.handled = true
        event.preventDefault()
        handleAppBack()
        swipeFeedbackRef.current = window.setTimeout(clearSwipeStart, 120)
      }
    }

    document.addEventListener('pointerdown', handlePointerStart, { capture: true, passive: true })
    document.addEventListener('pointermove', handlePointerMove, { capture: true, passive: false })
    document.addEventListener('pointerup', clearSwipeStart, { capture: true, passive: true })
    document.addEventListener('pointercancel', clearSwipeStart, { capture: true, passive: true })
    window.addEventListener('alexNativeBackSwipe', handleNativeBackSwipe)

    return () => {
      document.removeEventListener('pointerdown', handlePointerStart, { capture: true })
      document.removeEventListener('pointermove', handlePointerMove, { capture: true })
      document.removeEventListener('pointerup', clearSwipeStart, { capture: true })
      document.removeEventListener('pointercancel', clearSwipeStart, { capture: true })
      window.removeEventListener('alexNativeBackSwipe', handleNativeBackSwipe)
      clearSwipeStart()
    }
  }, [handleAppBack, isBookingPage])

  useEffect(() => {
    if (!authToken || !canAssignTechnicians) {
      setTechnicians([])
      return
    }

    let ignore = false
    const token = authToken
    let requestInFlight = false

    const controller = new AbortController()

    async function loadTechnicians(signal?: AbortSignal) {
      if (requestInFlight || document.visibilityState === 'hidden') return
      requestInFlight = true
      try {
        const rows = await fetchApprovedUsers(token, signal)
        if (!ignore) {
          setTechnicians(
            rows.filter((user) => ['owner','technician'].includes(user.role) && user.approved !== false && Boolean(user.user_id)),
          )
        }
      } catch {
        if (!ignore) setTechnicians([])
      } finally {
        requestInFlight = false
      }
    }

    void loadTechnicians(controller.signal)
    const refreshTimer = window.setInterval(() => {
      void loadTechnicians(controller.signal)
    }, approvedUsersPollIntervalMs)

    const refreshOnResume = () => {
      if (document.visibilityState !== 'hidden') void loadTechnicians(controller.signal)
    }
    window.addEventListener('focus', refreshOnResume)
    document.addEventListener('visibilitychange', refreshOnResume)

    return () => {
      ignore = true
      controller.abort()
      window.clearInterval(refreshTimer)
      window.removeEventListener('focus', refreshOnResume)
      document.removeEventListener('visibilitychange', refreshOnResume)
    }
  }, [authToken, canAssignTechnicians])

  useEffect(() => {
    if (!authToken) {
      const timeout = window.setTimeout(() => {
        setPriceBookItems([])
        setPriceBookError('')
      }, 0)
      return () => window.clearTimeout(timeout)
    }

    const controller = new AbortController()
    const loadingTimeout = window.setTimeout(() => {
      if (controller.signal.aborted) return
      setPriceBookLoading(true)
      setPriceBookError('')
    }, 0)
    fetchPriceBookItems(authToken, controller.signal)
      .then((rows) => setPriceBookItems(rows.map(normalizePriceBookItem)))
      .catch((error) => {
        if (controller.signal.aborted) return
        setPriceBookError(errorMessage(error))
      })
      .finally(() => {
        window.clearTimeout(loadingTimeout)
        if (!controller.signal.aborted) setPriceBookLoading(false)
      })

    return () => {
      window.clearTimeout(loadingTimeout)
      controller.abort()
    }
  }, [authToken])

  const availabilityRequestRef = useRef<AbortController | null>(null)
  const loadAvailabilityBlocks = useCallback(async ({ force = false } = {}) => {
    if (!authToken || !canAssignTechnicians) return
    if (availabilityRequestRef.current) {
      if (!force) return
      availabilityRequestRef.current.abort()
    }

    const controller = new AbortController()
    availabilityRequestRef.current = controller
    try {
      const blocks = await fetchAvailabilityBlocks(authToken, controller.signal)
      if (!controller.signal.aborted) setAvailabilityBlocks(blocks)
    } catch (error) {
      if (!controller.signal.aborted) throw error
    } finally {
      if (availabilityRequestRef.current === controller) availabilityRequestRef.current = null
    }
  }, [authToken, canAssignTechnicians])

  useEffect(() => {
    setAvailabilityBlocks([])
    return () => {
      availabilityRequestRef.current?.abort()
      availabilityRequestRef.current = null
    }
  }, [authToken, canAssignTechnicians])

  useEffect(() => {
    if (!authToken || !canAssignTechnicians || (page !== 'schedule' && !timeOffOpen)) return

    let disposed = false
    let appStateListener: { remove: () => Promise<void> } | undefined
    const refreshIfVisible = () => {
      if (!disposed && document.visibilityState !== 'hidden') {
        void loadAvailabilityBlocks().catch(() => undefined)
      }
    }

    refreshIfVisible()
    const timer = window.setInterval(refreshIfVisible, availabilityBlocksPollIntervalMs)
    document.addEventListener('visibilitychange', refreshIfVisible)
    window.addEventListener('focus', refreshIfVisible)
    window.addEventListener('online', refreshIfVisible)
    if (Capacitor.isNativePlatform()) {
      void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) refreshIfVisible()
      }).then((listener) => {
        if (disposed) void listener.remove()
        else appStateListener = listener
      }).catch(() => undefined)
    }

    return () => {
      disposed = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshIfVisible)
      window.removeEventListener('focus', refreshIfVisible)
      window.removeEventListener('online', refreshIfVisible)
      void appStateListener?.remove()
    }
  }, [authToken, canAssignTechnicians, loadAvailabilityBlocks, page, timeOffOpen])

  const markOffline = useCallback((token?: string, options: { beacon?: boolean } = {}) => {
    if (!token || !isApiConfigured) return
    void sendOffline(token, options).catch(() => undefined)
  }, [])

  const signOut = useCallback(() => {
    markOffline(authToken, { beacon: false })
    setMenuOpen(false)
    setAuth(null)
    setJobs([])
    setActiveId('')
    setPage('schedule')
  }, [authToken, markOffline, setAuth, setJobs])

  const exitApp = useCallback(() => {
    if (!Capacitor.isNativePlatform()) return
    const token = authToken
    if (!token || !isApiConfigured) {
      void CapacitorApp.exitApp()
      return
    }

    void sendOffline(token, { beacon: false })
      .catch(() => undefined)
      .finally(() => {
        void CapacitorApp.exitApp()
      })
  }, [authToken])

  const showToast = useCallback((toastMessage: Omit<Toast, 'id'>) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current)
    }

    setToast({ ...toastMessage, id: Date.now() })
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null)
      toastTimerRef.current = null
    }, toastMessage.type === 'error' ? 6500 : 4200)
  }, [])

  const handleAuthSuccess = useCallback(
    (session: AuthSession) => {
      setAuth(session)
      setPage('schedule')
      showToast({
        type: 'success',
        message: 'Signed in',
        detail: session.user.email,
      })
    },
    [setAuth, showToast],
  )

  const syncJobs = useCallback(
    async ({ notifyNew = false, signal }: { notifyNew?: boolean; signal?: AbortSignal } = {}) => {
      if (!isApiConfigured) return
      if (!authToken) return

      const data = await fetchJobsFromApi(authToken, signal)
      if (!data) return
      await fetchJobDrafts(authToken).then(rows => setJobDrafts(rows.map(row => rowToJob(row)))).catch(() => undefined)

      const knownIds = knownJobIdsRef.current
      const newRows = notifyNew ? data.filter((row) => !knownIds.has(row.id)) : []

      setJobs((current) => {
        return mergeJobListRows(current, data, rowToJob, dirtyJobIdsRef.current)
      })
      knownJobIdsRef.current = new Set(data.map((row) => row.id))

      for (const row of newRows.reverse()) {
        await notifyNewOrder(row).catch(() => undefined)
        showToast({
          type: 'success',
          message: 'New order created',
          detail: `${row.customer} - ${row.appliance}`,
        })
      }
    },
    [authToken, setJobs, showToast],
  )

  useEffect(() => {
    let cancelled = false
    if (!authToken) { setJobDrafts([]); return }
    void fetchJobDrafts(authToken).then(rows => {
      if (!cancelled) setJobDrafts(rows.map(row => rowToJob(row)))
    }).catch(() => {
      if (!cancelled && page === 'clients') showToast({ type: 'error', message: 'Unable to load saved drafts', detail: 'Check your connection and refresh Clients.' })
    })
    return () => { cancelled = true }
  }, [authToken, page, showToast])

  useEffect(() => {
    let cancelled = false
    if (!authToken || !isOwner) { setDirectoryClients([]); return }
    void fetchDirectoryClients(authToken).then(rows => {
      if (!cancelled) setDirectoryClients(rows.map(directoryClientToJob))
    }).catch(() => undefined)
    return () => { cancelled = true }
  }, [authToken, isOwner])

  useEffect(() => {
    if (!activeId.startsWith('client:') && !jobs.some((job) => job.id === activeId)) {
      // Check again on the newest choice: an order may have been opened since this render.
      setActiveId((current) => jobs.some((job) => job.id === current) ? current : jobs[0]?.id ?? '')
    }
  }, [activeId, jobs])

  useEffect(() => {
    knownJobIdsRef.current = new Set(jobs.map((job) => job.id))
  }, [jobs])

  useEffect(() => {
    if (isApiConfigured && !authToken) return
    void prepareOrderNotifications(authToken).catch(() => undefined)
  }, [authToken])

  useEffect(() => {
    if (!isApiConfigured || !authToken) return

    let heartbeatInFlight = false
    const heartbeatController = new AbortController()
    const sendHeartbeatOnce = () => {
      if (heartbeatInFlight || document.visibilityState === 'hidden') return
      heartbeatInFlight = true
      void sendHeartbeat(authToken, heartbeatController.signal)
        .catch(() => undefined)
        .finally(() => {
          heartbeatInFlight = false
        })
    }

    sendHeartbeatOnce()
    const heartbeatTimer = window.setInterval(() => {
      sendHeartbeatOnce()
    }, authHeartbeatIntervalMs)

    const handleOffline = () => markOffline(authToken, { beacon: true })
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        markOffline(authToken, { beacon: !Capacitor.isNativePlatform() })
      } else {
        sendHeartbeatOnce()
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('pagehide', handleOffline)
    window.addEventListener('beforeunload', handleOffline)

    let appStateListener: { remove: () => Promise<void> } | undefined
    if (Capacitor.isNativePlatform()) {
      void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          sendHeartbeatOnce()
        } else {
          markOffline(authToken, { beacon: false })
        }
      }).then((listener) => {
        appStateListener = listener
      })
    }

    return () => {
      heartbeatController.abort()
      window.clearInterval(heartbeatTimer)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('pagehide', handleOffline)
      window.removeEventListener('beforeunload', handleOffline)
      void appStateListener?.remove()
    }
  }, [authToken, markOffline])

  useEffect(() => {
    const jobDetailControllers = jobDetailControllersRef.current
    const emailSaveTimers = emailSaveTimersRef.current

    return () => {
      jobDetailControllers.forEach((controller) => controller.abort())
      jobDetailControllers.clear()
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current)
      }
      emailSaveTimers.forEach((timer) => window.clearTimeout(timer))
      emailSaveTimers.clear()
    }
  }, [])

  useEffect(() => {
    if (!isApiConfigured) return
    if (!authToken) return

    let stopped = false
    let controller: AbortController | null = null

    async function checkForNewJobs(notifyNew = true) {
      if (stopped || controller || document.visibilityState === 'hidden') return
      controller = new AbortController()

      try {
        await syncJobs({ notifyNew, signal: controller.signal })
      } finally {
        controller = null
      }
    }

    const syncNow = (notifyNew = true) => {
      void checkForNewJobs(notifyNew).catch(() => undefined)
    }

    const syncFromPush = (detail?: { event?: string; title?: string; body?: string; call_id?: string; opened?: boolean }) => {
      if (detail?.event === 'receptionist_callback' || detail?.event === 'receptionist_call') {
        if (detail.opened) {
          setReceptionistCallId(detail.call_id || '')
          setPage('receptionist')
        } else {
          showToast({ type: 'success', message: detail.title || 'Incoming call completed', detail: 'Open AI Receptionist > Calls' })
        }
        return
      }
      if (detail?.event === 'deleted') {
        showToast({
          type: 'success',
          message: detail.title || 'Order deleted',
          detail: detail.body,
        })
      }

      void checkForNewJobs(false).catch(() => undefined)
    }

    const timer = window.setInterval(() => {
      syncNow()
    }, jobsPollIntervalMs)

    const syncOnResume = () => {
      if (document.visibilityState === 'hidden') return
      void checkForNewJobs(false).catch(() => undefined)
    }

    const unsubscribePushSync = onPushSync(syncFromPush)
    window.addEventListener('focus', syncOnResume)
    window.addEventListener('online', syncOnResume)
    document.addEventListener('visibilitychange', syncOnResume)

    return () => {
      stopped = true
      controller?.abort()
      window.clearInterval(timer)
      unsubscribePushSync()
      window.removeEventListener('focus', syncOnResume)
      window.removeEventListener('online', syncOnResume)
      document.removeEventListener('visibilitychange', syncOnResume)
    }
  }, [authToken, showToast, syncJobs])

  useEffect(() => {
    if (!isApiConfigured || !authToken) return

    let ignore = false
    const token = authToken

    async function loadProfile() {
      try {
        const user = await fetchCurrentUser(token)
        if (!ignore && user) setAuth((current) => (current ? { ...current, user } : current))
      } catch {
        if (!ignore) signOut()
      }
    }

    void loadProfile()

    return () => {
      ignore = true
    }
  }, [authToken, setAuth, signOut])

  const updateStatus = (id: string, status: JobStatus) => {
    const previousJob = jobs.find((job) => job.id === id)
    setJobs((current) => current.map((job) => (job.id === id ? { ...job, status } : job)))
    void syncJobPatch(id, { status }, authToken)
      .then((savedRow) => {
        if (!savedRow) return
        const savedJob = rowToJob(savedRow)
        setJobs((current) => current.map((job) => (job.id === id ? keepTechnician(savedJob, job) : job)))
      })
      .catch((error) => {
        if (previousJob) {
          setJobs((current) => current.map((job) => (job.id === id ? { ...job, status: previousJob.status } : job)))
        }
        showToast({
          type: 'error',
          message: 'Unable to update status',
          detail: errorMessage(error),
        })
      })
  }

  const loadJobDetails = useCallback(
    (id: string, options: { notifyError?: boolean } = {}) => {
      if (!isApiConfigured || !authToken) {
        setJobs((current) =>
          current.map((job) => (job.id === id ? { ...job, detailsLoaded: true, detailsLoading: false, detailsError: '' } : job)),
        )
        return
      }

      jobDetailControllersRef.current.get(id)?.abort()
      const controller = new AbortController()
      jobDetailControllersRef.current.set(id, controller)
      setJobs((current) =>
        current.map((job) => (job.id === id ? { ...job, detailsLoading: true, detailsError: '' } : job)),
      )

      void fetchJobFromApi(id, authToken, controller.signal)
        .then((row) => {
          if (!row || controller.signal.aborted) return
          const fullJob = rowToJob(row, { detailsLoaded: true })
          setJobs((current) => current.map((job) => (job.id === id ? keepTechnician(fullJob, job) : job)))
        })
        .catch((error) => {
          if (controller.signal.aborted) return
          const detail = errorMessage(error)
          setJobs((current) =>
            current.map((job) =>
              job.id === id ? { ...job, detailsLoaded: false, detailsLoading: false, detailsError: detail } : job,
            ),
          )
          if (options.notifyError !== false) {
            showToast({
              type: 'error',
              message: 'Unable to load full job details',
              detail,
            })
          }
        })
        .finally(() => {
          if (jobDetailControllersRef.current.get(id) !== controller) return
          jobDetailControllersRef.current.delete(id)
          if (controller.signal.aborted) return
          setJobs((current) => current.map((job) => (job.id === id ? { ...job, detailsLoading: false } : job)))
        })
    },
    [authToken, setJobs, showToast],
  )

  const requireFullJobDetails = useCallback(
    (job: Job | undefined, detail = 'Wait until the full job details finish loading, then try again.') => {
      if (!job) return false
      if (canUseJobDetails(job)) return true

      if (!job.detailsLoading && !job.detailsError) loadJobDetails(job.id, { notifyError: false })
      showToast({
        type: 'error',
        message: job.detailsError ? 'Full job details are not loaded' : 'Loading full job details...',
        detail: job.detailsError || detail,
      })
      return false
    },
    [loadJobDetails, showToast],
  )

  const collectPayment = (id: string, amountDollars: number, requireServerAttempts = false) => {
    const job = jobs.find((currentJob) => currentJob.id === id)
    if (!job) return
    if (!requireFullJobDetails(job, 'Payment actions need the full payment history and invoice items.')) return

    const amount = Math.round(Number(amountDollars || 0) * 100)
    if (!Number.isSafeInteger(amount) || amount < 50) {
      showToast({
        type: 'error',
        message: 'Enter payment amount',
        detail: 'Payment amount must be at least $0.50 before collecting.',
      })
      return
    }

    const currentBalance = jobBalance(job)
    if (requireServerAttempts && (!Number.isFinite(currentBalance) || currentBalance <= 0 || amount > Math.round(currentBalance * 100))) {
      showToast({ type: 'error', message: 'Tap to Pay unavailable', detail: 'Refresh the order and check its unpaid balance.' })
      return
    }
    if (currentBalance > 0 && amountDollars - currentBalance > 0.005) {
      showToast({
        type: 'error',
        message: 'Payment is too high',
        detail: 'Payment amount cannot be higher than the order balance.',
      })
      return
    }

    if (paymentBusyId || tapToPayBusyRef.current) {
      showToast({
        type: 'error',
        message: 'Payment is already processing',
        detail: 'Wait for the current Tap to Pay attempt to finish before trying again.',
      })
      return
    }

    if (!isNativeApp) {
      showToast({
        type: 'error',
        message: 'Tap to Pay is available in the Android app',
        detail: 'Use an offline payment method from Payments on web.',
      })
      return
    }

    if (!configuredApiUrl || !authToken) {
      showToast({
        type: 'error',
        message: 'Stripe payment is not ready',
        detail: 'API session is missing. Please sign in again.',
      })
      return
    }

    const apiUrl = configuredApiUrl
    tapToPayBusyRef.current = true
    setPaymentBusyId(id)
    void (async () => {
      let completedJob: Job | null = null
      let activeAttemptId = ''
      let shouldCancelAttempt = false
      try {
        const config = await fetchStripeTerminalConfig(authToken)
        if (requireServerAttempts && config.paymentAttemptsEnabled !== true) {
          throw new Error('Tap to Pay is currently disabled. No payment was started.')
        }
        if (!config.ready || !config.locationId) {
          throw new Error('Stripe Terminal is not configured yet')
        }

        const currency = config.currency || 'usd'
        let supportsServerAttempts = false
        if (config.paymentAttemptsEnabled) {
          try {
            const capabilities = await StripeTerminal.getCapabilities()
            supportsServerAttempts =
              Number(capabilities.stripePaymentProtocolVersion || 0) >= 2 &&
              capabilities.supportsExternalClientSecret === true
          } catch {
            supportsServerAttempts = false
          }
        }

        if (requireServerAttempts && !supportsServerAttempts) {
          throw new Error('Tap to Pay requires an Android app with payment protocol 2 and external client secret support. No payment was started.')
        }
        const result = await StripeTerminal.enableBluetooth()
        if (!result.enabled) throw new Error('Bluetooth is required for Tap to Pay.')
        showToast({ type: 'success', message: 'Tap to Pay is connecting', detail: 'Stripe is preparing the phone reader.' })

        if (!config.paymentAttemptsEnabled || !supportsServerAttempts) {
          const terminalResult = await StripeTerminal.collectPayment({
            apiUrl,
            authToken,
            jobId: id,
            amount,
            currency,
            locationId: config.locationId,
          })
          const paidJob = appendPayment(job, amountDollars, {
            method: 'Tap to Pay',
            paymentIntentId: terminalResult.paymentIntentId,
            status: terminalResult.status,
          })
          completedJob = paidJob

          setJobs((current) => current.map((currentJob) => (currentJob.id === id ? paidJob : currentJob)))
          await syncJobPatch(id, {
            invoice: paidJob.invoice,
            finance_items: paidJob.financeItems,
            paid: paidJob.paid,
            payments: paidJob.payments,
          }, authToken)
          showToast({
            type: 'success',
            message: 'Payment collected',
            detail: `${job.customer} - ${formatMoney(amountDollars)}`,
          })
          if (completedJob) askToSendInvoice(completedJob)
          return
        }

        let storedAttempt = readStoredStripeAttempt(id)
        if (storedAttempt?.attemptId) {
          try {
            await fetchStripePaymentAttempt(storedAttempt.attemptId, authToken)
            activeAttemptId = storedAttempt.attemptId
          } catch {
            clearStoredStripeAttempt(id)
            storedAttempt = null
          }
        }
        const idempotencyKey = storedAttempt && storedAttempt.amountCents === amount && storedAttempt.currency === currency
          ? storedAttempt.idempotencyKey
          : createStripePaymentAttemptIdempotencyKey()

        showToast({
          type: 'success',
          message: 'Preparing Tap to Pay',
          detail: 'The server is reserving this payment attempt.',
        })
        const prepared = await createStripePaymentAttempt({ jobId: id, amountCents: amount, currency, idempotencyKey }, authToken)
        activeAttemptId = prepared.attempt.id
        const clientSecret = prepared.clientSecret || storedAttempt?.clientSecret
        persistStripeAttempt(id, { attemptId: activeAttemptId, idempotencyKey, amountCents: amount, currency, clientSecret })

        if (!clientSecret) {
          showToast({
            type: 'error',
            message: 'Reconciliation required',
            detail: 'This Tap to Pay attempt exists on the server. Verify or cancel it before starting another payment.',
          })
          return
        }

        showToast({
          type: 'success',
          message: 'Waiting for tap',
          detail: 'Collect the card on the Stripe reader screen.',
        })
        shouldCancelAttempt = true
        const terminalResult = await StripeTerminal.collectPayment({
          apiUrl,
          authToken,
          jobId: id,
          amount,
          currency,
          locationId: config.locationId,
          clientSecret,
        })
        shouldCancelAttempt = false

        if (
          terminalResult.paymentIntentId &&
          prepared.attempt.paymentIntentId &&
          terminalResult.paymentIntentId !== prepared.attempt.paymentIntentId
        ) {
          throw new Error('Stripe returned a different PaymentIntent than the server attempt.')
        }

        showToast({
          type: 'success',
          message: 'Verifying payment',
          detail: 'Waiting for the Worker to confirm the Stripe result.',
        })
        const verified = await verifyStripePaymentAttempt(activeAttemptId, authToken)
        if (!verified.recorded || !verified.job) {
          const status = verified.attempt.internalStatus || verified.attempt.stripeStatus || 'unknown'
          showToast({
            type: status === 'canceled' ? 'error' : 'success',
            message: status === 'canceled' ? 'Tap to Pay canceled' : 'Reconciliation required',
            detail: `Stripe status: ${status}. No payment was marked successful locally.`,
          })
          return
        }

        const savedJob = rowToJob(verified.job, { detailsLoaded: true })
        setJobs((current) => current.map((currentJob) => (currentJob.id === id ? keepTechnician(savedJob, currentJob) : currentJob)))
        clearStoredStripeAttempt(id)
        const refreshedRow = await fetchJobFromApi(id, authToken)
        completedJob = refreshedRow ? rowToJob(refreshedRow, { detailsLoaded: true }) : savedJob
        setJobs((current) => current.map((currentJob) => (currentJob.id === id ? keepTechnician(completedJob || savedJob, currentJob) : currentJob)))
        showToast({
          type: 'success',
          message: 'Payment verified',
          detail: `${job.customer} - ${formatMoney(amountDollars)}`,
        })
        if (completedJob) askToSendInvoice(completedJob)
      } catch (error) {
        if (activeAttemptId && shouldCancelAttempt) {
          await cancelStripePaymentAttempt(activeAttemptId, authToken).catch(() => undefined)
        }
        showToast({
          type: 'error',
          message: 'Unable to collect payment',
          detail: errorMessage(error),
        })
      } finally {
        tapToPayBusyRef.current = false
        setPaymentBusyId(null)
      }
    })()
  }

  const registerOfflinePayment = async (id: string, payload: OfflinePaymentInput) => {
    const job = jobs.find((currentJob) => currentJob.id === id)
    if (!job) return false
    if (!requireFullJobDetails(job, 'Offline payments need the full payment history and invoice items.')) return false
    if (!authToken) {
      showToast({
        type: 'error',
        message: 'Session is missing',
        detail: 'Please sign in again before adding a payment.',
      })
      return false
    }

    setPaymentBusyId(id)
    try {
      const savedRow = await createOfflinePayment(id, payload, authToken)
      const savedJob = rowToJob(savedRow, { detailsLoaded: true })
      setJobs((current) => current.map((currentJob) => (currentJob.id === id ? keepTechnician(savedJob, currentJob) : currentJob)))
      showToast({
        type: 'success',
        message: 'Payment saved',
        detail: `${job.customer} - ${formatMoney(centsToMoney(payload.amountCents))}`,
      })
      return true
    } catch (error) {
      showToast({
        type: 'error',
        message: 'Unable to save payment',
        detail: errorMessage(error),
      })
      return false
    } finally {
      setPaymentBusyId(null)
    }
  }

  const voidPayment = async (id: string, paymentId: string, reason: string, disposition?: 'entry_error' | 'returned') => {
    if (!authToken) {
      showToast({
        type: 'error',
        message: 'Session is missing',
        detail: 'Please sign in again before voiding a payment.',
      })
      return false
    }

    setPaymentBusyId(id)
    try {
      const savedRow = await voidOfflinePayment(id, paymentId, { reason, disposition }, authToken)
      const savedJob = rowToJob(savedRow, { detailsLoaded: true })
      setJobs((current) => current.map((currentJob) => (currentJob.id === id ? keepTechnician(savedJob, currentJob) : currentJob)))
      showToast({
        type: 'success',
        message: 'Payment voided',
        detail: 'Balance was recalculated from server data.',
      })
      return true
    } catch (error) {
      showToast({
        type: 'error',
        message: 'Unable to void payment',
        detail: errorMessage(error),
      })
      return false
    } finally {
      setPaymentBusyId(null)
    }
  }

  const askToSendInvoice = (job: Job) => {
    if (!job.email) {
      showToast({
        type: 'error',
        message: 'Client email is missing',
        detail: 'Add client email to send the invoice.',
      })
      return
    }

    const shouldSend = window.confirm(`Send invoice to ${job.email}?`)
    if (!shouldSend) return
    sendInvoice(job.id, job)
  }

  const sendInvoice = (id: string, savedJob?: Job) => {
    if (invoiceSendsRef.current.has(id)) return
    const job = savedJob || jobs.find((currentJob) => currentJob.id === id)
    if (!job) return
    if (!requireFullJobDetails(job, 'Invoices need the full job finance and payment history.')) return

    if (!job.email) {
      showToast({
        type: 'error',
        message: 'Client email is missing',
        detail: 'Open Clients and add the customer email address.',
      })
      return
    }

    invoiceSendsRef.current.add(id)
    void (async () => {
      const timer = emailSaveTimersRef.current.get(id)
      if (timer) {
        window.clearTimeout(timer)
        emailSaveTimersRef.current.delete(id)
        await saveJobEmail(id, job.email)
      }
      await emailSavesRef.current.get(id)
      await sendInvoiceEmail(id, authToken)
    })()
      .then(() => {
        showToast({
          type: 'success',
          message: 'Invoice sent',
          detail: job.email,
        })
      })
      .catch((error) => {
        showToast({
          type: 'error',
          message: 'Unable to send invoice',
          detail: errorMessage(error),
        })
      })
      .finally(() => invoiceSendsRef.current.delete(id))
  }

  const enableTapToPayBluetooth = () => {
    if (!isNativeApp) {
      showToast({
        type: 'error',
        message: 'Bluetooth is only needed on Android',
        detail: 'Open the Android app to use Stripe Tap to Pay.',
      })
      return
    }

    void StripeTerminal.enableBluetooth()
      .then((result) => {
        showToast({
          type: result.enabled ? 'success' : 'error',
          message: result.enabled ? 'Tap to Pay is connecting' : 'Bluetooth denied',
          detail: result.enabled ? 'Bluetooth is ready for Stripe Tap to Pay.' : 'Allow Bluetooth to collect card payments.',
        })
      })
      .catch((error) => {
        showToast({
          type: 'error',
          message: 'Bluetooth is not ready',
          detail: errorMessage(error),
        })
      })
  }

  const updateFinanceItems = async (id: string, financeItems: FinanceItem[]) => {
    const job = jobs.find((currentJob) => currentJob.id === id)
    if (!job || !requireFullJobDetails(job, 'Finance edits need the full invoice details.')) return false

    const invoice = financeTotal(financeItems)
    return syncJobPatch(id, { finance_items: financeItems, invoice }, authToken).then((savedRow) => {
      if (!savedRow) throw new Error('Server did not confirm the item save')
      const confirmed = rowToJob(savedRow, { detailsLoaded: true })
      setJobs((current) => current.map((item) => item.id === id
        ? { ...item, financeItems: confirmed.financeItems, invoice: confirmed.invoice, paid: confirmed.paid, payments: confirmed.payments } : item))
      return true
    }).catch((error) => {
      showToast({
        type: 'error',
        message: 'Unable to save finance',
        detail: errorMessage(error),
      })
      return false
    })
  }

  const savePriceBookItem = async (item: PriceBookItemInput & { id?: string }) => {
    if (!authToken || !isOwner) {
      showToast({ type: 'error', message: 'Owner access required' })
      return null
    }

    try {
      const saved = item.id
        ? await updatePriceBookItem(item.id, item, authToken)
        : await createPriceBookItem(item, authToken)
      const normalized = normalizePriceBookItem(saved)
      setPriceBookItems((current) => [
        normalized,
        ...current.filter((row) => row.id !== normalized.id),
      ].sort(sortPriceBookItems))
      showToast({ type: 'success', message: 'Price book saved', detail: normalized.name })
      return normalized
    } catch (error) {
      showToast({ type: 'error', message: 'Unable to save price book', detail: errorMessage(error) })
      return null
    }
  }

  const archivePriceBookItem = async (item: PriceBookItem) => {
    if (!authToken || !isOwner) return
    try {
      const saved = await updatePriceBookItem(item.id, { active: false }, authToken)
      setPriceBookItems((current) => current.map((row) => (row.id === item.id ? normalizePriceBookItem(saved) : row)))
      showToast({ type: 'success', message: 'Price book item archived', detail: item.name })
    } catch (error) {
      showToast({ type: 'error', message: 'Unable to archive item', detail: errorMessage(error) })
    }
  }

  const createInvoice = (id: string) => {
    const job = jobs.find((currentJob) => currentJob.id === id)
    if (!job) return
    if (!requireFullJobDetails(job, 'Invoice creation needs the full finance and payment history.')) return

    const invoice = jobTotal(job)
    const paid = invoice > 0 && jobPaymentsTotal(job.payments) >= invoice
    setJobs((current) => current.map((currentJob) => (currentJob.id === id ? { ...currentJob, invoice, paid } : currentJob)))
    void syncJobPatch(id, { invoice, paid, finance_items: job.financeItems }, authToken)
      .then(() => {
        showToast({
          type: 'success',
          message: 'Invoice created',
          detail: `${job.customer} - ${formatMoney(invoice)}`,
        })
      })
      .catch((error) => {
        showToast({
          type: 'error',
          message: 'Unable to create invoice',
          detail: errorMessage(error),
        })
      })
  }

  const saveJobEmail = (id: string, email: string) => {
    const pending = (emailSavesRef.current.get(id) || Promise.resolve()).catch(() => undefined)
      .then(() => syncJobPatch(id, { email }, authToken))
    emailSavesRef.current.set(id, pending)
    void pending.then(() => {
      if (emailSavesRef.current.get(id) === pending && !emailSaveTimersRef.current.has(id)) dirtyJobIdsRef.current.delete(id)
    }).catch(() => undefined)
    return pending
  }

  const updateClientField = (id: string, field: 'customer' | 'phone' | 'email' | 'address', value: string) => {
    if (id.startsWith('client:')) {
      setDirectoryClients(current => current.map(client => client.id === id ? { ...client, [field]: value } : client))
      return
    }
    dirtyJobIdsRef.current.add(id)
    setJobs((current) => current.map((job) => (job.id === id ? { ...job, [field]: value } : job)))
    if (field === 'email') {
      const existingTimer = emailSaveTimersRef.current.get(id)
      if (existingTimer) window.clearTimeout(existingTimer)

      const nextTimer = window.setTimeout(() => {
        emailSaveTimersRef.current.delete(id)
        void saveJobEmail(id, value)
          .catch((error) => {
            showToast({
              type: 'error',
              message: 'Unable to save email',
              detail: errorMessage(error),
            })
          })
      }, 450)
      emailSaveTimersRef.current.set(id, nextTimer)
    }
  }

  const updateJobSchedule = (id: string, date: string, window: string, status?: JobStatus) => {
    const previousJob = jobs.find((currentJob) => currentJob.id === id)
    if (!previousJob) return Promise.resolve(false)
    const nextDate = normalizeBookingDateValue(date)
    const nextWindow = normalizeServiceWindowValue(window)
    if (!nextDate || !parseServiceWindows(nextWindow).length) return Promise.resolve(false)
    if (previousJob.date === nextDate && normalizeServiceWindowValue(previousJob.window) === nextWindow) return Promise.resolve(true)

    const nextJob = { ...previousJob, date: nextDate, window: nextWindow, ...(status ? { status } : {}) }
    dirtyJobIdsRef.current.add(id)
    setJobs((current) => current.map((job) => (job.id === id ? nextJob : job)))

    return syncJobPatch(id, { service_date: nextDate, service_window: nextWindow, ...(status ? { status } : {}) }, authToken)
      .then((savedRow) => {
        const savedJob = savedRow ? rowToJob(savedRow) : nextJob
        if (savedJob.date !== nextDate || normalizeServiceWindowValue(savedJob.window) !== nextWindow) {
          dirtyJobIdsRef.current.delete(id)
          setJobs((current) => current.map((job) => (job.id === id ? previousJob : job)))
          showToast({
            type: 'error',
            message: 'Schedule was not saved',
            detail: 'The server returned a different appointment time. Please try again.',
          })
          return false
        }

        dirtyJobIdsRef.current.delete(id)
        setJobs((current) => current.map((job) => (job.id === id ? keepTechnician(savedJob, job) : job)))
        void syncJobs()
        showToast({
          type: 'success',
          message: 'Schedule updated',
          detail: formatJobScheduleLine(savedJob.date, savedJob.window),
        })
        return true
      })
      .catch((error) => {
        dirtyJobIdsRef.current.delete(id)
        setJobs((current) => current.map((job) => (job.id === id ? previousJob : job)))
        showToast({
          type: 'error',
          message: 'Unable to update schedule',
          detail: errorMessage(error),
        })
        return false
      })
  }

  const saveTimeOff = (date: string, allDay: boolean, windows: string[], reason: string) => {
    void saveAvailabilityBlock({ blocked_date: date, all_day: allDay, service_windows: windows, reason }, authToken)
      .then(() => {
        void loadAvailabilityBlocks({ force: true }).catch(() => undefined)
        setTimeOffOpen(false)
        showToast({
          type: 'success',
          message: 'Time off saved',
          detail: allDay ? `${formatDisplayDate(date)} all day` : `${formatDisplayDate(date)} ${windows.length} slot${windows.length === 1 ? '' : 's'}`,
        })
      })
      .catch((error) => {
        showToast({
          type: 'error',
          message: 'Unable to save time off',
          detail: errorMessage(error),
        })
      })
  }

  // The sheet stays open with the reason when the server didn't delete the time off.
  const removeTimeOff = (id: string) => deleteAvailabilityBlock(id, authToken)
    .then(() => {
      setAvailabilityBlocks((current) => current.filter((block) => block.id !== id))
      showToast({ type: 'success', message: 'Time off removed' })
    })
    .finally(() => { void loadAvailabilityBlocks({ force: true }).catch(() => undefined) })

  const saveClient = (id: string) => {
    const directoryClient = directoryClients.find(client => client.id === id)
    if (directoryClient) {
      void updateDirectoryClientInApi({ id, customer: directoryClient.customer, phone: directoryClient.phone, email: directoryClient.email || '', address: directoryClient.address }, authToken)
        .then(() => showToast({ type: 'success', message: 'Client saved', detail: `${directoryClient.customer} updated` }))
        .catch(error => showToast({ type: 'error', message: 'Unable to save client', detail: errorMessage(error) }))
      return
    }
    const job = jobs.find((currentJob) => currentJob.id === id)
    if (!job) return

    void syncJobPatch(id, {
      customer: job.customer,
      phone: job.phone,
      email: job.email,
      address: job.address,
    }, authToken)
      .then(() => {
        dirtyJobIdsRef.current.delete(id)
        showToast({
          type: 'success',
          message: 'Client saved',
          detail: `${job.customer} updated`,
        })
      })
      .catch((error) => {
        showToast({
          type: 'error',
          message: 'Unable to save client',
          detail: errorMessage(error),
        })
    })
  }

  const saveJobDetails = (id: string, patch: JobEditablePatch) => {
    const previousJob = jobs.find((currentJob) => currentJob.id === id)
    if (!previousJob || !canUseJobDetails(previousJob)) return Promise.resolve(null)
    if (!Object.keys(patch).length) return Promise.resolve({ job: previousJob, snapshot: jobEditableDraft(previousJob) })

    const nextJob = {
      ...previousJob,
      customer: patch.customer ?? previousJob.customer,
      phone: patch.phone ?? previousJob.phone,
      email: patch.email ?? previousJob.email,
      address: patch.address ?? previousJob.address,
      appliance: patch.appliance ?? previousJob.appliance,
      issue: patch.issue ?? previousJob.issue,
      details: patch.details ?? previousJob.details,
      jobText: patch.job_text ?? previousJob.jobText,
    }

    dirtyJobIdsRef.current.add(id)
    setJobs((current) => current.map((job) => (job.id === id ? nextJob : job)))

    return syncJobPatch(id, patch, authToken)
      .then(async (savedRow) => {
        let confirmedRow = savedRow
        if (isApiConfigured && authToken) {
          confirmedRow = await fetchJobFromApi(id, authToken)
        }

        const savedJob = confirmedRow ? rowToJob(confirmedRow, { detailsLoaded: true }) : nextJob
        const mismatches = unconfirmedJobEditableFields(savedJob, patch)
        if (mismatches.length) {
          throw new Error(`Server did not confirm saved fields: ${mismatches.join(', ')}`)
        }

        dirtyJobIdsRef.current.delete(id)
        setJobs((current) => current.map((job) => (job.id === id ? keepTechnician(savedJob, job) : job)))
        showToast({
          type: 'success',
          message: 'Job details saved',
          detail: `ORDER# ${orderNumbers.get(id) || formatOrderNumber(1)} updated`,
        })
        return { job: savedJob, snapshot: jobEditableDraft(savedJob) }
      })
      .catch((error) => {
        dirtyJobIdsRef.current.delete(id)
        setJobs((current) => current.map((job) => (job.id === id ? previousJob : job)))
        showToast({
          type: 'error',
          message: 'Unable to save job details',
          detail: errorMessage(error),
        })
        return null
      })
  }

  const assignTechnician = (id: string, technicianUserId: string) => {
    if (!canAssignTechnicians) return

    const previousJob = jobs.find((currentJob) => currentJob.id === id)
    if (!previousJob) return

    const technician = technicians.find((user) => user.user_id === technicianUserId)
    const nextJob = {
      ...previousJob,
      createdByUserId: technicianUserId || null,
      technicianName: technician?.name || null,
      technicianEmail: technician?.email || null,
    }

    setJobs((current) => current.map((job) => (job.id === id ? nextJob : job)))

    void syncJobPatch(id, { created_by_user_id: technicianUserId || null }, authToken)
      .then(() => {
        showToast({
          type: 'success',
          message: technician ? 'Technician assigned' : 'Technician removed',
          detail: technician ? `${previousJob.customer} -> ${technician.name || technician.email}` : previousJob.customer,
        })
      })
      .catch((error) => {
        setJobs((current) => current.map((job) => (job.id === id ? previousJob : job)))
        showToast({
          type: 'error',
          message: 'Unable to assign technician',
          detail: errorMessage(error),
        })
      })
  }

  const openClient = (id: string) => {
    clientReturnPageRef.current = resolveReturnPage('clients')
    if (split) setSideList('clients')
    setActiveId(id)
    setPage('clientEdit')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const deleteOrder = (id: string) => {
    const job = jobs.find((currentJob) => currentJob.id === id)
    if (!job) return

    const shouldDelete = window.confirm(`Delete ORDER# ${orderNumbers.get(job.id) || formatOrderNumber(1)} for ${job.customer}?`)
    if (!shouldDelete) return

    const returnPage = pageRef.current === 'job' ? openList || jobReturnPageRef.current : pageRef.current

    setJobs((current) => current.filter((currentJob) => currentJob.id !== id))
    setActiveId((current) => {
      if (current !== id) return current
      const nextJob = jobs.find((currentJob) => currentJob.id !== id)
      return nextJob?.id ?? ''
    })
    restoreJobsScrollRef.current = returnPage === 'dashboard'
    setPage(returnPage)

    void deleteJob(id, authToken, activeOrderNumber)
      .then(() => {
        showToast({
          type: 'success',
          message: `ORDER# ${activeOrderNumber} deleted`,
          detail: `${job.customer} removed`,
        })
      })
      .catch((error) => {
        setJobs((current) => [job, ...current])
        setActiveId(id)
        setPage('job')
        showToast({
          type: 'error',
          message: 'Unable to delete order',
          detail: errorMessage(error),
        })
      })
  }

  const selectExistingCustomer = (client: Job) => {
    setForm(current => ({ ...current, customer: client.customer, phone: client.phone, email: client.email || '', address: client.address }))
    setSelectedCoords({ lat: client.lat, lng: client.lng })
  }

  const addJob = (event: { preventDefault: () => void }, allowOverlap = false) => {
    event.preventDefault()
    if (!form.customer || !form.phone || !form.address || !form.appliance || !parseServiceWindows(form.window).length) return
    if (creatingJobRef.current) return
    if (allowOverlap && !window.confirm(`Create an overlapping appointment on ${form.date}, ${form.window}? The existing appointment will not be moved or deleted.`)) return
    creatingJobRef.current = true
    setCreatingJob(true)

    const nextJob: Job = {
      ...form,
      id: newJobIdRef.current || (newJobIdRef.current = createJobId()),
      details: normalizeJobText(form.details),
      jobText: normalizeJobText(form.jobText),
      status: 'new',
      invoice: 0,
      paid: false,
      financeItems: defaultFinanceItems(0),
      payments: [],
      lat: selectedCoords.lat,
      lng: selectedCoords.lng,
      detailsLoaded: true,
    }

    const orderNumber = formatOrderNumber(jobs.length + 1)
    void saveJob(nextJob, authToken, allowOverlap)
      .then((savedRow) => {
        const savedJob = savedRow ? rowToJob(savedRow) : nextJob
        setJobs((current) => [savedJob, ...current.filter(job => job.id !== savedJob.id)])
        setQuery('')
        setActiveId(savedJob.id)
        jobReturnPageRef.current = newJobReturnPageRef.current
        setPage('job')
        setForm(emptyForm)
        newJobIdRef.current = ''
        setBookingConflict(false)
        setJobDrafts(current => current.filter(job => job.id !== nextJob.id))
        showToast({
          type: 'success',
          message: `ORDER# ${orderNumber} created`,
          detail: `${nextJob.customer} - ${nextJob.appliance}`,
        })

        void syncJobs({ notifyNew: false }).catch(() => undefined)
      })
      .catch((error) => {
        if (error instanceof ApiError && error.code === 'BOOKING_CONFLICT_DRAFT_SAVED') {
          setJobDrafts(current => [nextJob, ...current.filter(job => job.id !== nextJob.id)])
          setBookingConflict(true)
        }
        showToast({
          type: 'error',
          message: 'Unable to create order',
          detail: errorMessage(error),
        })
    }).finally(() => {
      creatingJobRef.current = false
      setCreatingJob(false)
    })
  }

  const handlePlaceChanged = () => {
    const place = autocompleteRef.current?.getPlace()
    if (!place) return

    const address = place.formatted_address || place.name || form.address
    const location = place.geometry?.location
    setForm((current) => ({ ...current, address }))

    if (location) {
      setSelectedCoords({ lat: location.lat(), lng: location.lng() })
    }
  }

  const openJob = (id: string) => {
    if (id === activeId && pageRef.current === 'job') return
    if (!leavesOpenJob()) return
    if (pageRef.current !== 'job') setSideList(pageRef.current === 'schedule' || pageRef.current === 'dashboard' ? pageRef.current : split && (pageRef.current === 'new' || pageRef.current === 'clientEdit') ? sideList : '')
    if (pageRef.current === 'dashboard') {
      const card = document.querySelector<HTMLElement>(`[data-history-job-id="${CSS.escape(id)}"]`)
      jobsScrollRef.current = { id, top: card?.getBoundingClientRect().top ?? 0, scrollY: window.scrollY }
    }
    setActiveId(id)
    jobReturnPageRef.current = resolveReturnPage(jobReturnPageRef.current)
    setPage('job')
    window.scrollTo({ top: 0, behavior: 'instant' })
    loadJobDetails(id)
  }

  const openReceptionistRecord = async (id: string, destination: 'job' | 'clientEdit', returnPage: ReturnPage = 'receptionist') => {
    try {
      const row = await fetchJobFromApi(id, authToken)
      if (!row) throw new Error('Related job is unavailable')
      const job = rowToJob(row, { detailsLoaded: true })
      setJobs(current => current.some(item => item.id === id) ? current.map(item => item.id === id ? job : item) : [...current, job])
      setActiveId(id)
      jobReturnPageRef.current = returnPage
      clientReturnPageRef.current = returnPage
      setSideList('')
      setPage(destination)
      window.scrollTo({ top: 0, behavior: 'instant' })
    } catch (error) { showToast({ type: 'error', message: 'Unable to open related record', detail: errorMessage(error) }) }
  }

  const openNewJob = () => {
    if (!leavesOpenJob()) return
    unlockWebChime()
    setMenuOpen(false)
    newJobReturnPageRef.current = resolveReturnPage('schedule')
    setSideList('schedule')
    setPage('new')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const openTimeOff = () => {
    setMenuOpen(false)
    setTimeOffOpen(true)
  }

  useEffect(() => {
    if (!authToken || !isOwner || !configuredApiUrl) { setNewCalls(0); callsSeenRef.current.id = ''; return }
    const controller = new AbortController()
    const load = () => {
      if (document.visibilityState === 'hidden') return
      const run = callsSeenRef.current.run
      void fetch(`${configuredApiUrl}/api/receptionist/stats`, { headers: { Authorization: `Bearer ${authToken}` }, signal: controller.signal })
        .then(async response => response.ok ? await response.json() as { new_calls?: number } : null)
        .then(stats => { if (stats && run === callsSeenRef.current.run) setNewCalls(Number(stats.new_calls) || 0) })
        .catch(() => undefined)
    }
    load()
    const timer = window.setInterval(load, 300000)
    const unsubscribe = onPushSync(detail => { if (detail?.event === 'receptionist_callback' || detail?.event === 'receptionist_call') load() })
    document.addEventListener('visibilitychange', load)
    return () => { controller.abort(); window.clearInterval(timer); unsubscribe(); document.removeEventListener('visibilitychange', load) }
  }, [authToken, isOwner, page])

  // The Calls page is on screen with this newest call: the number starts again from zero on every device of this account.
  const onCallsSeen = useCallback((id: string) => {
    const seen = callsSeenRef.current
    if (!authToken || seen.saving || seen.id === id) return
    seen.saving = true
    seen.run++
    void fetch(`${configuredApiUrl}/api/receptionist/calls-seen`, { method: 'POST', headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ call_id: id }) })
      .then(async response => { if (response.ok) { const left = await response.json() as { new_calls: number }; seen.id = id; setNewCalls(left.new_calls) } })
      .catch(() => undefined)
      .finally(() => { seen.saving = false; seen.run++ })
  }, [authToken])

  useLayoutEffect(() => {
    document.documentElement.classList.toggle('crm-ui', !isBookingPage)
  }, [isBookingPage])

  useLayoutEffect(() => {
    const bar = topbarRef.current
    const root = document.documentElement
    if (!bar) { root.style.setProperty('--topbar-height', '0px'); return }
    const measure = () => root.style.setProperty('--topbar-height', `${bar.offsetHeight}px`)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(bar)
    return () => observer.disconnect()
  }, [page, split, sideList])

  const focusDay = scheduleDay.day || todayDate
  const visitsByDay = new Map(scheduleGroups.map(group => [group.date, group.jobs.length]))
  const closedDays = new Set(availabilityBlocks.filter(block => block.all_day).map(block => normalizeBookingDateValue(block.blocked_date)))
  const searching = Boolean(query.trim())

  // On a wide screen the list stays on the left and the open order, client or form takes the rest.
  const openList: SideList = !split ? '' : page === 'schedule' || page === 'dashboard' || page === 'clients' ? page
    : page === 'job' || page === 'new' || (page === 'clientEdit' && sideList === 'clients') ? sideList : ''
  const showList = (next: 'schedule' | 'dashboard') => {
    if (!openList || (page !== 'job' && page !== 'new')) { goToPage(next); return }
    setSideList(next)
    jobReturnPageRef.current = next
  }
  useEffect(() => {
    if (isBookingPage || (isApiConfigured && !auth) || !openList || (page !== 'schedule' && page !== 'dashboard')) return
    const first = page === 'schedule' ? nextVisit(scheduleGroups, todayDate) || scheduleGroups[0]?.jobs[0] : jobHistory[0]
    if (first) openJob(first.id)
  })

  const scheduleTopbar = (current: Page | SideList) => <header className="topbar schedule-topbar" ref={topbarRef}>
          <div className="page-title">
            <h1><small>{todayLabel}</small>Schedule</h1>
            <button type="button" className="ui-icon" aria-label={searchOpen || searching ? 'Close search' : 'Search orders'} aria-expanded={searchOpen || searching} onClick={() => { setSearchOpen(!(searchOpen || searching)); setQuery('') }}>{searchOpen || searching ? <X size={22} /> : <Search size={22} />}</button>
            {canAssignTechnicians ? <button type="button" className="ui-icon" aria-label="Time off" title="Time off" onClick={openTimeOff}><CalendarOff size={22} /></button> : null}
          </div>
          {searchOpen || searching ? <label className="ui-find"><Search size={20} /><input autoFocus type="search" aria-label="Search orders" value={query} onChange={event => setQuery(event.target.value)} placeholder="Client, phone, address, order number" /></label> : null}
          <div className="ui-seg" role="group" aria-label="Schedule or history">
            <button type="button" aria-pressed={current === 'schedule'} onClick={() => showList('schedule')}>Upcoming{searching ? ` ${activeScheduleJobs.length}` : ''}</button>
            <button type="button" aria-pressed={current === 'dashboard'} onClick={() => showList('dashboard')}>History{searching ? ` ${jobHistory.length}` : ''}</button>
          </div>
          {current === 'schedule' && !searching ? <WeekStrip day={viewedDay || focusDay} today={todayDate} visits={visitsByDay} closed={closedDays} onChoose={day => { setViewedDay(day); setScheduleDay(current => ({ day, request: current.request + 1 })) }} /> : null}
        </header>
  const historyList = () => <JobHistoryList
            jobs={jobHistory}
            selectedId={openList && page === 'job' ? activeId : undefined}
            statusFilter={jobHistoryFilter}
            onChangeStatusFilter={setJobHistoryFilter}
            loading={jobsLoadState.loading}
            error={jobsLoadState.error}
            totalJobs={jobs.length}
            filteredJobs={searchedJobs.length}
            orderNumbers={orderNumbers}
            onOpenJob={openJob}
          />
  const scheduleList = () => <ScheduleTimeline
            groups={scheduleGroups}
            selectedId={openList && page === 'job' ? activeId : undefined}
            blocks={availabilityBlocks}
            onDeleteTimeOff={setTimeOffToDelete}
            loading={jobsLoadState.loading}
            error={jobsLoadState.error}
            totalJobs={jobs.length}
            filteredJobs={activeScheduleJobs.length}
            showingSearchResults={searching}
            orderNumbers={orderNumbers}
            todayDate={todayDate}
            focusDate={focusDay}
            focusRequest={scheduleDay.request}
            onViewDay={setViewedDay}
            onOpenJob={openJob}
            onDoneJob={(id) => updateStatus(id, 'complete')}
            onCancelJob={(id) => updateStatus(id, 'canceled')}
            onDeleteJob={deleteOrder}
          />
  const clientsList = () => <ClientsPage
            jobs={listedJobs}
            directory={clientsWithoutOrders}
            openId={openList ? activeId : undefined}
            openFirst={openList === 'clients' && page === 'clients'}
            drafts={jobDrafts}
            onResumeDraft={draft => {
              if (openList && !leavesOpenJob()) return
              setSideList('schedule')
              newJobIdRef.current = draft.id
              setForm({ customer: draft.customer, phone: draft.phone, email: draft.email || '', address: draft.address, appliance: draft.appliance, issue: draft.issue, details: draft.details || '', jobText: draft.jobText || '', date: draft.date, window: draft.window })
              setSelectedCoords({ lat: draft.lat, lng: draft.lng })
              setBookingConflict(false)
              newJobReturnPageRef.current = 'clients'
              setPage('new')
              window.scrollTo({ top: 0, behavior: 'instant' })
            }}
            orderNumbers={orderNumbers}
            onAddClient={openNewJob}
            onEditClient={id => { if (!openList || leavesOpenJob()) openClient(id) }}
          />

  if (isBookingPage) {
    return (
      <BookingPage
        googleMapsReady={Boolean(googleMapsKey && isLoaded)}
      />
    )
  }

  if (isApiConfigured && !auth) {
    return (
      <main className="app-shell auth-shell">
        <ToastBanner toast={toast} />
        <AuthPage onAuthSuccess={handleAuthSuccess} onToast={showToast} />
      </main>
    )
  }

  return (
    <main className="app-shell">
      <PullToRefresh onRefresh={async () => {
        await Promise.all([syncJobs(), loadAvailabilityBlocks({ force: true })])
        if (page === 'job' && activeId && !dirtyJobIdsRef.current.has(activeId)) {
          const row = await fetchJobFromApi(activeId, authToken)
          if (row && !dirtyJobIdsRef.current.has(activeId)) {
            setJobs(current => current.map(job => job.id === activeId ? rowToJob(row, { detailsLoaded: true }) : job))
          }
        }
        window.dispatchEvent(new Event('focus'))
      }} onError={error => showToast({ type: 'error', message: 'Unable to refresh', detail: errorMessage(error) })} />
      <ToastBanner toast={toast} />
      <button
        className={`menu-backdrop ${menuOpen && !wide ? 'visible' : ''}`}
        type="button"
        aria-label="Close menu"
        aria-hidden={!menuOpen}
        tabIndex={menuOpen ? 0 : -1}
        onClick={() => setMenuOpen(false)}
      />
      <aside className={`sidebar ${menuOpen ? 'open' : ''}`} aria-label="Main navigation" aria-hidden={!menuOpen && !wide}>
        <div className="sidebar-head">
          <button className="brand-row brand-button" type="button" onClick={() => goToPage('schedule')}>
            <span className="app-icon"><img src="/favicon.png" alt="" /></span>
            <span>Alex Appliance Repair</span>
          </button>
          <h2>More</h2>
          <SideToggle />
          <button className="menu-close ui-icon" type="button" aria-label="Close menu" onClick={() => setMenuOpen(false)}>
            <X size={22} />
          </button>
        </div>
        <button className="ui-btn go side-new" type="button" onClick={openNewJob}><Plus size={20} />New job</button>
        <nav className="side-nav" aria-label="Main">
          <button className="in-tabs" aria-current={page === 'schedule' || page === 'dashboard' || (page === 'job' && sideList && sideList !== 'clients') ? 'page' : undefined} type="button" onClick={() => goToPage('schedule')}>
            <CalendarDays size={20} /><span>Schedule</span>
          </button>
          <button className="in-tabs" aria-current={page === 'clients' || page === 'clientEdit' || (page === 'job' && sideList === 'clients') ? 'page' : undefined} type="button" onClick={() => goToPage('clients')}>
            <UsersRound size={20} /><span>Clients</span>
          </button>
          {isOwner ? <button className="in-tabs" aria-current={page === 'receptionist' ? 'page' : undefined} type="button" onClick={() => goToPage('receptionist')}>
            <Headset size={20} /><span>Calls</span>{newCalls ? <em aria-label={`${newCalls} new`}>{newCalls}</em> : null}
          </button> : null}
          {isOwner ? <button aria-current={page === 'statistics' ? 'page' : undefined} type="button" onClick={() => goToPage('statistics')}>
            <ChartNoAxesColumn size={20} /><span>Statistics<small>Income, orders, calls</small></span>
          </button> : null}
          {isOwner ? <button aria-current={page === 'inventory' ? 'page' : undefined} type="button" onClick={() => goToPage('inventory')}>
            <Package size={20} /><span>Inventory<small>Parts you have in stock</small></span>
          </button> : null}
          {canAssignTechnicians ? <button type="button" onClick={openTimeOff}>
            <CalendarOff size={20} /><span>Time off<small>Close days for booking</small></span>
          </button> : null}
          <button aria-current={page === 'owner' ? 'page' : undefined} type="button" onClick={() => goToPage('owner')}>
            <Settings size={20} /><span>Settings<small>{isOwner ? 'Team, price book, connections' : 'Your account'}</small></span>
          </button>
        </nav>
        <div className="session-card">
          <span>{auth?.user.name || 'Alex Field'}<small>{auth?.user.email || 'Online crew workspace'}</small></span>
          {auth ? <div className="session-actions">
            <button type="button" onClick={signOut}><LogOut size={18} />Log out</button>
            {isNativeApp ? <button type="button" onClick={exitApp}><Power size={18} />Exit app</button> : null}
          </div> : null}
        </div>
      </aside>

      {page === 'job' || page === 'new' || page === 'clientEdit' ? null : <BottomTabs
        current={page === 'schedule' || page === 'dashboard' ? 'schedule' : page === 'clients' || page === 'receptionist' ? page : 'more'}
        canSeeCalls={Boolean(isOwner)}
        newCalls={newCalls}
        moreOpen={menuOpen}
        onGo={goToPage}
        onNewJob={openNewJob}
        onMore={() => setMenuOpen(open => !open)}
      />}
      {openList ? <aside key={openList} className="job-side-list" aria-label={openList === 'schedule' ? 'Upcoming visits' : openList === 'dashboard' ? 'Order history' : 'Clients'}>
        {openList === 'clients' ? clientsList() : <>{scheduleTopbar(openList)}{openList === 'schedule' ? scheduleList() : historyList()}</>}
      </aside> : null}
      <section className={`workspace page-${page}${page === 'job' ? ' job-workspace' : ''}${openList ? ` with-side-list beside-${openList}` : ''}`}>
        {openList && (page === 'schedule' || page === 'dashboard' || page === 'clients') ? null : page === 'schedule' || page === 'dashboard' ? scheduleTopbar(page) : page === 'job' ? null : <header className={`topbar back-topbar${page === 'clients' || page === 'receptionist' ? ' root' : ''}`}>
          <button className="ui-icon" type="button" aria-label="Back" onClick={handleAppBack}><ArrowLeft size={22} /></button>
        </header>}

          {page === 'inventory' && auth?.user.role === 'owner' ? <InventoryPage token={authToken || ''}/> : page === 'receptionist' && auth?.user.role === 'owner' ? <ReceptionistPage token={authToken || ''} callId={receptionistCallId} onSeen={onCallsSeen} onDetailClosed={onCallDetailClosed} onOpenJob={id => void openReceptionistRecord(id, 'job')} onOpenCustomer={id => void openReceptionistRecord(id, 'clientEdit')} /> : page === 'statistics' && auth?.user.role === 'owner' ? <StatisticsPage token={authToken} view={statisticsView} onViewChange={setStatisticsView} orderNumbers={orderNumbers} onOpenJob={id => openReceptionistRecord(id, 'job', 'statistics')} /> : openList && (page === 'schedule' || page === 'dashboard' || page === 'clients') ? null : page === 'dashboard' ? historyList() : page === 'schedule' ? scheduleList() : page === 'clients' ? clientsList() : page === 'clientEdit' ? (
          <ClientEditPage
            key={openList ? activeId : undefined}
            jobs={listedJobs}
            orderNumbers={orderNumbers}
            client={activeDirectoryClient ?? activeJob}
            historyToken={isOwner ? authToken : undefined}
            onFieldChange={updateClientField}
            onOpenJob={openJob}
            onSave={saveClient}
            onNewJob={client => { openNewJob(); selectExistingCustomer(client) }}
          />
        ) : page === 'new' ? (
          <section className="new-job-page">
            <form className="job-form" id="new-job" onSubmit={addJob}>
              <h1>New job</h1>
              <section>
                <h2>Client</h2>
                <CustomerSearch
                  jobs={searchableClients}
                  value={form.customer}
                  onChange={(customer) => setForm(current => ({ ...current, customer }))}
                  onSelect={selectExistingCustomer}
                />
                <div className="ui-two">
                  <CustomerSearch jobs={searchableClients} field="phone" value={form.phone} onChange={phone => setForm(current => ({ ...current, phone }))} onSelect={selectExistingCustomer} />
                  <label>
                    Email
                    <input
                      autoComplete="email"
                      type="email"
                      placeholder="Optional"
                      value={form.email}
                      onChange={(event) => setForm({ ...form, email: event.target.value })}
                    />
                  </label>
                </div>
                <CustomerSearch jobs={searchableClients} field="address" value={form.address} onChange={address => setForm(current => ({ ...current, address }))} onSelect={selectExistingCustomer}
                  wrapInput={input => googleMapsKey && isLoaded ? (
                    <Autocomplete onLoad={(instance) => (autocompleteRef.current = instance)} onPlaceChanged={handlePlaceChanged}>
                      {input}
                    </Autocomplete>
                  ) : input}
                />
              </section>
              <section>
                <h2>Problem</h2>
                <label>
                  Appliance
                  <input
                    value={form.appliance}
                    onChange={(event) => setForm({ ...form, appliance: event.target.value })}
                    placeholder="GE oven, LG washer..."
                    required
                  />
                </label>
                <label>
                  Problem
                  <textarea value={form.issue} onChange={(event) => setForm({ ...form, issue: event.target.value })} rows={3} />
                </label>
              </section>
              <section className="new-job-schedule">
                <h2>Visit</h2>
                <label>
                  Date
                  <input value={form.date} type="date" onChange={(event) => setForm({ ...form, date: event.target.value })} />
                </label>
                <VisitWindows value={form.window} onChange={window => setForm(current => ({ ...current, window }))} />
              </section>
              {bookingConflict ? <div className="job-conflict-notice" role="status">
                <p>Client and job saved as a draft in Clients. Choose another time or confirm an overlapping appointment.</p>
                {auth?.user.role === 'owner' ? <button className="ui-btn" type="button" disabled={creatingJob} onClick={event => addJob(event, true)}>Create at this time anyway</button> : null}
              </div> : null}
              <div className="job-next">
                <button className="ui-btn go" type="submit" disabled={creatingJob || !parseServiceWindows(form.window).length}>
                  <Check size={20} />
                  {creatingJob ? 'Saving...' : 'Save job'}
                </button>
              </div>
            </form>
          </section>
        ) : page === 'owner' && auth ? (
          <OwnerCabinet auth={auth} onToast={showToast} priceBookItems={priceBookItems} priceBookLoading={priceBookLoading} priceBookError={priceBookError} onSavePriceBookItem={savePriceBookItem} onArchivePriceBookItem={archivePriceBookItem} />
        ) : (
          <section className="job-page">
            {activeJob ? (
              <JobDetails
                key={activeJob.id}
                activeJob={activeJob}
                orderNumber={activeOrderNumber}
                authToken={authToken}
                onBack={handleAppBack}
                onRegisterOverlayBack={registerOverlayBackHandler}
                onOpenClient={openClient}
                onStatusChange={updateStatus}
                onDelete={deleteOrder}
                onCollectTapToPay={(id, amount) => collectPayment(id, amount, true)}
                onRegisterOfflinePayment={registerOfflinePayment}
                onVoidOfflinePayment={voidPayment}
                onEnableBluetooth={enableTapToPayBluetooth}
                onFinanceItemsChange={updateFinanceItems}
                onCreateInvoice={createInvoice}
                onSendInvoice={id => { const job = jobs.find(current => current.id === id); if (job) askToSendInvoice(job) }}
                onSaveJobDetails={saveJobDetails}
                onScheduleChange={updateJobSchedule}
                onRetryDetails={loadJobDetails}
                onToast={showToast}
                priceBookItems={priceBookItems}
                priceBookLoading={priceBookLoading}
                priceBookError={priceBookError}
                onSavePriceBookItem={savePriceBookItem}
                onArchivePriceBookItem={archivePriceBookItem}
                technicians={technicians}
                canAssignTechnicians={canAssignTechnicians}
                isOwner={Boolean(isOwner)}
                onAssignTechnician={assignTechnician}
                paymentBusy={paymentBusyId === activeJob.id}
                isNativeApp={isNativeApp}
              />
            ) : (
              <div className="empty-state">No matching jobs</div>
            )}
          </section>
        )}
      </section>
      {timeOffOpen ? (
        <TimeOffDialog
          blocks={availabilityBlocks}
          onClose={() => setTimeOffOpen(false)}
          onDelete={setTimeOffToDelete}
          onSave={saveTimeOff}
        />
      ) : null}
      {timeOffToDelete ? <TimeOffDeleteSheet key={timeOffToDelete.id} block={timeOffToDelete} when={timeOffLabel(timeOffToDelete)} onDelete={removeTimeOff} errorText={errorMessage}
        onClose={deleted => { setTimeOffToDelete(null); if (deleted) setTimeOffOpen(false) }} /> : null}
    </main>
  )
}

function ToastBanner({ toast }: { toast: Toast | null }) {
  if (!toast) return null

  return (
    <div className={`toast-banner ${toast.type}`} role="status" aria-live="polite">
      <strong>{toast.message}</strong>
      {toast.detail ? <span>{toast.detail}</span> : null}
    </div>
  )
}

function BookingPage({ googleMapsReady }: { googleMapsReady: boolean }) {
  const [method, setMethod] = useState<BookingMethod>(null)
  const { step, setStep } = useBookingStep()
  const [service, setService] = useState('')
  const [date, setDate] = useState('')
  const [windowValue, setWindowValue] = useState('')
  const [details, setDetails] = useState({
    firstName: '',
    lastName: '',
    phone: '',
    email: '',
    address: '',
    city: '',
    state: 'Indiana',
    zip: '',
    issue: '',
  })
  const [website, setWebsite] = useState('')
  const [modelPhotos, setModelPhotos] = useState<File[]>([])
  const [weekOffset, setWeekOffset] = useState(0)
  const [bookingSessionId, setBookingSessionId] = useState('')
  const [turnstileSiteKey, setTurnstileSiteKey] = useState('')
  const [googleActionsEnabled, setGoogleActionsEnabled] = useState(false)
  const [customerEmailEnabled, setCustomerEmailEnabled] = useState(false)
  const [calendarInvitationsEnabled, setCalendarInvitationsEnabled] = useState(false)
  const [turnstileToken, setTurnstileToken] = useState('')
  const [bookedWindows, setBookedWindows] = useState<string[]>([])
  const [availabilityBusy, setAvailabilityBusy] = useState(false)
  const [toast, setToast] = useState<Toast | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmedJob, setConfirmedJob] = useState<JobRow | null>(null)
  const bookingAutocompleteRef = useRef<google.maps.places.Autocomplete | null>(null)
  const turnstileContainerRef = useRef<HTMLDivElement | null>(null)
  const turnstileWidgetIdRef = useRef<string | null>(null)
  const toastTimerRef = useRef<number | null>(null)
  const bookingStepRef = useRef(step)
  const startedAtRef = useRef(Date.now())
  const availableDates = useMemo(() => createBookingWeek(weekOffset), [weekOffset])
  const selectedDate = availableDates.find((option) => option.value === date)
  const bookedWindowSet = useMemo(() => new Set(bookedWindows), [bookedWindows])
  const selectedWindowIsBooked = Boolean(date && windowValue && bookedWindowSet.has(windowValue))
  const modelPhotoNames = useMemo(() => modelPhotos.map((file) => file.name), [modelPhotos])
  const fullName = `${details.firstName.trim()} ${details.lastName.trim()}`.trim()
  const fullAddress = formatBookingAddress(details)

  const showBookingToast = useCallback((toastMessage: Omit<Toast, 'id'>) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    setToast({ ...toastMessage, id: Date.now() })
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null)
      toastTimerRef.current = null
    }, toastMessage.type === 'error' ? 6500 : 4200)
  }, [])

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    }
  }, [])

  useEffect(() => {
    bookingStepRef.current = step
  }, [step])

  useEffect(() => {
    if (step !== 1 || date) return
    const firstAvailableDate = availableDates.find((option) => !option.disabled)?.value || ''
    if (firstAvailableDate) setDate(firstAvailableDate)
  }, [availableDates, date, step])

  useEffect(() => {
    const currentBuildAsset = getCurrentAppBuildAsset()
    if (!currentBuildAsset) return

    let stopped = false

    const refreshIfNewBuildIsLive = () => {
      if (document.querySelector('.voice-booking.voice-active')) return
      if (bookingStepRef.current > 1) return

      void fetch(`${window.location.pathname}?buildcheck=${Date.now()}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache',
        },
      })
        .then((response) => (response.ok ? response.text() : ''))
        .then((html) => {
          if (stopped || document.querySelector('.voice-booking.voice-active')) return
          const liveBuildAsset = getBuildAssetFromHtml(html)
          if (liveBuildAsset && liveBuildAsset !== currentBuildAsset) {
            window.location.replace(`${window.location.pathname}?fresh=${Date.now()}${window.location.hash}`)
          }
        })
        .catch(() => undefined)
    }

    const timerId = window.setInterval(refreshIfNewBuildIsLive, 15000)
    window.addEventListener('focus', refreshIfNewBuildIsLive)
    document.addEventListener('visibilitychange', refreshIfNewBuildIsLive)

    return () => {
      stopped = true
      window.clearInterval(timerId)
      window.removeEventListener('focus', refreshIfNewBuildIsLive)
      document.removeEventListener('visibilitychange', refreshIfNewBuildIsLive)
    }
  }, [])

  useEffect(() => {
    void fetchBookingConfig()
      .then((config) => {
        setTurnstileSiteKey(config.turnstileSiteKey || '')
        setGoogleActionsEnabled(config.googleActionsCenterEnabled === true)
        setCustomerEmailEnabled(config.customerEmailEnabled === true)
        setCalendarInvitationsEnabled(config.calendarInvitationsEnabled === true)
      })
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    if (!date) {
      setBookedWindows([])
      setAvailabilityBusy(false)
      return
    }

    let ignore = false
    let firstLoad = true
    let requestInFlight = false
    let controller: AbortController | null = null

    const refreshAvailability = () => {
      if (requestInFlight || document.visibilityState === 'hidden') return
      requestInFlight = true
      controller = new AbortController()
      if (firstLoad) setAvailabilityBusy(true)

      void fetchBookingAvailability(date, controller.signal)
        .then((availability) => {
          if (ignore) return
          const nextWindows = availability.bookedWindows || []
          setBookedWindows((current) => (stringArraysEqual(current, nextWindows) ? current : nextWindows))
        })
        .catch(() => undefined)
        .finally(() => {
          requestInFlight = false
          controller = null
          if (!ignore) {
            if (firstLoad) {
              firstLoad = false
              setAvailabilityBusy(false)
            }
          }
        })
    }

    const refreshNow = () => refreshAvailability()

    refreshAvailability()
    const intervalId = window.setInterval(refreshNow, bookingAvailabilityPollIntervalMs)
    window.addEventListener('focus', refreshNow)
    document.addEventListener('visibilitychange', refreshNow)

    return () => {
      ignore = true
      controller?.abort()
      window.clearInterval(intervalId)
      window.removeEventListener('focus', refreshNow)
      document.removeEventListener('visibilitychange', refreshNow)
    }
  }, [date])

  useEffect(() => {
    if (!date) return
    if (windowValue && bookedWindowSet.has(windowValue)) setWindowValue('')
  }, [bookedWindowSet, date, windowValue])

  useEffect(() => {
    if (!turnstileSiteKey || step !== 2 || !turnstileContainerRef.current || turnstileWidgetIdRef.current) return

    let stopped = false
    loadTurnstileScript()
      .then(() => {
        if (stopped || !turnstileContainerRef.current) return
        const turnstile = getTurnstile()
        turnstileWidgetIdRef.current = turnstile.render(turnstileContainerRef.current, {
          sitekey: turnstileSiteKey,
          callback: (token: string) => setTurnstileToken(token),
          'expired-callback': () => setTurnstileToken(''),
          'error-callback': () => setTurnstileToken(''),
        })
      })
      .catch(() => undefined)

    return () => {
      stopped = true
    }
  }, [step, turnstileSiteKey])

  const handlePlaceChanged = () => {
    const place = bookingAutocompleteRef.current?.getPlace()
    if (!place) return

    const parsedAddress = parseGoogleAddress(place)
    setDetails((current) => ({
      ...current,
      address: parsedAddress.address || place.name || current.address,
      city: parsedAddress.city || current.city,
      state: parsedAddress.state || current.state,
      zip: parsedAddress.zip || current.zip,
    }))
  }

  const goToNextStep = () => {
    if (step === 0 && !service) {
      showBookingToast({ type: 'error', message: 'Choose a service', detail: 'Select the appliance service you need.' })
      return
    }

    if (step === 1 && (!date || !windowValue)) {
      showBookingToast({ type: 'error', message: 'Choose a time', detail: 'Select the appointment date and arrival window.' })
      return
    }

    if (step === 1 && selectedWindowIsBooked) {
      showBookingToast({ type: 'error', message: 'Time unavailable', detail: 'This appointment time is already booked. Please choose another time.' })
      return
    }

    if (step === 2) {
      const validationError = validateBookingDetails(details, modelPhotoNames)
      if (validationError) {
        showBookingToast({ type: 'error', message: 'Check your details', detail: validationError })
        return
      }

      void ensureBookingSession()
      return
    }

    setStep((current) => Math.min(current + 1, bookingSteps.length - 1))
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const ensureBookingSession = () => {
    if (bookingSessionId) {
      setStep(3)
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }

    if (turnstileSiteKey && !turnstileToken) {
      showBookingToast({ type: 'error', message: 'Verification required', detail: 'Please complete the security check.' })
      return
    }

    setBusy(true)
    void prepareGoogleActionsAttribution(googleActionsEnabled, capturePublicGoogleActionsAttribution)
      .then((attributionId) => startPublicBooking({
      google_actions_attribution_id: attributionId,
      device_id: getBookingDeviceId(),
      started_at: startedAtRef.current,
      website,
      turnstile_token: turnstileToken,
      referrer: bookingReferrerWithoutGoogleToken(document.referrer),
      source: currentBookingSource(),
    }))
      .then((session) => {
        setBookingSessionId(session.sessionId)
        setStep(3)
        window.scrollTo({ top: 0, behavior: 'smooth' })
      })
      .catch((error) => {
        showBookingToast({ type: 'error', message: 'Unable to continue booking', detail: errorMessage(error) })
      })
      .finally(() => setBusy(false))
  }

  const submitBooking = (event: FormEvent) => {
    event.preventDefault()

    const validationError = validateBookingDetails(details, modelPhotoNames)
    if (!service || !date || !windowValue || validationError) {
      showBookingToast({
        type: 'error',
        message: 'Appointment is incomplete',
        detail: validationError || 'Please choose service, date, and time.',
      })
      return
    }

    if (selectedWindowIsBooked) {
      showBookingToast({
        type: 'error',
        message: 'Time unavailable',
        detail: 'This appointment time is already booked. Please choose another time.',
      })
      setStep(1)
      return
    }

    if (!bookingSessionId) {
      showBookingToast({
        type: 'error',
        message: 'Booking session required',
        detail: 'Please continue from the contact details step.',
      })
      setStep(2)
      return
    }

    setBusy(true)
    void prepareGoogleActionsAttribution(googleActionsEnabled, capturePublicGoogleActionsAttribution)
      .then((attributionId) => createPublicBooking({
      google_actions_attribution_id: attributionId,
      booking_source: currentBookingSource(),
      session_id: bookingSessionId,
      booking_request_id: bookingSessionId,
      customer: fullName,
      phone: details.phone.trim(),
      email: details.email.trim(),
      address: fullAddress,
      appliance: service,
      issue: details.issue.trim(),
      details: '',
      job_text: '',
      model_photo_names: modelPhotoNames,
      model_photos: modelPhotos,
      service_date: date,
      service_window: windowValue,
      lat: 39.7684,
      lng: -86.1581,
      device_id: getBookingDeviceId(),
      started_at: startedAtRef.current,
      website,
    }))
      .then((job) => {
        setConfirmedJob(job)
        showBookingToast({
          type: 'success',
          message: 'Appointment booked',
          detail: 'Alex Appliance Repair received your request.',
        })
      })
      .catch((error) => {
        showBookingToast({
          type: 'error',
          message: 'Unable to book appointment',
          detail: errorMessage(error),
        })
      })
      .finally(() => setBusy(false))
  }

  return (
    <main className="booking-shell">
      <ToastBanner toast={toast} />
      <header className="booking-header">
        <div className="booking-brand">
          <a className="booking-logo-link" href="https://alex-repair.com/" aria-label="Alex Appliance Repair home" title="Alex Appliance Repair home">
            <img src="/favicon.png" alt="Alex Appliance Repair" />
          </a>
          <div>
            <strong>Alex Appliance Repair</strong>
            <span>SERVICE CALL - $89</span>
            <span>The diagnostic service call is $89. After diagnosis, the technician provides a repair quote. The fee is waived only if you approve that quote before the same visit ends, even if the repair is completed later. If you approve after that visit ends, the $89 is not refunded or credited toward the repair.</span>
          </div>
        </div>
      </header>

      <div className="booking-content">
      <BookingMethodChooser method={method} onChange={setMethod} locked={busy || !!confirmedJob} />
      <section className="booking-flow" aria-label="Book an appointment" hidden={method !== 'online'}>
        <div className="booking-stepper" aria-label="Booking progress">
          {bookingSteps.map((label, index) => (
            <div className={`booking-step ${index === step ? 'active' : ''} ${index < step ? 'done' : ''}`} key={label}>
              <span>{index < step ? <CheckCircle2 size={14} /> : index + 1}</span>
              <strong>{label}</strong>
            </div>
          ))}
        </div>

        {confirmedJob ? (
          <>
            <h1 className="booking-page-title">Booking summary</h1>
            <div className="booking-confirmation">
              <div className="booking-confirm-card">
                <CheckCircle2 size={48} />
                <h2>Thank you for choosing Alex Appliance Repair!</h2>
                <span>{confirmedJob.status === 'new' ? 'Booking request received' : 'Booking confirmed'}</span>
              </div>
              <div className="booking-confirm-info">
                <div className="booking-appointment-time">
                  <strong>{formatBookingLongDate(confirmedJob.service_date)}</strong>
                  <span>{formatBookingWindow(confirmedJob.service_window)}</span>
                </div>
                <div className="booking-location">
                  <strong>LOCATION</strong>
                  <span>{confirmedJob.address}</span>
                  <iframe
                    title="Service location map"
                    loading="lazy"
                    src={`https://www.google.com/maps?q=${encodeURIComponent(confirmedJob.address)}&output=embed`}
                  />
                </div>
              </div>
            </div>
            <BookingConfirmationDialog key={confirmedJob.id} job={confirmedJob} emailEnabled={customerEmailEnabled} calendarEnabled={calendarInvitationsEnabled} onDownload={() => downloadBookingCalendar(confirmedJob)} />
          </>
        ) : (
          <form className="booking-card" onSubmit={submitBooking}>
            <label className="booking-honey-field" aria-hidden="true">
              Website
              <input
                autoComplete="off"
                tabIndex={-1}
                value={website}
                onChange={(event) => setWebsite(event.target.value)}
              />
            </label>

            {step === 0 ? (
              <>
                <h1>What service do you need?</h1>
                <div className="booking-choice-list">
                  {bookingServices.map((option) => (
                    <button
                      className={`booking-choice ${service === option ? 'selected' : ''}`}
                      key={option}
                      type="button"
                      onClick={() => {
                        setService(option)
                        setWeekOffset(0)
                        setDate('')
                        setWindowValue('')
                        setStep(1)
                      }}
                    >
                      <span>{option}</span>
                      {service === option ? <CheckCircle2 size={20} /> : null}
                    </button>
                  ))}
                </div>
              </>
            ) : null}

            {step === 1 ? (
              <>
                <h1>When works best for you?</h1>
                <div className="booking-section">
                  <div className="booking-schedule-heading">
                    <h2>{selectedDate ? formatBookingLongDate(selectedDate.value) : 'Select a date'}</h2>
                    <div>
                      <button type="button" onClick={() => setWeekOffset((current) => Math.max(0, current - 1))} disabled={weekOffset === 0}>
                        <ChevronLeft size={18} />
                      </button>
                      <button type="button" onClick={() => setWeekOffset((current) => current + 1)}>
                        <ChevronRight size={18} />
                      </button>
                    </div>
                  </div>
                  <div className="booking-week-grid">
                    {availableDates.map((option) => (
                      <button
                        className={`booking-week-day ${date === option.value ? 'selected' : ''} ${option.disabled ? 'disabled' : ''}`}
                        key={option.value}
                        type="button"
                        disabled={option.disabled}
                        onClick={() => {
                          setDate(option.value)
                          setWindowValue('')
                        }}
                      >
                        <span>{option.weekday}</span>
                        <strong>{option.day}</strong>
                      </button>
                    ))}
                  </div>
                  <p className="booking-local-time">Times are shown in the business's local time.</p>
                  <h2>Select a visit time</h2>
                  <p className="booking-availability-note" role="status">
                    {availabilityBusy ? 'Checking available times...' : ''}
                  </p>
                  <div className="booking-time-grid" aria-busy={availabilityBusy}>
                    {bookingWindows.map((option) => {
                      const leadTimeClosed = Boolean(date && !isPublicBookingWindowInLeadTime(date, option))
                      const booked = Boolean(date && (bookedWindowSet.has(option) || leadTimeClosed))
                      return (
                        <button
                          className={`booking-time ${windowValue === option && !booked ? 'selected' : ''} ${booked ? 'booked' : ''}`}
                          key={option}
                          type="button"
                          disabled={!date || booked}
                          onClick={() => setWindowValue(option)}
                        >
                          <span>{formatBookingWindow(option)}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
                <BookingActions onBack={() => setStep(0)} onNext={goToNextStep} />
              </>
            ) : null}

            {step === 2 ? (
              <>
                <h1>Please provide your contact info</h1>
                <div className="booking-details-panel">
                  <div className="booking-details-grid">
                    <label>
                      First name <sup>*</sup>
                      <input
                        autoComplete="given-name"
                        placeholder="First name"
                        value={details.firstName}
                        onChange={(event) => setDetails({ ...details, firstName: event.target.value })}
                        required
                      />
                    </label>
                    <label>
                      Last name <sup>*</sup>
                      <input
                        autoComplete="family-name"
                        placeholder="Last name"
                        value={details.lastName}
                        onChange={(event) => setDetails({ ...details, lastName: event.target.value })}
                        required
                      />
                    </label>
                    <label>
                      Email address <sup>*</sup>
                      <input
                        autoComplete="email"
                        inputMode="email"
                        placeholder="Email address"
                        type="email"
                        value={details.email}
                        onChange={(event) => setDetails({ ...details, email: event.target.value })}
                        required
                      />
                    </label>
                    <label>
                      Phone number <sup>*</sup>
                      <input
                        autoComplete="tel"
                        inputMode="tel"
                        placeholder="Phone number"
                        type="tel"
                        value={details.phone}
                        onChange={(event) => setDetails({ ...details, phone: event.target.value })}
                        required
                      />
                    </label>
                    <label>
                      Address <sup>*</sup>
                      {googleMapsReady ? (
                        <Autocomplete onLoad={(instance) => (bookingAutocompleteRef.current = instance)} onPlaceChanged={handlePlaceChanged}>
                          <input
                            autoComplete="street-address"
                            placeholder="Address"
                            value={details.address}
                            onChange={(event) => setDetails({ ...details, address: event.target.value })}
                            required
                          />
                        </Autocomplete>
                      ) : (
                        <input
                          autoComplete="street-address"
                          placeholder="Address"
                          value={details.address}
                          onChange={(event) => setDetails({ ...details, address: event.target.value })}
                          required
                        />
                      )}
                    </label>
                    <label>
                      City <sup>*</sup>
                      <input
                        autoComplete="address-level2"
                        placeholder="City"
                        value={details.city}
                        onChange={(event) => setDetails({ ...details, city: event.target.value })}
                        required
                      />
                    </label>
                    <label className="booking-state-field">
                      State <sup>*</sup>
                      <select
                        autoComplete="address-level1"
                        value={details.state}
                        onChange={(event) => setDetails({ ...details, state: event.target.value })}
                      >
                        <option>Indiana</option>
                        <option>Illinois</option>
                        <option>Ohio</option>
                        <option>Kentucky</option>
                      </select>
                    </label>
                    <label>
                      Zip code <sup>*</sup>
                      <input
                        autoComplete="postal-code"
                        inputMode="numeric"
                        placeholder="Zip code"
                        value={details.zip}
                        onChange={(event) => setDetails({ ...details, zip: event.target.value })}
                        required
                      />
                    </label>
                  </div>
                  <div className="booking-details-side">
                    <label className="booking-upload-box">
                      <Upload size={24} />
                      <strong>Model number sticker photo <sup>*</sup></strong>
                      <span>{modelPhotoNames.length ? modelPhotoNames.join(', ') : 'Upload a clear label photo'}</span>
                      <small>Attach the model/serial number sticker from the appliance.</small>
                      <input
                        multiple
                        accept="image/*"
                        capture="environment"
                        type="file"
                        required
                        onChange={(event) => setModelPhotos(Array.from(event.currentTarget.files || []))}
                      />
                    </label>
                    <textarea
                      rows={5}
                      value={details.issue}
                      onChange={(event) => setDetails({ ...details, issue: event.target.value })}
                      placeholder="Add your description here..."
                      required
                    />
                  </div>
                </div>
                {turnstileSiteKey ? <div className="booking-turnstile" ref={turnstileContainerRef} /> : null}
                <BookingActions
                  nextLabel="Continue"
                  busy={busy}
                  onBack={() => setStep(1)}
                  onNext={goToNextStep}
                />
              </>
            ) : null}

            {step === 3 ? (
              <>
                <h1>Review your appointment</h1>
                <div className="booking-summary">
                  <div>
                    <strong>Service</strong>
                    <span>{service}</span>
                  </div>
                  <div>
                    <strong>Schedule</strong>
                    <span>
                      {formatBookingLongDate(date)}, {formatBookingWindow(windowValue)}
                    </span>
                  </div>
                  <div>
                    <strong>Customer</strong>
                    <span>{fullName}</span>
                  </div>
                  <div>
                    <strong>Phone</strong>
                    <span>{details.phone}</span>
                  </div>
                  <div>
                    <strong>Email</strong>
                    <span>{details.email}</span>
                  </div>
                  <div>
                    <strong>Model sticker photo</strong>
                    <span>{modelPhotoNames.join(', ')}</span>
                  </div>
                  <div>
                    <strong>Address</strong>
                    <span>{fullAddress}</span>
                  </div>
                  {details.issue ? (
                    <div>
                      <strong>Problem</strong>
                      <span>{details.issue}</span>
                    </div>
                  ) : null}
                </div>
                <div className="booking-actions">
                  <button className="booking-secondary" type="button" onClick={() => setStep(2)}>
                    Back
                  </button>
                  <button className="booking-primary" type="submit" disabled={busy}>
                    {busy ? 'Booking...' : 'Book appointment'}
                  </button>
                </div>
              </>
            ) : null}
          </form>
        )}
      </section>

      </div>
      {!confirmedJob && <footer className="booking-footer">
        <span>Powered by Alex Appliance Repair</span>
        <span><a href="/booking-privacy.html">Privacy policy</a> · <a href="/booking-terms.html">Booking terms</a></span>
      </footer>}
    </main>
  )
}

function BookingActions({
  busy = false,
  nextLabel = 'Continue',
  onBack,
  onNext,
}: {
  busy?: boolean
  nextLabel?: string
  onBack: () => void
  onNext: () => void
}) {
  return (
    <div className="booking-actions">
      <button className="booking-secondary" type="button" onClick={onBack} disabled={busy}>
        Back
      </button>
      <button className="booking-primary" type="button" onClick={onNext} disabled={busy}>
        {busy ? 'Please wait...' : nextLabel}
      </button>
    </div>
  )
}

function AuthPage({
  onAuthSuccess,
  onToast,
}: {
  onAuthSuccess: (session: AuthSession) => void
  onToast: (toast: Omit<Toast, 'id'>) => void
}) {
  const [mode, setMode] = useState<AuthMode>('login')
  const [form, setForm] = useState<AuthFormState>(emptyAuthForm)
  const [twoFactor, setTwoFactor] = useState<TwoFactorState | null>(null)
  const [smsCode, setSmsCode] = useState('')
  const otpInputRefs = useRef<Array<HTMLInputElement | null>>([])
  const [busy, setBusy] = useState(false)
  const [ownerLoginVisible, setOwnerLoginVisible] = useState(false)
  const ownerTapCountRef = useRef(0)
  const ownerTapTimerRef = useRef<number | null>(null)
  const ownerPressTimerRef = useRef<number | null>(null)
  const googleButtonRef = useRef<HTMLDivElement | null>(null)
  const isNativeApp = Capacitor.isNativePlatform()

  useEffect(() => {
    if (!googleClientId || !googleButtonRef.current) return

    let stopped = false
    const clientId = googleClientId

    async function setupGoogleButton() {
      try {
        await loadGoogleIdentityScript()
        if (stopped || !googleButtonRef.current) return

        googleButtonRef.current.innerHTML = ''
        getGoogleIdentity().accounts.id.initialize({
          client_id: clientId,
          callback: (response: { credential?: string }) => {
            if (!response.credential) return

            setBusy(true)
            void loginWithGoogle(response.credential, { ownerOnly: isNativeApp })
              .then(onAuthSuccess)
              .catch((error) => {
                onToast({
                  type: 'error',
                  message: isNativeApp ? 'Owner Google sign in failed' : 'Google sign in failed',
                  detail: errorMessage(error),
                })
              })
              .finally(() => setBusy(false))
          },
        })
        getGoogleIdentity().accounts.id.renderButton(googleButtonRef.current, {
          shape: 'rectangular',
          size: 'large',
          text: isNativeApp ? 'signin_with' : 'continue_with',
          theme: 'outline',
          width: 320,
        })
      } catch (error) {
        onToast({
          type: 'error',
          message: 'Google sign in unavailable',
          detail: errorMessage(error),
        })
      }
    }

    void setupGoogleButton()

    return () => {
      stopped = true
    }
  }, [onAuthSuccess, onToast])

  useEffect(() => {
    return () => {
      if (ownerTapTimerRef.current) {
        window.clearTimeout(ownerTapTimerRef.current)
      }
      if (ownerPressTimerRef.current) {
        window.clearTimeout(ownerPressTimerRef.current)
      }
    }
  }, [])

  const openOwnerLogin = () => {
    if (ownerTapTimerRef.current) {
      window.clearTimeout(ownerTapTimerRef.current)
      ownerTapTimerRef.current = null
    }
    if (ownerPressTimerRef.current) {
      window.clearTimeout(ownerPressTimerRef.current)
      ownerPressTimerRef.current = null
    }
    ownerTapCountRef.current = 0
    setOwnerLoginVisible(true)
    setTwoFactor(null)
    setSmsCode('')
    setForm(emptyAuthForm)
  }

  const revealOwnerLogin = () => {
    ownerTapCountRef.current += 1
    if (ownerTapCountRef.current >= 5) {
      openOwnerLogin()
      return
    }

    ownerTapTimerRef.current = window.setTimeout(() => {
      ownerTapCountRef.current = 0
      ownerTapTimerRef.current = null
    }, 4000)
  }

  const startOwnerLongPress = () => {
    if (ownerPressTimerRef.current) {
      window.clearTimeout(ownerPressTimerRef.current)
    }
    ownerPressTimerRef.current = window.setTimeout(openOwnerLogin, 900)
  }

  const cancelOwnerLongPress = () => {
    if (ownerPressTimerRef.current) {
      window.clearTimeout(ownerPressTimerRef.current)
      ownerPressTimerRef.current = null
    }
  }

  const submitOwnerLogin = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!form.email || !form.password) return

    setBusy(true)
    void loginWithPassword(form.email, form.password, {
      trustedDeviceId: getTrustedDeviceId(),
      platform: isNativeApp ? 'android' : 'web',
    })
      .then((response) => {
        if (isTwoFactorChallenge(response) || isPendingApproval(response)) {
          throw new Error('Owner account is required')
        }

        onAuthSuccess(response)
      })
      .catch((error) => {
        onToast({
          type: 'error',
          message: 'Owner sign in failed',
          detail: errorMessage(error),
        })
      })
      .finally(() => setBusy(false))
  }

  const submitAuth = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const isNativeSmsLogin = isNativeApp && mode === 'login'
    const isNativeRegistration = isNativeApp && mode === 'register'
    if (!form.email || (!isNativeSmsLogin && !form.password) || (mode === 'register' && (!form.name || (isNativeApp && !form.phone)))) return

    if (isNativeRegistration && !isValidUsPhoneNumber(form.phone)) {
      onToast({
        type: 'error',
        message: 'Invalid phone number',
        detail: 'Use a valid US phone number with 10 digits.',
      })
      return
    }

    setBusy(true)
    const request =
      isNativeSmsLogin
        ? requestSmsLogin(form.email, {
            platform: 'android',
          })
        : mode === 'register'
        ? registerWithPassword(form.name, form.email, form.password, {
            phone: form.phone,
            platform: isNativeApp ? 'android' : 'web',
          })
        : loginWithPassword(form.email, form.password, {
            trustedDeviceId: getTrustedDeviceId(),
            platform: isNativeApp ? 'android' : 'web',
          })

    void request
      .then((response) => {
        if (isTwoFactorChallenge(response)) {
          setTwoFactor({ ...response, email: form.email })
          setSmsCode('')
          onToast({
            type: 'success',
            message: 'SMS code sent',
            detail: `Code sent to ${response.maskedPhone}`,
          })
          return
        }

        if (isPendingApproval(response)) {
          setMode('login')
          setForm({ ...emptyAuthForm, email: response.email })
          onToast({
            type: 'success',
            message: 'Registration complete',
            detail: response.message,
          })
          return
        }

        onAuthSuccess(response)
      })
      .catch((error) => {
        onToast({
          type: 'error',
          message: mode === 'register' ? 'Registration failed' : 'Sign in failed',
          detail: errorMessage(error),
        })
      })
      .finally(() => setBusy(false))
  }

  const submitSmsCode = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!twoFactor) return

    const code = smsCode.trim()
    if (!/^\d{6}$/.test(code)) {
      onToast({
        type: 'error',
        message: 'Enter SMS code',
        detail: 'The code must be exactly 6 digits.',
      })
      return
    }

    setBusy(true)
    void verifySmsCode(twoFactor.challengeId, code, getTrustedDeviceId())
      .then(onAuthSuccess)
      .catch((error) => {
        onToast({
          type: 'error',
          message: 'Code verification failed',
          detail: errorMessage(error),
        })
      })
      .finally(() => setBusy(false))
  }

  const updateOtpCode = (nextCode: string, focusIndex?: number) => {
    const cleanCode = nextCode.replace(/\D/g, '').slice(0, 6)
    setSmsCode(cleanCode)

    if (focusIndex === undefined) return

    window.requestAnimationFrame(() => {
      otpInputRefs.current[Math.min(focusIndex, 5)]?.focus()
    })
  }

  const changeOtpDigit = (index: number, value: string) => {
    const pastedDigits = value.replace(/\D/g, '')
    if (pastedDigits.length > 1) {
      updateOtpCode(pastedDigits, pastedDigits.length >= 6 ? 5 : pastedDigits.length)
      return
    }

    const digits = smsCode.padEnd(6, ' ').split('')
    digits[index] = pastedDigits || ' '
    const nextCode = digits.join('').replace(/\s/g, '')
    updateOtpCode(nextCode, pastedDigits ? index + 1 : index)
  }

  const keyOtpDigit = (index: number, key: string) => {
    if (key !== 'Backspace') return
    if (smsCode[index]) return

    window.requestAnimationFrame(() => {
      otpInputRefs.current[Math.max(index - 1, 0)]?.focus()
    })
  }

  const pasteOtpCode = (value: string) => {
    updateOtpCode(value, 5)
  }

  if (twoFactor) {
    return (
      <section className="auth-page">
        <div className="auth-panel">
          <div className="brand-row">
            <div className="app-icon" aria-label="Alex app icon">
              <img src="/favicon.png" alt="" />
            </div>
            <div>
              <p className="eyebrow">Alex Appliance Repair</p>
              <h1>SMS code</h1>
            </div>
          </div>

          <p className="sms-code-copy">Enter the 6 digit code sent to {twoFactor.maskedPhone}</p>
          <form className="auth-form" onSubmit={submitSmsCode}>
            <div className="otp-field" aria-label="SMS code">
              {Array.from({ length: 6 }, (_, index) => (
                <input
                  aria-label={`Digit ${index + 1}`}
                  autoComplete={index === 0 ? 'one-time-code' : 'off'}
                  inputMode="numeric"
                  key={index}
                  maxLength={1}
                  ref={(element) => {
                    otpInputRefs.current[index] = element
                  }}
                  type="text"
                  value={smsCode[index] || ''}
                  onChange={(event) => changeOtpDigit(index, event.target.value)}
                  onKeyDown={(event) => keyOtpDigit(index, event.key)}
                  onPaste={(event) => {
                    event.preventDefault()
                    pasteOtpCode(event.clipboardData.getData('text'))
                  }}
                />
              ))}
            </div>

            <button className="primary-action wide" disabled={busy} type="submit">
              Open app
            </button>
          </form>

          <button className="back-button wide-auth-button" type="button" onClick={() => setTwoFactor(null)}>
            Back to login
          </button>
        </div>
      </section>
    )
  }

  if (ownerLoginVisible) {
    return (
      <section className="auth-page">
        <div className="auth-panel">
          <div className="brand-row">
            <div className="app-icon" aria-label="Alex app icon">
              <img src="/favicon.png" alt="" />
            </div>
            <div>
              <p className="eyebrow">Alex Appliance Repair</p>
              <h1>Owner sign in</h1>
            </div>
          </div>

          <form className="auth-form" onSubmit={submitOwnerLogin}>
            <label>
              Email
              <input
                autoComplete="email"
                type="email"
                value={form.email}
                onChange={(event) => setForm({ ...form, email: event.target.value })}
                required
              />
            </label>
            <label>
              Password
              <input
                autoComplete="current-password"
                minLength={8}
                type="password"
                value={form.password}
                onChange={(event) => setForm({ ...form, password: event.target.value })}
                required
              />
            </label>
            <button className="primary-action wide" disabled={busy} type="submit">
              Sign in
            </button>
          </form>

          <button
            className="back-button wide-auth-button"
            type="button"
            onClick={() => {
              setOwnerLoginVisible(false)
              setForm(emptyAuthForm)
            }}
          >
            Back
          </button>
        </div>
      </section>
    )
  }

  return (
    <section className="auth-page">
      <div className="auth-panel">
        <button
          aria-label="Alex Appliance Repair"
          className="brand-row auth-brand-button"
          tabIndex={-1}
          type="button"
          onContextMenu={(event) => event.preventDefault()}
          onClick={revealOwnerLogin}
          onPointerCancel={cancelOwnerLongPress}
          onPointerDown={startOwnerLongPress}
          onPointerLeave={cancelOwnerLongPress}
          onPointerUp={cancelOwnerLongPress}
        >
          <div className="app-icon" aria-label="Alex app icon">
            <img src="/favicon.png" alt="" />
          </div>
          <div>
            <p className="eyebrow">Alex Appliance Repair</p>
            <h1>{mode === 'register' ? 'Create an account' : 'Sign in'}</h1>
          </div>
        </button>

        <div className="auth-tabs" role="tablist" aria-label="Authentication mode">
          <button className={mode === 'login' ? 'active' : ''} aria-pressed={mode === 'login'} type="button" onClick={() => setMode('login')}>
            Sign in
          </button>
          <button className={mode === 'register' ? 'active' : ''} aria-pressed={mode === 'register'} type="button" onClick={() => setMode('register')}>
            New technician
          </button>
        </div>

        <form className="auth-form" onSubmit={submitAuth}>
          {mode === 'register' ? (
            <label>
              Name
              <input
                autoComplete="name"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                required
              />
            </label>
          ) : null}

          {mode === 'register' && isNativeApp ? (
            <label>
              Phone number
              <input
                autoComplete="tel"
                inputMode="tel"
                pattern="^(?:\+1[\s.-]?)?(?:\([2-9]\d{2}\)|[2-9]\d{2})[\s.-]?[2-9]\d{2}[\s.-]?\d{4}$"
                placeholder="(317) 555-0123"
                title="Use a valid US phone number with 10 digits."
                type="tel"
                value={form.phone}
                onChange={(event) => setForm({ ...form, phone: event.target.value })}
                required
              />
            </label>
          ) : null}

          <label>
            Email
            <input
              autoComplete="email"
              type="email"
              value={form.email}
              onChange={(event) => setForm({ ...form, email: event.target.value })}
              required
            />
          </label>

          {!(isNativeApp && mode === 'login') ? (
            <label>
              Password
              <input
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                minLength={8}
                type="password"
                value={form.password}
                onChange={(event) => setForm({ ...form, password: event.target.value })}
                required
              />
            </label>
          ) : null}

          <button className="primary-action wide" disabled={busy} type="submit">
            {mode === 'register' ? 'Create account' : isNativeApp ? 'Send SMS code' : 'Sign in'}
          </button>
        </form>

        {isNativeApp ? (
          <>
            <p className="owner-google-note">Technicians sign in with the SMS code sent to their phone.</p>
            <button className="ui-link" type="button" onClick={openOwnerLogin}>Owner, with a password</button>
          </>
        ) : (
          <>
            <div className="auth-divider">or</div>
            {googleClientId ? (
              <div className="google-auth-button" ref={googleButtonRef} />
            ) : (
              <button className="google-auth-fallback" disabled type="button">
                Google sign in needs client ID
              </button>
            )}
          </>
        )}
      </div>
    </section>
  )
}

function OwnerCabinet({
  auth,
  onToast,
  priceBookItems,
  priceBookLoading,
  priceBookError,
  onSavePriceBookItem,
  onArchivePriceBookItem,
}: {
  auth: AuthSession
  onToast: (toast: Omit<Toast, 'id'>) => void
  priceBookItems: PriceBookItem[]
  priceBookLoading: boolean
  priceBookError: string
  onSavePriceBookItem: (item: PriceBookItemInput & { id?: string }) => Promise<PriceBookItem | null>
  onArchivePriceBookItem: (item: PriceBookItem) => Promise<void>
}) {
  const [email, setEmail] = useState('')
  const [approvedUsers, setApprovedUsers] = useState<ApprovedUser[]>([])
  const [technicianName,setTechnicianName]=useState('')
  const [technicianPhone,setTechnicianPhone]=useState('')
  const [removing,setRemoving]=useState<ApprovedUser|null>(null)
  const [busy, setBusy] = useState(false)
  const approvedUsersRequestInFlightRef = useRef(false)
  const isOwner = auth.user.role === 'owner'
  const loadApprovedUsers = useCallback(
    async (signal?: AbortSignal) => {
      if (!isOwner || approvedUsersRequestInFlightRef.current || document.visibilityState === 'hidden') return

      approvedUsersRequestInFlightRef.current = true
      try {
        const rows = await fetchApprovedUsers(auth.token, signal)
        setApprovedUsers(rows)
      } catch (error) {
        if (!signal?.aborted) {
          onToast({
            type: 'error',
            message: 'Unable to load technicians',
            detail: errorMessage(error),
          })
        }
      } finally {
        approvedUsersRequestInFlightRef.current = false
      }
    },
    [auth.token, isOwner, onToast],
  )

  useEffect(() => {
    if (!isOwner) return

    let ignore = false
    const controller = new AbortController()
    const refreshApprovedUsers = () => {
      if (!ignore) void loadApprovedUsers(controller.signal)
    }

    refreshApprovedUsers()
    const refreshTimer = window.setInterval(() => {
      refreshApprovedUsers()
    }, approvedUsersPollIntervalMs)

    window.addEventListener('focus', refreshApprovedUsers)
    document.addEventListener('visibilitychange', refreshApprovedUsers)

    return () => {
      ignore = true
      controller.abort()
      window.clearInterval(refreshTimer)
      window.removeEventListener('focus', refreshApprovedUsers)
      document.removeEventListener('visibilitychange', refreshApprovedUsers)
    }
  }, [isOwner, loadApprovedUsers])

  const submitTechnician = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextEmail = email.trim()
    if (!nextEmail) return

    setBusy(true)
    void addApprovedUser(nextEmail, auth.token,{name:technicianName.trim(),phone:technicianPhone.trim()})
      .then((user) => {
        setApprovedUsers((current) => [user, ...current.filter((row) => row.email !== user.email)])
        setEmail('')
        setTechnicianName('');setTechnicianPhone('')
        void loadApprovedUsers().catch(() => undefined)
        onToast({
          type: 'success',
          message: 'Technician added',
          detail: user.email,
        })
      })
      .catch((error) => {
        onToast({
          type: 'error',
          message: 'Unable to add technician',
          detail: errorMessage(error),
        })
      })
      .finally(() => setBusy(false))
  }

  const approveTechnician = (technicianEmail: string) => {
    setBusy(true)
    void addApprovedUser(technicianEmail, auth.token)
      .then((user) => {
          setApprovedUsers((current) =>
            current.map((row) =>
            row.email === user.email
              ? { ...row, ...user, approved: true, role: user.role }
              : row,
          ),
          )
          void loadApprovedUsers().catch(() => undefined)
          onToast({
          type: 'success',
          message: 'Technician approved',
          detail: user.email,
        })
      })
      .catch((error) => {
        onToast({
          type: 'error',
          message: 'Unable to approve technician',
          detail: errorMessage(error),
        })
      })
      .finally(() => setBusy(false))
  }

  return (
    <section className="owner-page">
      <h1>Settings</h1>
      <div className="account-card">
        <span className="ui-avatar" aria-hidden="true">{auth.user.name.slice(0, 1).toUpperCase()}</span>
        <span><strong>{auth.user.name}</strong><small>{auth.user.email}</small></span>
        <span className="ui-tag">{auth.user.role}</span>
      </div>

        {isOwner ? (
          <>
            <h2>Team<button className="ui-link" disabled={busy} type="button" onClick={() => void loadApprovedUsers()}><RefreshCw size={18} />Refresh</button></h2>
            <div className="owner-list ui-items">
              {removing&&<div role="alertdialog" aria-label="Remove technician" className="account-card"><strong>Remove {removing.name||removing.email}?</strong><p>Access will be disabled. Existing job history will remain.</p><div className="owner-user-actions"><button type="button" disabled={busy} onClick={()=>setRemoving(null)}>Cancel</button><button type="button" disabled={busy} onClick={()=>{
                setBusy(true)
                void removeApprovedUser(removing.email,auth.token).then(()=>{setApprovedUsers(current=>current.filter(row=>row.email!==removing.email));setRemoving(null);onToast({type:'success',message:'Technician removed'})}).catch(error=>onToast({type:'error',message:'Unable to remove technician',detail:errorMessage(error)})).finally(()=>setBusy(false))
              }}>Confirm removal</button></div></div>}
              {approvedUsers.map((user) => {
                const pendingApproval = user.role === 'technician' && user.approved === false

                return (
                  <article className="owner-user-row" key={user.email}>
                    <div className="owner-user-meta">
                      <strong>{user.name || user.email}</strong>
                      <span>{user.name ? user.email : user.role}</span>
                      {user.phone ? <span>{user.phone}</span> : null}
                    </div>
                    <div className="owner-user-actions">
                      {user.role==='owner'?<span className="ui-tag">Default technician</span>:null}
                      {pendingApproval ? <span className="ui-tag warn">Waiting</span> : null}
                      {user.role === 'technician' && user.now_online ? (
                        <span className="ui-tag complete">Online</span>
                      ) : null}
                      {pendingApproval ? (
                        <button className="ui-btn small" disabled={busy} type="button" onClick={() => approveTechnician(user.email)}>
                          Approve
                        </button>
                      ) : null}
                      {user.role==='owner'?null:<button className="ui-icon danger" type="button" aria-label={`Remove ${user.name||user.email}`} title="Remove" disabled={busy} onClick={()=>setRemoving(user)}><Trash2 size={20}/></button>}
                    </div>
                  </article>
                )
              })}
            </div>
            <details className="ui-disclosure">
              <summary><UserPlus size={20} />Add a technician</summary>
            <form className="owner-form" onSubmit={submitTechnician}>
              <label>Technician full name<input autoComplete="name" required maxLength={120} value={technicianName} onChange={e=>setTechnicianName(e.target.value)}/></label>
              <label>Mobile phone<input autoComplete="tel" type="tel" required value={technicianPhone} onChange={e=>setTechnicianPhone(e.target.value)}/></label>
              <label>
                Technician email
                <input
                  autoComplete="email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
              </label>
              <button className="ui-btn dark" disabled={busy} type="submit">
                <UserPlus size={18} />
                Add technician
              </button>
            </form>
            </details>

            <h2>Price book</h2>
            <PriceBookSettings items={priceBookItems} loading={priceBookLoading} error={priceBookError} onSave={onSavePriceBookItem} onArchive={onArchivePriceBookItem} />

            <h2>Connections</h2>
            {import.meta.env.VITE_NESTWISE_SYNC_UI === 'true' && <details className="ui-disclosure">
              <summary><Link2 size={20} /><span>Nestwise<small>Payments and costs go there by themselves</small></span></summary>
              <NestwiseSync token={auth.token} />
            </details>}
            <details className="ui-disclosure">
              <summary><CreditCard size={20} /><span>Stripe and Tap to Pay<small>Check the phone reader and the account</small></span></summary>
              <StripeCapabilitiesDiagnostic
                available={Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('StripeTerminal')}
                getCapabilities={() => StripeTerminal.getCapabilities()}
                getAccountDiagnostic={(signal) => fetchStripeAccountDiagnostic(auth.token, signal)}
              />
            </details>
          </>
        ) : null}
    </section>
  )
}

function PriceBookFields({ draft, onChange, nameRef }: {
  draft: PriceBookItem
  onChange: (patch: Partial<PriceBookItem>) => void
  nameRef?: RefObject<HTMLInputElement | null>
}) {
  return <>
    <label>
      Name
      <input ref={nameRef} value={draft.name} onChange={(event) => onChange({ name: event.target.value })} required />
    </label>
    <label>
      Description
      <textarea value={draft.description} onChange={(event) => onChange({ description: event.target.value })} rows={3} />
    </label>
    <div className="ui-two">
      <label>
        Category
        <input value={draft.category} onChange={(event) => onChange({ category: event.target.value })} />
      </label>
      <label>
        Unit price
        <input inputMode="decimal" type="text" value={draft.unitPriceInput ?? ''} onChange={(event) => onChange({ unitPriceInput: event.target.value })} />
      </label>
    </div>
    <label className="compact-check">
      <input type="checkbox" checked={draft.taxable} onChange={(event) => onChange({ taxable: event.target.checked })} />
      Taxable
    </label>
  </>
}

function PriceBookSettings({ items, loading, error, onSave, onArchive }: {
  items: PriceBookItem[]
  loading: boolean
  error: string
  onSave: (item: PriceBookItemInput & { id?: string }) => Promise<PriceBookItem | null>
  onArchive: (item: PriceBookItem) => Promise<void>
}) {
  const [draft, setDraft] = useState<PriceBookItem | null>(null)
  const [original, setOriginal] = useState<PriceBookItem | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [search, setSearch] = useState('')
  const open = (item: PriceBookItem) => {
    const next = createPriceBookEditorDraft(item)
    setDraft(next); setOriginal(next); setSaveError('')
  }
  const close = () => {
    if (saving || (priceBookDraftChanged(draft, original) && !window.confirm('Discard changes?'))) return
    setDraft(null)
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!draft || saving) return
    const price = parsePriceBookUnitPriceInput(draft.unitPriceInput)
    if (!price.ok) { setSaveError(price.error); return }
    setSaving(true); setSaveError('')
    const saved = await onSave({
      id: draft.id.startsWith('draft-') ? undefined : draft.id,
      name: draft.name, description: draft.description, category: draft.category,
      unit_price_cents: price.cents, taxable: draft.taxable, active: draft.active,
    }).catch(() => null)
    setSaving(false)
    if (saved) setDraft(null)
    else setSaveError('Unable to save price book item. Check the values and try again.')
  }
  const visible = items.filter(item => `${item.name} ${item.category} ${item.description}`.toLowerCase().includes(search.trim().toLowerCase()))
  return <details className="ui-disclosure price-book-settings">
    <summary><BookOpen size={20} /><span>{items.filter(item => item.active).length} prices<small>Used on every order</small></span></summary>
    <div className="client-search-row">
      <label className="ui-find"><Search size={20} /><input type="search" aria-label="Search price book" placeholder="Search" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <button type="button" className="ui-btn small" onClick={() => open(emptyPriceBookDraft())}><Plus size={19} />New price</button>
    </div>
    {loading ? <p role="status">Loading...</p> : null}
    {error ? <p role="alert">{error}</p> : null}
    <div className="ui-items">{visible.map(item => <article className="ui-item" key={item.id}>
      <span><strong>{item.name}</strong><small>{item.category ? `${item.category}, ` : ''}{formatMoney(item.unitPriceCents / 100)}{item.taxable ? ', taxable' : ''}{item.active ? '' : ', archived'}</small></span>
      <button type="button" className="ui-icon" aria-label={`Edit catalog ${item.name}`} onClick={() => open(item)}><Pencil size={20} /></button>
      {item.active ? <button type="button" className="ui-icon" aria-label={`Archive catalog ${item.name}`} onClick={() => { if (window.confirm(`Archive ${item.name}?`)) void onArchive(item) }}><Archive size={20} /></button> : null}
    </article>)}</div>
    {!visible.length && !loading ? <p className="ui-none">No price book items</p> : null}
    {draft ? <Sheet title={draft.id.startsWith('draft-') ? 'New price' : 'Edit price'} note="Price book" onClose={close} footer={<>
      <button type="button" className="ui-btn" disabled={saving} onClick={close}>Cancel</button>
      <button type="submit" form="price-book-form" className="ui-btn go" disabled={saving}>{saving ? 'Saving...' : 'Save'}</button>
    </>}>
      <form id="price-book-form" onSubmit={submit}>
        <PriceBookFields draft={draft} onChange={patch => setDraft(current => current ? { ...current, ...patch } : current)} />
        {saveError ? <p role="alert" className="form-error">{saveError}</p> : null}
      </form>
    </Sheet> : null}
  </details>
}

function JobDetails({
  activeJob,
  orderNumber,
  authToken,
  onBack,
  onRegisterOverlayBack,
  onOpenClient,
  onStatusChange,
  onDelete,
  onCollectTapToPay,
  onRegisterOfflinePayment,
  onVoidOfflinePayment,
  onEnableBluetooth,
  onFinanceItemsChange,
  onCreateInvoice,
  onSendInvoice,
  onSaveJobDetails,
  onScheduleChange,
  onRetryDetails,
  onToast,
  priceBookItems,
  priceBookLoading,
  priceBookError,
  onSavePriceBookItem,
  onArchivePriceBookItem,
  technicians,
  canAssignTechnicians,
  isOwner,
  onAssignTechnician,
  paymentBusy,
  isNativeApp,
}: {
  activeJob: Job
  orderNumber: string
  authToken?: string
  onBack: () => void
  onRegisterOverlayBack: (handler: (() => boolean) | null) => void
  onOpenClient: (id: string) => void
  onStatusChange: (id: string, status: JobStatus) => void
  onDelete: (id: string) => void
  onCollectTapToPay: (id: string, amount: number) => void
  onRegisterOfflinePayment: (id: string, payment: OfflinePaymentInput) => Promise<boolean>
  onVoidOfflinePayment: (id: string, paymentId: string, reason: string, disposition?: 'entry_error' | 'returned') => Promise<boolean>
  onEnableBluetooth: () => void
  onFinanceItemsChange: (id: string, financeItems: FinanceItem[]) => Promise<boolean>
  onCreateInvoice: (id: string) => void
  onSendInvoice: (id: string) => void
  onSaveJobDetails: (id: string, patch: JobEditablePatch) => Promise<JobEditableSaveResult | null>
  onScheduleChange: (id: string, date: string, window: string, status?: JobStatus) => Promise<boolean>
  onRetryDetails: (id: string) => void
  onToast: (toast: Omit<Toast, 'id'>) => void
  priceBookItems: PriceBookItem[]
  priceBookLoading: boolean
  priceBookError: string
  onSavePriceBookItem: (item: PriceBookItemInput & { id?: string }) => Promise<PriceBookItem | null>
  onArchivePriceBookItem: (item: PriceBookItem) => Promise<void>
  technicians: ApprovedUser[]
  canAssignTechnicians: boolean
  isOwner: boolean
  onAssignTechnician: (id: string, technicianUserId: string) => void
  paymentBusy: boolean
  isNativeApp: boolean
}) {
  const [tab, setTab] = useState<'details' | 'finance' | 'files'>('details')
  const [statusOpen, setStatusOpen] = useState(false)
  const [actionsOpen, setActionsOpen] = useState(false)
  const [addWorkRequested, setAddWorkRequested] = useState(false)
  const clearAddWork = useCallback(() => setAddWorkRequested(false), [])
  const customerMessage = useCustomerMessage()
  const editFormRef = useRef<HTMLFormElement | null>(null)
  const [callRecordingOpen, setCallRecordingOpen] = useState(false)
  const hasAiCall = isOwner && Boolean(authToken) && (activeJob.bookingSourceDetail === 'phone_assistant' || activeJob.bookingSourceDetail === 'voice_assistant')
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false)
  const [scheduleDialogOpen, setScheduleDialogOpen] = useState(false)
  const [invoicePreviewOpen, setInvoicePreviewOpen] = useState(false)
  const [attachmentPreview, setAttachmentPreview] = useState<ModelPhotoAttachment | null>(null)
  const [remotePreview, setRemotePreview] = useState<{ items: GalleryAttachment[]; index: number } | null>(null)
  // The gallery stays mounted after the first visit, so its previews show at once.
  const [filesVisited, setFilesVisited] = useState(false)
  const openTab = (next: 'details' | 'finance' | 'files') => {
    if (next === 'files') setFilesVisited(true)
    setTab(next)
  }
  const [partsOpen, setPartsOpen] = useState(false)
  const [attachmentMenu, setAttachmentMenu] = useState<GalleryAttachment | null>(null)
  const [attachmentAction, setAttachmentAction] = useState<'rename' | 'delete' | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [r2Attachments, setR2Attachments] = useState<JobAttachmentMetadata[]>([])
  const [attachmentsLoading, setAttachmentsLoading] = useState(false)
  const [attachmentsError, setAttachmentsError] = useState('')
  const [uploadItems, setUploadItems] = useState<GalleryUploadItem[]>([])
  const [recentAttachmentFiles, setRecentAttachmentFiles] = useState<Record<string, File>>({})
  const [editDraft, setEditDraft] = useState<JobEditableDraft>(() => jobEditableDraft(activeJob))
  const [editSaving, setEditSaving] = useState(false)
  const [editError, setEditError] = useState('')
  const [scheduleSaving, setScheduleSaving] = useState(false)
  const [paymentAmount, setPaymentAmount] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<OfflinePaymentMethod | 'tap'>('check')
  const [paymentDate, setPaymentDate] = useState(formatLocalDate())
  const [paymentReference, setPaymentReference] = useState('')
  const [paymentNote, setPaymentNote] = useState('')
  const [paymentError, setPaymentError] = useState('')
  const [paymentIdempotencyKey, setPaymentIdempotencyKey] = useState(createPaymentIdempotencyKey)
  const [voidPaymentDraft, setVoidPaymentDraft] = useState<PaymentEntry | null>(null)
  const [voidReason, setVoidReason] = useState('')
  const [voidDisposition, setVoidDisposition] = useState<'' | 'entry_error' | 'returned' | 'review'>('')
  const itemFlowBackRef = useRef<(() => boolean) | null>(null)
  const [priceBookDraft, setPriceBookDraft] = useState<PriceBookItem | null>(null)
  const [priceBookSaving, setPriceBookSaving] = useState(false)
  const [priceBookSaveError, setPriceBookSaveError] = useState('')
  const [scheduleDate, setScheduleDate] = useState(activeJob.date)
  const [scheduleWindow, setScheduleWindow] = useState(activeJob.window)
  const cameraInputRef = useRef<HTMLInputElement | null>(null)
  const videoInputRef = useRef<HTMLInputElement | null>(null)
  const galleryInputRef = useRef<HTMLInputElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const uploadControllersRef = useRef(new Map<string, AbortController>())
  const uploadGenerationRef = useRef(0)
  const mountedRef = useRef(true)
  const priceBookNameInputRef = useRef<HTMLInputElement | null>(null)
  const priceBookOriginalRef = useRef<PriceBookItem | null>(null)
  const priceBookDraftRef = useRef<PriceBookItem | null>(null)
  const priceBookOpenerRef = useRef<HTMLElement | null>(null)
  const previousJobIdRef = useRef(activeJob.id)
  const [lastConfirmedSnapshot, setLastConfirmedSnapshot] = useState<JobEditableDraft>(() => jobEditableDraft(activeJob))
  const financeItems = activeJob.financeItems.length ? activeJob.financeItems : activeJob.invoice > 0 ? defaultFinanceItems(activeJob.invoice) : []
  const financeSummary = calculateFinanceSummary(financeItems, activeJob.payments, activeJob.invoice)
  const total = centsToMoney(financeSummary.totalCents)
  const paidTotal = centsToMoney(financeSummary.paidCents)
  const balance = centsToMoney(financeSummary.balanceCents)
  const latestPayment = [...activeJob.payments].reverse().find(payment => ['', 'succeeded', 'completed', 'paid'].includes((payment.status || '').toLowerCase())) || null
  const attachments = useMemo(() => normalizeModelPhotoAttachments(activeJob.modelPhotoAttachments || []), [activeJob.modelPhotoAttachments])
  const combinedAttachments = useMemo(() => normalizeGalleryAttachments(attachments, r2Attachments), [attachments, r2Attachments])
  const attachmentCount = activeAttachmentCount(attachments, r2Attachments)
  const r2ReadyAttachments = combinedAttachments.filter((attachment) => attachment.source === 'r2')
  const tabsTopRef = useRef<HTMLDivElement>(null)
  const assignedTechnicianName = activeJob.technicianName || activeJob.technicianEmail || 'Unassigned'
  const scheduleLine = [shortDay(normalizeBookingDateValue(activeJob.date), formatLocalDate()), plainWindows(normalizeServiceWindowValue(activeJob.window))].filter(Boolean).join(', ')
  const scheduleDirty = scheduleDate !== activeJob.date || scheduleWindow !== activeJob.window
  const detailsReady = canUseJobDetails(activeJob)
  const clientApproval = useClientApproval(activeJob, { items: financeItems.map(normalizeFinanceItemForSave), totalCents: financeSummary.totalCents, paidCents: financeSummary.paidCents }, authToken, detailsReady,
    priceBookItems.find(item => item.active && item.name.trim().toLowerCase() === 'service call')?.unitPriceCents || 8900, {
      saveItems: items => onFinanceItemsChange(activeJob.id, items.map(normalizeFinanceItemForSave)),
      takePayment: () => openPaymentDialog(),
      chooseDay: () => setScheduleDialogOpen(true),
    })
  const linePayments = useLinePayments(activeJob, financeItems.map(normalizeFinanceItemForSave), financeSummary.balanceCents, authToken, detailsReady)
  const priceBookDraftId = priceBookDraft?.id ?? ''
  const editPatch = useMemo(() => jobEditableDraftPatch(lastConfirmedSnapshot, editDraft), [editDraft, lastConfirmedSnapshot])
  const editDirty = Object.keys(editPatch).length > 0
  const setUploadItemsIfMounted = useCallback((updater: SetStateAction<GalleryUploadItem[]>) => {
    if (mountedRef.current) setUploadItems(updater)
  }, [])

  useEffect(() => {
    priceBookDraftRef.current = priceBookDraft
  }, [priceBookDraft])

  const openPriceBookEditor = useCallback((item: PriceBookItem, opener: HTMLElement | null) => {
    if (priceBookDraftRef.current) return
    const draft = createPriceBookEditorDraft(item)
    priceBookOriginalRef.current = draft
    priceBookOpenerRef.current = opener
    setPriceBookSaveError('')
    setPriceBookDraft(draft)
  }, [])

  const closePriceBookEditor = useCallback((force = false) => {
    const draft = priceBookDraftRef.current
    if (!draft) return true
    if (!force && priceBookDraftChanged(draft, priceBookOriginalRef.current) && !window.confirm('Discard changes?')) {
      return false
    }
    priceBookDraftRef.current = null
    setPriceBookDraft(null)
    setPriceBookSaveError('')
    setPriceBookSaving(false)
    priceBookOriginalRef.current = null
    window.setTimeout(() => priceBookOpenerRef.current?.focus(), 0)
    return true
  }, [])

  useEffect(() => {
    mountedRef.current = true
    const controllers = uploadControllersRef.current
    return () => {
      mountedRef.current = false
      cancelActiveUploads(controllers)
    }
  }, [])

  useEffect(() => {
    if (!priceBookDraftId) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      closePriceBookEditor()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [closePriceBookEditor, priceBookDraftId])

  useEffect(() => {
    if (!priceBookDraftId) return
    const focusFrame = window.requestAnimationFrame(() => priceBookNameInputRef.current?.focus())
    return () => window.cancelAnimationFrame(focusFrame)
  }, [priceBookDraftId])

  const closePaymentDialog = useCallback(() => {
    setPaymentDialogOpen(false)
    setPaymentError('')
  }, [])

  const closeVoidPaymentDialog = useCallback(() => {
    setVoidPaymentDraft(null)
    setVoidReason(''); setVoidDisposition('')
  }, [])

  useEffect(() => {
    if (!paymentDialogOpen && !voidPaymentDraft) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      if (voidPaymentDraft) {
        closeVoidPaymentDialog()
        return
      }
      closePaymentDialog()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [closePaymentDialog, closeVoidPaymentDialog, paymentDialogOpen, voidPaymentDraft])

  const loadAttachmentMetadata = useCallback(async () => {
    if (!detailsReady || !authToken) {
      setR2Attachments([])
      return
    }

    setAttachmentsLoading(true)
    setAttachmentsError('')
    try {
      const response = await fetchJobAttachments(activeJob.id, authToken)
      setR2Attachments(response.attachments.filter((attachment) => attachment.source === 'r2'))
    } catch (error) {
      setAttachmentsError(errorMessage(error) || 'Attachment storage is temporarily unavailable')
      setR2Attachments([])
    } finally {
      setAttachmentsLoading(false)
    }
  }, [activeJob.id, authToken, detailsReady])

  useEffect(() => {
    let canceled = false
    if (!detailsReady || !authToken) {
      setR2Attachments([])
      setAttachmentsError('')
      return
    }

    setAttachmentsLoading(true)
    setAttachmentsError('')
    const controller = new AbortController()
    fetchJobAttachments(activeJob.id, authToken, controller.signal)
      .then((response) => {
        if (canceled) return
        setR2Attachments(response.attachments.filter((attachment) => attachment.source === 'r2'))
      })
      .catch((error) => {
        if (canceled || controller.signal.aborted) return
        setAttachmentsError(errorMessage(error) || 'Attachment storage is temporarily unavailable')
        setR2Attachments([])
      })
      .finally(() => {
        if (!canceled) setAttachmentsLoading(false)
      })

    return () => {
      canceled = true
      controller.abort()
    }
  }, [activeJob.id, authToken, detailsReady])

  useEffect(() => {
    onRegisterOverlayBack(() => {
      if (callRecordingOpen) {
        setCallRecordingOpen(false)
        return true
      }
      if (remotePreview) {
        setRemotePreview(null)
        return true
      }
      if (attachmentPreview) {
        setAttachmentPreview(null)
        return true
      }
      if (attachmentAction === 'rename') {
        setAttachmentAction(null)
        return true
      }
      if (attachmentAction === 'delete') {
        setAttachmentAction(null)
        return true
      }
      if (attachmentMenu) {
        setAttachmentMenu(null)
        return true
      }
      if (priceBookDraft) {
        return closePriceBookEditor()
      }
      if (itemFlowBackRef.current?.()) return true
      if (partsOpen) {
        setPartsOpen(false)
        return true
      }
      if (invoicePreviewOpen) {
        setInvoicePreviewOpen(false)
        return true
      }
      if (voidPaymentDraft) {
        closeVoidPaymentDialog()
        return true
      }
      if (paymentDialogOpen) {
        closePaymentDialog()
        return true
      }
      if (scheduleDialogOpen) {
        setScheduleDialogOpen(false)
        return true
      }
      if (uploadItems.some((item) => item.state === 'validating' || item.state === 'creating' || item.state === 'uploading' || item.state === 'finalizing')) {
        if (!window.confirm('Cancel active attachment upload?')) return true
        cancelActiveUploads(uploadControllersRef.current)
        uploadGenerationRef.current += 1
      }
      if (editDirty && !window.confirm('Discard unsaved job changes?')) {
        return true
      }
      return false
    })

    return () => onRegisterOverlayBack(null)
  }, [attachmentAction, attachmentMenu, attachmentPreview, partsOpen, closePaymentDialog, closePriceBookEditor, closeVoidPaymentDialog, editDirty, invoicePreviewOpen, onRegisterOverlayBack, paymentDialogOpen, priceBookDraft, remotePreview, scheduleDialogOpen, uploadItems, voidPaymentDraft])

  useEffect(() => {
    const nextSnapshot = jobEditableDraft(activeJob)
    if (previousJobIdRef.current !== activeJob.id) {
      previousJobIdRef.current = activeJob.id
      setLastConfirmedSnapshot(nextSnapshot)
      setEditDraft(nextSnapshot)
      setEditError('')
      return
    }

    if (!detailsReady || editDirty || editSaving) return
    setLastConfirmedSnapshot(nextSnapshot)
    setEditDraft(nextSnapshot)
    setEditError('')
  }, [activeJob, detailsReady, editDirty, editSaving])

  useEffect(() => {
    if (!editDirty) return

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [editDirty])


  useEffect(() => {
    setScheduleDate(activeJob.date)
    setScheduleWindow(activeJob.window)
  }, [activeJob.date, activeJob.window, activeJob.id])

  const openPaymentDialog = () => {
    if (!detailsReady) return
    setPaymentAmount('')
    setPaymentMethod(isNativeApp ? 'tap' : 'check')
    setPaymentDate(formatLocalDate())
    setPaymentReference('')
    setPaymentNote('')
    setPaymentError('')
    setPaymentIdempotencyKey(createPaymentIdempotencyKey())
    setPaymentDialogOpen(true)
  }

  const submitPayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!detailsReady || paymentBusy) return
    const amount = normalizeMoneyInput(paymentAmount)
    const amountCents = moneyToCents(amount)
    if (amountCents <= 0) {
      setPaymentError('Enter a payment amount greater than $0.00.')
      return
    }
    if (amountCents > financeSummary.balanceCents) {
      setPaymentError('Payment amount cannot be higher than the order balance.')
      return
    }
    if (paymentMethod === 'tap') {
      if (amountCents < 50) {
        setPaymentError('Tap to Pay needs $0.50 or more.')
        return
      }
      closePaymentDialog()
      linePayments.expect(amountCents)
      onCollectTapToPay(activeJob.id, amountCents / 100)
      return
    }
    if (paymentMethod === 'check' && !paymentReference.trim()) {
      setPaymentError('Check number is required.')
      return
    }

    linePayments.expect(amountCents)
    const saved = await onRegisterOfflinePayment(activeJob.id, {
      amountCents,
      method: paymentMethod,
      paymentDate,
      reference: paymentReference.trim() || undefined,
      note: paymentNote.trim() || undefined,
      idempotencyKey: paymentIdempotencyKey,
    })
    if (saved) closePaymentDialog()
    else linePayments.forget()
  }

  const submitVoidPayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!voidPaymentDraft || paymentBusy) return
    const reason = voidReason.trim()
    if (!reason || !voidDisposition) return
    const voided = await onVoidOfflinePayment(activeJob.id, voidPaymentDraft.id, reason, voidDisposition === 'review' ? undefined : voidDisposition)
    if (voided) closeVoidPaymentDialog()
  }

  const submitSchedule = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!scheduleDate || !scheduleWindow) return
    if (!scheduleDirty) {
      setScheduleDialogOpen(false)
      return
    }

    setScheduleSaving(true)
    // The parts are paid and the repair moved to another day: the order is scheduled again, not on site.
    const saved = await onScheduleChange(activeJob.id, scheduleDate, scheduleWindow, clientApproval.repairMoved(scheduleDate) ? 'scheduled' : undefined)
    setScheduleSaving(false)
    if (saved) setScheduleDialogOpen(false)
  }

  const cancelEdit = () => {
    setEditDraft(lastConfirmedSnapshot)
    setEditError('')
  }

  const submitJobEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!detailsReady || !editDirty || editSaving) return

    setEditSaving(true)
    setEditError('')
    const saved = await onSaveJobDetails(activeJob.id, editPatch)
    setEditSaving(false)
    if (!saved) {
      setEditError('Changes were not confirmed by the server. Please retry.')
      return
    }
    setLastConfirmedSnapshot(saved.snapshot)
    setEditDraft(saved.snapshot)
    setEditError('')
  }

  const uploadFileToR2 = async (
    file: File,
    uploadId: string = crypto.randomUUID(),
    idempotencyKey: string = crypto.randomUUID(),
    pickerMode: AttachmentPickerMode = 'file',
  ) => {
    if (!detailsReady || !authToken) return
    const validation = validateGalleryFile(file, combinedAttachments.length)
    const uploadItem: GalleryUploadItem = {
      id: uploadId,
      fileName: file.name || 'Attachment',
      progress: 0,
      file,
      state: validation ? 'failed' : 'validating',
      idempotencyKey,
      error: validation,
      failureAction: validation ? 'remove' : undefined,
      pickerMode,
    }
    setUploadItemsIfMounted((current) => [uploadItem, ...current.filter((item) => item.id !== uploadId)])
    if (validation) return

    const controller = new AbortController()
    uploadControllersRef.current.set(uploadId, controller)
    let sessionCreated = false
    try {
      if (Capacitor.isNativePlatform()) {
        file = await materializeAttachmentFileForUpload(file)
      } else {
        const mimeType = resolveGalleryFileMimeType(file)
        if (mimeType && mimeType !== file.type) file = new File([file], file.name, { type: mimeType, lastModified: file.lastModified })
        file = await compatibleImageFile(file)
      }
      if (controller.signal.aborted || !mountedRef.current) return
      const checksum = await sha256File(file)
      if (controller.signal.aborted || !mountedRef.current) return
      setUploadItemsIfMounted((current) => current.map((item) => (
        item.id === uploadId ? updateUploadProgress(item, 'creating', 0) : item
      )))
      const session = await createAttachmentUploadSession(activeJob.id, {
        filename: file.name || 'attachment',
        mimeType: resolveGalleryFileMimeType(file) || 'application/octet-stream',
        sizeBytes: file.size,
        checksum,
        idempotencyKey,
      }, authToken)
      sessionCreated = true
      if (controller.signal.aborted || !mountedRef.current) return
      setUploadItemsIfMounted((current) => current.map((item) => (
        item.id === uploadId ? { ...updateUploadProgress(item, 'uploading', 0), attachmentId: session.attachment.id } : item
      )))
      await uploadAttachmentFile(session.upload.url, file, {
        headers: session.upload.headers,
        signal: controller.signal,
        retryTransientOnce: true,
        onProgress: (progress) => {
          setUploadItemsIfMounted((current) => current.map((item) => (
            item.id === uploadId ? updateUploadProgress(item, 'uploading', progress) : item
          )))
        },
      })
      if (controller.signal.aborted || !mountedRef.current) return
      setUploadItemsIfMounted((current) => current.map((item) => (
        item.id === uploadId ? updateUploadProgress(item, 'finalizing', 100) : item
      )))
      const { attachment } = await completeAttachmentUpload(activeJob.id, session.attachment.id, authToken)
      if (controller.signal.aborted || !mountedRef.current) return
      if (attachment.id !== session.attachment.id || attachment.job_id !== activeJob.id || attachment.source !== 'r2' || attachment.upload_status !== 'ready') {
        throw new Error('The server did not confirm the attachment. Try again.')
      }
      if (attachment.kind === 'image') {
        setRecentAttachmentFiles((current) => Object.fromEntries([...Object.entries(current).filter(([id]) => id !== attachment.id).slice(-5), [attachment.id, file]]))
      }
      setR2Attachments((current) => [attachment, ...current.filter((item) => item.id !== attachment.id)])
      setUploadItemsIfMounted((current) => current.filter((item) => item.id !== uploadId))
      if (mountedRef.current) onToast({ type: 'success', message: 'Attachment uploaded', detail: file.name || 'Attachment' })
    } catch (error) {
      const message = attachmentUploadFailureMessage(error)
      const failureAction = attachmentUploadFailureAction(error, sessionCreated)
      setUploadItemsIfMounted((current) => current.map((item) => (
        item.id === uploadId
          ? {
              ...updateUploadProgress(item, controller.signal.aborted ? 'canceled' : 'failed', item.progress, message),
              file: failureAction === 'choose-again' ? undefined : item.file,
              failureAction,
            }
          : item
      )))
      if (!controller.signal.aborted && mountedRef.current) {
        onToast({
          type: 'error',
          message: failureAction === 'choose-again' ? 'Choose the file again' : 'Upload failed. Try again',
          detail: message,
        })
      }
    } finally {
      uploadControllersRef.current.delete(uploadId)
    }
  }

  const pickerModeForInput = (input?: HTMLInputElement | null): AttachmentPickerMode => {
    if (input === cameraInputRef.current) return 'camera'
    if (input === videoInputRef.current) return 'video'
    if (input === galleryInputRef.current) return 'gallery'
    return 'file'
  }

  const handleAttachmentFiles = (files: FileList | null, input?: HTMLInputElement | null) => {
    if (!detailsReady || attachmentsLoading || attachmentsError) {
      if (input) input.value = ''
      return
    }
    const nextFiles = Array.from(files || [])
    if (!nextFiles.length) {
      if (input) input.value = ''
      return
    }
    const pickerMode = pickerModeForInput(input)
    const uploadGeneration = uploadGenerationRef.current
    void (async () => {
      try {
        await uploadFilesInLimitedBatches(nextFiles, (file) => mountedRef.current && uploadGenerationRef.current === uploadGeneration
          ? uploadFileToR2(file, crypto.randomUUID(), crypto.randomUUID(), pickerMode)
          : Promise.resolve(), 2)
      } catch (error) {
        onToast({
          type: 'error',
          message: 'Unable to read selected file',
          detail: errorMessage(error),
        })
      } finally {
        if (input) input.value = ''
      }
    })()
  }

  const openAttachment = (attachment: GalleryAttachment) => {
    if (attachment.source === 'legacy' && attachment.legacy) {
      setAttachmentPreview(attachment.legacy as ModelPhotoAttachment)
      return
    }
    const index = Math.max(0, r2ReadyAttachments.findIndex((item) => item.id === attachment.id))
    setRemotePreview({ items: r2ReadyAttachments, index })
  }

  const downloadAttachment = (attachment: GalleryAttachment) => {
    if (Capacitor.isNativePlatform()) {
      void downloadAttachmentOnPhone(activeJob.id, attachment, authToken, onToast)
    } else if (attachment.source === 'legacy' && attachment.legacy) {
      downloadLegacyAttachment(attachment.legacy, attachment.filename)
    } else {
      void downloadRemoteAttachment(activeJob.id, attachment, authToken, onToast)
    }
  }

  const startRenameAttachment = (attachment: GalleryAttachment) => {
    setRenameDraft(attachment.displayName)
    setRemotePreview(null)
    setAttachmentAction('rename')
  }

  const submitRenameAttachment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!attachmentMenu || attachmentMenu.source !== 'r2' || !authToken) return
    try {
      const { attachment } = await renameJobAttachment(activeJob.id, attachmentMenu.id, renameDraft.trim() || attachmentMenu.displayName, authToken)
      if (!mountedRef.current) return
      setR2Attachments((current) => current.map((item) => item.id === attachment.id ? attachment : item))
      setAttachmentAction(null)
      setAttachmentMenu(null)
      onToast({ type: 'success', message: 'Attachment renamed' })
    } catch (error) {
      onToast({ type: 'error', message: 'Unable to rename attachment', detail: errorMessage(error) })
    }
  }

  const deleteSelectedAttachment = async () => {
    if (!attachmentMenu || attachmentMenu.source !== 'r2' || !authToken) return
    try {
      await deleteJobAttachment(activeJob.id, attachmentMenu.id, authToken)
      setAttachmentAction(null)
      setAttachmentMenu(null)
      setR2Attachments((current) => current.filter((attachment) => attachment.id !== attachmentMenu.id))
      setRecentAttachmentFiles((current) => Object.fromEntries(Object.entries(current).filter(([id]) => id !== attachmentMenu.id)))
      onToast({ type: 'success', message: 'Attachment hidden', detail: 'Available in Files > Hidden files. Expenses are unchanged.' })
    } catch (error) {
      onToast({ type: 'error', message: 'Unable to delete attachment', detail: errorMessage(error) })
    }
  }


  const submitPriceBookDraft = async (event: FormEvent) => {
    event.preventDefault()
    if (!priceBookDraft || priceBookSaving) return
    const unitPrice = parsePriceBookUnitPriceInput(priceBookDraft.unitPriceInput)
    if (!unitPrice.ok) {
      setPriceBookSaveError(unitPrice.error)
      return
    }
    setPriceBookSaving(true)
    setPriceBookSaveError('')
    try {
      const saved = await onSavePriceBookItem({
        id: priceBookDraft.id.startsWith('draft-') ? undefined : priceBookDraft.id,
        name: priceBookDraft.name,
        description: priceBookDraft.description,
        category: priceBookDraft.category,
        unit_price_cents: unitPrice.cents,
        taxable: priceBookDraft.taxable,
        active: priceBookDraft.active,
      })
      if (saved) closePriceBookEditor(true)
      else setPriceBookSaveError('Unable to save price book item. Check the values and try again.')
    } finally {
      if (mountedRef.current) setPriceBookSaving(false)
    }
  }


  const saveEdit = () => {
    // The form lives on the Job tab, so show it before the browser checks its fields.
    if (tab !== 'details') flushSync(() => setTab('details'))
    editFormRef.current?.requestSubmit()
  }

  const paidInFull = total > 0 && balance <= 0

  type NextStep = { label: string; icon: ReactNode; run: () => void; waits?: boolean }
  const takePaymentStep: NextStep = { label: `Take payment ${formatMoney(balance)}`, icon: <Banknote size={20} />, run: openPaymentDialog, waits: true }
  const finishStep: NextStep = { label: 'Finish job', icon: <Check size={20} />, run: () => onStatusChange(activeJob.id, 'complete') }
  const nextSteps: NextStep[] = activeJob.status === 'canceled'
    ? [{ label: 'Reopen order', icon: <RotateCcw size={20} />, run: () => onStatusChange(activeJob.id, 'scheduled') }]
    : activeJob.status === 'new' || activeJob.status === 'scheduled'
      ? [{ label: 'Start job', icon: <Play size={20} />, run: () => onStatusChange(activeJob.id, 'in_progress') }]
      : balance > 0
        ? [activeJob.status === 'in_progress' ? { ...finishStep, label: 'Finish' } : { label: 'Invoice', icon: <ReceiptText size={20} />, run: () => setInvoicePreviewOpen(true), waits: true }, takePaymentStep]
        : activeJob.status === 'in_progress'
          ? total > 0
            ? [finishStep]
            : [{ ...finishStep, label: 'Finish' }, { label: 'Add work and parts', icon: <Plus size={20} />, run: () => { setTab('finance'); setAddWorkRequested(true) }, waits: true }]
          : [
              { label: 'Review', icon: <Star size={20} />, run: () => customerMessage.prepare('review', activeJob), waits: true },
              { label: 'Send invoice', icon: <Send size={20} />, run: () => setInvoicePreviewOpen(true), waits: true },
            ]

  const priceBookEditorModal = priceBookDraft && typeof document !== 'undefined'
    ? createPortal(
      <div
        className="modal-backdrop price-book-modal-backdrop"
        data-disable-swipe-back
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) closePriceBookEditor()
        }}
        role="presentation"
      >
        <form
          aria-labelledby="price-book-editor-title"
          aria-modal="true"
          className="payment-modal price-book-editor price-book-modal"
          onPointerDown={(event) => event.stopPropagation()}
          onSubmit={submitPriceBookDraft}
          role="dialog"
        >
          <div className="finance-heading price-book-modal-heading">
            <h4 id="price-book-editor-title">{priceBookDraft.id.startsWith('draft-') ? 'Add Price Book Item' : 'Edit Price Book Item'}</h4>
            <button aria-label="Close Price Book editor" className="modal-icon-button" type="button" onClick={() => closePriceBookEditor()}>
              <X size={18} />
            </button>
          </div>
          <PriceBookFields draft={priceBookDraft} nameRef={priceBookNameInputRef} onChange={patch => setPriceBookDraft(current => current ? { ...current, ...patch } : current)} />
          {priceBookSaveError ? <div className="empty-state compact error-state">{priceBookSaveError}</div> : null}
          <div className="modal-actions">
            <button type="button" onClick={() => closePriceBookEditor()} disabled={priceBookSaving}>Cancel</button>
            <button className="primary-action" type="submit" disabled={priceBookSaving}>{priceBookSaving ? 'Saving...' : 'Save Price Book Item'}</button>
          </div>
        </form>
      </div>,
      document.body,
    )
    : null

  return (
    <div className="job-detail">
      {priceBookEditorModal}
      <header className="job-head">
        <button type="button" className="ui-icon" aria-label="Back" onClick={onBack}><ArrowLeft size={22} /></button>
        <span className="job-number">Order {orderNumber}</span>
        <button type="button" className={`ui-tag status-button ${activeJob.status}`} aria-label={`Status: ${statusLabels[activeJob.status]}. Change`} onClick={() => setStatusOpen(true)}>{statusLabels[activeJob.status]}<ChevronDown size={16} /></button>
        <button type="button" className="ui-icon" aria-label="More actions" onClick={() => setActionsOpen(true)}><MoreHorizontal size={22} /></button>
      </header>

      <div className="job-summary">
        <h1>{activeJob.appliance || 'Appliance repair'}</h1>
        <p><UserRound size={18} aria-hidden="true" />{activeJob.customer || 'Customer name'}</p>
        <p><Clock3 size={18} aria-hidden="true" />{scheduleLine}</p>
        <p><MapPin size={18} aria-hidden="true" />{activeJob.address || 'Service address'}</p>
        <div className="job-quick" role="group" aria-label="Job actions">
          <a href={mapsDirectionsUrl(activeJob.address)} target="_blank" rel="noreferrer"><Navigation size={22} />Navigate</a>
          <a href={`tel:${activeJob.phone}`}><Phone size={22} />Call</a>
          <a href={`sms:${activeJob.phone}`}><MessageSquare size={22} />Text</a>
          <button type="button" disabled={!detailsReady || customerMessage.busy} onClick={() => customerMessage.prepare('eta', activeJob)}><Clock3 size={22} />ETA</button>
        </div>
        <PartMarkButtons key={activeJob.id} jobId={activeJob.id} token={authToken} />
      </div>

      <div ref={tabsTopRef} />
      <div className="job-tabs" role="tablist" aria-label="Order sections" data-disable-swipe-back>
        {([['details', 'Job'], ['finance', 'Money'], ['files', attachmentCount ? `Files ${attachmentCount}` : 'Files']] as const).map(([key, label]) => (
          <button key={key} role="tab" aria-selected={tab === key} type="button" onClick={event => {
            const top = tabsTopRef.current
            const stuck = top && top.getBoundingClientRect().top < event.currentTarget.getBoundingClientRect().top - 1
            openTab(key)
            if (stuck) top.scrollIntoView({ block: 'start' })
          }}>{label}</button>
        ))}
      </div>

      {!detailsReady ? (
        <div className={`empty-state compact ${activeJob.detailsError ? 'error-state' : ''}`} role="status">
          <strong>{activeJob.detailsError ? 'Full job details did not load' : 'Loading full job details...'}</strong>
          <span>
            {activeJob.detailsError}
          </span>
          {activeJob.detailsError ? (
            <button className="secondary-action" type="button" onClick={() => onRetryDetails(activeJob.id)}>
              <RefreshCw size={18} />
              Retry
            </button>
          ) : null}
        </div>
      ) : null}

      {callRecordingOpen && hasAiCall && authToken ? (
        <JobCallRecording jobId={activeJob.id} token={authToken} onClose={() => setCallRecordingOpen(false)} />
      ) : null}

      {tab === 'details' ? (
        <form className="job-form" id="job-edit" ref={editFormRef} onSubmit={submitJobEdit}>
          <section>
            <h2>Visit</h2>
            <button className="ui-line" type="button" onClick={() => setScheduleDialogOpen(true)}>
              <CalendarDays size={22} />
              <span>{scheduleLine}<small>Change date or time</small></span>
              <ChevronRight size={20} />
            </button>
            {canAssignTechnicians ? (
              <label>
                Technician
                <select
                  value={activeJob.createdByUserId || ''}
                  onChange={(event) => onAssignTechnician(activeJob.id, event.target.value)}
                >
                  <option value="">Unassigned</option>
                  {technicians.map((technician) => (
                    <option key={technician.user_id || technician.email} value={technician.user_id || ''}>
                      {technician.name || technician.email}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="ui-line"><UsersRound size={22} /><span>{assignedTechnicianName}<small>Technician</small></span></p>
            )}
          </section>

          <section>
            <h2>Problem</h2>
            <label>
              Appliance
              <input
                value={editDraft.appliance}
                onChange={(event) => setEditDraft((current) => ({ ...current, appliance: event.target.value }))}
                placeholder="Appliance or job name"
                disabled={!detailsReady || editSaving}
              />
            </label>
            <label>
              What the client says
              <textarea
                value={editDraft.issue}
                onChange={(event) => setEditDraft((current) => ({ ...current, issue: event.target.value }))}
                aria-label="Description"
                placeholder="Customer's description of the problem"
                rows={4}
                disabled={!detailsReady || editSaving}
              />
            </label>
          </section>

          <section>
            <h2>Job notes</h2>
            <div className="job-text-dictation">
              <textarea
                aria-label="Job text"
                value={editDraft.jobText}
                onChange={(event) => setEditDraft((current) => ({ ...current, jobText: event.target.value }))}
                placeholder="Diagnosis, part numbers, what was done. The client doesn't see this."
                rows={4}
                disabled={!detailsReady || editSaving}
              />
              <PartsVoice key={`${activeJob.id}:${editSaving}:${detailsReady}`} mode="text" disabled={!detailsReady || editSaving} language="ru-RU" onResult={text => {
                if (text) setEditDraft(current => ({ ...current, jobText: current.jobText ? `${current.jobText.trimEnd()}\n${text}` : text }))
              }} />
            </div>
          </section>

          <section>
            <h2>Parts</h2>
            <button className="ui-line" type="button" onClick={() => setPartsOpen(true)} disabled={!detailsReady}>
              <ScanLine size={22} />
              <span>Find parts<small>Scan the label, or type a model or part number</small></span>
              <ChevronRight size={20} />
            </button>
          </section>

          <section>
            <h2>Client<button type="button" className="ui-link" onClick={() => onOpenClient(activeJob.id)}>Open client</button></h2>
            <div className="ui-two">
              <label>
                Name
                <input
                  value={editDraft.customer}
                  onChange={(event) => setEditDraft((current) => ({ ...current, customer: event.target.value }))}
                  disabled={!detailsReady || editSaving}
                />
              </label>
              <label>
                Phone
                <input
                  type="tel"
                  value={editDraft.phone}
                  onChange={(event) => setEditDraft((current) => ({ ...current, phone: event.target.value }))}
                  disabled={!detailsReady || editSaving}
                />
              </label>
            </div>
            <label>
              Email
              <input
                autoComplete="email"
                placeholder="Needed to send the invoice"
                aria-label="Customer email"
                type="email"
                value={editDraft.email}
                onChange={(event) => setEditDraft((current) => ({ ...current, email: event.target.value }))}
                disabled={!detailsReady || editSaving}
              />
            </label>
          </section>

          {hasAiCall ? (
            <section>
              <h2>Booking call</h2>
              <button className="ui-line" type="button" onClick={() => setCallRecordingOpen(true)}>
                <Headphones size={22} />
                <span>Listen to the call with Emily</span>
                <ChevronRight size={20} />
              </button>
            </section>
          ) : null}
        </form>
      ) : null}

      {partsOpen && detailsReady ? <PartsSearch key={activeJob.id} jobId={activeJob.id} token={authToken} orderNumber={orderNumber} onClose={() => setPartsOpen(false)} /> : null}

      {tab === 'finance' ? (
        <div className="job-money">
          <div className="money-due">
            <div>
              <strong>{formatMoney(paidInFull ? paidTotal : balance)}</strong>
              <span>{balance > 0 ? 'to collect' : paidInFull ? `Paid in full${latestPayment ? `, ${formatPaymentDate(latestPayment.createdAt)}` : ''}` : 'Nothing added yet'}</span>
            </div>
            {paidInFull ? null : <span>{formatMoney(paidTotal)} paid<br />of {formatMoney(total)}</span>}
          </div>
          <div className="ui-meter" aria-hidden="true"><i style={{ width: `${total > 0 ? Math.min(100, Math.max(0, paidTotal / total * 100)) : 0}%` }} /></div>
          <div className="ui-row">
            {paidInFull ? null : <button className="ui-btn" type="button" onClick={openPaymentDialog} disabled={!detailsReady || paymentBusy}>
              <Banknote size={20} />
              {paymentBusy ? 'Processing payment' : 'Take payment'}
            </button>}
            <button className="ui-btn" type="button" onClick={() => setInvoicePreviewOpen(true)} disabled={!detailsReady}>
              <ReceiptText size={20} />
              Invoice
            </button>
          </div>

          <FinanceItemsPanel
            key={activeJob.id}
            items={financeItems}
            catalog={priceBookItems}
            loading={priceBookLoading}
            error={priceBookError}
            isOwner={isOwner}
            disabled={!detailsReady}
            backRef={itemFlowBackRef}
            catalogEditorOpen={Boolean(priceBookDraft)}
            openBook={addWorkRequested}
            onBookOpened={clearAddWork}
            normalizeItem={normalizeFinanceItemForSave}
            tags={id => <LineTags state={linePayments.states[id]} />}
            onCommit={(items) => onFinanceItemsChange(activeJob.id, items)}
            onManageCatalog={(item, opener) => openPriceBookEditor(item || emptyPriceBookDraft(), opener)}
            onArchiveCatalog={onArchivePriceBookItem}
            summary={{
              subtotal: financeSummary.subtotalCents, discount: financeSummary.discountCents,
              tax: financeSummary.taxCents, total: financeSummary.totalCents, due: financeSummary.balanceCents,
            }}
          />

          <ClientApprovalSection approval={clientApproval} />

          <section>
            <h2>Payments</h2>
            {activeJob.payments.map((payment) => (
              <article className={`ui-line payment-entry ${payment.status === 'voided' ? 'voided' : ''}`} key={payment.id}>
                {payment.source === 'offline' ? <Banknote size={22} aria-hidden="true" /> : <CreditCard size={22} aria-hidden="true" />}
                <span>
                  {payment.method || 'Payment'}{payment.reference ? ` ${payment.reference}` : ''}{paymentEnd(payment, linePayments)}
                  <small>{formatPaymentDate(payment.createdAt)}{payment.note ? `. ${payment.note}` : ''}</small>
                  <PaymentFor lines={linePayments} paymentId={payment.id} disabled={paymentBusy} />
                </span>
                <b>{formatMoney(payment.amount)}</b>
                {isOwner && payment.source === 'offline' && payment.status !== 'voided' ? (
                  <button className="ui-link danger" type="button" onClick={() => {
                    setVoidPaymentDraft(payment)
                    setVoidReason(''); setVoidDisposition('')
                  }} disabled={paymentBusy}>
                    Void
                  </button>
                ) : null}
              </article>
            ))}
            {activeJob.payments.length ? null : <p className="ui-none">No payments yet</p>}
            {linePayments.problem ? <p role="alert">{linePayments.problem}</p> : null}
          </section>

          {isOwner ? <section className="job-costs">
            <h2>My costs</h2>
            {detailsReady ? <ReceiptCosts key={activeJob.id} jobId={activeJob.id} token={authToken} invoiceTotalCents={financeSummary.totalCents} paymentsCents={Math.round(paidTotal * 100)} feesCents={activeJob.payments.filter(p => p.status !== 'voided').reduce((sum, p) => sum + (p.processingFeeCents || 0), 0)} onViewReceipt={photo => setRemotePreview({ items: normalizeGalleryAttachments([], [photo]), index: 0 })} /> : null}
          </section> : null}
        </div>
      ) : null}

      {filesVisited ? (
        <div className="job-files" hidden={tab !== 'files'}>
          <AttachmentsGallery
            key={authToken ?? 'local'}
            open={tab === 'files'}
            attachments={combinedAttachments}
            uploads={uploadItems}
            recentFiles={recentAttachmentFiles}
            activeJobId={activeJob.id}
            token={authToken}
            disabled={!detailsReady || attachmentsLoading || Boolean(attachmentsError)}
            attachmentsError={attachmentsError}
            attachmentsLoading={attachmentsLoading}
            fileInputRef={fileInputRef}
            galleryInputRef={galleryInputRef}
            cameraInputRef={cameraInputRef}
            videoInputRef={videoInputRef}
            onFiles={(files, input) => handleAttachmentFiles(files, input)}
            onOpen={openAttachment}
            onOpenMenu={(attachment) => setAttachmentMenu(attachment)}
            onRetryList={() => void loadAttachmentMetadata()}
          />
          {detailsReady ? <AttachmentHistory key={r2Attachments.length} jobId={activeJob.id} token={authToken} onOpen={photo => setRemotePreview({ items: normalizeGalleryAttachments([], [photo]), index: 0 })} /> : null}
        </div>
      ) : null}

      <div className="job-next">
        {editDirty || editSaving ? <>
          {editError ? <p role="alert">{editError}</p> : null}
          <button className="ui-btn" type="button" onClick={cancelEdit} disabled={editSaving}>Cancel</button>
          <button className="ui-btn go" type="button" onClick={saveEdit} disabled={!detailsReady || editSaving}><Check size={20} />{editSaving ? 'Saving...' : 'Save changes'}</button>
        </> : approvalSteps(clientApproval, activeJob.status, nextSteps).map((step, index, steps) => (
          <button key={step.label} className={`ui-btn${index === steps.length - 1 ? ' go' : ''}`} type="button" onClick={step.run} disabled={step.waits && (!detailsReady || paymentBusy)}>{step.icon}{step.label}</button>
        ))}
      </div>

      {statusOpen ? <Sheet title="Status" note={`Order ${orderNumber}`} onClose={() => setStatusOpen(false)}>
        <div className="ui-menu" role="group" aria-label="Job status">
          {(['new', 'scheduled', 'in_progress', 'complete', 'canceled'] as JobStatus[]).map(status => (
            <button key={status} type="button" aria-pressed={activeJob.status === status} onClick={() => { setStatusOpen(false); if (status !== activeJob.status) onStatusChange(activeJob.id, status) }}>
              {activeJob.status === status ? <Check size={21} /> : <span className={`status-dot ${status}`} />}{statusLabels[status]}
            </button>
          ))}
        </div>
      </Sheet> : null}

      {actionsOpen ? <Sheet title={activeJob.appliance || 'Order'} note={`Order ${orderNumber}`} onClose={() => setActionsOpen(false)}>
        <div className="ui-menu">
          {activeJob.status !== 'complete' ? <button type="button" onClick={() => { setActionsOpen(false); onStatusChange(activeJob.id, 'complete') }}><Check size={21} />Mark as done</button> : null}
          <button type="button" onClick={() => { setActionsOpen(false); setScheduleDialogOpen(true) }}><CalendarDays size={21} />Change the visit</button>
          <button type="button" disabled={!detailsReady} onClick={() => { setActionsOpen(false); customerMessage.prepare('review', activeJob) }}><Star size={21} />Ask for a review</button>
          <button type="button" disabled={!detailsReady} onClick={() => { setActionsOpen(false); setInvoicePreviewOpen(true) }}><ReceiptText size={21} />Invoice</button>
          {clientApproval.value && clientApproval.canSign ? <button type="button" onClick={() => { setActionsOpen(false); clientApproval.setOpen('sign') }}><PenLine size={21} />Client signature</button> : null}
          {activeJob.status !== 'canceled' ? <button type="button" onClick={() => { setActionsOpen(false); onStatusChange(activeJob.id, 'canceled') }}><X size={21} />Cancel order</button> : null}
          <button type="button" className="danger" onClick={() => { setActionsOpen(false); onDelete(activeJob.id) }}><Trash2 size={21} />Delete order</button>
        </div>
      </Sheet> : null}

      <CustomerMessageSheet message={customerMessage} />
      <ClientApprovalSheet approval={clientApproval} />

      {invoicePreviewOpen ? (
        <InvoicePreview job={activeJob} orderNumber={orderNumber} onClose={() => setInvoicePreviewOpen(false)} onCreate={() => onCreateInvoice(activeJob.id)} onSend={() => onSendInvoice(activeJob.id)} />
      ) : null}

      {attachmentMenu && !attachmentAction ? (
        <Sheet title={attachmentMenu.displayName} onClose={() => setAttachmentMenu(null)}>
          <div className="ui-menu" role="group" aria-label="Attachment actions">
            <button type="button" onClick={() => { setAttachmentMenu(null); openAttachment(attachmentMenu) }}><Eye size={21} />View</button>
            <button type="button" onClick={() => { setAttachmentMenu(null); downloadAttachment(attachmentMenu) }}><Download size={21} />Download</button>
            {attachmentMenu.source === 'r2' ? <button type="button" onClick={() => startRenameAttachment(attachmentMenu)}><Pencil size={21} />Rename</button> : null}
            {attachmentMenu.source === 'r2' ? <button type="button" className="danger" onClick={() => setAttachmentAction('delete')}><Trash2 size={21} />Delete</button> : null}
          </div>
        </Sheet>
      ) : null}

      {attachmentAction === 'rename' && attachmentMenu ? (
        <AttachmentDialogPortal>
          <form className="payment-modal attachment-dialog" onSubmit={submitRenameAttachment}>
            <div className="panel-heading">
              <h3>Rename attachment</h3>
              <span>{attachmentMenu.filename}</span>
            </div>
            <label>
              Display name
              <input autoFocus maxLength={180} value={renameDraft} onChange={(event) => setRenameDraft(event.target.value)} />
            </label>
            <div className="modal-actions">
              <button className="back-button" type="button" onClick={() => setAttachmentAction(null)}>Cancel</button>
              <button className="primary-action" type="submit">Save</button>
            </div>
          </form>
        </AttachmentDialogPortal>
      ) : null}

      {attachmentAction === 'delete' && attachmentMenu ? (
        <AttachmentDialogPortal>
          <div className="payment-modal attachment-dialog">
            <div className="panel-heading">
              <h3>Delete attachment?</h3>
              <span>{attachmentMenu.displayName}</span>
            </div>
            <p className="attachment-dialog-copy">Hide this file from Attachments? The original will remain in Hidden files. Recorded expenses will not change.</p>
            <div className="modal-actions">
              <button className="back-button" type="button" onClick={() => setAttachmentAction(null)}>Cancel</button>
              <button className="primary-action danger" type="button" onClick={() => void deleteSelectedAttachment()}>Delete</button>
            </div>
          </div>
        </AttachmentDialogPortal>
      ) : null}

      {attachmentPreview ? (
        <AttachmentPreview
          key={attachmentPreview.filename}
          attachment={attachmentPreview}
          onDownload={() => {
            const item = combinedAttachments.find(item => item.legacy === attachmentPreview)
            if (item) downloadAttachment(item)
          }}
          onClose={() => setAttachmentPreview(null)}
        />
      ) : null}

      {remotePreview ? (
        <RemoteAttachmentPreview
          key={remotePreview.items[remotePreview.index]?.id || remotePreview.index}
          activeJobId={activeJob.id}
          token={authToken}
          items={remotePreview.items}
          onDownload={downloadAttachment}
          index={remotePreview.index}
          onClose={() => setRemotePreview(null)}
          onNavigate={(index) => setRemotePreview((current) => (current ? { ...current, index } : current))}
        />
      ) : null}

      {scheduleDialogOpen ? createPortal(
        <div className="modal-backdrop" role="presentation" data-disable-swipe-back>
          <form className="payment-modal schedule-modal" onSubmit={submitSchedule}>
            <div className="panel-heading">
              <h3>Change the visit</h3>
              <span>{activeJob.customer}</span>
            </div>
            <label>
              Date
              <input
                autoFocus
                type="date"
                value={scheduleDate}
                onChange={(event) => setScheduleDate(event.target.value)}
                required
                disabled={scheduleSaving}
              />
            </label>
            <VisitWindows value={scheduleWindow} onChange={setScheduleWindow} disabled={scheduleSaving} />
            <div className="modal-actions">
              <button className="back-button" type="button" onClick={() => setScheduleDialogOpen(false)} disabled={scheduleSaving}>
                Cancel
              </button>
              <button className="primary-action" type="submit" disabled={!scheduleDirty || scheduleSaving || !parseServiceWindows(scheduleWindow).length}>
                {scheduleSaving ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        </div>,
        document.body,
      ) : null}

      {paymentDialogOpen ? createPortal(
        <div className="modal-backdrop" role="presentation" data-disable-swipe-back onMouseDown={(event) => {
          if (event.target === event.currentTarget) closePaymentDialog()
        }}>
          <form className="payment-modal offline-payment-modal" role="dialog" aria-modal="true" aria-label="Take payment" onSubmit={submitPayment}>
            <div className="panel-heading">
              <h3>Take payment</h3>
              <span>{formatMoney(balance)} to collect of {formatMoney(total)}</span>
            </div>
            {financeSummary.balanceCents <= 0 ? (
              <p role="status">The current invoice is fully paid. To record another payment for parts or repairs, first add those charges in Work and parts. Your previous payments will stay on this job.</p>
            ) : null}
            <ClientApprovalHint approval={clientApproval} onOpen={closePaymentDialog} />
            <div className="ui-chips" role="group" aria-label="Payment method">
              {([{ value: 'tap', label: 'Tap to Pay' }, ...offlinePaymentMethods] as { value: OfflinePaymentMethod | 'tap'; label: string }[]).map(method => (
                <button key={method.value} type="button" aria-pressed={paymentMethod === method.value} onClick={() => { setPaymentMethod(method.value); setPaymentError('') }}>{method.label}</button>
              ))}
            </div>
            <PaymentAmountFields
              lines={linePayments}
              totalCents={financeSummary.totalCents}
              paidCents={financeSummary.paidCents}
              amount={paymentAmount}
              onAmountChange={value => { setPaymentAmount(value); setPaymentError('') }}
              disabled={paymentBusy}
              agreedCents={clientApproval.dueNow}
              agreedIds={clientApproval.value?.signed[0]?.first}
            />
            {paymentMethod === 'tap' ? <p className="ui-hint">{isNativeApp ? 'The client holds the card to this phone.' : 'Works in the Android app, where the phone reads the card.'}</p> : <>
            <div className="ui-two">
            <label>
              Date received
              <input
                type="date"
                value={paymentDate}
                onChange={(event) => setPaymentDate(event.target.value)}
                required
              />
            </label>
            <label>
              {paymentMethod === 'check' ? 'Check number' : 'Reference'}
              <input
                value={paymentReference}
                onChange={(event) => {
                  setPaymentReference(event.target.value)
                  setPaymentError('')
                }}
                maxLength={120}
                required={paymentMethod === 'check'}
                placeholder={paymentMethod === 'check' ? 'Required for checks' : 'Optional'}
              />
            </label>
            </div>
            <label>
              Note
              <textarea
                value={paymentNote}
                onChange={(event) => setPaymentNote(event.target.value)}
                maxLength={1000}
                rows={2}
                placeholder="Optional internal note"
              />
            </label>
            </>}
            {paymentError ? <p className="form-error" role="alert">{paymentError}</p> : null}
            {isNativeApp && paymentMethod === 'tap' ? (
              <button className="back-button wide" type="button" onClick={onEnableBluetooth}>
                <Smartphone size={18} />
                Enable Tap to Pay Bluetooth
              </button>
            ) : null}
            <div className="modal-actions">
              <button className="back-button" type="button" onClick={closePaymentDialog} disabled={paymentBusy}>
                Cancel
              </button>
              <button className="primary-action" disabled={paymentBusy} type="submit">
                {paymentBusy ? 'Saving...' : paymentMethod === 'tap' ? 'Tap to Pay' : 'Save payment'}
              </button>
            </div>
          </form>
        </div>,
        document.body,
      ) : null}

      {voidPaymentDraft ? createPortal(
        <div className="modal-backdrop" role="presentation" data-disable-swipe-back onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeVoidPaymentDialog()
        }}>
          <form className="payment-modal offline-payment-modal" onSubmit={submitVoidPayment}>
            <div className="panel-heading">
              <h3>Void payment?</h3>
              <span>{formatMoney(voidPaymentDraft.amount)}</span>
            </div>
            <p className="attachment-dialog-copy">Voided offline payments stay in the audit trail and no longer count as paid.</p>
            <label>
              What happened?
              <select required value={voidDisposition} onChange={event => setVoidDisposition(event.target.value as typeof voidDisposition)}>
                <option value="">Choose what happened</option>
                <option value="entry_error">Entry error: no money was received or returned for this entry</option>
                <option value="returned">I actually returned money to the customer</option>
                <option value="review">Other or unsure: review before syncing</option>
              </select>
            </label>
            {voidDisposition === 'entry_error' && <p className="attachment-dialog-copy">For eligible check or Zelle entries, Nestwise will reverse the old entry without recording a refund. Bank-matched entries still require review.</p>}
            <label>
              Reason
              <textarea
                value={voidReason}
                onChange={(event) => setVoidReason(event.target.value)}
                rows={3}
                required
              />
            </label>
            <div className="modal-actions">
              <button className="back-button" type="button" onClick={closeVoidPaymentDialog} disabled={paymentBusy}>Cancel</button>
              <button className="primary-action danger" type="submit" disabled={paymentBusy || !voidReason.trim() || !voidDisposition}>
                {paymentBusy ? 'Voiding...' : 'Void payment'}
              </button>
            </div>
          </form>
        </div>,
        document.body,
      ) : null}
    </div>
  )
}

function AttachmentsGallery({
  open,
  attachments,
  uploads,
  recentFiles,
  activeJobId,
  token,
  disabled,
  attachmentsError,
  attachmentsLoading,
  fileInputRef,
  galleryInputRef,
  cameraInputRef,
  videoInputRef,
  onFiles,
  onOpen,
  onOpenMenu,
  onRetryList,
}: {
  open: boolean
  attachments: GalleryAttachment[]
  uploads: GalleryUploadItem[]
  recentFiles: Record<string, File>
  activeJobId: string
  token?: string
  disabled: boolean
  attachmentsError: string
  attachmentsLoading: boolean
  fileInputRef: RefObject<HTMLInputElement | null>
  galleryInputRef: RefObject<HTMLInputElement | null>
  cameraInputRef: RefObject<HTMLInputElement | null>
  videoInputRef: RefObject<HTMLInputElement | null>
  onFiles: (files: FileList | null, input?: HTMLInputElement | null) => void
  onOpen: (attachment: GalleryAttachment) => void
  onOpenMenu: (attachment: GalleryAttachment) => void
  onRetryList: () => void
}) {
  return (
    <section className="attachments-gallery" aria-label="Attachments">
        <div className="job-quick" role="group" aria-label="Add attachment">
          <button type="button" disabled={disabled} onClick={() => cameraInputRef.current?.click()}><Camera size={22} />Photo</button>
          <button type="button" disabled={disabled} onClick={() => videoInputRef.current?.click()}><Video size={22} />Video</button>
          <button type="button" disabled={disabled} onClick={() => galleryInputRef.current?.click()}><ImageIcon size={22} />Gallery</button>
          <button type="button" disabled={disabled} onClick={() => fileInputRef.current?.click()}><Paperclip size={22} />File</button>
        </div>
        {attachmentsError ? (
          <div className="empty-state compact error-state">
            <strong>Attachment storage is temporarily unavailable</strong>
            <span>{attachmentsError}</span>
            <button className="secondary-action" type="button" onClick={onRetryList}>
              <RefreshCw size={18} />
              Retry
            </button>
          </div>
        ) : null}

        {attachmentsLoading ? <div className="attachment-loading inline" role="status">Loading attachments...</div> : null}

        {uploads.some((item) => !['failed', 'canceled', 'complete'].includes(item.state)) ? (
          <div className="attachment-gallery-list" aria-label="Uploads in progress" aria-live="polite">
            {uploads.filter((item) => !['failed', 'canceled', 'complete'].includes(item.state)).map((item) => (
              <article className="attachment-gallery-row" key={item.id}>
                <div className="attachment-gallery-main">
                  <div className="attachment-thumb"><ImageIcon size={22} /><LocalAttachmentThumbnail file={item.file} /></div>
                  <span><strong>{item.fileName}</strong><small>{item.state === 'uploading' ? `Uploading… ${item.progress}%` : item.state === 'finalizing' ? 'Saving…' : 'Preparing…'}</small></span>
                </div>
              </article>
            ))}
          </div>
        ) : null}
        {attachments.length ? (
          <div className="attachment-gallery-list">
            {attachments.map((attachment, index) => (
              <article className="attachment-gallery-row" key={`${attachment.source}:${attachment.id}`}>
                <button type="button" className="attachment-gallery-main" onClick={() => onOpen(attachment)}>
                  <LazyAttachmentThumb attachment={attachment} activeJobId={activeJobId} token={token} localFile={recentFiles[attachment.id]} priority={open && index < 2} />
                  <span>
                    <strong>{attachment.displayName}</strong>
                    <small>{attachmentDateLabel(attachment.createdAt)} · {formatFileSize(attachment.sizeBytes)}</small>
                  </span>
                </button>
                <button className="ui-icon" type="button" onClick={() => onOpenMenu(attachment)} aria-label={`Actions for ${attachment.displayName}`}>
                  <MoreHorizontal size={24} />
                </button>
              </article>
            ))}
          </div>
        ) : !attachmentsLoading && !uploads.some((item) => !['failed', 'canceled', 'complete'].includes(item.state)) ? (
          <div className="empty-state compact">
            <strong>No attachments</strong>
            <span>Add a photo of the model label first. It helps to find parts.</span>
          </div>
        ) : null}

        <input ref={cameraInputRef} className="visually-hidden-file" type="file" accept="image/*" capture="environment" onChange={(event) => onFiles(event.currentTarget.files, event.currentTarget)} />
        <input ref={videoInputRef} className="visually-hidden-file" type="file" accept="video/*" capture="environment" onChange={(event) => onFiles(event.currentTarget.files, event.currentTarget)} />
        <input ref={galleryInputRef} className="visually-hidden-file" type="file" accept="image/*,video/*" multiple onChange={(event) => onFiles(event.currentTarget.files, event.currentTarget)} />
        <input ref={fileInputRef} className="visually-hidden-file" type="file" accept={acceptedAttachmentTypes} multiple onChange={(event) => onFiles(event.currentTarget.files, event.currentTarget)} />
    </section>
  )
}

function LocalAttachmentThumbnail({ file }: { file?: File }) {
  const [preview, setPreview] = useState<{ file: File; url: string }>()
  useEffect(() => {
    if (!file || !/^image\/(jpeg|png|webp|gif)$/.test(resolveGalleryFileMimeType(file))) return
    const url = URL.createObjectURL(file)
    setPreview({ file, url })
    return () => URL.revokeObjectURL(url)
  }, [file])
  return preview && preview.file === file ? <img src={preview.url} alt="" onError={() => setPreview(undefined)} /> : null
}

function LazyAttachmentThumb({ attachment, activeJobId, token, localFile, priority }: { attachment: GalleryAttachment; activeJobId: string; token?: string; localFile?: File; priority?: boolean }) {
  const { id, source, kind, filename, status, mimeType } = attachment
  const remoteAttachment = useMemo(() => ({ id, source, kind, filename, status, mimeType }), [id, source, kind, filename, status, mimeType])
  const ref = useRef<HTMLDivElement | null>(null)
  const [visible, setVisible] = useState(attachment.source === 'legacy')
  const [remoteThumbUrl, setRemoteThumbUrl] = useState('')

  useEffect(() => {
    if (priority) setVisible(true)
  }, [priority])

  useEffect(() => {
    if (visible || attachment.source === 'legacy') return
    const node = ref.current
    if (!node || typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true)
        observer.disconnect()
      }
    }, { rootMargin: '180px' })
    observer.observe(node)
    return () => observer.disconnect()
  }, [attachment.source, visible])

  useEffect(() => {
    if (!visible || source !== 'r2' || kind !== 'image' || !token || localFile) return
    const controller = new AbortController()
    let objectUrl = ''
    void (async () => {
      try {
        if (!shouldFetchSignedUrl(remoteAttachment, Date.now()) || controller.signal.aborted) return
        const { blob } = await attachmentThumbnailQueue(() => fetchAttachmentBlobWithSignedUrl(activeJobId, remoteAttachment, token, controller.signal, 'thumb'))
        const image = await compatibleImageBlob(blob, filename)
        if (controller.signal.aborted) return
        objectUrl = URL.createObjectURL(image)
        setRemoteThumbUrl(objectUrl)
      } catch {
        if (!controller.signal.aborted) setRemoteThumbUrl('')
      }
    })()
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [activeJobId, remoteAttachment, source, kind, filename, token, visible, localFile])

  return (
    <div className="attachment-thumb" ref={ref}>
      {attachment.kind === 'video' ? <PlayCircle size={22} /> : attachment.kind === 'image' ? <ImageIcon size={22} /> : <FileText size={22} />}
      {visible && attachment.source === 'legacy' && attachment.legacy ? (
        <LegacyThumb attachment={attachment.legacy} />
      ) : null}
      {localFile ? <LocalAttachmentThumbnail file={localFile} /> : remoteThumbUrl ? <img src={remoteThumbUrl} alt="" loading="lazy" /> : null}
    </div>
  )
}

function useLegacyImage(attachment: AttachmentLike) {
  const [image, setImage] = useState({ url: '', error: false })
  useEffect(() => {
    const originalUrl = attachmentToObjectUrl(attachment)
    let convertedUrl = ''
    let canceled = false
    void (async () => {
      try {
        if (!originalUrl) throw new Error('Missing image')
        const blob = await (await fetch(originalUrl)).blob()
        const compatible = await compatibleImageBlob(blob, attachment.filename)
        if (canceled) return
        convertedUrl = URL.createObjectURL(compatible)
        setImage({ url: convertedUrl, error: false })
      } catch {
        if (!canceled) setImage({ url: '', error: true })
      }
    })()
    return () => {
      canceled = true
      if (originalUrl) URL.revokeObjectURL(originalUrl)
      if (convertedUrl) URL.revokeObjectURL(convertedUrl)
    }
  }, [attachment])
  return image
}

function LegacyThumb({ attachment }: { attachment: AttachmentLike }) {
  const { url } = useLegacyImage(attachment)

  return url ? <img src={url} alt="" loading="lazy" /> : null
}

function AttachmentDialogPortal({ children }: { children: ReactNode }) {
  return createPortal(
    <div className="modal-backdrop attachment-modal-backdrop" role="presentation" data-disable-swipe-back>
      {children}
    </div>,
    document.body,
  )
}

function AttachmentPreview({
  attachment,
  onDownload,
  onClose,
}: {
  attachment: ModelPhotoAttachment
  onDownload: () => void
  onClose: () => void
}) {
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const dragStartRef = useRef<{ pointerId: number; x: number; y: number; panX: number; panY: number } | null>(null)
  const activePointersRef = useRef(new Map<number, { x: number; y: number }>())
  const pinchStartRef = useRef<{ distance: number; zoom: number; angle: number; rotation: number } | null>(null)
  const lastTapRef = useRef(0)
  const movedDuringGestureRef = useRef(false)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const imageRef = useRef<HTMLImageElement | null>(null)
  const { url: imageUrl, error: imageError } = useLegacyImage(attachment)
  const [imageState, setPreviewState] = useState<AttachmentPreviewState>('loading')
  const previewState = imageError ? 'error' : imageState
  const transform = `translate(${pan.x}px, ${pan.y}px) rotate(${rotation}deg) scale(${zoom})`

  useEffect(() => {
    resetView()
    activePointersRef.current.clear()
    dragStartRef.current = null
    pinchStartRef.current = null
    movedDuringGestureRef.current = false

  }, [imageUrl])

  useEffect(() => {
    if (previewState !== 'loading' || !imageUrl) return
    const timeoutId = window.setTimeout(() => setPreviewState('error'), 10000)
    return () => window.clearTimeout(timeoutId)
  }, [attachment, imageUrl, previewState])

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose])

  const setSafeZoom = (nextZoom: number) => {
    const clampedZoom = clampNumber(nextZoom, 1, 5)
    setZoom(clampedZoom)
    setPan((currentPan) => (
      clampedZoom <= 1 ? { x: 0, y: 0 } : constrainAttachmentPan(currentPan, clampedZoom, attachmentBounds(), rotation)
    ))
  }

  const resetView = () => {
    setZoom(1)
    setRotation(0)
    setPan({ x: 0, y: 0 })
  }

  const attachmentBounds = () => {
    const stageRect = stageRef.current?.getBoundingClientRect()
    return {
      stageWidth: stageRect?.width || 0,
      stageHeight: stageRect?.height || 0,
      imageWidth: imageRef.current?.naturalWidth || 0,
      imageHeight: imageRef.current?.naturalHeight || 0,
    }
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    activePointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    event.currentTarget.setPointerCapture(event.pointerId)
    movedDuringGestureRef.current = false
    if (activePointersRef.current.size === 2) {
      const points = [...activePointersRef.current.values()]
      pinchStartRef.current = { distance: pointerDistance(points[0], points[1]), zoom, angle: Math.atan2(points[1].y - points[0].y, points[1].x - points[0].x), rotation }
      movedDuringGestureRef.current = true
      dragStartRef.current = null
      return
    }
    if (zoom <= 1) return
    dragStartRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y }
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = dragStartRef.current
    if (start && pointerDistance(start, { x: event.clientX, y: event.clientY }) > 8) {
      movedDuringGestureRef.current = true
    }
    if (activePointersRef.current.has(event.pointerId)) {
      activePointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    }
    if (activePointersRef.current.size >= 2 && pinchStartRef.current) {
      const points = [...activePointersRef.current.values()]
      const distance = pointerDistance(points[0], points[1])
      if (pinchStartRef.current.distance > 0) {
        event.preventDefault()
        movedDuringGestureRef.current = true
        const start = pinchStartRef.current
        const angle = Math.atan2(points[1].y - points[0].y, points[1].x - points[0].x)
        const delta = Math.atan2(Math.sin(angle - start.angle), Math.cos(angle - start.angle))
        const nextRotation = start.rotation + delta * 180 / Math.PI
        const nextZoom = clampNumber(start.zoom * distance / start.distance, 1, 5)
        setRotation(nextRotation)
        setZoom(nextZoom)
        setPan(current => constrainAttachmentPan(current, nextZoom, attachmentBounds(), nextRotation))
      }
      return
    }

    if (!start || start.pointerId !== event.pointerId || zoom <= 1) return
    event.preventDefault()
    setPan(constrainAttachmentPan({
      x: start.panX + event.clientX - start.x,
      y: start.panY + event.clientY - start.y,
    }, zoom, attachmentBounds(), rotation))
  }

  const handlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    activePointersRef.current.delete(event.pointerId)
    if (activePointersRef.current.size < 2) pinchStartRef.current = null
    if (dragStartRef.current?.pointerId === event.pointerId) dragStartRef.current = null
  }

  const handleDoubleTap = () => {
    if (movedDuringGestureRef.current) {
      movedDuringGestureRef.current = false
      return
    }
    const now = Date.now()
    if (now - lastTapRef.current < 280) {
      setSafeZoom(zoom > 1 ? 1 : 2)
      lastTapRef.current = 0
      return
    }
    lastTapRef.current = now
  }

  return createPortal(
    <div className="attachment-preview-backdrop" data-disable-swipe-back>
      <section className="attachment-preview attachment-photo-preview" aria-label="Attachment preview">
        <button className="attachment-close-icon" type="button" onClick={onClose} aria-label="Close attachment" title="Close attachment"><X size={22} /></button>
        <button className="attachment-download-icon" type="button" onClick={onDownload} aria-label="Download photo" title="Download photo"><Download size={22} /></button>
        {previewState !== 'error' ? (
          <>
            <div
              className={`attachment-stage ${previewState === 'loading' ? 'loading' : ''}`}
              ref={stageRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerEnd}
              onPointerCancel={handlePointerEnd}
              onClick={handleDoubleTap}
              data-disable-swipe-back
            >
              {previewState === 'loading' ? (
                <div className="attachment-loading" role="status">Loading photo...</div>
              ) : null}
              {imageUrl ? (
                <img
                  ref={imageRef}
                  src={imageUrl}
                  alt={attachment.filename}
                  style={{ transform, visibility: previewState === 'ready' ? 'visible' : 'hidden' }}
                  draggable={false}
                  onLoad={() => {
                    setPreviewState(attachmentPreviewStateForImageEvent('load', Boolean(imageUrl)))
                    setPan((currentPan) => constrainAttachmentPan(currentPan, zoom, attachmentBounds(), rotation))
                  }}
                  onError={() => setPreviewState(attachmentPreviewStateForImageEvent('error', Boolean(imageUrl)))}
                />
              ) : null}
            </div>
          </>
        ) : (
          <div className="attachment-unavailable" role="status">
            <strong>Photo preview unavailable</strong>
            <span>This attachment is not a supported image preview.</span>
          </div>
        )}
      </section>
    </div>,
    document.body,
  )
}

function RemoteAttachmentPreview({
  activeJobId,
  onDownload,
  token,
  items,
  index,
  onClose,
  onNavigate,
}: {
  activeJobId: string
  onDownload: (attachment: GalleryAttachment) => void
  token?: string
  items: GalleryAttachment[]
  index: number
  onClose: () => void
  onNavigate: (index: number) => void
}) {
  const attachment = items[index]
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [mediaUrl, setMediaUrl] = useState('')
  const [fullResolution, setFullResolution] = useState(false)
  const [servedScreen, setServedScreen] = useState(false)
  const [previewState, setPreviewState] = useState<AttachmentPreviewState>(() => (attachment && token ? 'loading' : 'error'))
  const [contentType, setContentType] = useState(attachment?.mimeType || '')
  const stageRef = useRef<HTMLDivElement | null>(null)
  const imageRef = useRef<HTMLImageElement | null>(null)
  const dragStartRef = useRef<{ pointerId: number; x: number; y: number; panX: number; panY: number } | null>(null)
  const activePointersRef = useRef(new Map<number, { x: number; y: number }>())
  const pinchStartRef = useRef<{ distance: number; zoom: number; angle: number; rotation: number } | null>(null)
  const movedDuringGestureRef = useRef(false)
  const lastTapRef = useRef(0)

  useEffect(() => {
    if (!attachment || !token) return
    const controller = new AbortController()
    let objectUrl = ''
    activePointersRef.current.clear()
    void (async () => {
      try {
        const cacheProbe = shouldFetchSignedUrl(attachment, Date.now())
        if (!cacheProbe) throw new Error('Attachment is not ready')
        const { blob, contentType: loadedContentType, servedVariant } = await fetchAttachmentBlobWithSignedUrl(activeJobId, attachment, token, controller.signal, attachment.kind === 'image' && !fullResolution ? 'screen' : undefined)
        const media = attachment.kind === 'image' ? await compatibleImageBlob(blob, attachment.filename) : blob
        if (controller.signal.aborted) return
        setServedScreen(servedVariant === 'screen')
        setContentType(media.type || loadedContentType || attachment.mimeType)
        objectUrl = URL.createObjectURL(media)
        setMediaUrl(objectUrl)
        if (!attachment.kind.startsWith('image')) setPreviewState('ready')
      } catch {
        if (!controller.signal.aborted) setPreviewState('error')
      }
    })()

    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [activeJobId, attachment, token, fullResolution])

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
      if (event.key === 'ArrowLeft' && index > 0) onNavigate(index - 1)
      if (event.key === 'ArrowRight' && index < items.length - 1) onNavigate(index + 1)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [index, items.length, onClose, onNavigate])

  if (!attachment) return null

  const attachmentBounds = () => {
    const stageRect = stageRef.current?.getBoundingClientRect()
    return {
      stageWidth: stageRect?.width || 0,
      stageHeight: stageRect?.height || 0,
      imageWidth: imageRef.current?.naturalWidth || 0,
      imageHeight: imageRef.current?.naturalHeight || 0,
    }
  }
  const setSafeZoom = (nextZoom: number) => {
    const clampedZoom = clampNumber(nextZoom, 1, 5)
    setZoom(clampedZoom)
    setPan((currentPan) => clampedZoom <= 1 ? { x: 0, y: 0 } : constrainAttachmentPan(currentPan, clampedZoom, attachmentBounds(), rotation))
  }
  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    activePointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    event.currentTarget.setPointerCapture(event.pointerId)
    movedDuringGestureRef.current = false
    if (activePointersRef.current.size === 2) {
      const points = [...activePointersRef.current.values()]
      pinchStartRef.current = { distance: pointerDistance(points[0], points[1]), zoom, angle: Math.atan2(points[1].y - points[0].y, points[1].x - points[0].x), rotation }
      movedDuringGestureRef.current = true
      dragStartRef.current = null
      return
    }
    if (zoom <= 1) return
    dragStartRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y }
  }
  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = dragStartRef.current
    if (start && pointerDistance(start, { x: event.clientX, y: event.clientY }) > 8) movedDuringGestureRef.current = true
    if (activePointersRef.current.has(event.pointerId)) activePointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (activePointersRef.current.size >= 2 && pinchStartRef.current) {
      const points = [...activePointersRef.current.values()]
      const distance = pointerDistance(points[0], points[1])
      if (pinchStartRef.current.distance > 0) {
        event.preventDefault()
        movedDuringGestureRef.current = true
        const start = pinchStartRef.current
        const angle = Math.atan2(points[1].y - points[0].y, points[1].x - points[0].x)
        const delta = Math.atan2(Math.sin(angle - start.angle), Math.cos(angle - start.angle))
        const nextRotation = start.rotation + delta * 180 / Math.PI
        const nextZoom = clampNumber(start.zoom * distance / start.distance, 1, 5)
        setRotation(nextRotation)
        setZoom(nextZoom)
        setPan(current => constrainAttachmentPan(current, nextZoom, attachmentBounds(), nextRotation))
      }
      return
    }
    if (!start || start.pointerId !== event.pointerId || zoom <= 1) return
    event.preventDefault()
    setPan(constrainAttachmentPan({
      x: start.panX + event.clientX - start.x,
      y: start.panY + event.clientY - start.y,
    }, zoom, attachmentBounds(), rotation))
  }
  const handlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    activePointersRef.current.delete(event.pointerId)
    if (activePointersRef.current.size < 2) pinchStartRef.current = null
    if (dragStartRef.current?.pointerId === event.pointerId) dragStartRef.current = null
  }
  const handleDoubleTap = () => {
    if (movedDuringGestureRef.current) {
      movedDuringGestureRef.current = false
      return
    }
    const now = Date.now()
    if (now - lastTapRef.current < 280) {
      setSafeZoom(zoom > 1 ? 1 : 2)
      lastTapRef.current = 0
      return
    }
    lastTapRef.current = now
  }
  const canNavigate = items.length > 1 && zoom <= 1
  const transform = `translate(${pan.x}px, ${pan.y}px) rotate(${rotation}deg) scale(${zoom})`
  const isImage = contentType.startsWith('image/') || attachment.kind === 'image'
  const isVideo = contentType.startsWith('video/') || attachment.kind === 'video'

  return createPortal(
    <div className="attachment-preview-backdrop" data-disable-swipe-back>
      <section className={`attachment-preview ${isImage ? 'attachment-photo-preview' : ''}`} aria-label="Attachment preview">
        {isImage ? <button className="attachment-close-icon" type="button" onClick={onClose} aria-label="Close attachment" title="Close attachment"><X size={22} /></button> : null}
        {isImage ? <button className="attachment-download-icon" type="button" onClick={() => onDownload(attachment)} aria-label="Download photo" title="Download photo"><Download size={22} /></button> : null}
        {isImage && servedScreen ? <button type="button" className="attachment-full-resolution" onClick={() => {
          setPreviewState('loading')
          setMediaUrl('')
          setFullResolution(true)
        }}>Full resolution</button> : null}
        {!isImage ? <header>
          <button className="ui-icon" type="button" onClick={onClose} aria-label="Close attachment">
            <X size={28} />
          </button>
          <strong>{attachment.displayName}</strong>
        </header> : null}
        {previewState === 'loading' ? <div className="attachment-loading" role="status">Loading attachment...</div> : null}
        {previewState !== 'error' && mediaUrl ? (
          <>
            <div
              className={`attachment-stage ${previewState === 'loading' ? 'loading' : ''}`}
              ref={stageRef}
              onPointerDown={isImage ? handlePointerDown : undefined}
              onPointerMove={isImage ? handlePointerMove : undefined}
              onPointerUp={isImage ? handlePointerEnd : undefined}
              onPointerCancel={isImage ? handlePointerEnd : undefined}
              onClick={isImage ? handleDoubleTap : undefined}
              data-disable-swipe-back
            >
              {isImage ? (
                <img
                  ref={imageRef}
                  src={mediaUrl}
                  alt={attachment.displayName}
                  style={{ transform, visibility: previewState === 'ready' ? 'visible' : 'hidden' }}
                  draggable={false}
                  onLoad={() => {
                    setPreviewState('ready')
                    setPan((currentPan) => constrainAttachmentPan(currentPan, zoom, attachmentBounds(), rotation))
                  }}
                  onError={() => setPreviewState('error')}
                />
              ) : isVideo ? (
                <video src={mediaUrl} controls playsInline />
              ) : (
                <div className="attachment-unavailable" role="status">
                  <FileText size={46} />
                  <strong>{attachment.displayName}</strong>
                  <button type="button" onClick={() => onDownload(attachment)}>Download original</button>
                </div>
              )}
            </div>
            {canNavigate && !isImage ? (
              <div className="attachment-nav-controls">
                <button type="button" onClick={() => onNavigate(Math.max(0, index - 1))} disabled={index === 0}>Previous</button>
                <span>{index + 1} / {items.length}</span>
                <button type="button" onClick={() => onNavigate(Math.min(items.length - 1, index + 1))} disabled={index >= items.length - 1}>Next</button>
              </div>
            ) : null}
          </>
        ) : previewState === 'error' ? (
          <div className="attachment-unavailable" role="status">
            <strong>Attachment preview unavailable</strong>
            <span>This file cannot be previewed here.</span>
          </div>
        ) : null}
      </section>
    </div>,
    document.body,
  )
}

function timeOffLabel(block: AvailabilityBlock) {
  return `${shortDay(block.blocked_date, formatLocalDate())}, ${block.all_day ? 'all day' : plainWindows(normalizeServiceWindowValue(block.service_window || ''))}`
}

function TimeOffDialog({
  blocks,
  onClose,
  onDelete,
  onSave,
}: {
  blocks: AvailabilityBlock[]
  onClose: () => void
  onDelete: (block: AvailabilityBlock) => void
  onSave: (date: string, allDay: boolean, windows: string[], reason: string) => void
}) {
  const [date, setDate] = useState(formatLocalDate())
  const [allDay, setAllDay] = useState(true)
  const [windows, setWindows] = useState<string[]>([])
  const [reason, setReason] = useState('Time off')

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    onSave(date, allDay, windows, reason)
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <form className="payment-modal time-off-modal" onSubmit={submit}>
        <div className="panel-heading">
          <h3>Time off</h3>
          <span>Block booking slots</span>
        </div>
        <label>
          Date
          <input autoFocus type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
        </label>
        <label className="check-row">
          <input type="checkbox" checked={allDay} onChange={(event) => setAllDay(event.target.checked)} />
          <span>All day</span>
        </label>
        {!allDay ? (
          <VisitWindows several value={windows.join('; ')} onChange={value => setWindows(parseServiceWindows(value))} />
        ) : null}
        <label>
          Reason
          <input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Day off, personal, unavailable..." />
        </label>
        {blocks.length ? (
          <div className="time-off-list">
            {blocks.slice(0, 12).map((block) => (
              <article key={block.id}>
                <span>
                  <strong>{shortDay(block.blocked_date, formatLocalDate())}</strong>
                  <small>{block.all_day ? 'All day' : plainWindows(normalizeServiceWindowValue(block.service_window || ''))}</small>
                </span>
                <button type="button" aria-label="Delete time off" onClick={() => onDelete(block)}>
                  <Trash2 size={16} />
                </button>
              </article>
            ))}
          </div>
        ) : null}
        <div className="modal-actions">
          <button className="back-button" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary-action" type="submit" disabled={!allDay && !windows.length}>
            Save
          </button>
        </div>
      </form>
    </div>
  )
}

type ScheduleGroup = {
  date: string
  jobs: Job[]
}

export function ScheduleTimeline({
  groups,
  blocks = [],
  onDeleteTimeOff,
  loading,
  error,
  totalJobs,
  filteredJobs,
  showingSearchResults,
  orderNumbers,
  todayDate,
  focusDate = todayDate,
  focusRequest = 0,
  onViewDay,
  selectedId,
  onOpenJob,
  onDoneJob,
  onCancelJob,
  onDeleteJob,
}: {
  groups: ScheduleGroup[]
  blocks?: AvailabilityBlock[]
  onDeleteTimeOff?: (block: AvailabilityBlock) => void
  loading: boolean
  error: string
  totalJobs: number
  filteredJobs: number
  showingSearchResults: boolean
  orderNumbers: Map<string, string>
  todayDate: string
  focusDate?: string
  focusRequest?: number
  onViewDay?: (day: string) => void
  selectedId?: string
  onOpenJob: (id: string) => void
  onDoneJob: (id: string) => void
  onCancelJob: (id: string) => void
  onDeleteJob: (id: string) => void
}) {
  const [menuJob, setMenuJob] = useState<Job | null>(null)

  const timelineRef = useRef<HTMLElement>(null)
  const positionedDate = useRef('')
  const goingTo = useRef('')
  const datedGroups = ensureScheduleGroup(ensureScheduleGroup(groups, todayDate), focusDate)
  const visibleGroups = withTimeOffDates(showingSearchResults || loading || error ? groups : datedGroups, showingSearchResults ? [] : blocks)
  const nextJob = showingSearchResults ? null : nextVisit(groups, todayDate)

  useLayoutEffect(() => {
    if (loading || error || showingSearchResults) return
    const target = `${todayDate}:${focusDate}:${focusRequest}`
    if (positionedDate.current === target) return
    const row = timelineRef.current?.querySelector<HTMLElement>(`[data-day="${focusDate}"]`)
    if (!row) return
    const first = !positionedDate.current
    positionedDate.current = target
    if (!first) goingTo.current = focusDate
    row.scrollIntoView({ block: 'start', behavior: first ? 'instant' : 'smooth' })
    if (!first) return
    const initialScroll = window.scrollY
    let cancelled = false
    // Font loading can move the date. Correct once, but never override a user's scroll.
    void document.fonts?.ready.then(() => {
      if (!cancelled && window.scrollY === initialScroll) row.scrollIntoView({ block: 'start', behavior: 'instant' })
    })
    return () => { cancelled = true }
  }, [loading, error, showingSearchResults, todayDate, focusDate, focusRequest])

  // Tells which day is under the date strip. While a tapped date is being scrolled to, the days it passes are not reported.
  useEffect(() => {
    if (!onViewDay || loading || error || showingSearchResults) return
    let frame = 0
    let timer = 0
    const report = () => {
      frame = 0
      const rows = timelineRef.current?.querySelectorAll<HTMLElement>('[data-day]')
      if (!rows?.length) return
      const line = parseFloat(getComputedStyle(rows[0]).scrollMarginTop) + 24
      let day = rows[0].dataset.day || ''
      for (const row of rows) {
        if (row.getBoundingClientRect().top > line) break
        day = row.dataset.day || day
      }
      if (goingTo.current && goingTo.current !== day) return
      goingTo.current = ''
      onViewDay(day)
    }
    const release = () => { goingTo.current = '' }
    const releaseAfter = (pause: number) => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => { release(); report() }, pause)
    }
    const onScroll = () => {
      if (goingTo.current) releaseAfter(250)
      if (!frame) frame = requestAnimationFrame(report)
    }
    report()
    if (goingTo.current) releaseAfter(600)
    // Capture: on a wide screen the schedule scrolls in its own column.
    window.addEventListener('scroll', onScroll, { passive: true, capture: true })
    window.addEventListener('resize', onScroll)
    window.addEventListener('wheel', release, { passive: true })
    window.addEventListener('touchmove', release, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      window.removeEventListener('scroll', onScroll, { capture: true })
      window.removeEventListener('resize', onScroll)
      window.removeEventListener('wheel', release)
      window.removeEventListener('touchmove', release)
    }
  }, [onViewDay, loading, error, showingSearchResults, groups, blocks, focusDate, focusRequest])

  if (!visibleGroups.length) {
    const title = loading
      ? 'Loading jobs...'
      : error
        ? 'Unable to load jobs'
        : showingSearchResults
          ? 'No matching active jobs'
          : totalJobs > 0
            ? 'No active scheduled jobs'
            : 'No jobs scheduled'
    const detail = error || (totalJobs > 0 && !filteredJobs ? 'Try another search.' : '')

    return (
      <section className="schedule-timeline empty-schedule">
        <div className={`empty-state ${error ? 'error-state' : ''}`}>
          <strong>{title}</strong>
          {detail ? <span>{detail}</span> : null}
        </div>
      </section>
    )
  }

  return (
    <section ref={timelineRef} className="schedule-timeline" aria-label="Scheduled jobs">
      {visibleGroups.map(group => {
        const heading = dayHeading(group.date, todayDate)
        return (
          <div className="schedule-day-group" key={group.date} data-day={group.date} data-today={group.date === todayDate || undefined}>
            <h2 className={`schedule-day-heading${group.date < todayDate ? ' past' : ''}`}>{heading.name}<span>{heading.date}</span></h2>
            <div className="schedule-job-stack">
              {!group.jobs.length && !group.blocks.length ? <p className="schedule-no-visits">{group.date === todayDate ? 'No jobs scheduled today' : 'No jobs this day'}</p> : null}
              {scheduleTimelineRows(group).map(row => {
                if ('block' in row) {
                  const { block } = row
                  return (
                    <button type="button" className="schedule-time-off" key={`time-off:${block.id}`} onClick={() => onDeleteTimeOff?.(block)}>
                      <CalendarOff size={22} aria-hidden="true" />
                      <span><strong>Time off</strong><small>{block.all_day ? 'All day' : plainWindows(normalizeServiceWindowValue(block.service_window || ''))}{block.reason && block.reason !== 'Time off' ? `. ${block.reason}` : ''}</small></span>
                    </button>
                  )
                }
                const { job } = row
                const next = job.id === nextJob?.id
                const orderNumber = orderNumbers.get(job.id) || formatOrderNumber(1)
                const windows = parseServiceWindows(job.window)
                const [start, end] = (windows[0] || formatBookingWindow(job.window)).split(' - ').map(time => time.replace(':00', ''))
                return (
                  <article className={`schedule-card${next ? ' next' : ''}${job.id === selectedId ? ' selected' : ''}${job.bookingSource === 'website' ? ' website-order' : ''}`} key={`job:${job.id}`}>
                    <button className="schedule-card-open" type="button" aria-current={job.id === selectedId || undefined} onClick={() => onOpenJob(job.id)}>
                      <span className="schedule-card-time">{next ? <>{start}{end ? ` to ${end}` : ''}<small>{job.status === 'in_progress' ? 'you are here now' : 'next visit'}</small></> : <>{start}{end ? <small>to {end}</small> : null}</>}</span>
                      <span className="schedule-card-body">
                        <strong>{job.appliance || 'Appliance repair'}</strong>
                        {next && job.issue ? <span className="schedule-card-issue">{job.issue}</span> : null}
                        <span className="schedule-card-customer">{job.customer}</span>
                        <span className="schedule-card-address">{next ? job.address : shortAddress(job.address)}</span>
                        <span className="schedule-card-tags">
                          {next || job.status !== 'scheduled' ? <span className={`ui-tag ${job.status}`}>{statusLabels[job.status]}</span> : null}
                          <PartMarkTags jobId={job.id} />
                          <span className="ui-tag booking-source-badge">{jobSourceLabel(job)}</span>
                          {windows.length > 1 ? <span className="ui-tag">{windows.length} windows</span> : null}
                          <span className="ui-tag schedule-technician"><UserRound size={13} aria-label="Technician" />{scheduleTechnicianLabel(job)}</span>
                          <span className="order-label">#{orderNumber}</span>
                        </span>
                      </span>
                    </button>
                    <button className="schedule-card-menu ui-icon" type="button" aria-label={`Open ORDER# ${orderNumber} menu`} onClick={() => setMenuJob(job)}>
                      <MoreHorizontal size={22} />
                    </button>
                    {next ? <div className="schedule-card-actions">
                      <a href={mapsDirectionsUrl(job.address)} target="_blank" rel="noreferrer"><Navigation size={19} />Navigate</a>
                      <a href={`tel:${job.phone}`}><Phone size={19} />Call</a>
                      <a href={`sms:${job.phone}`}><MessageSquare size={19} />Text</a>
                    </div> : null}
                  </article>
                )
              })}
            </div>
          </div>
        )
      })}
      {menuJob ? <Sheet title={menuJob.appliance || 'Order'} note={`Order ${orderNumbers.get(menuJob.id) || ''}, ${menuJob.customer}`} onClose={() => setMenuJob(null)}>
        <div className="ui-menu">
          <button type="button" onClick={() => { setMenuJob(null); onDoneJob(menuJob.id) }}><Check size={21} />Done</button>
          <button type="button" onClick={() => { setMenuJob(null); onCancelJob(menuJob.id) }}><X size={21} />Canceled</button>
          <button className="danger" type="button" onClick={() => { setMenuJob(null); onDeleteJob(menuJob.id) }}><Trash2 size={21} />Delete</button>
        </div>
      </Sheet> : null}
    </section>
  )
}

function nextVisit(groups: ScheduleGroup[], today: string) {
  const upcoming = groups.filter(group => group.date >= today).flatMap(group => group.jobs)
  return upcoming.find(job => job.status === 'in_progress') || upcoming[0] || null
}

function shortAddress(address: string) {
  const parts = address.split(',').map(part => part.trim()).filter(Boolean)
  return parts.slice(0, 2).join(', ')
}

const paymentReminderLabels = { refund: 'Refunded, check', missing: 'Check payment', partial: 'Partly paid' }
function JobPaymentReminder({job}:{job:Job}) {
 const reminder=paymentReview(job.status,job.invoice,job.detailsLoaded?String(Math.round(jobPaymentsTotal(job.payments.filter(p=>!p.voidedAt))*100)):job.recordedPaymentCents,job.detailsLoaded?job.payments.some(p=>p.status==='refunded'):job.hasRefundedPayment);
 if (reminder) return <span className={`ui-tag owe job-payment-reminder ${reminder.kind}`} title={reminder.detail}>{paymentReminderLabels[reminder.kind as keyof typeof paymentReminderLabels]}</span>;
 return job.status === 'complete' && job.paid && job.invoice > 0 ? <span className="ui-tag complete">Paid</span> : null;
}

function JobHistoryList({
  jobs,
  statusFilter,
  onChangeStatusFilter,
  loading,
  error,
  totalJobs,
  filteredJobs,
  orderNumbers,
  selectedId,
  onOpenJob,
}: {
  jobs: Job[]
  selectedId?: string
  statusFilter: JobHistoryFilter
  onChangeStatusFilter: (status: JobHistoryFilter) => void
  loading: boolean
  error: string
  totalJobs: number
  filteredJobs: number
  orderNumbers: Map<string, string>
  onOpenJob: (id: string) => void
}) {
  const visibleJobs = statusFilter === 'all' ? jobs : jobs.filter((job) => job.status === statusFilter)
  const filters = (
    <div className="job-history-status-filters ui-chips" role="group" aria-label="Filter jobs by status">
      <button type="button" aria-pressed={statusFilter === 'all'} onClick={() => onChangeStatusFilter('all')}>All</button>
      {jobHistoryFilters.map(({ status, label }) => (
        <button
          key={status}
          type="button"
          aria-pressed={statusFilter === status}
          onClick={() => onChangeStatusFilter(statusFilter === status ? 'all' : status)}
        >
          {label}
        </button>
      ))}
    </div>
  )

  if (!visibleJobs.length) {
    const title = loading
      ? 'Loading jobs...'
      : error
        ? 'Unable to load jobs'
        : statusFilter === 'complete'
          ? 'No completed jobs'
          : statusFilter === 'canceled'
            ? 'No cancelled jobs'
            : totalJobs > 0 ? 'No completed or canceled jobs' : 'No jobs yet'
    const detail = error || (totalJobs > 0 && !filteredJobs ? 'Try another search.' : '')

    return (
      <>
        {filters}
        <section className="schedule-timeline empty-schedule" aria-label="Job history">
          <div className={`empty-state ${error ? 'error-state' : ''}`}>
            <strong>{title}</strong>
            {detail ? <span>{detail}</span> : null}
          </div>
        </section>
      </>
    )
  }

  return (
    <>
      {filters}
      <section className="job-history-list ui-items" aria-label="Job history">
        {visibleJobs.map((job) => (
          <article data-history-job-id={job.id} className={`history-card${job.id === selectedId ? ' selected' : ''}`} key={job.id}>
            <button className="schedule-card-open" type="button" onClick={() => onOpenJob(job.id)}>
              <span>
                <strong>{job.appliance || 'Appliance repair'}</strong>
                <small>{job.customer}, {shortAddress(job.address)}</small>
                <small>{shortDay(normalizeBookingDateValue(job.date), formatLocalDate())}, #{orderNumbers.get(job.id) || formatOrderNumber(1)}</small>
                <small>{jobSourceLabel(job)}, {scheduleTechnicianLabel(job)}</small>
                <PartMarkTags jobId={job.id} />
              </span>
              <span className="history-card-state">
                <b>{job.invoice > 0 ? formatMoney(job.invoice) : ''}</b>
                {job.status === 'canceled' ? <span className="ui-tag">{statusLabels[job.status]}</span> : null}
                <JobPaymentReminder job={job}/>
              </span>
            </button>
          </article>
        ))}
      </section>
    </>
  )
}

function InvoicePreview({ job, orderNumber, onClose, onCreate, onSend }: { job: Job; orderNumber: string; onClose: () => void; onCreate: () => void; onSend: () => void }) {
  const items = job.financeItems.length ? job.financeItems : defaultFinanceItems(job.invoice)
  const total = jobTotal(job)
  const paid = jobPaymentsTotal(job.payments)
  const balance = jobBalance(job)

  return createPortal(
    <div className="invoice-preview-backdrop" data-disable-swipe-back>
      <section className="invoice-preview" aria-label="Invoice preview">
        <div className="invoice-preview-top">
          <h2><small>Order {orderNumber}</small>Invoice</h2>
          <button className="ui-icon" type="button" aria-label="Close" onClick={onClose}>
            <X size={22} />
          </button>
        </div>

        <div className="invoice-sheet">
          <header className="invoice-title-row">
            <img src="/favicon.png" alt="Alex Appliance Repair" />
            <h2>INVOICE</h2>
          </header>

          <div className="invoice-meta-grid">
            <div>
              <strong>Aksenov LLC</strong>
              <span>6463 Bayside S Dr Indianapolis IN 46250</span>
              <span>(463) 248-8429</span>
              <span>alexeasyrepair@gmail.com</span>
            </div>
            <dl>
              <div>
                <dt>Invoice #</dt>
                <dd>{orderNumber}</dd>
              </div>
              <div>
                <dt>Date</dt>
                <dd>{formatInvoiceDate(new Date().toISOString())}</dd>
              </div>
              <div>
                <dt>Balance</dt>
                <dd>{formatMoney(balance)}</dd>
              </div>
              <div>
                <dt>Due On</dt>
                <dd>{formatInvoiceDate(`${String(job.date).slice(0, 10)}T12:00:00`)}</dd>
              </div>
            </dl>
          </div>

          <div className="invoice-address-grid">
            <div>
              <strong>Bill To:</strong>
              <span>{job.customer}</span>
              <span>{job.address}</span>
              <span>{job.phone}</span>
              {job.email ? <span>{job.email}</span> : null}
            </div>
            <div>
              <strong>Service Location:</strong>
              <span>{job.customer}</span>
              <span>{job.address}</span>
              <span>{job.phone}</span>
            </div>
          </div>

          <table className="invoice-table">
            <thead>
              <tr>
                <th>Description</th>
                <th>QTY</th>
                <th>Price</th>
                <th>Amount</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>{item.label || 'Service'}</td>
                  <td>1.00</td>
                  <td>{formatMoney(item.amount)}</td>
                  <td>{formatMoney(item.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="invoice-totals">
            <div>
              <span>Sub total</span>
              <strong>{formatMoney(total)}</strong>
            </div>
            <div>
              <span>Total</span>
              <strong>{formatMoney(total)}</strong>
            </div>
            <div>
              <span>Paid</span>
              <strong>{formatMoney(paid)}</strong>
            </div>
            <div>
              <span>Balance Due</span>
              <strong>{formatMoney(balance)}</strong>
            </div>
          </div>

          <section className="invoice-history">
            <h3>Payment history</h3>
            {job.payments.length ? (
              job.payments.map((payment) => (
                <div key={payment.id}>
                  <span>{formatPaymentDate(payment.createdAt)}</span>
                  <span>{payment.method || 'Payment'}</span>
                  <strong>{formatMoney(payment.amount)}</strong>
                </div>
              ))
            ) : (
              <p>No payments yet</p>
            )}
          </section>

          <p className="invoice-terms">
            <strong>Terms:</strong>
            By paying the due balance on invoices provided, the Client hereby acknowledges that all requested service
            items for this date and/or any other dates listed above in the description section of the table, have been
            performed and have been tested showing successful satisfactory install/repair, unless otherwise stated on
            the invoice, in which labor service charges still apply if any repairs have been made. By accepting this
            invoice, the Client agrees to pay in full the amount listed in the Total section of the invoice.
          </p>

          <p className="invoice-notes">
            <strong>Notes:</strong>
          </p>

          <p className="invoice-thanks">Thank you for your business!</p>
        </div>
        <div className="invoice-actions">
          <button className="ui-btn" type="button" onClick={onCreate}>{job.invoice > 0 ? 'Update invoice' : 'Create invoice'}</button>
          <button className="ui-btn go" type="button" onClick={onSend}><Send size={20} />Email to client</button>
        </div>
      </section>
    </div>,
    document.body,
  )
}

function useStoredJobs(authToken?: string): [Job[], Dispatch<SetStateAction<Job[]>>, JobsLoadState] {
  const [jobs, setJobs] = useState<Job[]>(() => {
    if (isApiConfigured) return []

    try {
      const saved = localStorage.getItem('alex-appliance-jobs')
      return saved ? (JSON.parse(saved) as Partial<Job>[]).map(normalizeStoredJob) : starterJobs
    } catch {
      localStorage.removeItem('alex-appliance-jobs')
      return starterJobs
    }
  })
  const [loadState, setLoadState] = useState<JobsLoadState>({
    loading: Boolean(isApiConfigured && authToken),
    error: '',
  })

  useEffect(() => {
    let ignore = false
    const controller = new AbortController()

    async function loadJobs() {
      if (isApiConfigured) {
        if (!authToken) {
          if (!ignore) setJobs([])
          if (!ignore) setLoadState({ loading: false, error: '' })
          return
        }

        if (!ignore) setLoadState({ loading: true, error: '' })
        const data = await fetchJobsFromApi(authToken, controller.signal)
        if (!ignore && data) {
          setJobs(data.map((row) => rowToJob(row)))
          setLoadState({ loading: false, error: '' })
        }
        return
      }

      if (!isSupabaseConfigured || !supabase) return

      if (!ignore) setLoadState({ loading: true, error: '' })
      const { data, error } = await supabase.from('jobs').select('*').order('created_at', { ascending: false })
      if (!ignore && !error && data?.length) setJobs(data.map((row) => rowToJob(row)))
      if (!ignore) setLoadState({ loading: false, error: error?.message || '' })
    }

    void loadJobs().catch((error) => {
      if (!ignore) setLoadState({ loading: false, error: errorMessage(error) })
    })

    return () => {
      ignore = true
      controller.abort()
    }
  }, [authToken])

  useEffect(() => {
    if (isApiConfigured) return

    try {
      localStorage.setItem('alex-appliance-jobs', JSON.stringify(jobs))
    } catch {
      localStorage.removeItem('alex-appliance-jobs')
    }
  }, [jobs])

  return [jobs, setJobs, loadState]
}

function useStoredAuth(): [AuthSession | null, Dispatch<SetStateAction<AuthSession | null>>] {
  const [auth, setAuth] = useState<AuthSession | null>(() => {
    const saved = localStorage.getItem('alex-crm-auth')
    if (!saved) return null

    try {
      return JSON.parse(saved) as AuthSession
    } catch {
      return null
    }
  })

  useEffect(() => {
    if (auth) {
      localStorage.setItem('alex-crm-auth', JSON.stringify(auth))
      return
    }

    localStorage.removeItem('alex-crm-auth')
  }, [auth])

  return [auth, setAuth]
}

function mapsDirectionsUrl(address: string) {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}&travelmode=driving`
}

function isSwipeBackDisabledTarget(target: EventTarget | null) {
  return target instanceof Element && Boolean(
    target.closest(
      [
        'input',
        'textarea',
        'select',
        '[contenteditable="true"]',
        'iframe',
        '.job-tabs',
        '.attachment-preview-backdrop',
        '.invoice-preview-backdrop',
        '.modal-backdrop',
        '[data-disable-swipe-back]',
      ].join(', '),
    ),
  )
}

function createJobId() {
  return `J-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
}

const publicBookingLeadTimeMinutes = 120

function formatLocalDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    day: '2-digit',
    month: '2-digit',
    timeZone: businessTimeZone,
    year: 'numeric',
  }).formatToParts(date)
  const getPart = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value || ''
  return `${getPart('year')}-${getPart('month')}-${getPart('day')}`
}

function formatDisplayDate(value: string) {
  return formatBookingLongDate(value)
}

function matchesJobSearch(job: Job, search: string, orderNumber = '') {
  return [job.customer, job.address, job.appliance, job.issue, job.phone, orderNumber, `ORDER# ${orderNumber}`]
    .join(' ')
    .toLowerCase()
    .includes(search)
}

function isActiveScheduleJob(job: Job) {
  return job.status === 'new' || job.status === 'scheduled' || job.status === 'in_progress'
}

function isClosedJob(job: Job) {
  return job.status === 'complete' || job.status === 'canceled'
}

function sortJobHistory(first: Job, second: Job) {
  const byDate = jobHistorySortTime(second) - jobHistorySortTime(first)
  if (byDate) return byDate
  return orderSortValue(second).localeCompare(orderSortValue(first))
}

function jobHistorySortTime(job: Job) {
  const date = bookingDateToBusinessDate(normalizeBookingDateValue(job.date))
  if (date) return date.getTime()

  const createdAt = Date.parse(job.createdAt || '')
  return Number.isNaN(createdAt) ? 0 : createdAt
}

function ensureScheduleGroup(groups: ScheduleGroup[], date: string): ScheduleGroup[] {
  if (groups.some(group => group.date === date)) return groups
  return [...groups, { date, jobs: [] }].sort((a, b) => a.date.localeCompare(b.date))
}

function groupJobsByScheduleDate(jobs: Job[]): ScheduleGroup[] {
  const byDate = new Map<string, Job[]>()

  for (const job of jobs) {
    const date = normalizeBookingDateValue(job.date) || formatLocalDate()
    byDate.set(date, [...(byDate.get(date) || []), job])
  }

  return [...byDate.entries()]
    .sort(([firstDate], [secondDate]) => firstDate.localeCompare(secondDate))
    .map(([date, dateJobs]) => ({
      date,
      jobs: [...dateJobs].sort((first, second) => {
        const byWindow = scheduleWindowSortValue(first.window) - scheduleWindowSortValue(second.window)
        if (byWindow) return byWindow
        return orderSortValue(first).localeCompare(orderSortValue(second))
      }),
    }))
}

function scheduleWindowSortValue(value: unknown) {
  const match = String(value || '').match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i)
  if (!match) return Number.MAX_SAFE_INTEGER
  return toTwentyFourHour(Number(match[1]), match[3]) * 60 + Number(match[2])
}

function bookingDateToBusinessDate(value: string) {
  const normalizedDate = normalizeBookingDateValue(value)
  const match = normalizedDate.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return null
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0))
  return Number.isNaN(date.getTime()) ? null : date
}

// The single-order answer does not carry the technician's name, only the list does.
function keepTechnician(next: Job, before: Job): Job {
  if (next.technicianName || next.technicianEmail || next.createdByUserId !== before.createdByUserId) return next
  return { ...next, technicianName: before.technicianName, technicianEmail: before.technicianEmail }
}

function scheduleTechnicianLabel(job: Job) {
  if (job.technicianName) return job.technicianName
  if (job.technicianEmail) return job.technicianEmail
  return 'No technician'
}

function createOrderNumbers(jobs: Job[]) {
  return new Map(
    [...jobs]
      .sort((first, second) => orderSortValue(first).localeCompare(orderSortValue(second)))
      .map((job, index) => [job.id, formatOrderNumber(index + 1)]),
  )
}

function orderSortValue(job: Job) {
  return job.createdAt || job.id
}

function formatOrderNumber(value: number) {
  return value.toString().padStart(2, '0')
}

function createFinanceId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function normalizeMoneyInput(value: string | number) {
  const amount = Math.max(0, Math.round(Number(value || 0) * 100) / 100)
  return Number.isFinite(amount) ? amount : 0
}

function moneyToCents(value: string | number | undefined) {
  const amount = Number(value || 0)
  if (!Number.isFinite(amount) || amount < 0) return 0
  return Math.min(maxFinanceCents, Math.round(amount * 100))
}

function centsToMoney(value: number | undefined) {
  return Math.max(0, Math.round(Number(value || 0))) / 100
}

function normalizeQuantityInput(value: string | number | undefined) {
  const quantity = Number(value || 0)
  if (!Number.isFinite(quantity) || quantity < 0) return 0
  return Math.min(maxFinanceQuantity, Math.round(quantity * 1000) / 1000)
}

function calculateFinanceItemCents(item: Partial<FinanceItem>) {
  const quantity = normalizeQuantityInput(item.quantity ?? 1)
  const unitPriceCents = clampFinanceCents(itemSalePrice(item) ?? moneyToCents(item.amount || 0))
  const discountCents = clampFinanceCents(item.discountCents || 0)
  const taxRateBps = Math.min(maxTaxRateBps, Math.max(0, Math.round(Number(item.taxRateBps || 0))))
  const subtotalCents = clampFinanceCents(unitPriceCents * quantity)
  const discountedCents = Math.max(0, subtotalCents - Math.min(discountCents, subtotalCents))
  const taxCents = item.taxable ? clampFinanceCents((discountedCents * taxRateBps) / 10000) : 0
  return {
    quantity,
    unitPriceCents,
    discountCents,
    taxRateBps,
    subtotalCents,
    taxCents,
    lineTotalCents: clampFinanceCents(discountedCents + taxCents),
  }
}

function clampFinanceCents(value: unknown) {
  const cents = Math.round(Number(value || 0))
  if (!Number.isFinite(cents) || cents < 0) return 0
  return Math.min(maxFinanceCents, cents)
}

function normalizeFinanceItemForSave(item: Partial<FinanceItem>): FinanceItem {
  const cents = calculateFinanceItemCents(item)
  return {
    id: String(item.id || createFinanceId('item')),
    label: String(item.label || ''),
    description: item.description ? String(item.description) : '',
    amount: centsToMoney(cents.lineTotalCents),
    quantity: cents.quantity,
    unitPriceCents: cents.unitPriceCents,
    ...(isItemPricingVersion(item.pricingVersion)
      ? { baseUnitPriceCents: item.baseUnitPriceCents, pricingVersion: item.pricingVersion } : {}),
    discountCents: cents.discountCents,
    taxable: Boolean(item.taxable),
    taxRateBps: cents.taxRateBps,
    lineTotalCents: cents.lineTotalCents,
    priceBookItemId: item.priceBookItemId || null,
  }
}

function defaultFinanceItems(invoice = 0): FinanceItem[] {
  return [
    normalizeFinanceItemForSave({ id: createFinanceId('item'), label: 'Labor', amount: normalizeMoneyInput(invoice), quantity: 1 }),
    normalizeFinanceItemForSave({ id: createFinanceId('item'), label: 'Parts', amount: 0, quantity: 1 }),
  ]
}

function normalizeFinanceItems(items: unknown, invoice = 0): FinanceItem[] {
  if (Array.isArray(items)) {
    const normalized = items
      .map((item) => {
        const value = item as Partial<FinanceItem>
        return normalizeFinanceItemForSave({
          id: String(value.id || createFinanceId('item')),
          label: String(value.label || ''),
          description: value.description ? String(value.description) : '',
          amount: normalizeMoneyInput(value.amount || 0),
          quantity: value.quantity,
          unitPriceCents: value.unitPriceCents,
          baseUnitPriceCents: value.baseUnitPriceCents,
          pricingVersion: value.pricingVersion,
          discountCents: value.discountCents,
          taxable: value.taxable,
          taxRateBps: value.taxRateBps,
          priceBookItemId: value.priceBookItemId || null,
        })
      })
      .filter((item) => item.label || item.amount > 0)

    if (normalized.length) return normalized
  }

  return invoice > 0 ? defaultFinanceItems(invoice) : []
}

function normalizePayments(payments: unknown): PaymentEntry[] {
  if (!Array.isArray(payments)) return []

  return payments
    .map((payment) => {
      const value = payment as Partial<PaymentEntry>
      return {
        id: String(value.id || createFinanceId('payment')),
        amount: normalizeMoneyInput(value.amount || 0),
        createdAt: String(value.createdAt || new Date().toISOString()),
        method: value.method ? String(value.method) : undefined,
        reference: value.reference ? String(value.reference) : undefined,
        note: value.note ? String(value.note) : undefined,
        receivedBy: value.receivedBy ? String(value.receivedBy) : undefined,
        source: value.source ? String(value.source) : undefined,
        processingFeeCents: Math.max(0, Math.round(Number(value.processingFeeCents || 0))),
        voidedAt: value.voidedAt ? String(value.voidedAt) : undefined,
        voidReason: value.voidReason ? String(value.voidReason) : undefined,
        paymentIntentId: value.paymentIntentId ? String(value.paymentIntentId) : undefined,
        status: value.status ? String(value.status) : undefined,
      }
    })
    .filter((payment) => payment.amount > 0)
}

const acceptedAttachmentTypes = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/heic',
  'image/heif',
  'video/mp4',
  'video/quicktime',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
].join(',')

async function sha256File(file: File) {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function materializeAttachmentFileForUpload(file: File) {
  const buffer = await file.arrayBuffer()
  return compatibleImageFile(new File([buffer], file.name || 'attachment', {
    lastModified: file.lastModified || Date.now(),
    type: resolveGalleryFileMimeType(file) || file.type || 'application/octet-stream',
  }))
}

function cancelActiveUploads(controllers: Map<string, AbortController>) {
  controllers.forEach((controller) => controller.abort())
  controllers.clear()
}

async function uploadFilesInLimitedBatches(
  files: File[],
  upload: (file: File) => Promise<void>,
  limit: number,
) {
  for (let index = 0; index < files.length; index += limit) {
    await Promise.all(files.slice(index, index + limit).map((file) => upload(file)))
  }
}

function createAttachmentRequestQueue(limit: number) {
  let active = 0
  const queued: Array<() => void> = []
  const next = () => {
    if (active >= limit) return
    const run = queued.shift()
    if (run) run()
  }

  return async <T,>(task: () => Promise<T>) => new Promise<T>((resolve, reject) => {
    queued.push(() => {
      active += 1
      task()
        .then(resolve, reject)
        .finally(() => {
          active -= 1
          next()
        })
    })
    next()
  })
}

const attachmentThumbnailQueue = createAttachmentRequestQueue(2)

async function fetchAttachmentBlobWithSignedUrl(
  jobId: string,
  attachment: Pick<GalleryAttachment, 'id' | 'source' | 'kind' | 'filename' | 'status' | 'mimeType'>,
  token: string,
  signal: AbortSignal,
  variant?: AttachmentVariant,
) {
  await Promise.resolve()
  if (signal.aborted) throw new DOMException('Attachment request canceled', 'AbortError')
  let lastError: Error | null = null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const signed = await fetchAttachmentViewUrl(jobId, attachment.id, token, variant, signal)
    const response = await fetch(signed.url, { signal, credentials: 'omit' })
    if (response.status === 403 && attempt === 0) {
      lastError = new Error('Attachment link expired')
      continue
    }
    if (!response.ok) throw new Error('Unable to load attachment')
    return {
      blob: await response.blob(),
      contentType: response.headers.get('Content-Type') || attachment.mimeType,
      servedVariant: signed.variant || 'original',
    }
  }
  throw lastError || new Error('Unable to load attachment')
}

function safeDownloadFilename(value: string) {
  const sanitized = Array.from(String(value || 'attachment'))
    .map((character) => {
      const code = character.charCodeAt(0)
      return code < 32 || code === 127 || '\\/:*?"<>|'.includes(character) ? '-' : character
    })
    .join('')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 180)
  return sanitized || 'attachment'
}

async function downloadAttachmentOnPhone(jobId: string, attachment: GalleryAttachment, token: string | undefined, onToast: (toast: Omit<Toast, 'id'>) => void) {
  try {
    const url = await fetchAttachmentDownloadUrl(jobId, attachment.id, token)
    // Capacitor opens off-origin HTTPS navigation in the phone's external browser.
    window.location.assign(url)
    onToast({ type: 'success', message: 'Download opened in your browser', detail: 'Check Downloads on your phone.' })
  } catch (error) {
    onToast({ type: 'error', message: 'Unable to download attachment', detail: errorMessage(error) })
  }
}

function downloadLegacyAttachment(attachment: AttachmentLike, filename: string) {
  const url = safeAttachmentDownloadUrl(attachment)
  const link = document.createElement('a')
  link.href = url
  link.download = safeDownloadFilename(filename)
  link.rel = 'noreferrer'
  link.click()
}

async function downloadRemoteAttachment(
  jobId: string,
  attachment: GalleryAttachment,
  token: string | undefined,
  onToast: (toast: Omit<Toast, 'id'>) => void,
) {
  if (!token) return
  const controller = new AbortController()
  try {
    const { blob } = await fetchAttachmentBlobWithSignedUrl(jobId, attachment, token, controller.signal)
    const objectUrl = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = objectUrl
    link.download = safeDownloadFilename(attachment.filename || attachment.displayName)
    link.rel = 'noreferrer'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
  } catch (error) {
    onToast({ type: 'error', message: 'Unable to download attachment', detail: errorMessage(error) })
  }
}

function normalizeModelPhotoAttachments(attachments: unknown): ModelPhotoAttachment[] {
  if (!Array.isArray(attachments)) return []

  return attachments
    .map((attachment) => {
      const value = attachment as Partial<ModelPhotoAttachment> & {
        type?: string
        mimeType?: string
        data?: string
        base64?: string
      }
      const rawContent = String(value.content || value.data || value.base64 || '')
      const contentType = resolveAttachmentContentType(value)
      return {
        filename: String(value.filename || 'model-sticker.jpg'),
        contentType,
        content: stripDataUrlPrefix(rawContent),
        size: Number(value.size || 0),
      }
    })
    .filter((attachment) => attachment.content)
}

function formatFileSize(size: number) {
  if (!Number.isFinite(size) || size <= 0) return 'Image'
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`
  return `${(size / 1024 / 1024).toFixed(1)} MB`
}

function stringArraysEqual(first: string[], second: string[]) {
  if (first.length !== second.length) return false
  return first.every((value, index) => value === second[index])
}

function getCurrentAppBuildAsset() {
  return [...document.scripts]
    .map((script) => script.getAttribute('src') || '')
    .map((src) => getBuildAssetFromHtml(src))
    .find(Boolean) || ''
}

function getBuildAssetFromHtml(value: string) {
  return value.match(/assets\/index-[^"']+\.js/)?.[0] || ''
}

function financeTotal(items: FinanceItem[]) {
  return centsToMoney((items || []).reduce((sum, item) => sum + (normalizeFinanceItemForSave(item).lineTotalCents || 0), 0))
}

function jobTotal(job: Job) {
  const itemTotal = financeTotal(job.financeItems || [])
  return itemTotal > 0 ? itemTotal : normalizeMoneyInput(job.invoice)
}

function jobPaymentsTotal(payments: PaymentEntry[]) {
  return centsToMoney((payments || []).reduce((sum, payment) => (
    ['', 'succeeded', 'completed', 'paid'].includes((payment.status || '').toLowerCase()) ? sum + moneyToCents(payment.amount) : sum
  ), 0))
}

function jobBalance(job: Job) {
  return normalizeMoneyInput(Math.max(0, jobTotal(job) - jobPaymentsTotal(job.payments)))
}

function calculateFinanceSummary(items: FinanceItem[], payments: PaymentEntry[], fallbackInvoice: number): FinanceSummary {
  const normalizedItems = (items || []).map(normalizeFinanceItemForSave)
  const subtotalCents = normalizedItems.reduce((sum, item) => sum + calculateFinanceItemCents(item).subtotalCents, 0)
  const discountCents = normalizedItems.reduce((sum, item) => sum + Math.max(0, Math.round(item.discountCents || 0)), 0)
  const taxableSubtotalCents = normalizedItems.reduce((sum, item) => {
    const cents = calculateFinanceItemCents(item)
    return sum + (item.taxable ? Math.max(0, cents.subtotalCents - cents.discountCents) : 0)
  }, 0)
  const taxCents = normalizedItems.reduce((sum, item) => sum + calculateFinanceItemCents(item).taxCents, 0)
  const itemTotalCents = clampFinanceCents(normalizedItems.reduce((sum, item) => sum + clampFinanceCents(item.lineTotalCents || 0), 0))
  const totalCents = itemTotalCents > 0 ? itemTotalCents : moneyToCents(fallbackInvoice)
  const paidCents = clampFinanceCents((payments || []).reduce((sum, payment) => (
    ['', 'succeeded', 'completed', 'paid', 'refunded'].includes((payment.status || '').toLowerCase()) ? sum + moneyToCents(payment.amount) : sum
  ), 0))
  const refundedCents = clampFinanceCents((payments || []).reduce((sum, payment) => payment.status === 'refunded' ? sum + moneyToCents(payment.amount) : sum, 0))
  return {
    subtotalCents: itemTotalCents > 0 ? clampFinanceCents(subtotalCents) : totalCents,
    discountCents: clampFinanceCents(discountCents),
    taxableSubtotalCents: clampFinanceCents(taxableSubtotalCents),
    taxCents: clampFinanceCents(taxCents),
    totalCents,
    paidCents,
    refundedCents,
    balanceCents: clampFinanceCents(Math.max(0, totalCents - paidCents + refundedCents)),
  }
}

function normalizePriceBookItem(row: PriceBookItemRow): PriceBookItem {
  return {
    id: String(row.id),
    name: String(row.name || ''),
    description: String(row.description || ''),
    category: String(row.category || ''),
    unitPriceCents: Math.max(0, Math.round(Number(row.unit_price_cents || 0))),
    taxable: Boolean(row.taxable),
    active: row.active !== false,
    createdBy: row.created_by || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function sortPriceBookItems(first: PriceBookItem, second: PriceBookItem) {
  return `${first.active ? '0' : '1'}-${first.category}-${first.name}`.localeCompare(`${second.active ? '0' : '1'}-${second.category}-${second.name}`)
}

function priceBookDraftChanged(draft: PriceBookItem | null, original: PriceBookItem | null) {
  if (!draft || !original) return false
  return draft.name !== original.name
    || draft.description !== original.description
    || draft.category !== original.category
    || (draft.unitPriceInput ?? '') !== (original.unitPriceInput ?? '')
    || draft.taxable !== original.taxable
    || draft.active !== original.active
}

function createPriceBookEditorDraft(item: PriceBookItem): PriceBookItem {
  return {
    ...item,
    unitPriceInput: centsToMoney(item.unitPriceCents).toFixed(2),
  }
}

function parsePriceBookUnitPriceInput(value: string | undefined): { ok: true; cents: number } | { ok: false; error: string } {
  const input = String(value || '').trim()
  if (!input) return { ok: true, cents: 0 }
  if (!/^\d+(?:\.\d{0,2})?$/.test(input)) {
    return { ok: false, error: 'Enter a valid unit price with up to 2 decimal places.' }
  }
  const cents = moneyToCents(input)
  if (!Number.isSafeInteger(cents) || cents < 0 || cents > maxFinanceCents) {
    return { ok: false, error: 'Enter a valid unit price within the allowed range.' }
  }
  return { ok: true, cents }
}

function emptyPriceBookDraft(): PriceBookItem {
  return {
    id: `draft-${Date.now().toString(36)}`,
    name: '',
    description: '',
    category: '',
    unitPriceCents: 0,
    unitPriceInput: '0.00',
    taxable: false,
    active: true,
  }
}

function appendPayment(job: Job, amount: number, details: Partial<PaymentEntry>) {
  const paymentAmount = normalizeMoneyInput(amount)
  const payment: PaymentEntry = {
    id: createFinanceId('payment'),
    amount: paymentAmount,
    createdAt: new Date().toISOString(),
    method: details.method,
    reference: details.reference,
    note: details.note,
    receivedBy: details.receivedBy,
    source: details.source,
    processingFeeCents: details.processingFeeCents,
    voidedAt: details.voidedAt,
    voidReason: details.voidReason,
    paymentIntentId: details.paymentIntentId,
    status: details.status,
  }
  const payments = [...job.payments, payment]
  const currentTotal = jobTotal(job)
  const invoice = Math.max(currentTotal, jobPaymentsTotal(payments))
  const financeItems = currentTotal > 0 ? job.financeItems : defaultFinanceItems(invoice)
  return {
    ...job,
    financeItems,
    invoice,
    payments,
    paid: invoice > 0 && jobPaymentsTotal(payments) >= invoice,
  }
}

function createPaymentIdempotencyKey() {
  return `offline_${Date.now().toString(36)}_${crypto.randomUUID()}`
}

type StoredStripeAttempt = {
  attemptId: string
  idempotencyKey: string
  amountCents: number
  currency: string
  clientSecret?: string
}

function createStripePaymentAttemptIdempotencyKey() {
  return `stripe_terminal_${Date.now().toString(36)}_${crypto.randomUUID()}`
}

function readStoredStripeAttempt(jobId: string): StoredStripeAttempt | null {
  try {
    const raw = window.localStorage.getItem(stripeAttemptStorageKey)
    if (!raw) return null
    const attempts = JSON.parse(raw) as Record<string, StoredStripeAttempt>
    return attempts[jobId] || null
  } catch {
    return null
  }
}

function persistStripeAttempt(jobId: string, attempt: StoredStripeAttempt) {
  try {
    const raw = window.localStorage.getItem(stripeAttemptStorageKey)
    const attempts = raw ? (JSON.parse(raw) as Record<string, StoredStripeAttempt>) : {}
    attempts[jobId] = attempt
    window.localStorage.setItem(stripeAttemptStorageKey, JSON.stringify(attempts))
  } catch {
    // Losing local recovery state is safer than blocking payment verification.
  }
}

function clearStoredStripeAttempt(jobId: string) {
  try {
    const raw = window.localStorage.getItem(stripeAttemptStorageKey)
    if (!raw) return
    const attempts = JSON.parse(raw) as Record<string, StoredStripeAttempt>
    delete attempts[jobId]
    window.localStorage.setItem(stripeAttemptStorageKey, JSON.stringify(attempts))
  } catch {
    // Nothing to clear.
  }
}

function formatMoney(value: number) {
  return `$${normalizeMoneyInput(value).toFixed(2)}`
}

function formatPaymentDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Indiana/Indianapolis',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

function formatInvoiceDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date)
}

function createBookingWeek(weekOffset: number) {
  const currentValue = formatLocalDate()
  const current = bookingDateToBusinessDate(currentValue) || new Date()
  const day = current.getUTCDay()
  // Public booking is closed on Sunday, so start with the upcoming Monday.
  const mondayOffset = day === 0 ? 1 : 1 - day
  const weekStartValue = addDaysToBookingDate(currentValue, mondayOffset + weekOffset * 7)

  return Array.from({ length: 7 }, (_, index) => {
    const value = addDaysToBookingDate(weekStartValue, index)
    const date = bookingDateToBusinessDate(value) || current
    const disabled = value < currentValue || date.getUTCDay() === 0
    return {
      value,
      weekday: new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' }).format(date),
      day: new Intl.DateTimeFormat('en-US', { day: 'numeric', timeZone: 'UTC' }).format(date),
      disabled,
    }
  })
}

function addDaysToBookingDate(value: string, days: number) {
  const date = bookingDateToBusinessDate(value)
  if (!date) return formatLocalDate()
  date.setUTCDate(date.getUTCDate() + days)
  return [
    String(date.getUTCFullYear()),
    String(date.getUTCMonth() + 1).padStart(2, '0'),
    String(date.getUTCDate()).padStart(2, '0'),
  ].join('-')
}

function formatBookingLongDate(value: string) {
  const bookingDate = normalizeBookingDateValue(value)
  const date = bookingDateToBusinessDate(bookingDate)
  if (!date) return bookingDate || value
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date)
}

function formatJobScheduleLine(dateValue: string, window: string) {
  const bookingDate = normalizeBookingDateValue(dateValue)
  const date = bookingDateToBusinessDate(bookingDate)
  if (!date) return formatBookingWindow(window)

  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' }).format(date)
  const month = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' }).format(date)
  return `${weekday}, ${month} ${formatOrdinalDay(date.getUTCDate())}, ${date.getUTCFullYear()} ${formatBookingWindow(window)}`
}

function formatOrdinalDay(day: number) {
  const suffix = day % 10 === 1 && day !== 11 ? 'st' : day % 10 === 2 && day !== 12 ? 'nd' : day % 10 === 3 && day !== 13 ? 'rd' : 'th'
  return `${day}${suffix}`
}

function normalizeBookingDateValue(value: string) {
  const text = String(value || '').trim()
  if (!text) return ''

  const isoDate = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/)
  if (isoDate) return `${isoDate[1]}-${isoDate[2]}-${isoDate[3]}`

  const usDate = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (usDate) {
    return `${usDate[3]}-${usDate[1].padStart(2, '0')}-${usDate[2].padStart(2, '0')}`
  }

  const monthDate = text
    .replace(/\b(\d{1,2})(st|nd|rd|th)\b/gi, '$1')
    .match(/^(?:[a-z]{3,9},?\s+)?([a-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})/i)
  if (monthDate) {
    const month = monthNameToNumber(monthDate[1])
    if (month) return `${monthDate[3]}-${month}-${monthDate[2].padStart(2, '0')}`
  }

  return ''
}

function monthNameToNumber(value: string) {
  const month = value.toLowerCase().slice(0, 3)
  const index = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(month)
  return index === -1 ? '' : String(index + 1).padStart(2, '0')
}

function normalizeServiceWindowValue(value: unknown) {
  const text = String(value || '').trim()
  if (!text) return ''

  const compact = text.replace(/\s+/g, '').replace(/[–—]/g, '-').toLowerCase()
  return bookingWindows.find((window) => window.replace(/\s+/g, '').toLowerCase() === compact) || text
}

function isPublicBookingWindowInLeadTime(date: string, window: string) {
  const normalizedDate = normalizeBookingDateValue(date)
  const now = businessNow()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalizedDate)) return false
  if (normalizedDate < now.date) return false
  if (normalizedDate > now.date) return true

  const startMinutes = bookingWindowStartMinutes(window)
  if (startMinutes === null) return false
  return startMinutes - now.minutes >= publicBookingLeadTimeMinutes
}

function bookingWindowStartMinutes(window: unknown) {
  const normalizedWindow = normalizeServiceWindowValue(window)
  const match = normalizedWindow.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)/i)
  if (!match) return null

  return toTwentyFourHour(Number(match[1]), match[3] || 'AM') * 60 + Number(match[2])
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

function formatBookingWindow(value: unknown) {
  return normalizeServiceWindowValue(value).split(';').map(window => window.replace(/\s+/g, '').replace(/AM/g, 'am').replace(/PM/g, 'pm')).join('; ')
}

function formatBookingAddress(details: {
  address: string
  city: string
  state: string
  zip: string
}) {
  return [
    details.address.trim(),
    details.city.trim(),
    [details.state.trim(), details.zip.trim()].filter(Boolean).join(' '),
  ]
    .filter(Boolean)
    .join(', ')
}

function parseGoogleAddress(place: google.maps.places.PlaceResult) {
  const result = { address: '', city: '', state: '', zip: '' }
  const components = place.address_components || []
  const streetNumber = components.find((component) => component.types.includes('street_number'))?.long_name || ''
  const route = components.find((component) => component.types.includes('route'))?.long_name || ''
  result.address = [streetNumber, route].filter(Boolean).join(' ')
  result.city =
    components.find((component) => component.types.includes('locality'))?.long_name ||
    components.find((component) => component.types.includes('sublocality'))?.long_name ||
    ''
  result.state = components.find((component) => component.types.includes('administrative_area_level_1'))?.long_name || ''
  result.zip = components.find((component) => component.types.includes('postal_code'))?.long_name || ''
  return result
}

function downloadBookingCalendar(job: JobRow) {
  const body = bookingCalendarFile(job)
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([body], { type: 'text/calendar' }))
  link.download = `alex-appointment-${normalizeBookingDateValue(job.service_date)}.ics`
  link.click()
  URL.revokeObjectURL(link.href)
}

function toTwentyFourHour(hour: number, period: string) {
  const normalizedHour = hour === 12 ? 0 : hour
  return period.toUpperCase() === 'PM' ? normalizedHour + 12 : normalizedHour
}

function validateBookingDetails(details: {
  firstName: string
  lastName: string
  phone: string
  email: string
  address: string
  city: string
  state: string
  zip: string
  issue?: string
}, modelPhotoNames: string[] = []) {
  if (!details.firstName.trim() || !details.lastName.trim()) return 'First and last name are required.'
  if (!isValidUsPhoneNumber(details.phone)) return 'Enter a valid US phone number.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email.trim())) return 'Enter a valid email address.'
  if (details.address.trim().length < 6) return 'Service address is required.'
  if (!details.city.trim()) return 'City is required.'
  if (!details.state.trim()) return 'State is required.'
  if (!/^\d{5}(-\d{4})?$/.test(details.zip.trim())) return 'Enter a valid ZIP code.'
  if (!details.issue?.trim()) return 'Describe the appliance problem.'
  if (!modelPhotoNames.some((fileName) => fileName.trim())) return 'Upload a photo of the model number sticker.'
  return ''
}

function errorMessage(error: unknown) {
  if (error instanceof Error && error.message) return error.message
  if (typeof error === 'string') return error
  return 'Please check the connection and try again.'
}

function isValidUsPhoneNumber(phone: string) {
  const digits = phone.replace(/\D/g, '')
  const national = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(national)
}

function isTwoFactorChallenge(response: AuthLoginResponse): response is TwoFactorChallenge {
  return 'requiresTwoFactor' in response && response.requiresTwoFactor
}

function isPendingApproval(response: AuthLoginResponse): response is PendingApprovalResponse {
  return 'pendingApproval' in response && response.pendingApproval
}

function getTrustedDeviceId() {
  const key = 'alex-crm-trusted-device'
  const existing = localStorage.getItem(key)
  if (existing) return existing

  const id =
    window.crypto?.randomUUID?.() ||
    `device-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`
  localStorage.setItem(key, id)
  return id
}

function getBookingDeviceId() {
  const key = 'alex-booking-device'
  const existing = localStorage.getItem(key)
  if (existing) return existing

  const id =
    window.crypto?.randomUUID?.() ||
    `booking-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  localStorage.setItem(key, id)
  return id
}

function loadTurnstileScript() {
  return new Promise<void>((resolve, reject) => {
    if (window.document.querySelector('script[src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"]')) {
      resolve()
      return
    }

    const script = window.document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.async = true
    script.defer = true
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('Unable to load security check'))
    window.document.head.appendChild(script)
  })
}

function getTurnstile() {
  const turnstile = (
    window as Window &
      typeof globalThis & {
        turnstile?: {
          render: (
            element: HTMLElement,
            options: {
              sitekey: string
              callback: (token: string) => void
              'expired-callback': () => void
              'error-callback': () => void
            },
          ) => string
        }
      }
  ).turnstile

  if (!turnstile) throw new Error('Security check did not load')
  return turnstile
}

function loadGoogleIdentityScript() {
  return new Promise<void>((resolve, reject) => {
    if (window.document.querySelector('script[src="https://accounts.google.com/gsi/client"]')) {
      resolve()
      return
    }

    const script = window.document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.defer = true
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('Unable to load Google sign in'))
    window.document.head.appendChild(script)
  })
}

function getGoogleIdentity() {
  const google = (
    window as Window &
      typeof globalThis & {
        google?: {
          accounts: {
            id: {
              initialize: (config: {
                client_id: string
                callback: (response: { credential?: string }) => void
              }) => void
              renderButton: (
                element: HTMLElement,
                options: {
                  shape: string
                  size: string
                  text: string
                  theme: string
                  width: number
                },
              ) => void
            }
          }
        }
      }
  ).google

  if (!google) throw new Error('Google sign in did not load')
  return google
}

function jobToRow(job: Job): JobRow {
  return {
    id: job.id,
    customer: job.customer,
    phone: job.phone,
    email: job.email || null,
    address: job.address,
    appliance: job.appliance,
    issue: job.issue,
    details: job.details || null,
    job_text: job.jobText || null,
    service_date: normalizeBookingDateValue(job.date) || job.date,
    service_window: normalizeServiceWindowValue(job.window),
    status: job.status,
    invoice: job.invoice,
    paid: job.paid,
    finance_items: job.financeItems || [],
    payments: job.payments || [],
    model_photo_attachments: normalizeModelPhotoAttachments(job.modelPhotoAttachments || []),
    lat: job.lat,
    lng: job.lng,
    created_by_user_id: job.createdByUserId || null,
  }
}

function normalizeJobText(value: unknown) {
  return typeof value === 'string' ? value : value == null ? '' : String(value)
}

function normalizeJobStatus(value: unknown): JobStatus {
  return value === 'new' || value === 'scheduled' || value === 'in_progress' || value === 'complete' || value === 'canceled'
    ? value
    : 'new'
}

function normalizeJobCoordinate(value: unknown, fallback: number) {
  const coordinate = Number(value)
  return Number.isFinite(coordinate) ? coordinate : fallback
}

function normalizeStoredJob(job: Partial<Job>): Job {
  const invoice = normalizeMoneyInput(job.invoice || 0)
  const financeItems = normalizeFinanceItems(job.financeItems, invoice)
  const payments = normalizePayments(job.payments)
  const modelPhotoAttachments = normalizeModelPhotoAttachments(job.modelPhotoAttachments || [])
  const total = financeTotal(financeItems) || invoice

  return {
    recordedPaymentCents: job.recordedPaymentCents,
    hasRefundedPayment: job.hasRefundedPayment,
    id: normalizeJobText(job.id) || createJobId(),
    createdAt: job.createdAt ? normalizeJobText(job.createdAt) : undefined,
    bookingSource: normalizeBookingSource(job.bookingSource),
    bookingSourceDetail: job.bookingSourceDetail === 'actions_center' || job.bookingSourceDetail === 'voice_assistant' || job.bookingSourceDetail === 'phone_assistant' || job.bookingSourceDetail === 'mcp_assistant' || job.bookingSourceDetail === 'claude_assistant' ? job.bookingSourceDetail : null,
    customer: normalizeJobText(job.customer) || 'Customer',
    phone: normalizeJobText(job.phone),
    email: normalizeJobText(job.email),
    address: normalizeJobText(job.address),
    appliance: normalizeJobText(job.appliance) || 'Appliance repair',
    issue: normalizeJobText(job.issue),
    details: Object.prototype.hasOwnProperty.call(job, 'details')
      ? normalizeJobText(job.details)
      : normalizeJobText(job.appliance) || 'Appliance repair',
    jobText: normalizeJobText(job.jobText),
    date: normalizeBookingDateValue(normalizeJobText(job.date)) || formatLocalDate(),
    window: normalizeServiceWindowValue(job.window) || '9:00 AM - 11:00 AM',
    status: normalizeJobStatus(job.status),
    invoice,
    paid: payments.length ? total > 0 && jobPaymentsTotal(payments) >= total : Boolean(job.paid),
    financeItems,
    payments,
    modelPhotoAttachments,
    lat: normalizeJobCoordinate(job.lat, 39.7684),
    lng: normalizeJobCoordinate(job.lng, -86.1581),
    createdByUserId: job.createdByUserId || null,
    technicianName: job.technicianName ? normalizeJobText(job.technicianName) : null,
    technicianEmail: job.technicianEmail ? normalizeJobText(job.technicianEmail) : null,
    detailsLoaded: job.detailsLoaded ?? true,
    detailsLoading: Boolean(job.detailsLoading),
    detailsError: job.detailsError ? normalizeJobText(job.detailsError) : '',
  }
}

function jobEditableDraft(job: Job): JobEditableDraft {
  return {
    customer: normalizeJobText(job.customer),
    phone: normalizeJobText(job.phone),
    email: normalizeJobText(job.email),
    address: normalizeJobText(job.address),
    appliance: normalizeJobText(job.appliance),
    issue: normalizeJobText(job.issue),
    details: normalizeJobText(job.details),
    jobText: normalizeJobText(job.jobText),
  }
}

const jobEditableFieldPairs = [
  ['customer', 'customer'],
  ['phone', 'phone'],
  ['email', 'email'],
  ['address', 'address'],
  ['appliance', 'appliance'],
  ['issue', 'issue'],
  ['details', 'details'],
  ['jobText', 'job_text'],
] as const

function jobEditableDraftPatch(current: JobEditableDraft, draft: JobEditableDraft): JobEditablePatch {
  const patch: JobEditablePatch = {}

  for (const [draftField, patchField] of jobEditableFieldPairs) {
    const nextValue = normalizeJobText(draft[draftField]).trim()
    const currentValue = normalizeJobText(current[draftField]).trim()
    if (nextValue !== currentValue) patch[patchField] = nextValue
  }

  return patch
}

function unconfirmedJobEditableFields(job: Job, patch: JobEditablePatch) {
  const confirmed = jobEditableDraft(job)
  const mismatches: string[] = []

  for (const [draftField, patchField] of jobEditableFieldPairs) {
    if (patch[patchField] === undefined) continue
    const expectedValue = normalizeJobText(patch[patchField]).trim()
    const confirmedValue = normalizeJobText(confirmed[draftField]).trim()
    if (confirmedValue !== expectedValue) mismatches.push(String(patchField))
  }

  return mismatches
}

function hasFullJobDetails(row: JobRow | JobListRow): row is JobRow {
  return 'finance_items' in row && 'payments' in row && 'model_photo_attachments' in row
}

function directoryClientToJob(client: DirectoryClientRow): Job {
  return {
    id: client.id, customer: client.customer, phone: client.phone, email: client.email, address: client.address,
    appliance: '', issue: '', details: '', jobText: '', date: '', window: '', status: 'complete', invoice: 0, paid: false,
    financeItems: [], payments: [], lat: 39.7684, lng: -86.1581, detailsLoaded: true,
  }
}

function rowToJob(row: JobRow | JobListRow, options: { detailsLoaded?: boolean } = {}): Job {
  const invoice = Number(row.invoice)
  const detailsLoaded = options.detailsLoaded ?? hasFullJobDetails(row)
  const financeItems = normalizeFinanceItems(hasFullJobDetails(row) ? row.finance_items : undefined, invoice)
  const payments = normalizePayments(hasFullJobDetails(row) ? row.payments : undefined)
  const modelPhotoAttachments = normalizeModelPhotoAttachments(
    hasFullJobDetails(row) ? row.model_photo_attachments || [] : [],
  )

  return normalizeStoredJob({
    recordedPaymentCents: hasFullJobDetails(row) ? String(Math.round(jobPaymentsTotal(payments.filter(p=>!p.voidedAt))*100)) : row.recorded_payment_cents,
    hasRefundedPayment: hasFullJobDetails(row) ? payments.some(p=>p.status==='refunded') : row.has_refunded_payment,
    id: normalizeJobText(row.id),
    createdAt: row.created_at,
    bookingSource: normalizeBookingSource(row.booking_source),
    bookingSourceDetail: row.booking_source_detail === 'actions_center' || row.booking_source_detail === 'voice_assistant' || row.booking_source_detail === 'phone_assistant' || row.booking_source_detail === 'mcp_assistant' || row.booking_source_detail === 'claude_assistant' ? row.booking_source_detail : null,
    customer: row.customer,
    phone: row.phone,
    email: row.email || '',
    address: row.address,
    appliance: row.appliance,
    issue: row.issue,
    details: 'details' in row ? normalizeJobText(row.details) : '',
    jobText: 'job_text' in row ? normalizeJobText(row.job_text) : '',
    date: normalizeBookingDateValue(row.service_date) || formatLocalDate(),
    window: normalizeServiceWindowValue(row.service_window),
    status: row.status,
    invoice,
    paid: payments.length ? invoice > 0 && jobPaymentsTotal(payments) >= (financeTotal(financeItems) || invoice) : row.paid,
    financeItems,
    payments,
    modelPhotoAttachments,
    lat: row.lat,
    lng: row.lng,
    createdByUserId: row.created_by_user_id || null,
    technicianName: row.technician_name || null,
    technicianEmail: row.technician_email || null,
    detailsLoaded,
    detailsLoading: false,
    detailsError: '',
  })
}

async function saveJob(job: Job, authToken?: string, allowOverlap = false) {
  if (isApiConfigured) {
    return saveJobToApi(jobToRow(job), authToken, allowOverlap)
  }

  if (!supabase) return
  await supabase.from('jobs').upsert(jobToRow(job))
  return jobToRow(job)
}

async function deleteJob(id: string, authToken?: string, orderNumber?: string) {
  if (isApiConfigured) {
    await deleteJobFromApi(id, authToken, orderNumber)
    return
  }

  if (!supabase) return
  await supabase.from('jobs').delete().eq('id', id)
}

// One tap for the usual arrival windows; the clock below covers any other time.
/** `several` keeps every tapped time. Without it a tap moves the visit, and Add time gives it a second window. */
function VisitWindows({ value, onChange, disabled = false, several = false }: { value: string; onChange: (value: string) => void; disabled?: boolean; several?: boolean }) {
  const selected = parseServiceWindows(value)
  return <div className="visit-windows">
    <div className="ui-chips" role="group" aria-label="Usual arrival times">{bookingWindows.map(window => {
      const on = selected.includes(window)
      return <button key={window} type="button" disabled={disabled || (!on && selected.length >= 8)} aria-pressed={on} onClick={() => {
        const next = on ? (selected.length > 1 || several ? selected.filter(item => item !== window) : selected) : selected.length > 1 || several ? [...selected, window] : [window]
        onChange(parseServiceWindows(next.join('; ')).join('; '))
      }}>{window.replaceAll(':00', '').replace(/^(\d+) ([AP]M) - (\d+) \2$/, '$1 - $3 $2')}</button>
    })}</div>
    <ServiceTimePicker value={value} onChange={onChange} disabled={disabled} />
  </div>
}

function CustomerSearch({ jobs, value, onChange, onSelect, field = 'customer', wrapInput = input => input }: {
  jobs: Job[]
  value: string
  onChange: (value: string) => void
  onSelect: (client: Job) => void
  field?: 'customer' | 'phone' | 'address'
  wrapInput?: (input: ReactNode) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const resultsRef = useRef<HTMLDivElement>(null)
  const resultsId = `customer-search-results-${field}`
  const label = field === 'customer' ? 'Customer' : field === 'phone' ? 'Phone' : 'Address'
  const terms = value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  const seen = new Set<string>()
  const matches = [...jobs].sort((a, b) => orderSortValue(b).localeCompare(orderSortValue(a))).filter(client => {
    const digits = value.replace(/\D/g, '')
    if (field === 'phone' ? !digits || !client.phone.replace(/\D/g, '').includes(digits) : !terms.length || !terms.every(term => client[field].toLocaleLowerCase().includes(term))) return false
    const key = JSON.stringify([client.customer.trim().toLocaleLowerCase(), client.phone.replace(/\D/g, ''), client.address.trim().toLocaleLowerCase(), client.email?.trim().toLocaleLowerCase() || ''])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })

  return (
    <div className="customer-search" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false)
    }}>
      <label>
        {label}
        {wrapInput(<input value={value} autoComplete="off" required type={field === 'phone' ? 'tel' : 'text'}
          aria-expanded={open && matches.length > 0} aria-controls={open && matches.length ? resultsId : undefined}
          onFocus={() => setOpen(true)}
          onKeyDown={event => {
            if (event.key === 'Escape') setOpen(false)
            if (event.key === 'ArrowDown' && open && matches.length) {
              event.preventDefault()
              resultsRef.current?.querySelector<HTMLButtonElement>('button')?.focus()
            }
          }}
          onChange={event => { onChange(event.target.value); setOpen(true) }} />)}
      </label>
      {open && matches.length > 0 ? (
        <div ref={resultsRef} id={resultsId} className="customer-search-results" role="group" aria-label={`Matching customers by ${label.toLowerCase()}`}>
          {matches.map(client => (
            <button type="button" key={client.id} onClick={() => { onSelect(client); setOpen(false) }}>
              <strong>{client.customer}</strong>
              <span>{client.phone}{client.email ? ` | ${client.email}` : ''}</span>
              <small>{client.address}</small>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function ClientsPage({
  jobs,
  directory,
  openId,
  openFirst,
  drafts,
  onResumeDraft,
  orderNumbers,
  onAddClient,
  onEditClient,
}: {
  jobs: Job[]
  directory: Job[]
  openId?: string
  openFirst: boolean
  drafts: Job[]
  onResumeDraft: (draft: Job) => void
  orderNumbers: Map<string, string>
  onAddClient: () => void
  onEditClient: (id: string) => void
}) {
  const [search, setSearch] = useState('')
  const [clientVoiceLanguage, setClientVoiceLanguage] = useState('en-US')
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const visibleClients = jobs.filter(job => terms.every(term => `${job.customer} ${job.phone} ${job.email || ''} ${job.address} ${orderNumbers.get(job.id) || ''}`.toLowerCase().includes(term)))
  const visibleDrafts = drafts.filter(job => terms.every(term => `${job.customer} ${job.phone} ${job.email || ''} ${job.address}`.toLowerCase().includes(term)))
  const visibleDirectory = directory.filter(client => terms.every(term => `${client.customer} ${client.phone} ${customerPhone(client.phone)} ${client.email || ''} ${client.address}`.toLowerCase().includes(term)))
  const customerCards = new Map<string, Job>()
  for (const job of [...visibleClients].sort((a, b) => orderSortValue(b).localeCompare(orderSortValue(a)))) {
    const key = customerIdentity(job)
    if (!customerCards.has(key)) customerCards.set(key, job)
  }
  const orderCounts = new Map<string, number>()
  for (const job of jobs) orderCounts.set(customerIdentity(job), (orderCounts.get(customerIdentity(job)) || 0) + 1)
  const openJob = jobs.find(job => job.id === openId)
  const openCard = openJob ? customerCards.get(customerIdentity(openJob))?.id : openId
  // Beside the list a client is always open: the one of the order that was open, or the newest.
  const first = openFirst ? openCard || customerCards.values().next().value?.id || visibleDirectory[0]?.id : undefined
  useEffect(() => { if (first) onEditClient(first) }, [first]) // eslint-disable-line react-hooks/exhaustive-deps
  const page = useRef<HTMLElement>(null)
  useEffect(() => { if (openCard) page.current?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' }) }, [openCard])
  return (
    <section className="clients-page" ref={page}>
      <div className="page-title">
        <h1><small>{new Set([...customerCards.keys(), ...visibleDrafts.map(customerIdentity)]).size + visibleDirectory.length} clients</small>Clients</h1>
        <button className="ui-btn small" type="button" onClick={onAddClient}><UserPlus size={19} />New client</button>
      </div>
      <div className="client-search-row">
        <label className="ui-find"><Search size={20} />
          <input type="search" aria-label="Search clients" value={search} onChange={event => setSearch(event.target.value)} placeholder="Name, phone, email or address" />
        </label>
        <PartsVoice mode="name" label="Dictate client name" disabled={false} language={clientVoiceLanguage} onLanguageChange={setClientVoiceLanguage} onResult={text => setSearch(text.replace(/[.,!?]+$/, '').trim())} />
      </div>
      {!visibleClients.length && !visibleDrafts.length && !visibleDirectory.length ? <p className="ui-none">No matching clients</p> : null}
      {visibleDrafts.length ? <>
        <h2>Not scheduled yet</h2>
        <div className="ui-items">{visibleDrafts.map(draft => <button className="ui-item client-draft-card" key={draft.id} type="button" onClick={() => onResumeDraft(draft)}>
          <span><strong>{draft.customer}</strong><small>{draft.phone}</small><small>{draft.appliance}</small><small>{shortDay(normalizeBookingDateValue(draft.date), formatLocalDate())}, {plainWindows(normalizeServiceWindowValue(draft.window))}</small><small>{draft.address}</small></span>
          <span className="ui-tag warn">Draft</span>
        </button>)}</div>
        <h2>Clients</h2>
      </> : null}
      <div className="client-list ui-items">
        {[...customerCards.entries()].map(([identity, client]) => {
          const orders = orderCounts.get(identity) || 1
          return <button className="ui-item client-profile-card" aria-current={client.id === openCard || undefined} key={`client-${client.id}`} type="button" onClick={() => onEditClient(client.id)}>
            <span className="ui-avatar" aria-hidden="true">{client.customer.split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase()}</span>
            <span><strong>{client.customer}</strong><small>{client.phone}{client.email ? `, ${client.email}` : ''}</small><small>{client.address}</small><small>{orders} {orders === 1 ? 'order' : 'orders'}</small></span>
            <ChevronRight size={20} />
          </button>
        })}
      </div>
      {visibleDirectory.length ? <>
        <h2>Clients from Workiz</h2>
        <div className="client-directory ui-items">
          {visibleDirectory.map(client => <button className="ui-item client-directory-card" aria-current={client.id === openCard || undefined} key={client.id} type="button" onClick={() => onEditClient(client.id)}>
            <span className="ui-avatar" aria-hidden="true">{client.customer.split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase()}</span>
            <span><strong>{client.customer}</strong><small>{client.phone}{client.email ? `, ${client.email}` : ''}</small><small>{client.address}</small></span>
            <ChevronRight size={20} />
          </button>)}
        </div>
      </> : null}
    </section>
  )
}

function ClientEditPage({
  jobs,
  orderNumbers,
  client,
  historyToken,
  onFieldChange,
  onOpenJob,
  onSave,
  onNewJob,
}: {
  jobs: Job[]
  orderNumbers: Map<string, string>
  client?: Job
  historyToken?: string
  onFieldChange: (id: string, field: 'customer' | 'phone' | 'email' | 'address', value: string) => void
  onOpenJob: (id: string) => void
  onSave: (id: string) => void
  onNewJob: (client: Job) => void
}) {
  const identity = useRef(client ? customerIdentity(client) : '')
  const relatedJobs = jobs.filter(job => job.id === client?.id || customerIdentity(job) === identity.current)
    .sort((a, b) => b.date.localeCompare(a.date) || orderSortValue(b).localeCompare(orderSortValue(a)))
  if (!client) return <div className="empty-state">No matching client</div>

  return (
    <section className="client-edit-page">
      <h1>{client.customer || 'Client'}</h1>
      <p className="client-address">{client.address}</p>
      <div className="job-quick" role="group" aria-label="Client actions">
        <a href={mapsDirectionsUrl(client.address)} target="_blank" rel="noreferrer"><Navigation size={22} />Navigate</a>
        <a href={`tel:${client.phone}`}><Phone size={22} />Call</a>
        <a href={`sms:${client.phone}`}><MessageSquare size={22} />Text</a>
        <button type="button" onClick={() => onNewJob(client)}><Plus size={22} />New job</button>
      </div>

      <h2>Orders</h2>
      {relatedJobs.length ? null : <p className="ui-none">No orders yet</p>}
      <div className="ui-items client-jobs-list">{relatedJobs.map(job => <button type="button" className="ui-item client-order-card" key={job.id} onClick={() => onOpenJob(job.id)}>
        <span><strong>{job.appliance || 'Appliance repair'}</strong><small>{shortDay(normalizeBookingDateValue(job.date), formatLocalDate())}, #{orderNumbers.get(job.id) || job.id}</small><PartMarkTags jobId={job.id} /></span>
        <span className={`ui-tag ${job.status}`}>{statusLabels[job.status]}</span>
      </button>)}</div>
      <PastOrders client={client} token={historyToken} />

      <h2>Contact details</h2>
      <div className="client-edit-panel">
        <label>
          Name
          <input
            value={client.customer}
            onChange={(event) => onFieldChange(client.id, 'customer', event.target.value)}
          />
        </label>
        <div className="ui-two">
          <label>
            Phone
            <input
              type="tel"
              value={client.phone}
              onChange={(event) => onFieldChange(client.id, 'phone', event.target.value)}
            />
          </label>
          <label>
            Email
            <input
              autoComplete="email"
              type="email"
              value={client.email}
              onChange={(event) => onFieldChange(client.id, 'email', event.target.value)}
            />
          </label>
        </div>
        <label>
          Address
          <input
            value={client.address}
            onChange={(event) => onFieldChange(client.id, 'address', event.target.value)}
          />
        </label>
        <button className="ui-btn dark" type="button" onClick={() => onSave(client.id)}><Check size={20} />Save</button>
      </div>
    </section>
  )
}

async function syncJobPatch(
  id: string,
  patch: Partial<Pick<JobRow, 'customer' | 'phone' | 'email' | 'address' | 'appliance' | 'issue' | 'details' | 'job_text' | 'paid' | 'status' | 'invoice' | 'finance_items' | 'payments' | 'model_photo_attachments' | 'service_date' | 'service_window' | 'created_by_user_id'>>,
  authToken?: string,
) {
  if (isApiConfigured) {
    return updateJobInApi(id, patch, authToken)
  }

  if (!supabase) return null
  await supabase.from('jobs').update(patch).eq('id', id)
  return null
}

export default App
