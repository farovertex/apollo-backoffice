/**
 * FEAT-111 — TikTok Events test runner (`/tiktok-events`, test-id prefix `tte-`; spec "UI behaviour", AC-19 – AC-31;
 * api-contract.md v1 §2, §3, §5).
 *
 * Side-effect free: Thai texts, the static columns of the draft (artboard 8, "brief wins" where they differ), the header
 * chip maths, the history result, the start-error mapping, the client check of the link and the poll cadence. The run
 * follower (`createTteFollower`) is plain timers + callbacks so its cadence / stop rules / stale-answer guard can be
 * unit-tested without Nuxt; `useTiktokEventsRun` wraps it in refs. Station `line`s and error texts are the API's, shown
 * as they are — this file only has the texts the API does not send.
 */
import type { FetchError } from 'ofetch'
import { bcPixelConflictText, bcPixelDateTime, bcPixelErrorText, bcPixelTime } from './bc-pixels'
import type {
  TteGreen,
  TteGreenEventCode,
  TteGreenEventState,
  TteGreenState,
  TteLanderState,
  TteMode,
  TtePageMode,
  TteRunView,
  TteStation,
  TteStationStatus,
  TteView
} from '#shared/types/tiktok-events-test'

export const TTE_HISTORY_LIMIT = 20
/** poll while the run is `queued` / `running` */
export const TTE_POLL_RUN_MS = 2000
/** poll while the green read is open (`pending` / `waiting`) on a finished run */
export const TTE_POLL_GREEN_MS = 30000
/** `GET /bc-pixels` page size of the pixel select (one request; FEAT-102 max) */
export const TTE_PIXEL_LIMIT = 100
/** contract §2: url ≤ 2048 */
export const TTE_URL_MAX = 2048
/** USelect cannot hold an empty value: the "do not read" option */
export const TTE_NO_PIXEL = 'none'

// ── card 1 ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export const TTE_TEXT = {
  title: 'TikTok Events',
  subtitle: 'ตรวจการไหลของข้อมูล: Ads → Keitaro → Voluum → Operator → Voluum → postback TT',
  linkCardTitle: '1 · ลิงก์ที่จะตรวจ',
  linkCardIntro: 'ระบบใส่ค่าทดสอบที่ต้นสาย (คลิก) และที่จุด Operator (conversion) เท่านั้น · ที่เหลือสายจริงทำงานเอง Voluum เป็นคนยิง postback ไป TikTok · ระบบไม่ยิง TikTok เอง',
  fakeDriver: 'โหมดจำลอง (fake) — ไม่ได้ยิงไปที่ Keitaro / Voluum จริง',
  modeLegend: 'จะตรวจแบบไหน',
  linkLabel: 'ลิงก์แคมเปญ',
  linkHint: '(ลิงก์ Keitaro เดียวกับที่ใส่ในโฆษณา)',
  linkPlaceholder: 'https://…',
  fullWarning: 'การยิงเต็มสายส่งอีเวนต์ปกติ (ไม่ใช่ test event) เข้า pixel ของฟอร์มใน Voluum ของแคมเปญนี้: สมัคร 1 รายการ และฝาก 1 รายการ มูลค่า 1 THB · Voluum จะมี conversion ที่มีรายได้ 1 THB · ยิงได้วันละ 1 ครั้งต่อลิงก์',
  pixelLabel: 'Pixel ที่จะอ่านสถานะเขียว (ไม่บังคับ)',
  pixelHelp: 'เลือก pixel ที่อยู่ในฟอร์ม Traffic Source ของ Voluum · ไม่ได้เลือก = ดูเองใน Events Manager',
  pixelNone: 'ไม่อ่าน (ดูเอง)',
  pixelLoadFailed: 'โหลดรายการ pixel ไม่สำเร็จ',
  start: 'เริ่มตรวจการไหล',
  startBusy: 'กำลังตรวจ…',
  formNote: 'Pixel และ token อยู่ในฟอร์มของ Voluum อยู่แล้ว · หน้านี้ไม่ขอ',
  confirmTitle: 'ยืนยันการยิงเต็มสาย',
  confirmOk: 'ยืนยัน ยิงเต็มสาย',
  confirmCancel: 'ยกเลิก',
  confirmLink: 'ลิงก์',
  confirmPixel: 'อ่านสถานะเขียวจาก pixel',
  confirmNoPixel: 'ไม่ได้เลือก pixel · ดูเองใน Events Manager',
  fullRunTodayOpen: 'เปิดรายการนั้น',
  pixelNotFound: 'ไม่พบ pixel',
  startFailed: 'เริ่มตรวจไม่สำเร็จ',
  runnerNote: 'IP และ user agent เป็นของตัวรัน ไม่ใช่ของผู้เข้าชม',
  runNotFound: 'ไม่พบรายการนี้',
  runLoadFailed: 'โหลดรายการนี้ไม่สำเร็จ',
  retry: 'ลองใหม่'
} as const

