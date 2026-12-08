export type Role = 'admin' | 'manager' | 'master'
export type Lang = 'pl' | 'en' | 'ru'
export type TicketStatus = 'new' | 'contacted' | 'scheduled' | 'en_route' | 'in_progress' | 'done' | 'cancelled'
export type ContractStatus = 'missing' | 'pending' | 'approved' | 'rejected'
export type Trade = 'elektryk' | 'hydraulik' | 'zlota-raczka' | 'remont'
export type I18nText = Partial<Record<Lang, string>>
export type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun'
export type Interval = { from: string; to: string }
export type WeekDays = Record<DayKey, Interval[]>

export interface Profile {
  id: string
  role: Role
  full_name: string
  phone: string | null
  email: string | null
  avatar_url: string | null
  is_active: boolean
  lang: Lang
  created_at: string
  /** "Główny administrator" — cannot be deleted / demoted */
  is_owner: boolean
  /** closed account (kept for history) — hide in lists */
  deleted_at: string | null
}

export interface Master {
  id: string
  title: I18nText
  bio: I18nText
  trades: Trade[]
  category_ids: string[]
  qualifications: string[]
  experience_years: number | null
  languages: string[]
  district_ids: string[]
  employment: 'b2b' | 'zlecenie' | null
  commission_pct: number | null
  is_public: boolean
  contract_status: ContractStatus
  contract_path: string | null
  contract_reject_reason: string | null
  contract_reviewed_at: string | null
  first_schedule_at: string | null
  photo_at: string | null
  verified_at: string | null
  rating_avg: number | null
  rating_count: number
  jobs_done: number
  created_at: string
}

export type MasterFull = Master & { profile: Profile }

export interface Schedule {
  id: string
  master_id: string
  week_start: string
  days: WeekDays
  note: string | null
  submitted_at: string
  updated_at: string
}

export interface EstimateItem {
  code?: number
  name?: string
  unit?: string
  qty?: number
  unit_min?: number
  unit_max?: number
  unit_price?: number
  service_id?: string
}

/** server price calculation (`ticket_price`), stored in tickets.price_breakdown when done */
export interface PriceBreakdown {
  base: number
  base_source: 'agreed' | 'estimate'
  travel: number
  travel_max: number
  materials_trip: boolean
  trip: number
  trip_fee: number
  trip_min: number
  included_min: number
  allowed_min: number
  worked_min: number
  extra_min: number
  overtime_step_min: number
  overtime_units: number
  hourly_rate: number
  overtime: number
  total: number
  method?: 'cash' | 'card'
  materials_client?: number
}

export interface TicketEstimate {
  items?: EstimateItem[]; low?: number; high?: number; price?: number; included_min?: number; hourly_rate?: number
  urgent?: boolean; trade?: string; summary?: string; individual?: boolean
}

export interface Ticket {
  id: string
  number: string
  status: TicketStatus
  urgent: boolean
  source: 'web' | 'phone' | 'panel'
  lang: Lang
  description: string
  phone: string
  email: string | null
  client_name: string | null
  address: string | null
  city_id: string | null
  district: string | null
  postal_code: string | null
  preferred_time: string | null
  photos: string[]
  trade: Trade | null
  ai_estimate: TicketEstimate | null
  agreed_price: number | null
  price_note: string | null
  master_id: string | null
  scheduled_at: string | null
  duration_min: number
  office_note: string | null
  cancel_reason: string | null
  handled_by: string | null
  created_at: string
  updated_at: string
  done_at: string | null
  client_active_at: string | null
  client_left_at: string | null
  form_completed_at: string | null
  requested_at: string | null
  requested_window_min: number
  preferred_master_id: string | null
  details: TicketDetails
  view_token?: string
  work_started_at: string | null
  work_finished_at: string | null
  materials_trip: boolean
  materials_trip_at: string | null
  /** dojazd charged by the master (≤ settings.travel_fee) */
  travel_fee: number | null
  final_price: number | null
  price_breakdown: PriceBreakdown | null
  /** "after" photos in the public bucket job-photos */
  after_photos: string[]
}

export interface TicketDetails {
  property?: string
  floor?: string | number
  elevator?: boolean
  parking?: string
  access?: string
  who_present?: string
  materials?: string
  invoice?: boolean
  nip?: string
  contact_pref?: string
  best_call_time?: string
  source?: string
  age_of_installation?: string
  notes?: string
  [k: string]: unknown
}