export interface TteModeOption {
  value: TtePageMode
  label: string
  /** what this mode leaves behind (brief "Three modes") */
  description: string
}
export const TTE_MODE_OPTIONS: TteModeOption[] = [
  {
    value: 'full',
    label: 'ยิงเต็มสาย',
    description: 'คลิก 1 ครั้งและ conversion ที่ส่งไปอยู่ในสถิติ Voluum ของแคมเปญ · อีเวนต์ปกติ (สมัคร และซื้อ 1 THB) เข้า pixel ของฟอร์ม · วันละ 1 ครั้งต่อลิงก์'
  },
  {
    value: 'clickOnly',
    label: 'คลิกอย่างเดียว',
    description: 'คลิก 1 ครั้งในสถิติของ Keitaro และ Voluum · ไม่มี conversion'
  },
  {
    value: 'trace',
    label: 'ดูร่องรอย (trace)',
    description: 'ไม่ส่งอะไรออกไป · บอกว่าจะหา txid ได้ที่ไหน'
  }
]

/** the mode choices a role may see: trace (where to look in the flow) is for GOD only — a control, not run data */
export function tteModeOptions(isGod: boolean): TteModeOption[] {
  return isGod ? TTE_MODE_OPTIONS : TTE_MODE_OPTIONS.filter(o => o.value !== 'trace')
}

export const TTE_MODE_TEXT: Record<TteMode, string> = {
  full: 'ยิงเต็มสาย',
  clickOnly: 'คลิกอย่างเดียว'
}

/**
 * Client check = the API's rule (contract §2): `https`, a host name with at least one dot that is not an IP literal and
 * not `localhost`, no user-info, default port, ≤ 2048. Query and fragment are allowed (the API drops them). `null` = ok.
 */
export function tteUrlProblem(raw: string): string | null {
  const value = raw.trim()
  if (!value) return 'ใส่ลิงก์แคมเปญ'
  if (value.length > TTE_URL_MAX) return `ลิงก์ยาวเกิน ${TTE_URL_MAX} ตัวอักษร`
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return 'ลิงก์ไม่ถูกต้อง'
  }
  if (url.protocol !== 'https:') return 'ลิงก์ต้องขึ้นต้นด้วย https://'
  if (url.username || url.password) return 'ลิงก์ต้องไม่มีชื่อผู้ใช้หรือรหัสผ่าน'
  if (url.port) return 'ลิงก์ต้องไม่ระบุพอร์ต'
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  if (host === 'localhost' || host.endsWith('.localhost')) return 'ใช้ localhost ไม่ได้'
  if (host.startsWith('[') || /^\d+(?:\.\d+){3}$/.test(host)) return 'ใช้ที่อยู่ IP ไม่ได้ ต้องเป็นชื่อโดเมน'
  if (!host.includes('.')) return 'ชื่อโดเมนต้องมีจุด เช่น example.com'
  return null
}

// ── POST errors (contract §2, spec "UI behaviour" 1) ─────────────────────────────────────────────────────────────────

export type TteStartFailure
  = | { kind: 'validation', field: string | null, general: string | null }
    | { kind: 'fullRunToday', firstRunAt: string | null, runId: string | null }
    | { kind: 'pixelNotFound' }
    | { kind: 'other', status: number | undefined, message: string }

interface ApiIssue {
  path?: string | (string | number)[]
  message?: string
}
interface ApiErrorData {
  error?: string
  reason?: string
  issues?: ApiIssue[]
  firstRunAt?: string
  runId?: string
}

function issueField(path: ApiIssue['path']): string {
  if (Array.isArray(path)) return String(path[0] ?? '')
  return String(path ?? '').split('.')[0] ?? ''
}

/** maps the error of `POST /tiktok-events-test/runs` to what card 1 shows */
export function tteStartFailure(e: unknown): TteStartFailure {
  const err = e as FetchError<ApiErrorData>
  const status = err?.response?.status ?? err?.statusCode
  const body: ApiErrorData = (err?.data && typeof err.data === 'object') ? err.data : {}
  const apiText = typeof body.error === 'string' && body.error && body.error !== 'validation' ? body.error : null
  if (status === 400) {
    const issues = Array.isArray(body.issues) ? body.issues : []
    const onUrl = issues.filter(i => issueField(i.path) === 'url').map(i => i.message).filter(Boolean)
    const other = issues.filter(i => issueField(i.path) !== 'url').map(i => i.message).filter(Boolean)
    const field = onUrl.length ? onUrl.join(' · ') : null
    let general = other.length ? other.join(' · ') : null
    if (!field && !general) general = apiText ?? 'ข้อมูลไม่ถูกต้อง'
    return { kind: 'validation', field, general }
  }
  if (status === 409 && body.reason === 'fullRunToday') {
    return {
      kind: 'fullRunToday',
      firstRunAt: typeof body.firstRunAt === 'string' ? body.firstRunAt : null,
      runId: typeof body.runId === 'string' && body.runId ? body.runId : null
    }
  }
  if (status === 404) return { kind: 'pixelNotFound' }
  if (status === 409) {
    return { kind: 'other', status, message: apiText ?? (body.reason ? bcPixelConflictText(body.reason) : TTE_TEXT.startFailed) }
  }
  return { kind: 'other', status, message: apiText ?? TTE_TEXT.startFailed }
}

/** "ลิงก์นี้ยิงเต็มสายไปแล้ววันนี้ เมื่อ HH:mm" (Bangkok time) */
export function tteFullRunTodayText(firstRunAt: string | null): string {
  const time = tteTime(firstRunAt)
  return time ? `ลิงก์นี้ยิงเต็มสายไปแล้ววันนี้ เมื่อ ${time}` : 'ลิงก์นี้ยิงเต็มสายไปแล้ววันนี้'
}

// ── card 2: stations ─────────────────────────────────────────────────────────────────────────────────────────────────

export interface TteStationMeta {
  name: string
  sub: string
}
/** the draft's station list (name + sub-line) */
export const TTE_STATIONS: Record<number, TteStationMeta> = {
  1: { name: 'Ads', sub: 'ttclid + ID แอด' },
  2: { name: 'Keitaro', sub: 'เก็บ parameter' },
  3: { name: 'Voluum', sub: 'คลิก' },
  4: { name: 'Lander', sub: '→ Operator' },
  5: { name: 'Operator', sub: 'conversion เข้า Voluum' },
  6: { name: 'Voluum', sub: 'postback TT' },
  7: { name: 'ttcapi', sub: 'ตัวยิงของเรา' },
  8: { name: 'TikTok', sub: 'Events API' }
}

export const TTE_KIND_TEXT = { simulated: 'จำลอง', real: 'ของจริง' } as const
export const TTE_LEGEND = { real: 'ระบบจริงทำงานเอง', simulated: 'สคริปต์ของเราทำแทน' } as const

/** T15: the per-station kind tag (ของจริง / จำลอง) and the legend under the stations are a `full` (GOD) view thing only. */
export function tteKindTagsShown(view: TteView): boolean {
  return view === 'full'
}

export type TteTone = 'neutral' | 'info' | 'success' | 'warning' | 'error'
export interface TteChip {
  text: string
  tone: TteTone
}

/** the chip at the end of a station row; `hasGreen` = the run has a green read (station 8 points below) */
export function tteStationChip(station: Pick<TteStation, 'n' | 'status'>, hasGreen: boolean): TteChip {
  const s: TteStationStatus = station.status
  if (s === 'ok') {
    if (station.n === 1 || station.n === 5) return { text: 'ส่งแล้ว', tone: 'success' }
    if (station.n === 4) return { text: 'ได้ cid', tone: 'success' }
    return { text: 'ผ่าน', tone: 'success' }
  }
  if (s === 'failed') return { text: 'ไม่ผ่าน', tone: 'error' }
  if (s === 'skipped') return { text: 'ข้าม', tone: 'neutral' }
  if (s === 'notVisible') {
    if (station.n === 8) return { text: hasGreen ? 'ดูผลด้านล่าง' : 'ดูใน Events Manager', tone: 'neutral' }
    return { text: 'Apollo มองไม่เห็น', tone: 'neutral' }
  }
  return { text: 'รอ', tone: 'neutral' }
}

/** stations with `ok` / `failed` (checked) and with `ok` (passed) — the same rule as the view's `checked` / `passed` */
export function tteCounts(stations: Pick<TteStation, 'status'>[]): { passed: number, checked: number } {
  let passed = 0
  let checked = 0
  for (const s of stations) {
    if (s.status === 'ok') {
      passed++
      checked++
    } else if (s.status === 'failed') {
      checked++
    }
  }
  return { passed, checked }
}

/** "ผ่าน n / m ที่ตรวจได้" */
export function ttePassText(passed: number, checked: number): string {
  return `ผ่าน ${passed} / ${checked} ที่ตรวจได้`
}

/** header chip of card 2 */
export function tteHeaderChip(run: Pick<TteRunView, 'status' | 'stations'>): TteChip {
  const { passed, checked } = tteCounts(run.stations)
  if (run.status === 'queued') return { text: 'รอคิว', tone: 'neutral' }
  if (run.status === 'running') {
    return { text: checked ? `กำลังตรวจ · ${ttePassText(passed, checked)}` : 'กำลังตรวจ', tone: 'info' }
  }
  if (run.status === 'failed') {
    return { text: checked ? ttePassText(passed, checked) : 'ไม่ได้รัน', tone: 'error' }
  }
  return { text: ttePassText(passed, checked), tone: passed === checked && checked > 0 ? 'success' : 'error' }
}

export const TTE_RUN_ERROR_TEXT: Record<string, string> = {
  noRunner: 'ยังไม่มีเครื่องที่เปิดตัวรัน — ไม่ได้ส่งอะไรออกไป',
  runnerLost: 'ตัวรันหยุดกลางทาง — ดูผลของแต่ละจุดเท่าที่บันทึกไว้ และไม่รันซ้ำเอง',
  unknown: 'เกิดข้อผิดพลาดที่ไม่คาดไว้'
}