export interface TicketEvent {
  id: number
  ticket_id: string
  at: string
  actor_id: string | null
  kind: string
  data: Record<string, unknown>
}

export interface JobReport {
  ticket_id: string
  master_id: string
  cash_amount: number
  card_amount: number
  materials_amount: number
  total: number
  commission_pct: number
  company_share: number
  master_share: number
  receipt_path: string | null
  note: string | null
  created_at: string
  corrected_by: string | null
  corrected_at: string | null
}

export interface Settlement {
  id: string
  master_id: string
  kind: 'handover' | 'payout' | 'correction'
  amount: number
  method: 'cash' | 'transfer' | null
  note: string | null
  created_by: string | null
  created_at: string
}

export interface Balance {
  master_id: string
  full_name: string
  avatar_url: string | null
  jobs: number
  gross: number
  cash: number
  card: number
  materials: number
  company_share: number
  master_share: number
  handed_over: number
  paid_out: number
  corrections: number
  cash_on_hand: number
  balance: number
}

export interface City { id: string; slug: string; name: string; kind: 'city' | 'suburb'; is_active: boolean; sort: number }
export interface District { id: string; city_id: string; slug: string; name: string; is_active: boolean; sort: number }

export interface Category {
  id: string; slug: string; name: I18nText; description: I18nText; trade: Trade; icon: string | null
  sort: number; is_active: boolean; is_test: boolean
}
export interface Service {
  id: string; code: number | null; category_id: string; name: I18nText
  unit: 'usluga' | 'szt' | 'mb' | 'm2' | 'godz' | 'punkt' | 'wycena'
  price_min: number | null; price_max: number | null; price_from: boolean; extra_note: I18nText
  market_price: string | null; source: string | null; recommendation: string | null; owner_price: string | null
  confirmed: boolean; keywords: string; sort: number; is_active: boolean; is_test: boolean; updated_at: string
  /** minutes of work covered by the price */
  included_min: number
  /** each next hour (zł) */
  hourly_rate: number
}

export interface Application {
  id: string; full_name: string; phone: string; email: string; city: string | null
  districts: string[]; trades: string[]; services: string[]; experience_years: number | null
  qualifications: string[]; employment: string[]; has_car: boolean | null; has_tools: boolean | null
  work_status: string | null; languages: string[]; hours_per_week: string | null; start_date: string | null
  about: string | null; files: string[]; lang: Lang
  status: 'new' | 'contacted' | 'interview' | 'hired' | 'rejected'
  office_note: string | null; created_at: string
}

export interface Settings {
  id: 1
  company: { name: string; street: string; postal: string; city: string; nip: string; regon: string }
  phone: string | null
  email: string | null
  office_hours: Record<DayKey, [string, string] | null>
  callback_minutes: number
  default_commission_pct: number
  /** maximum dojazd the master may charge */
  travel_fee: number
  materials_trip_fee: number
  materials_trip_min: number
  overtime_step_min: 15 | 30 | 60
  default_included_min: number
  default_hourly_rate: number
  estimate_spread_pct: number
  ai_enabled: boolean
  ai_daily_limit: number
  ai_ip_hourly_limit: number
  contract_template_path: string | null
  notify_emails: string[]
  site_url: string
  panel_url: string
  updated_at: string
}

export interface Outbox {
  id: number; to_email: string; template: string; lang: string; status: 'queued' | 'sending' | 'sent' | 'failed' | 'skipped'
  attempts: number; error: string | null; created_at: string; sent_at: string | null
}

export interface MasterState {
  contract_status: ContractStatus
  contract_reject_reason: string | null
  has_first_schedule: boolean
  has_photo: boolean
  verified: boolean
  today: string
  next_week_start: string
  schedule_window_open: boolean
  next_week_filled: boolean
  must_fill_schedule: boolean
  commission_pct: number
  contract_template_path: string | null
}

export const DAY_KEYS: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
export const STATUSES: TicketStatus[] = ['new', 'contacted', 'scheduled', 'en_route', 'in_progress', 'done', 'cancelled']
export const TRADES: Trade[] = ['elektryk', 'hydraulik', 'zlota-raczka', 'remont']