/** the red line of a `failed` run: the API's `errorText`, else the contract's text of its code */
export function tteRunErrorText(run: Pick<TteRunView, 'error' | 'errorText'>): string {
  if (run.errorText) return run.errorText
  return (run.error && TTE_RUN_ERROR_TEXT[run.error]) || TTE_RUN_ERROR_TEXT.unknown!
}

/** the station where the run stopped: the first `failed` one, except `valuesLost` (the run goes on after it, A7) */
export function tteStopStation(run: Pick<TteRunView, 'status' | 'stations'>): TteStation | null {
  if (run.status !== 'completed') return null
  return run.stations.find(s => s.status === 'failed' && s.code !== 'valuesLost') ?? null
}

export interface TteResult {
  chip: TteChip
  /** under the chip: the stop station's / lost values' line, or the error text of a failed run */
  line: string | null
}

/** the "ผล" column of the history (and the card-2 summary line) */
export function tteResult(run: Pick<TteRunView, 'status' | 'stations' | 'error' | 'errorText'>): TteResult {
  if (run.status === 'queued') return { chip: { text: 'รอคิว', tone: 'neutral' }, line: null }
  if (run.status === 'running') return { chip: { text: 'กำลังตรวจ', tone: 'info' }, line: null }
  if (run.status === 'failed') return { chip: { text: 'รันไม่สำเร็จ', tone: 'error' }, line: tteRunErrorText(run) }
  const stop = tteStopStation(run)
  if (stop) {
    return { chip: { text: `หยุดที่จุด ${stop.n} · ${TTE_STATIONS[stop.n]?.name ?? ''}`.trim(), tone: 'error' }, line: stop.line }
  }
  const chip = tteHeaderChip(run)
  const lost = run.stations.find(s => s.status === 'failed')
  return { chip, line: lost ? lost.line : null }
}

// ── card 3: values ───────────────────────────────────────────────────────────────────────────────────────────────────

export type TteValueKey
  = | 'ttclid' | 'adId' | 'adsetId' | 'campaignId' | 'type' | 'txid' | 'amount' | 'member' | 'phone' | 'name' | 'ipUa' | 'time'

/** static columns of the draft's table ("ผ่าน Voluum เป็น", "ช่องใน TikTok", and the static "ควรเห็น" texts) */
export interface TteValueRowStatic {
  key: TteValueKey
  label: string
  at: string
  voluum: string
  tiktok: string
  /** null = the run's own value is what should be seen */
  expect: string | null
  /** the `landerSeen` keys of the "ถึง lander" column (empty = "–", a station-5 value) */
  lander: (keyof NonNullable<TteRunView['landerSeen']>)[]
}

export const TTE_VALUE_ROWS: TteValueRowStatic[] = [
  { key: 'ttclid', label: 'ttclid', at: 'จุด 1', voluum: '{externalid} → clickId', tiktok: 'user.ttclid', expect: 'ค่าเดิมทุกตัวอักษร', lander: ['ttclid', 'externalid'] },
  { key: 'adId', label: 'ID แอด', at: 'จุด 1', voluum: '{var1} → creative_id', tiktok: 'ad.creative_id', expect: null, lander: ['adId'] },
  { key: 'adsetId', label: 'ID ชุดโฆษณา', at: 'จุด 1', voluum: '{var2} → ad_set_id', tiktok: 'ad.ad_id', expect: null, lander: ['adsetId'] },
  { key: 'campaignId', label: 'ID แคมเปญ', at: 'จุด 1', voluum: '{var3} → campaign_id', tiktok: 'ad.campaign_id', expect: null, lander: ['campaignId'] },
  { key: 'type', label: 'ชนิด conversion', at: 'จุด 5', voluum: 'conversionId', tiktok: 'event', expect: 'CompleteRegistration / Purchase', lander: [] },
  { key: 'txid', label: 'txid', at: 'จุด 5', voluum: '{transaction.id} → txid', tiktok: 'event_id', expect: 'ค่าเดิม', lander: [] },
  { key: 'amount', label: 'ยอดและสกุลเงิน', at: 'จุด 5', voluum: '{payout} {payout.currency}', tiktok: 'properties.value · currency', expect: '1 · THB (เฉพาะ Purchase)', lander: [] },
  { key: 'member', label: 'member ID', at: 'จุด 5', voluum: '{param2} → memberId', tiktok: 'user.external_id', expect: 'มีค่า (แฮชแล้ว)', lander: [] },
  { key: 'phone', label: 'เบอร์โทร', at: 'จุด 5', voluum: '{param3} → phone', tiktok: 'user.phone', expect: 'มีค่า (แฮชแล้ว)', lander: [] },
  { key: 'name', label: 'ชื่อ · นามสกุล', at: 'จุด 5', voluum: '{param4} {param5}', tiktok: 'user.first_name · last_name', expect: 'มีค่า (แฮชแล้ว)', lander: [] },
  { key: 'ipUa', label: 'IP · user agent', at: 'จุด 1', voluum: '{ip} {useragent}', tiktok: 'user.ip · user_agent', expect: 'ตรงกับของตัวรัน', lander: [] },
  { key: 'time', label: 'เวลา', at: 'Voluum', voluum: '{postbacktime} → time', tiktok: 'event_time', expect: null, lander: [] }
]

export const TTE_VALUES_TEXT = {
  title: '3 · ค่าที่ใส่เข้าไป และที่ควรเห็นปลายสาย',
  intro: 'ใช้เทียบกับอีเวนต์ใน Events Manager ของ pixel · ช่องไหนหายหรือค่าไม่ตรง คือจุดที่ข้อมูลหล่นระหว่างทาง',
  randomNotStored: 'สุ่มต่อรอบ · ไม่เก็บ',
  phoneRange: 'ช่วง 6690000xxxx',
  amount: '1 THB',
  runnerValue: 'ของตัวรัน ไม่ใช่ผู้เข้าชม',
  timeValue: 'เวลาที่ Voluum รับ conversion',
  clickOnly: '– (คลิกอย่างเดียว)',
  includeParams: 'ถ้าเบอร์ ชื่อ หรือ member ID ไม่โผล่ใน Events Manager: ตรวจว่า Voluum เปิด "Include additional parameters" แล้วหรือยัง · ตัวยิงตัดช่องที่ยังเป็น {param3} ทิ้งเงียบ ๆ แล้วส่งอีเวนต์ต่อ'
} as const

export const TTE_LANDER_TEXT: Record<TteLanderState, string> = {
  ok: '✓',
  missing: 'หาย',
  mismatch: 'ไม่ตรง'
}

/** the names of `landerSeen` keys as the lander address writes them (contract §3.2) */
export const TTE_LANDER_PARAM: Record<keyof NonNullable<TteRunView['landerSeen']>, string> = {
  externalid: 'externalid',
  ttclid: 'ttclid',
  adId: 'ad_id',
  adsetId: 'adset_id',
  campaignId: 'tiktok_campaign_id'
}

/** "ราว 16:50 ของ 14 ธ.ค." from the first postback's `sentAt` */
export function tteAboutTime(iso: string | null | undefined): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  const day = d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' })
  return `ราว ${tteTime(iso)} ของ ${day}`
}

// ── card 4: green ────────────────────────────────────────────────────────────────────────────────────────────────────

export const TTE_GREEN_TEXT = {
  title: 'อ่านสถานะเขียว',
  none: 'ไม่ได้เลือก pixel · ดูเองใน Events Manager',
  // contract v1.1 C3: the block exists from the POST answer on; no check times yet
  pending: 'เริ่มอ่านหลังส่ง postback ครบ',
  skipped: 'ไม่ได้อ่าน — Voluum ไม่รับ postback ของรอบนี้ จึงไม่มีอะไรให้รอ',
  notGreenHint: 'ดูแถว 2–3 ของ “ดูร่องรอยของ txid” ว่าค่าหล่นที่ไหน',
  failedFallback: 'อ่านสถานะไม่สำเร็จ'
} as const

export const TTE_GREEN_STATE_TEXT: Record<TteGreenState, string> = {
  pending: 'รอเขียว',
  waiting: 'รอเขียว',
  done: 'อ่านจบแล้ว',
  failed: 'อ่านไม่สำเร็จ',
  skipped: 'ไม่ได้อ่าน'
}

export const TTE_GREEN_EVENT_TEXT: Record<TteGreenEventState, string> = {
  waiting: 'รอเขียว',
  green: 'เขียวแล้ว',
  greenBefore: 'เขียวอยู่ก่อนแล้ว · ยังไม่เห็นอีเวนต์ของรอบนี้',
  notGreen: 'ยังไม่เขียว'
}

export const TTE_GREEN_EVENT_TONE: Record<TteGreenEventState, TteTone> = {
  waiting: 'info',
  green: 'success',
  greenBefore: 'warning',
  notGreen: 'error'
}

export const TTE_GREEN_EVENT_CODES: TteGreenEventCode[] = ['CompleteRegistration', 'Purchase']

/** the failure line of a `failed` green read: the API's Thai text, else FEAT-102's text of the code */
export function tteGreenErrorText(green: Pick<TteGreen, 'error' | 'errorText'>): string {
  if (green.errorText) return green.errorText
  if (green.error) return bcPixelErrorText(green.error)
  return TTE_GREEN_TEXT.failedFallback
}

/** the grey hint when the lander loads another pixel than the chosen one (tails compared case-insensitively) */
export function tteLanderPixelHint(run: Pick<TteRunView, 'landerPixelTail' | 'green'>): string | null {
  const lander = run.landerPixelTail?.trim()
  const chosen = run.green?.pixelCodeTail?.trim()
  if (!lander || !chosen) return null
  if (lander.toUpperCase() === chosen.toUpperCase()) return null
  return `pixel บน lander ลงท้าย …${lander} (เป็นแค่ข้อสังเกต — pixel ที่รับอีเวนต์คือของฟอร์มใน Voluum)`
}

// ── card 5: trace (static checklist, calls nothing) ──────────────────────────────────────────────────────────────────

export interface TteTraceRow {
  n: number
  where: string
  open: string
  shows: string
  who: string
  /** whether the typed txid is echoed in this row */
  echo: boolean
}

export const TTE_TRACE_TEXT = {
  title: 'ดูร่องรอยของ txid (trace)',
  intro: 'เรียงตามทางที่ข้อมูลเดิน · หน้านี้ไม่เรียกอะไรออกไป เป็นรายการให้คนไปเปิดดูเอง',
  txidLabel: 'txid',
  txidPlaceholder: 'วาง txid ของรอบที่จะตาม',
  searchFor: 'ค้นด้วย'
} as const

export const TTE_TRACE_ROWS: TteTraceRow[] = [
  {
    n: 1,
    where: 'Apollo · หน้านี้ (รายการที่เปิดอยู่)',
    open: 'จุด 1–5 และตารางค่าที่ใส่',
    shows: 'ค่าที่ส่ง, cid ที่ได้, คำตอบของ Voluum ต่อ postback',
    who: 'คนที่รันรายการนั้น (และ GOD)',
    echo: true
  },
  {
    n: 2,
    where: 'Voluum → Reports → Conversions',
    open: 'แถวที่ Transaction ID = txid นี้',
    shows: 'Voluum จับคู่ cid ได้ไหม · incomingPostbackUrl = สิ่งที่เข้ามา · outgoingPostbackUrl = บรรทัดของฟอร์มที่แทน macro แล้ว — ถ้า clickId= หรือ campaign_id= ว่าง จะเห็นตรงนี้',
    who: 'ทุกคนที่มี login ของ Voluum',
    echo: true
  },
  {
    n: 3,
    where: 'log ของตัวยิง (ttcapi)',
    open: 'บรรทัดที่ event_id = txid นี้',
    shows: 'mode, code ของ TikTok (0 = รับแล้ว), status, fields_present, dropped_keys',
    who: 'ทีมของโปรเจกต์ตัวยิงเท่านั้น (ssh)',
    echo: true
  },
  {
    n: 4,
    where: 'TikTok Events Manager → pixel → Overview',
    open: 'แถวอีเวนต์ CompleteRegistration / Purchase',
    shows: 'เขียว / Active, จำนวน, รับล่าสุด (หลายนาทีต่อมา ไม่ใช่ทันที)',
    who: 'ทุกคนที่เข้า Business Center ของ pixel ได้ · ใน Apollo อ่านให้ในการ์ด “อ่านสถานะเขียว” เมื่อเลือก pixel',
    echo: false
  }
]

// ── history + shared formatting ──────────────────────────────────────────────────────────────────────────────────────

export const TTE_HISTORY_TEXT = {
  title: 'ที่ตรวจไปแล้ว',
  empty: 'ยังไม่มีการตรวจ',
  loadFailed: 'โหลดรายการที่ตรวจไปแล้วไม่สำเร็จ',
  footer: 'เก็บเฉพาะลิงก์และผลของจุด 1–5 กับ txid และ cid · ไม่เก็บเบอร์และชื่อ'
} as const

/** "Conversion ที่ Voluum รับ": "n / 2" for a full run that got past queueing, "–" for click-only */
export function tteConversionsText(run: Pick<TteRunView, 'mode' | 'status' | 'conversionsAccepted' | 'events'>): string {
  if (run.mode !== 'full') return '–'
  if (run.status === 'queued') return '–'
  // a run that could not be carried out and sent nothing
  if (run.status === 'failed' && !run.events?.length) return '–'
  return `${run.conversionsAccepted} / 2`
}

/** the link without its scheme, for narrow cells */
export function tteLinkShort(link: string): string {
  return link.replace(/^https?:\/\//i, '')
}

/** "HH:mm" in Bangkok time ('' for a missing / bad value) */
export function tteTime(iso: string | null | undefined): string {
  return bcPixelTime(iso)
}

/** "17 ธ.ค. 14:05" in Bangkok time ('—' for a missing / bad value) */
export function tteDateTime(iso: string | null | undefined): string {
  return bcPixelDateTime(iso)
}

/** "ใช้ 9 วินาที" / "ใช้ 1 นาที 5 วินาที"; '' when unknown */
export function tteDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return ''
  const secs = Math.max(0, Math.round(ms / 1000))
  if (secs < 60) return `ใช้ ${secs} วินาที`
  const m = Math.floor(secs / 60)
  const s = secs % 60
  return s ? `ใช้ ${m} นาที ${s} วินาที` : `ใช้ ${m} นาที`
}

// ── v1.3 (contract §9): view by role, run code ──────────────────────────────────────────────────────────────────────────

/**
 * The view a run was answered in. Only `summary` hides the flow data; a missing value (an API older than v1.3) is `full`.
 * Any other value is treated as `summary`: when in doubt the page shows less, never more.
 */
export function tteViewOf(run: Pick<TteRunView, 'view'> | null | undefined): TteView {
  const v = run?.view
  if (v === undefined || v === null || v === 'full') return 'full'
  return 'summary'
}

/** `#3fa9c2`, or '' when the run carries no code (an API older than v1.3) */
export function tteRefLabel(run: Pick<TteRunView, 'ref'> | null | undefined): string {
  const ref = run?.ref
  return typeof ref === 'string' && ref ? `#${ref}` : ''
}

const TTE_REF_RE = /^[0-9a-f]{6}$/i

export const TTE_REF_TEXT = {
  searchLabel: 'ค้นด้วยรหัส run',
  searchPlaceholder: '#3fa9c2',
  searchHelp: 'รหัส 6 ตัว 0-9 a-f จะใส่หรือไม่ใส่ # ก็ได้',
  searchError: 'รหัส run ต้องเป็นตัวอักษร 0-9 a-f จำนวน 6 ตัว (ใส่ # นำหน้าได้)',
  searchNoMatch: 'ไม่พบ run ที่มีรหัสนี้'
} as const

export interface TteRefFilter {
  /** the value to send as `ref` (6 lower-case hex, no `#`); null = no filter */
  ref: string | null
  /** the field error; when set, no request is made */
  error: string | null
}

/** the search field → the `ref` query: empty clears, a malformed value is an error (no request), `#` and case are ignored */
export function tteRefFilter(raw: string | null | undefined): TteRefFilter {
  const text = (raw ?? '').trim()
  if (!text) return { ref: null, error: null }
  const body = text.startsWith('#') ? text.slice(1) : text
  if (!TTE_REF_RE.test(body)) return { ref: null, error: TTE_REF_TEXT.searchError }
  return { ref: body.toLowerCase(), error: null }
}

export const TTE_SUMMARY_TEXT = {
  runningTitle: 'กำลังตรวจ',
  queuedTitle: 'รอคิว',
  queuedLine: 'ตัวรันทำได้ทีละรายการ',
  successTitle: 'สำเร็จ',
  failedTitle: 'ไม่สำเร็จ',
  copy: 'คัดลอกรหัส',
  copied: 'คัดลอกรหัส run แล้ว'
} as const

/** the closing line of the `summary` view (contract §9, AC-36); `ref` is `#3fa9c2` */
export function tteSummaryNote(refLabel: string): string {
  const code = refLabel ? ` ${refLabel}` : ''
  return `รายละเอียดการไหลของข้อมูลเปิดดูได้เฉพาะ GOD — แจ้งรหัส run${code} ให้ GOD เพื่อไล่ต่อ`
}

export interface TteSummaryBanner {
  state: 'queued' | 'running' | 'success' | 'failed'
  tone: TteTone
  title: string
  /** which station and why (a failed run: the API's error text) */
  line: string | null
}

/**
 * The result banner of the `summary` view: success / not successful, and for a failure which station and why.
 * "Not successful" = a failed run, or any station that came out `failed` (a run that only lost values counts: the
 * values did not arrive). Everything is read from `stations` / `error`, nothing from the withheld keys.
 */
export function tteSummaryBanner(run: Pick<TteRunView, 'status' | 'stations' | 'error' | 'errorText'>): TteSummaryBanner {
  if (run.status === 'queued') {
    return { state: 'queued', tone: 'neutral', title: TTE_SUMMARY_TEXT.queuedTitle, line: TTE_SUMMARY_TEXT.queuedLine }
  }
  if (run.status === 'running') {
    return { state: 'running', tone: 'info', title: TTE_SUMMARY_TEXT.runningTitle, line: null }
  }
  if (run.status === 'failed') {
    return { state: 'failed', tone: 'error', title: TTE_SUMMARY_TEXT.failedTitle, line: tteRunErrorText(run) }
  }
  const stop = run.stations.filter(s => s.n <= 5).find(s => s.status === 'failed')
  if (stop) {
    const name = TTE_STATIONS[stop.n]?.name ?? ''
    return {
      state: 'failed',
      tone: 'error',
      title: `${TTE_SUMMARY_TEXT.failedTitle} · จุด ${stop.n}${name ? ` ${name}` : ''}`,
      line: stop.line || null
    }
  }
  return { state: 'success', tone: 'success', title: TTE_SUMMARY_TEXT.successTitle, line: null }
}

/** which stations a view draws: all 8 in `full`, 1–5 in `summary` (6–8 are not in the DOM) */
export function tteVisibleStations<T extends Pick<TteStation, 'n'>>(stations: T[], view: TteView): T[] {
  return view === 'summary' ? stations.filter(s => s.n <= 5) : stations
}

/** the Thai `line` of a station: always in `full`; in `summary` only under a station that is not `ok` */
export function tteStationLineShown(station: Pick<TteStation, 'status'>, view: TteView): boolean {
  return view === 'full' || station.status !== 'ok'
}

// ── polling ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** the next poll delay for a run view; `null` = terminal, stop */
export function tteNextPollMs(run: Pick<TteRunView, 'status' | 'green'>): number | null {
  if (run.status === 'queued' || run.status === 'running') return TTE_POLL_RUN_MS
  if (run.status === 'completed' && run.green && (run.green.state === 'waiting' || run.green.state === 'pending')) {
    return TTE_POLL_GREEN_MS
  }
  return null
}

/** the start button is locked while the open run is `queued` / `running` */
export function tteRunIsOpen(run: Pick<TteRunView, 'status'> | null | undefined): boolean {
  return run?.status === 'queued' || run?.status === 'running'
}

export interface TteFollowerDeps {
  /** one `GET /tiktok-events-test/runs/:id` (`retry: 0`) */
  read: (id: string) => Promise<TteRunView>
  /** every accepted answer (never one of a run the page left) */
  onRun: (run: TteRunView) => void
  /** 404: unknown / not yours — the follow ends */
  onNotFound: (id: string) => void
  /** any other failed read; `initial` = nothing of this run was shown yet (the follow ends), else the next tick retries */
  onError?: (e: unknown, initial: boolean) => void
  /** the poll delay now scheduled (`null` = none: terminal, paused, closed) */
  onSchedule?: (ms: number | null) => void
  onLoading?: (loading: boolean) => void
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

export interface TteFollower {
  /** read `id` now and follow it; any earlier run's answers are dropped from here on */
  open: (id: string) => Promise<void>
  /** follow a view we already have (the 202 of the POST) without reading it again */
  adopt: (run: TteRunView) => void
  /** stop following (page left, run closed) */
  close: () => void
  /** no timer reads while paused (trace mode); a direct `open` still reads once */
  pause: () => void
  /** reads at once when the followed run still needs polling */
  resume: () => void
  readonly id: string | null
}

function errorStatus(e: unknown): number | undefined {
  const err = e as { statusCode?: number, status?: number, response?: { status?: number } } | null
  return err?.response?.status ?? err?.statusCode ?? err?.status
}

/**
 * One loop for the one open run: a read, then (by `tteNextPollMs`) one timer, then the next read — never two requests at
 * a time. Each `open` / `adopt` / `close` bumps a sequence number; an answer of an older sequence is dropped (the user
 * opened another run meanwhile). Stops on a terminal view, on 404, on `close()`; a transient failure keeps the cadence.
 */
export function createTteFollower(deps: TteFollowerDeps): TteFollower {
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms))
  const clearTimer = deps.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>))
  let seq = 0
  let timer: unknown = null
  let currentId: string | null = null
  let last: TteRunView | null = null
  let paused = false
  let inFlightSeq = -1

  function clear() {
    if (timer !== null) clearTimer(timer)
    timer = null
  }

  function schedule(run: TteRunView | null) {
    clear()
    const ms = run ? tteNextPollMs(run) : null
    if (ms === null || paused || currentId === null) {
      deps.onSchedule?.(null)
      return
    }
    const s = seq
    timer = setTimer(() => {
      timer = null
      if (s === seq) void read(s, false)
    }, ms)
    deps.onSchedule?.(ms)
  }

  async function read(s: number, initial: boolean) {
    const id = currentId
    if (id === null) return
    inFlightSeq = s
    try {
      const run = await deps.read(id)
      if (s !== seq) return
      last = run
      deps.onRun(run)
      schedule(run)
    } catch (e) {
      if (s !== seq) return
      if (errorStatus(e) === 404) {
        currentId = null
        last = null
        clear()
        deps.onSchedule?.(null)
        deps.onNotFound(id)
        return
      }
      const firstRead = initial && last === null
      deps.onError?.(e, firstRead)
      if (firstRead) {
        deps.onSchedule?.(null)
        return
      }
      schedule(last)
    } finally {
      if (inFlightSeq === s) inFlightSeq = -1
    }
  }

  return {
    async open(id: string) {
      seq++
      clear()
      currentId = id
      last = null
      const s = seq
      deps.onLoading?.(true)
      try {
        await read(s, true)
      } finally {
        if (s === seq) deps.onLoading?.(false)
      }
    },
    adopt(run: TteRunView) {
      seq++
      clear()
      currentId = run.id
      last = run
      deps.onLoading?.(false)
      deps.onRun(run)
      schedule(run)
    },
    close() {
      seq++
      clear()
      currentId = null
      last = null
      deps.onLoading?.(false)
      deps.onSchedule?.(null)
    },
    pause() {
      paused = true
      clear()
      deps.onSchedule?.(null)
    },
    resume() {
      if (!paused) return
      paused = false
      if (currentId === null || !last || tteNextPollMs(last) === null) return
      if (inFlightSeq === seq) return // the answer on its way schedules the next read
      void read(seq, false)
    },
    get id() {
      return currentId
    }
  }
}

/** the lander-seen names that are not `ok` (for a compact summary) */
export function tteLostValues(seen: TteRunView['landerSeen']): string[] {
  if (!seen) return []
  return (Object.keys(TTE_LANDER_PARAM) as (keyof typeof TTE_LANDER_PARAM)[])
    .filter(k => seen[k] && seen[k] !== 'ok')
    .map(k => TTE_LANDER_PARAM[k])
}

/** the matching postback of a green event */
export function tteEventForGreen(code: TteGreenEventCode): 'Registered' | 'Deposited' {
  return code === 'CompleteRegistration' ? 'Registered' : 'Deposited'
}
