/**
 * FEAT-107 — Thai texts and small pure helpers of `/fouralink-links` (spec "UI behaviour", api-contract.md v1).
 * The API sends codes (`state`, `status`, `lastError.code`, 409 `reason`, `job.step`, event `type`); every sentence the
 * user reads lives here, and every map has a fallback so an unknown code still prints something sensible.
 * FEAT-109 (contract v1): tracking domain, Voluum tracking script state, `/click` buttons, the first button, the 3-step
 * create, the two-block restore and the 8,192 counted-length rule — texts in `FOURALINK_VOLUUM_TEXT` and the maps below.
 */
import type { FetchError } from 'ofetch'
import type {
  FouralinkAccountStatus,
  FouralinkAccountView,
  FouralinkCreateBody,
  FouralinkErrorBody,
  FouralinkErrorCode,
  FouralinkEvent,
  FouralinkJobView,
  FouralinkLastError,
  FouralinkLinkView,
  FouralinkScriptPiece,
  FouralinkSnapshot,
  FouralinkVoluumState
} from '#shared/types/fouralink'

// polling: 2 s / 15 min come from the shared loop engine (`useMssgPoll`, `MSSG_POLL_MS` / `MSSG_POLL_MAX_MS`), which
// `useFouralinkPoll` reuses — the spec asks for exactly those values.

/** rows per page of `GET /fouralink-links` (the contract allows 1..100) */
export const FOURALINK_LIST_LIMIT = 20
export const FOURALINK_SEARCH_DEBOUNCE_MS = 300
/** Apollo's own alias rule (spec A7); 4alink may still refuse → `fouralinkAliasRejected` */
export const FOURALINK_ALIAS_RE = /^[A-Za-z0-9_-]{1,64}$/

export const FOURALINK_TEXT = {
  subtitle: 'ลิงก์ bio link ที่ Apollo สร้างให้ พร้อมสคริปต์ ClickButton แล้วไปแต่งต่อเองใน 4alink',
  empty: 'ยังไม่มีลิงก์ที่ Apollo สร้าง',
  noMatch: 'ไม่พบลิงก์ที่ตรงกับคำค้นหรือ workspace ที่เลือก',
  loadFailed: 'โหลดรายการลิงก์ไม่สำเร็จ',
  accountLoadFailed: 'โหลดสถานะบัญชีกลาง 4alink ไม่สำเร็จ',
  pollTimeout: 'ยังไม่เสร็จหลังรอ 15 นาที หยุดติดตามแล้ว ลองกดรีเฟรชหรือโหลดหน้าใหม่ภายหลัง',
  footer: 'ค่าในตารางมาจากการอ่านหน้า 4alink ล่าสุด Apollo ไม่เขียนทับสิ่งที่แก้เองใน 4alink · ขั้นทำ pixel จะมาพร้อม flow สร้าง pixel ใหม่',
  aliasTaken: 'ชื่อนี้มีอยู่แล้วใน 4alink ลองชื่ออื่น หรือเว้นว่างให้สุ่ม',
  aliasRule: 'ใช้ได้เฉพาะ A-Z a-z 0-9 _ - ไม่เกิน 64 ตัว',
  aliasHint: 'เว้นว่าง = ให้ 4alink สุ่มชื่อ เปลี่ยนเองใน 4alink ภายหลังได้',
  pixelNote: 'pixel ที่ติ๊กเองใน 4alink แสดงที่นี่ด้วย Apollo ไม่ปลดออก',
  buttonsNote: 'ทุกปุ่มนับรวมเป็น event ClickButton ตัวเดียวใน TikTok พร้อมชื่อปุ่ม เพิ่มหรือแก้ปุ่มใน 4alink แล้วกดรีเฟรช',
  pixelCreatePending: 'สร้าง pixel ให้ลิงก์นี้ (รอ flow ใหม่)',
  gone: 'ไม่พบใน 4alink แล้ว',
  creating: 'กำลังสร้าง…',
  createFailed: 'สร้างไม่สำเร็จ',
  /** the job is over, its outcome is not written yet (R4) */
  awaitingOutcome: 'งานจบแล้ว กำลังรอผลล่าสุด',
  /** the R4 wait for the outcome gave up (the 15 min text would be wrong here) */
  outcomeTimeout: 'งานจบแล้ว แต่ผลยังไม่ขึ้นหลังรอ 90 วินาที หยุดติดตามแล้ว ลองโหลดหน้าใหม่ภายหลัง'
} as const

/** `lastError.code` → Thai (contract §5); `fouralinkErrorText()` adds the generic fallback */
export const FOURALINK_ERROR_TEXT: Record<FouralinkErrorCode, string> = {
  fouralinkAliasTaken: 'ชื่อนี้มีอยู่แล้วใน 4alink ลองชื่ออื่น หรือเว้นว่างให้สุ่ม',
  fouralinkAliasRejected: '4alink ไม่รับชื่อ URL นี้ ลองชื่ออื่น หรือเว้นว่างให้สุ่ม',
  fouralinkSaveFailed: 'บันทึกสคริปต์ในช่อง Custom JS ของ 4alink ไม่สำเร็จ ลองใหม่อีกครั้ง',
  fouralinkScriptNotPublic: 'บันทึกสคริปต์แล้ว แต่ยังไม่พบในหน้าสาธารณะของลิงก์ ลองวางสคริปต์อีกครั้ง',
  fouralinkLinkGone: 'ไม่พบลิงก์นี้ใน 4alink แล้ว อาจถูกลบใน 4alink',
  fouralinkPageChanged: 'หน้าเว็บ 4alink เปลี่ยนรูปแบบ ระบบอ่านหรือกดไม่ได้ แจ้งผู้ดูแลระบบ',
  fouralinkTimeout: '4alink ใช้เวลานานเกินกำหนด ลองใหม่อีกครั้ง',
  fouralinkBadCredentials: 'อีเมลหรือรหัสผ่านบัญชีกลาง 4alink ไม่ถูกต้อง ให้ GOD ตั้งค่าบัญชีกลางใหม่',
  fouralinkLoginBlocked: '4alink ตอบกลับด้วยข้อความที่ระบบไม่รู้จักตอนล็อกอิน (อาจถูกระงับ) หยุดล็อกอินอัตโนมัติไว้ก่อน ให้ GOD ตรวจแล้วกด "เข้าสู่ระบบใหม่"',
  fouralinkLoginSuspended: 'ระงับการล็อกอินอัตโนมัติอยู่ ให้ GOD ตั้งค่าบัญชีกลางหรือกด "เข้าสู่ระบบใหม่" ก่อน',
  fouralinkLoginBudget: 'ล็อกอินพลาดครบจำนวนครั้งต่อชั่วโมงแล้ว ระบบรอให้พ้นช่วงเวลาก่อนลองใหม่',
  fouralinkCaptchaFailed: 'แก้ captcha หน้าล็อกอิน 4alink ไม่สำเร็จ ลองใหม่ภายหลัง',
  fouralinkAccountMissing: 'ยังไม่ได้ตั้งค่าบัญชีกลาง 4alink (หรือไม่มีรหัสผ่าน) ให้ GOD ตั้งค่าก่อน',
  profileBusy: 'เบราว์เซอร์กลางไม่ว่างนานเกินไป ลองใหม่ภายหลัง',
  profileProvisionFailed: 'สร้างโปรไฟล์เบราว์เซอร์กลางไม่สำเร็จ',
  workerLost: 'ระบบหยุดทำงานกลางคัน ลองใหม่อีกครั้ง',
  claimLost: 'งานหลุดจากคิวกลางคัน ลองใหม่อีกครั้ง',
  browserUnreachable: 'เปิดเบราว์เซอร์กลางไม่ได้ ลองใหม่ภายหลัง',
  fouralinkCustomJsConflict: 'มีคนแก้ Custom JS ใน 4alink ระหว่างนั้น ระบบไม่ได้เขียนทับ และอ่านค่าล่าสุดมาให้แล้ว',
  // FEAT-109 §6
  fouralinkCustomJsTooLong: 'Custom JS จะยาวเกิน 8,192 ตัวอักษร (ขึ้นบรรทัดนับเป็น 2) ระบบไม่ได้เขียนอะไรลงไป ลดโค้ดอื่นในช่อง Custom JS ก่อน',
  fouralinkVoluumTemplateMissing: 'ยังไม่ได้บันทึกแม่แบบ Voluum Tracking Script ให้ GOD ตั้งค่าที่ Settings → Tracking domains',
  fouralinkVoluumTemplateInvalid: 'แม่แบบ Voluum Tracking Script ใช้กับโดเมนของลิงก์นี้ไม่ได้ ให้ GOD ตรวจแม่แบบที่ Settings → Tracking domains',
  fouralinkVoluumScriptNotPublic: 'บันทึก Voluum Tracking Script แล้ว แต่ยังไม่พบในหน้าสาธารณะของลิงก์ ลองวางสคริปต์อีกครั้ง',
  fouralinkVoluumScriptOtherDomain: 'Voluum Tracking Script ในลิงก์เป็นของโดเมนอื่น ระบบไม่ได้วางซ้ำ — แก้ที่ แก้ไข Custom JS',
  fouralinkVoluumScriptPartial: 'Voluum Tracking Script ในลิงก์ไม่ครบ ระบบไม่ได้วางซ้ำ — แก้ที่ แก้ไข Custom JS',
  fouralinkButtonNotPublic: 'สร้างปุ่มแล้ว แต่ยังไม่พบปุ่มที่ไปยัง Click URL ในหน้าสาธารณะของลิงก์'
}

export const FOURALINK_ERROR_FALLBACK = 'ทำงานกับ 4alink ไม่สำเร็จ ลองใหม่อีกครั้ง'

export function fouralinkErrorText(code: string | null | undefined): string {
  if (!code) return FOURALINK_ERROR_FALLBACK
  return (FOURALINK_ERROR_TEXT as Record<string, string>)[code] ?? FOURALINK_ERROR_FALLBACK
}

/** 409 `reason` → Thai (contract §3, §4); `loginBudget` gets its time appended by `fouralinkFailure` */
export const FOURALINK_CONFLICT_TEXT: Record<string, string> = {
  jobInProgress: 'มีงานของรายการนี้กำลังทำอยู่ รอให้งานเสร็จก่อนแล้วลองใหม่',
  notConfigured: 'ยังไม่ได้ตั้งค่าบัญชีกลาง 4alink ให้กด "ตั้งค่าบัญชีกลาง" ก่อน',
  credentialsRejected: 'รหัสผ่านบัญชีกลางไม่ถูกต้อง ต้องกด "ตั้งค่าบัญชีกลาง" แล้วกรอกใหม่',
  loginBudget: 'ล็อกอินพลาดครบจำนวนครั้งต่อชั่วโมงแล้ว',
  accountNotReady: 'บัญชีกลาง 4alink ยังใช้งานไม่ได้ ให้ GOD ตั้งค่าหรือเข้าสู่ระบบใหม่ก่อน',
  aliasTaken: 'ชื่อนี้มีอยู่แล้ว ลองชื่ออื่น หรือเว้นว่างให้สุ่ม',
  invalidState: 'สถานะของลิงก์เปลี่ยนไปแล้ว โหลดสถานะล่าสุดมาให้แล้ว',
  scriptPresent: 'สคริปต์ยังอยู่ในลิงก์นี้ ไม่ต้องวางกลับ',
  linkExists: 'ลิงก์นี้ยังอยู่ใน 4alink ลบออกจากรายการได้เฉพาะลิงก์ที่สร้างไม่สำเร็จหรือไม่พบใน 4alink แล้ว',
  staleSnapshot: 'โค้ดในระบบเปลี่ยนไปแล้ว กด \'อ่านค่าใหม่\' แล้วแก้อีกครั้ง',
  profileMissing: 'ไม่พบโปรไฟล์เบราว์เซอร์กลางของบัญชี 4alink ให้ GOD ตั้งค่าบัญชีกลางใหม่',
  customJsUnavailable: 'ระบบยังไม่มีโค้ด Custom JS ล่าสุดของลิงก์นี้ (ยังไม่ได้อ่าน หรือยาวเกิน 100,000 ตัวอักษร) กด \'อ่านค่าใหม่\' ก่อน',
  // FEAT-109 §4.3–§4.5
  noTrackingDomain: 'ยังไม่มี tracking domain ที่เลือกได้ ให้ GOD เพิ่มที่ Settings → Tracking domains ก่อน',
  voluumTemplateMissing: 'ยังไม่ได้บันทึกแม่แบบ Voluum Tracking Script ให้ GOD ตั้งค่าที่ Settings → Tracking domains ก่อน'
}

/** FEAT-109 §0: a 400 raised after zod carries a stable `reason` (the API's `message` is not shown when the reason is known) */
export const FOURALINK_VALIDATION_REASON_TEXT: Record<string, string> = {
  trackingDisabled: 'ตอนนี้ยังไม่เปิดใช้งาน tracking domain โหลดสถานะใหม่ให้แล้ว กด "สร้างลิงก์" อีกครั้ง',
  trackingDomainNotListed: 'โดเมนนี้ไม่อยู่ในรายการให้เลือกแล้ว (อาจถูกซ่อน) โหลดรายการใหม่ให้แล้ว เลือกโดเมนอีกครั้ง',
  noTrackingDomainOnRow: 'ลิงก์นี้สร้างก่อนมี tracking domain จึงสร้างปุ่มแรกให้ไม่ได้',
  customJsTooLong: 'Custom JS ยาวเกิน 8,192 ตัวอักษร (ขึ้นบรรทัดนับเป็น 2) บันทึกไม่ได้'
}

// ── account ──────────────────────────────────────────────────────────────────────────────────────────────────────────

type BadgeColor = 'success' | 'info' | 'warning' | 'error' | 'neutral'

export const FOURALINK_ACCOUNT_STATUS_TEXT: Record<FouralinkAccountStatus, string> = {
  connected: 'เชื่อมต่ออยู่',
  loggingIn: 'กำลังเข้าสู่ระบบ',
  notConfigured: 'ยังไม่ได้ตั้งค่า',
  badCredentials: 'รหัสผ่านไม่ถูกต้อง',
  blocked: 'ถูกระงับการล็อกอิน',
  error: 'ผิดพลาด'
}

export const FOURALINK_ACCOUNT_STATUS_COLOR: Record<FouralinkAccountStatus, BadgeColor> = {
  connected: 'success',
  loggingIn: 'info',
  notConfigured: 'neutral',
  badCredentials: 'error',
  blocked: 'error',
  error: 'warning'
}

export function fouralinkAccountStatusText(status: string): string {
  return (FOURALINK_ACCOUNT_STATUS_TEXT as Record<string, string>)[status] ?? status
}

export function fouralinkAccountStatusColor(status: string): BadgeColor {
  return (FOURALINK_ACCOUNT_STATUS_COLOR as Record<string, BadgeColor>)[status] ?? 'neutral'
}

/**
 * Why "+ สร้างลิงก์" is disabled (the API would answer 409 `accountNotReady`), `null` = allowed.
 * An account that could not be read does not block: the API decides.
 */
export function fouralinkCreateBlockedReason(account: Pick<FouralinkAccountView, 'status'> | null): string | null {
  switch (account?.status) {
    case 'notConfigured':
      return 'ยังไม่ได้ตั้งค่าบัญชีกลาง 4alink'
    case 'badCredentials':
      return 'รหัสผ่านบัญชีกลาง 4alink ไม่ถูกต้อง ต้องตั้งค่าใหม่'
    case 'blocked':
      return 'บัญชีกลางถูกระงับการล็อกอิน ต้องให้ GOD กด "เข้าสู่ระบบใหม่"'
    default:
      return null
  }
}

// ── jobs ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

export function fouralinkJobIsOpen(job: Pick<FouralinkJobView, 'status'> | null | undefined): boolean {
  const s = job?.status
  return s === 'pending' || s === 'waiting' || s === 'active'
}

// ── outcome of a finished job (review R4) ────────────────────────────────────────────────────────────────────────────
//
// Contract v1.1: a success is written to the row / account **before** the job turns `completed`; a failure (row `state`,
// `lastError`, event `failed`; account status / `lastError`) is written by the API's listener **after** the job turned
// `failed|cancelled` — normally a moment later, at worst by the 60 s safety sweep (≤ 30 s interval) for a row still
// `creating` / an account still `loggingIn`. So the first answer with a terminal job may still show the old state; the
// poll keeps reading until the view shows the outcome, bounded by `FOURALINK_OUTCOME_WAIT_MS`.

/** how long a loop keeps reading for a failed job's outcome (60 s sweep + its ≤ 30 s interval) */
export const FOURALINK_OUTCOME_WAIT_MS = 90_000
/**
 * The one case where the API may legitimately write nothing: a `connected` account whose login job never reached the
 * login page stays as it was. Only the listener writes there (the sweep looks at `loggingIn` only), so a short wait is
 * enough, and it ends quietly (normal end) instead of with the time-out notice.
 */
export const FOURALINK_OUTCOME_QUIET_WAIT_MS = 10_000

export interface FouralinkOutcomeWait {
  /** from the first answer that showed the job over */
  maxMs: number
  /** `timeout` = stop like the 15 min deadline (notice + toast); `end` = treat the last answer as the outcome */
  onExpiry: 'timeout' | 'end'
}

function jobFailedOrCancelled(job: Pick<FouralinkJobView, 'status'> | null | undefined): boolean {
  return job?.status === 'failed' || job?.status === 'cancelled'
}

/**
 * `lastError` was written for this job: `lastError.at ≥ job.queuedAt` (both API clock). An earlier job's error is
 * older than this job's queue time (one job per row / account at a time, 409 `jobInProgress`). Without `queuedAt` (or
 * with an unreadable date) any `lastError` counts — nothing to compare, so the BO does not wait on it.
 */
export function fouralinkErrorIsFromJob(
  lastError: FouralinkLastError | null | undefined,
  job: Pick<FouralinkJobView, 'queuedAt'> | null | undefined
): boolean {
  if (!lastError) return false
  const queued = job?.queuedAt ? Date.parse(job.queuedAt) : Number.NaN
  const at = Date.parse(lastError.at)
  if (Number.isNaN(queued) || Number.isNaN(at)) return true
  return at >= queued
}

/** `lastError` only when it belongs to the view's job (for toasts at a job's end) */
export function fouralinkJobError(view: { job: FouralinkJobView | null, lastError: FouralinkLastError | null }): FouralinkLastError | null {
  return fouralinkErrorIsFromJob(view.lastError, view.job) ? view.lastError : null
}

/**
 * Link rule "outcome not visible yet" (keep reading, then the time-out notice):
 *   - a row still `creating` whose job is `failed|cancelled` or gone (`job: null`) — a create always leaves `creating`
 *     (`failed` before step 1 succeeded, `scriptPending` / `gone` after);
 *   - any other row whose job is `failed|cancelled` while `lastError` is not from this job — the listener writes
 *     `lastError` for every failed link job.
 * A `completed` job is never waited on (its outcome was written first).
 */
export function fouralinkLinkOutcomeWait(view: Pick<FouralinkLinkView, 'state' | 'job' | 'lastError'>): FouralinkOutcomeWait | null {
  const wait: FouralinkOutcomeWait = { maxMs: FOURALINK_OUTCOME_WAIT_MS, onExpiry: 'timeout' }
  if (view.state === 'creating' && !view.job) return wait
  if (!jobFailedOrCancelled(view.job)) return null
  if (view.state === 'creating') return wait
  return fouralinkErrorIsFromJob(view.lastError, view.job) ? null : wait
}

/**
 * Account rule (contract §5 "Account status after a failed login", D10): with the login job `failed|cancelled` (or gone)
 *   - status still `loggingIn` → wait (the stored status of a PUT; the listener or the sweep always replaces it);
 *   - `lastError` from this job → visible;
 *   - `connected` without it → short quiet wait (the API writes nothing when the job never reached the login page);
 *   - any other status without it → wait (the listener writes `lastError` there).
 */
export function fouralinkAccountOutcomeWait(view: Pick<FouralinkAccountView, 'status' | 'job' | 'lastError'>): FouralinkOutcomeWait | null {
  const wait: FouralinkOutcomeWait = { maxMs: FOURALINK_OUTCOME_WAIT_MS, onExpiry: 'timeout' }
  if (view.status === 'loggingIn' && !view.job) return wait
  if (!jobFailedOrCancelled(view.job)) return null
  if (view.status === 'loggingIn') return wait
  if (fouralinkErrorIsFromJob(view.lastError, view.job)) return null
  return view.status === 'connected' ? { maxMs: FOURALINK_OUTCOME_QUIET_WAIT_MS, onExpiry: 'end' } : wait
}

/** the row shows a finished job whose outcome is not written yet */
export function fouralinkLinkAwaitsOutcome(view: Pick<FouralinkLinkView, 'state' | 'job' | 'lastError'>): boolean {
  return !!fouralinkLinkOutcomeWait(view)
}

/** the strip shows a finished login job whose outcome is certainly not written yet (the quiet `connected` case excluded) */
export function fouralinkAccountAwaitsOutcome(view: Pick<FouralinkAccountView, 'status' | 'job' | 'lastError'>): boolean {
  return fouralinkAccountOutcomeWait(view)?.onExpiry === 'timeout'
}

/** a link is followed while its job is `pending|waiting|active` (spec "Polling") or its failure is not written yet (R4) */
export function fouralinkLinkNeedsPoll(view: Pick<FouralinkLinkView, 'state' | 'job' | 'lastError'>): boolean {
  return fouralinkJobIsOpen(view.job) || fouralinkLinkAwaitsOutcome(view)
}

/**
 * the account is followed while its login job is open, or its failure is certainly not written yet (R4). The quiet
 * `connected` wait only continues a loop that saw the job end, so a page opened long after such a job starts nothing.
 */
export function fouralinkAccountNeedsPoll(view: Pick<FouralinkAccountView, 'status' | 'job' | 'lastError'>): boolean {
  return fouralinkJobIsOpen(view.job) || fouralinkAccountAwaitsOutcome(view)
}

export const FOURALINK_STEP_TEXT: Record<string, string> = {
  queued: 'รอคิว',
  openingProfile: 'กำลังเปิดเบราว์เซอร์กลาง',
  loggingIn: 'กำลังเข้าสู่ระบบ 4alink',
  creatingLink: 'กำลังสร้างลิงก์',
  placingScript: 'กำลังวางสคริปต์',
  reading: 'กำลังอ่านค่าจาก 4alink',
  done: 'เสร็จแล้ว',
  creatingButton: 'กำลังสร้างปุ่มแรก'
}

/** `job.step` texts that differ per job type (v1.3: the Custom JS save reports `placingScript` while it writes) */
const FOURALINK_STEP_TEXT_BY_TYPE: Record<string, Record<string, string>> = {
  fouralinkCustomJsSave: {
    placingScript: 'กำลังบันทึกลงช่อง Custom JS ใน 4alink',
    reading: 'กำลังอ่านค่าที่บันทึกจาก 4alink'
  }
}

/** what a job does, for titles ("กำลังบันทึก Custom JS") */
export const FOURALINK_JOB_TYPE_TEXT: Record<string, string> = {
  fouralinkLogin: 'กำลังเข้าสู่ระบบ 4alink',
  fouralinkLinkCreate: 'กำลังสร้างลิงก์',
  fouralinkScriptRestore: 'กำลังวางสคริปต์',
  fouralinkRead: 'กำลังอ่านค่าจาก 4alink',
  fouralinkCustomJsSave: 'กำลังบันทึก Custom JS'
}

export function fouralinkJobTypeText(type: string | null | undefined): string {
  return (type && FOURALINK_JOB_TYPE_TEXT[type]) || 'กำลังทำงาน'
}

/** one line for an open job: queue state first, then the worker's step; a failed / cancelled job waits for its outcome (R4) */
export function fouralinkJobProgressText(job: FouralinkJobView | null | undefined): string {
  if (!job) return FOURALINK_STEP_TEXT.queued!
  if (job.status === 'pending') return 'รอคิว'
  if (job.status === 'waiting') return 'กำลังจะเริ่ม'
  if (job.status === 'failed' || job.status === 'cancelled') return FOURALINK_TEXT.awaitingOutcome
  const byType = job.step ? FOURALINK_STEP_TEXT_BY_TYPE[job.type]?.[job.step] : undefined
  if (byType) return byType
  if (job.step && FOURALINK_STEP_TEXT[job.step]) return FOURALINK_STEP_TEXT[job.step]!
  return 'กำลังทำงาน'
}

export type FouralinkCreateStepN = 1 | 2 | 3

/**
 * FEAT-109: a create has three steps when the row has a tracking domain **and** a first button was asked for, else two
 * (spec "ขั้น n/2" without a button name — a FEAT-107 row is always two).
 */
export function fouralinkCreateStepTotal(view: Pick<FouralinkLinkView, 'trackingDomain' | 'requestedButtonText'>): 2 | 3 {
  return view.trackingDomain && view.requestedButtonText ? 3 : 2
}

/**
 * Which create step a link is in (spec "ขั้น 1/n · กำลังสร้างลิงก์" / "ขั้น 2/n · กำลังวางสคริปต์" / "ขั้น 3/3 · กำลังสร้างปุ่มแรก"):
 * 1 while the row is `creating`; 2 once `linkId` is saved (`scriptPending`) or the worker reports the script step;
 * 3 when the worker reports `creatingButton`, or the row is already `ready` (step 2 proven, saved before step 3 starts)
 * while its 3-step create job is still open.
 */
export function fouralinkCreateStep(view: Pick<FouralinkLinkView, 'state' | 'job' | 'trackingDomain' | 'requestedButtonText'>): FouralinkCreateStepN {
  const step = view.job?.step
  if (step === 'creatingButton') return 3
  if (view.state === 'creating') return step === 'placingScript' || step === 'reading' ? 2 : 1
  if (view.state === 'ready' && fouralinkCreateStepTotal(view) === 3) return 3
  return 2
}

const CREATE_STEP_LABEL: Record<FouralinkCreateStepN, string> = {
  1: 'กำลังสร้างลิงก์',
  2: 'กำลังวางสคริปต์',
  3: 'กำลังสร้างปุ่มแรก'
}

export function fouralinkCreateStepText(step: FouralinkCreateStepN, total: 2 | 3 = 2): string {
  return `ขั้น ${step}/${Math.max(total, step)} · ${CREATE_STEP_LABEL[step]}`
}

/**
 * the row's open job is the create (or a step-2 retry of it): shown as the step badge. FEAT-109: a 3-step create keeps
 * running after the row turned `ready` (step 3 = the first button).
 */
export function fouralinkIsCreating(view: FouralinkLinkView): boolean {
  if (view.state === 'creating') return true
  if (!fouralinkJobIsOpen(view.job) || view.job?.type !== 'fouralinkLinkCreate') return false
  return view.state === 'scriptPending' || view.state === 'ready'
}

// ── link view helpers ────────────────────────────────────────────────────────────────────────────────────────────────

/** "4alink.info/r5k88" — the public URL without the scheme; falls back to the alias */
export function fouralinkDisplayUrl(view: Pick<FouralinkLinkView, 'url' | 'alias'>): string {
  if (view.url) return view.url.replace(/^https?:\/\//i, '').replace(/\/$/, '')
  if (view.alias) return `4alink.info/${view.alias}`
  return '—'
}

/** only http(s) targets become links (a link never points at a `javascript:` URL from a stored value) */
export function fouralinkSafeHref(url: string | null | undefined): string | undefined {
  return url && /^https?:\/\//i.test(url) ? url : undefined
}

/** a button's destination without the scheme, for display */
export function fouralinkHrefText(href: string): string {
  return href.replace(/^https?:\/\//i, '').replace(/\/$/, '')
}

export type FouralinkScriptState = 'present' | 'removed' | 'pending'

/** "วางแล้ว" / "ถูกลบออก" / "รอวาง" of the script column and card 1 */
export function fouralinkScriptState(view: Pick<FouralinkLinkView, 'state' | 'snapshot'>): FouralinkScriptState {
  if (view.state === 'ready') return view.snapshot?.scriptPresent === false ? 'removed' : 'present'
  // `gone` keeps its last snapshot; `scriptPending` is "not proven placed" whatever the field held
  if (view.state === 'gone' && view.snapshot) return view.snapshot.scriptPresent ? 'present' : 'removed'
  return 'pending'
}

export const FOURALINK_SCRIPT_TEXT: Record<FouralinkScriptState, string> = {
  present: 'วางแล้ว',
  removed: 'ถูกลบออก',
  pending: 'รอวาง'
}

export const FOURALINK_SCRIPT_COLOR: Record<FouralinkScriptState, BadgeColor> = {
  present: 'success',
  removed: 'warning',
  pending: 'neutral'
}

/**
 * FEAT-109 contract §4.5 / §6 "field decision" as the snapshot sees it — what a restore would append:
 *   - `clickButton`: Apollo's block is missing (`ready` + `scriptPresent: false`; `scriptPending` = never proven, the
 *     job decides on the field it reads, so it counts as missing);
 *   - `voluum`: the row has a tracking domain and the Voluum state is `absent` (or not known yet — the API would not
 *     answer `scriptPresent` then). `otherDomain` / `partial` are never repaired by a restore (only the editor can).
 * A row without a domain (FEAT-107) never gets `voluum`.
 */
export interface FouralinkRestorePlan {
  clickButton: boolean
  voluum: boolean
}

export function fouralinkRestorePlan(view: Pick<FouralinkLinkView, 'state' | 'snapshot' | 'trackingDomain'>): FouralinkRestorePlan {
  if (view.state !== 'ready' && view.state !== 'scriptPending') return { clickButton: false, voluum: false }
  const vs = view.snapshot?.voluumScript?.state
  const voluum = !!view.trackingDomain && (!vs || vs === 'absent')
  const clickButton = view.state === 'scriptPending' || view.snapshot?.scriptPresent === false
  return { clickButton, voluum }
}

export type FouralinkRestoreKind = 'clickButton' | 'voluum' | 'both' | 'none'

export function fouralinkRestoreKind(plan: FouralinkRestorePlan): FouralinkRestoreKind {
  if (plan.clickButton && plan.voluum) return 'both'
  if (plan.clickButton) return 'clickButton'
  if (plan.voluum) return 'voluum'
  return 'none'
}

/**
 * `POST …/script` would be accepted (contract §4.5): `scriptPending`, or `ready` with something to write (ClickButton
 * missing or Voluum `absent`); no open job.
 */
export function fouralinkCanRestore(view: FouralinkLinkView): boolean {
  if (fouralinkJobIsOpen(view.job)) return false
  if (view.state === 'scriptPending') return true
  if (view.state !== 'ready') return false
  return fouralinkRestoreKind(fouralinkRestorePlan(view)) !== 'none'
}

/** `POST …/refresh` would be accepted: `scriptPending`, `ready`, `gone`; no open job */
export function fouralinkCanRefresh(view: FouralinkLinkView): boolean {
  if (fouralinkJobIsOpen(view.job)) return false
  return view.state === 'scriptPending' || view.state === 'ready' || view.state === 'gone'
}

/** `DELETE …` is accepted for `failed` and `gone`, no open job */
export function fouralinkCanRemove(view: FouralinkLinkView): boolean {
  if (fouralinkJobIsOpen(view.job)) return false
  return view.state === 'failed' || view.state === 'gone'
}

/** table row action: "วางสคริปต์กลับ" (something removed by a person) or "วางสคริปต์อีกครั้ง" (step 2 never finished) */
export function fouralinkRestoreLabel(view: Pick<FouralinkLinkView, 'state'>): string {
  return view.state === 'scriptPending' ? 'วางสคริปต์อีกครั้ง' : 'วางสคริปต์กลับ'
}

/**
 * FEAT-109 panel button: says what it will put back — "วางสคริปต์กลับ" (ClickButton only) · "วาง Voluum Tracking Script
 * กลับ" (Voluum only) · "วางสคริปต์ทั้งสองกลับ" (both). `scriptPending` keeps "วางสคริปต์อีกครั้ง" (step 2 again: the job
 * writes whatever the field lacks). Nothing to write → "วางสคริปต์กลับ" (the button is disabled then).
 */
export function fouralinkRestorePanelLabel(view: Pick<FouralinkLinkView, 'state' | 'snapshot' | 'trackingDomain'>): string {
  if (view.state === 'scriptPending') return 'วางสคริปต์อีกครั้ง'
  switch (fouralinkRestoreKind(fouralinkRestorePlan(view))) {
    case 'both':
      return 'วางสคริปต์ทั้งสองกลับ'
    case 'voluum':
      return 'วาง Voluum Tracking Script กลับ'
    default:
      return 'วางสคริปต์กลับ'
  }
}

// ── FEAT-109: tracking domain, Voluum tracking script, /click buttons ───────────────────────────────────────────────

export const FOURALINK_VOLUUM_TEXT = {
  // create modal
  domainLabel: 'Tracking domain',
  domainHint: 'ใช้กับปุ่ม สคริปต์ และชุด Voluum ของลิงก์นี้ · เปลี่ยนหลังสร้างไม่ได้',
  domainPlaceholder: 'เลือก tracking domain',
  domainRequired: 'เลือก tracking domain',
  domainLocked: 'โดเมนเดิมของรายการนี้ เปลี่ยนไม่ได้',
  domainsLoading: 'กำลังโหลดรายการ tracking domain…',
  domainsLoadFailed: 'โหลดรายการ tracking domain ไม่สำเร็จ',
  buttonLabel: 'ชื่อปุ่มแรก',
  buttonOptional: '(ไม่บังคับ)',
  buttonHint: 'เว้นว่าง = ไม่สร้างปุ่ม ไปเพิ่มเองใน 4alink โดยใช้ Click URL ด้านล่าง',
  buttonPlaceholder: 'เช่น สมัครเลย',
  buttonTooLong: 'ไม่เกิน 60 ตัวอักษร',
  buttonControl: 'ห้ามมีการขึ้นบรรทัดหรืออักขระพิเศษที่มองไม่เห็น',
  planTitle: 'Apollo จะทำให้',
  plan1: '1. สร้าง bio link เปล่าในบัญชีกลาง',
  plan2: '2. วางสคริปต์ ClickButton ในช่อง Custom JS',
  plan3: '3. ต่อท้าย Voluum Tracking Script ของ',
  plan4: '4. สร้างปุ่มแรก (ถ้ากรอกชื่อ) ปลายทางเป็น Click URL',
  planNote: 'ปุ่ม ธีม และค่าอื่น ไปตั้งเองใน 4alink · ยังไม่ผูก pixel ในขั้นนี้',
  unreadyTitle: 'ยังไม่ได้ตั้งค่า tracking domain / สคริปต์ Voluum',
  unreadyGodLink: 'ไปตั้งค่าที่ Settings → Tracking domains',
  unreadyAdmin: 'ให้ GOD ตั้งค่าก่อน',
  unreadyNoDomain: 'ยังไม่มี tracking domain ที่เลือกได้',
  unreadyNoTemplate: 'ยังไม่ได้บันทึกแม่แบบ Voluum Tracking Script',
  // progress step lines
  stepScriptBoth: 'วางสคริปต์ ClickButton และ Voluum Tracking Script ในช่อง Custom JS',
  stepButton: 'สร้างปุ่มแรกปลายทาง Click URL',
  firstButtonFailed: 'สร้างปุ่มแรกไม่สำเร็จ — เพิ่มปุ่มเองใน 4alink',
  // table / panel
  voluumPrefix: 'Voluum Tracking',
  clickUrlLabel: 'Click URL ของลิงก์นี้:',
  copy: 'คัดลอก',
  copied: 'คัดลอกแล้ว',
  copiedToast: 'คัดลอก Click URL แล้ว',
  copyFailed: 'คัดลอก Click URL ไม่สำเร็จ',
  viaVoluum: 'ผ่าน Voluum',
  notViaVoluum: 'ไม่ผ่าน Voluum',
  restoreNothing: 'สคริปต์ทั้งสองยังอยู่ในลิงก์นี้',
  restoreNotFixable: 'Voluum Tracking Script เป็นของโดเมนอื่นหรือไม่ครบ ระบบไม่วางซ้ำ — แก้ที่ แก้ไข Custom JS',
  // editor
  editorWarning: 'ไม่มี Voluum Tracking Script ของ',
  editorWarningTail: '— คลิกจากหน้านี้จะไม่ถูกส่งเข้า Voluum'
} as const

/** contract §1 `clickUrl(domain)` */
export function fouralinkClickUrl(domain: string | null | undefined): string | null {
  return domain ? `https://${domain}/click` : null
}

/** the row's Click URL: the API's `clickUrl`, else built from the domain */
export function fouralinkRowClickUrl(view: Pick<FouralinkLinkView, 'clickUrl' | 'trackingDomain'>): string | null {
  return view.clickUrl || fouralinkClickUrl(view.trackingDomain)
}

export const FOURALINK_VOLUUM_STATE_TEXT: Record<FouralinkVoluumState, string> = {
  placed: 'วางแล้ว',
  absent: 'ถูกลบออก',
  otherDomain: 'โดเมนไม่ตรง',
  partial: 'ไม่ครบ'
}

export const FOURALINK_VOLUUM_STATE_COLOR: Record<FouralinkVoluumState, BadgeColor> = {
  placed: 'success',
  absent: 'warning',
  otherDomain: 'error',
  partial: 'error'
}

/**
 * The Voluum state to show, or `null` when nothing applies: a row without a tracking domain (FEAT-107), no snapshot,
 * or a snapshot without the key (written before FEAT-109). An unknown state string is passed through (the text map
 * falls back to the raw value).
 */
export function fouralinkVoluumState(view: Pick<FouralinkLinkView, 'trackingDomain' | 'snapshot'>): FouralinkVoluumState | null {
  if (!view.trackingDomain || !view.snapshot?.voluumScript) return null
  return view.snapshot.voluumScript.state as FouralinkVoluumState
}

/** table line under the script badge: "Voluum Tracking · วางแล้ว" */
export function fouralinkVoluumRowText(state: string): string {
  return `${FOURALINK_VOLUUM_TEXT.voluumPrefix} · ${(FOURALINK_VOLUUM_STATE_TEXT as Record<string, string>)[state] ?? state}`
}

export function fouralinkVoluumStateColor(state: string): BadgeColor {
  return (FOURALINK_VOLUUM_STATE_COLOR as Record<string, BadgeColor>)[state] ?? 'neutral'
}

/**
 * panel state line (spec "Link panel → Script card"): `absent` / `otherDomain` (naming the other domain) / `partial` are
 * the spec's texts; `placed` gets a short confirmation. `null` when nothing applies.
 */
export function fouralinkVoluumPanelText(view: Pick<FouralinkLinkView, 'trackingDomain' | 'snapshot'>): string | null {
  const state = fouralinkVoluumState(view)
  if (!state) return null
  switch (state) {
    case 'placed':
      return `Voluum Tracking Script ของ ${view.trackingDomain} วางแล้ว`
    case 'absent':
      return 'Voluum Tracking Script ถูกลบออก'
    case 'otherDomain':
      return `Voluum Tracking Script เป็นของ ${view.snapshot?.voluumScript?.domain || 'โดเมนอื่น'} ไม่ตรงกับลิงก์นี้ — แก้ที่ แก้ไข Custom JS`
    case 'partial':
      return 'Voluum Tracking Script ไม่ครบ — แก้ที่ แก้ไข Custom JS'
    default:
      return `Voluum Tracking Script · ${state}`
  }
}

/** "/click n ปุ่ม" — `null` for a row without a domain or a snapshot without the count */
export function fouralinkClickButtons(view: Pick<FouralinkLinkView, 'trackingDomain' | 'snapshot'>): number | null {
  if (!view.trackingDomain) return null
  const n = view.snapshot?.clickButtons
  return typeof n === 'number' ? n : null
}

export function fouralinkClickButtonsText(n: number): string {
  return `/click ${n} ปุ่ม`
}

/**
 * Addition B: the create body. While the switch is off the keys `trackingDomain` and `buttonText` must not be there at
 * all (the API answers 400 `trackingDisabled` for either, `null` included); while on both are always sent (AC-26).
 */
export function fouralinkCreateBody(input: {
  workspaceId: string
  alias?: string | null
  trackingOn: boolean
  trackingDomain?: string
  buttonText?: string | null
}): FouralinkCreateBody {
  const body: FouralinkCreateBody = { workspaceId: input.workspaceId }
  if (input.trackingOn) {
    body.trackingDomain = input.trackingDomain ?? ''
    body.buttonText = input.buttonText ?? null
  }
  if (input.alias) body.alias = input.alias
  return body
}

/** A8: the last domain an admin chose is kept in this browser, one key per admin id */
export function fouralinkDomainStorageKey(adminId: string | null | undefined): string {
  return `fouralink-tracking-domain:${adminId || 'anon'}`
}

export function fouralinkReadLastDomain(adminId: string | null | undefined): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(fouralinkDomainStorageKey(adminId))
  } catch {
    return null
  }
}

export function fouralinkWriteLastDomain(adminId: string | null | undefined, domain: string): void {
  try {
    if (typeof localStorage !== 'undefined' && domain) localStorage.setItem(fouralinkDomainStorageKey(adminId), domain)
  } catch {
    // storage blocked: the first domain is preselected next time
  }
}

/**
 * The create modal's preselected domain (spec: the last one this admin chose when it is still offered, else the
 * first): `current` wins while it is still offered (a reload of the list keeps the user's choice).
 */
export function fouralinkPickDomain(offered: string[], current: string | null | undefined, last: string | null | undefined): string {
  if (current && offered.includes(current)) return current
  if (last && offered.includes(last)) return last
  return offered[0] ?? ''
}

/** the editor's second warning applies: the row has a domain and the text lacks `https://<domain>/g/.js` */
export function fouralinkMissingVoluumLoader(text: string | null | undefined, domain: string | null | undefined): boolean {
  if (!domain) return false
  return !(text ?? '').includes(`https://${domain}/g/.js`)
}

/** card 1 sentence from the snapshot (spec A6: only a boolean about other code is stored) */
export function fouralinkScriptSentence(view: Pick<FouralinkLinkView, 'state' | 'snapshot'>): string {
  const s = view.snapshot
  if (!s) return view.state === 'creating' ? 'กำลังสร้างลิงก์และวางสคริปต์' : 'ยังไม่ได้อ่านค่าจาก 4alink'
  let first: string
  if (!s.scriptPresent) first = 'ไม่พบสคริปต์ของ Apollo ในช่อง Custom JS แล้ว (ถูกลบออกใน 4alink)'
  else if (s.scriptOnPublicPage) first = 'พบสคริปต์ของ Apollo ในช่อง Custom JS และในหน้าสาธารณะ'
  else first = 'สคริปต์อยู่ในช่อง Custom JS แต่ยังไม่พบในหน้าสาธารณะ'
  return `${first} · Custom JS ${s.otherCustomJs ? 'มีโค้ดอื่นอยู่ด้วย' : 'ไม่มีโค้ดอื่น'}`
}

// ── history (events) ─────────────────────────────────────────────────────────────────────────────────────────────────

const FOUND_ON_REFRESH = '(พบตอนรีเฟรช)'

function list(items: unknown): string[] {
  return Array.isArray(items) ? items.filter((x): x is string => typeof x === 'string') : []
}

/** one Thai sentence per event `type` (contract §2.2 events table); an unknown type prints a generic line */
export function fouralinkEventText(event: FouralinkEvent): string {
  const d = event.detail ?? {}
  switch (event.type) {
    case 'created':
      return d.alias ? `สร้างลิงก์ใน 4alink สำเร็จ (${d.alias})` : 'สร้างลิงก์ใน 4alink สำเร็จ'
    case 'scriptPlaced':
      return 'วางสคริปต์ ClickButton สำเร็จ'
    case 'scriptRestored':
      return 'วางสคริปต์ ClickButton กลับแล้ว'
    case 'scriptRemoved':
      return `ผู้ใช้ลบสคริปต์ ClickButton ออกจาก Custom JS ${FOUND_ON_REFRESH}`
    case 'aliasChanged':
      return `ผู้ใช้เปลี่ยนชื่อ URL จาก ${d.from ?? '—'} เป็น ${d.to ?? '—'} ${FOUND_ON_REFRESH}`
    case 'buttonsChanged': {
      const parts: string[] = []
      const added = list(d.added)
      const removed = list(d.removed)
      const renamed = Array.isArray(d.renamed) ? d.renamed : []
      if (added.length) parts.push(`เพิ่มปุ่ม ${added.join(', ')}`)
      if (removed.length) parts.push(`ลบปุ่ม ${removed.join(', ')}`)
      if (renamed.length) parts.push(`เปลี่ยนชื่อปุ่ม ${renamed.map(r => `${r.from} → ${r.to}`).join(', ')}`)
      const what = parts.length ? parts.join(' · ') : 'แก้ปุ่มบนหน้า'
      const count = typeof d.count === 'number' ? ` · ตอนนี้มี ${d.count} ปุ่ม` : ''
      return `ผู้ใช้${what}${count} ${FOUND_ON_REFRESH}`
    }
    case 'pixelsChanged': {
      const parts: string[] = []
      const added = list(d.added)
      const removed = list(d.removed)
      if (added.length) parts.push(`ติ๊ก pixel ${added.join(', ')}`)
      if (removed.length) parts.push(`เอา pixel ${removed.join(', ')} ออก`)
      const what = parts.length ? parts.join(' · ') : 'เปลี่ยน pixel ที่ติ๊ก'
      const count = typeof d.count === 'number' ? ` · ตอนนี้มี ${d.count} pixel` : ''
      return `ผู้ใช้${what}${count} ${FOUND_ON_REFRESH}`
    }
    case 'gone':
      return 'ไม่พบลิงก์นี้ใน 4alink แล้ว'
    case 'failed':
      return `งานไม่สำเร็จ: ${fouralinkErrorText(d.code)}`
    case 'customJsEdited': {
      const by = d.by?.name ? `แก้ Custom JS โดย ${d.by.name}` : 'แก้ Custom JS'
      const parts = [by]
      if (d.scriptPresentBefore === true && d.scriptPresentAfter === false) parts.push(FOURALINK_CUSTOM_JS_TEXT.historyMarkerRemoved)
      if (d.scriptPresentBefore === false && d.scriptPresentAfter === true) parts.push(FOURALINK_CUSTOM_JS_TEXT.historyMarkerAdded)
      const vb = d.voluumStateBefore
      const va = d.voluumStateAfter
      if (vb && va && vb !== va) parts.push(va === 'placed' ? 'ใส่ Voluum Tracking Script' : `Voluum Tracking Script ${(FOURALINK_VOLUUM_STATE_TEXT as Record<string, string>)[va] ?? va}`)
      return parts.join(' · ')
    }
    case 'customJsChanged':
      return 'Custom JS ถูกแก้ใน 4alink'
    // FEAT-109 §4.1
    case 'voluumScriptPlaced':
      return `วาง Voluum Tracking Script ของ ${d.domain ?? '—'}`
    case 'voluumScriptRestored':
      return 'วาง Voluum Tracking Script กลับ'
    case 'firstButtonCreated':
      return `สร้างปุ่ม ${d.text ?? '—'} ปลายทาง /click`
    case 'firstButtonFailed':
      return d.code ? `สร้างปุ่มแรกไม่สำเร็จ: ${fouralinkErrorText(d.code)}` : 'สร้างปุ่มแรกไม่สำเร็จ'
    case 'voluumScriptRemoved':
      return 'Voluum Tracking Script ถูกลบออก'
    case 'voluumScriptDomainChanged':
      return `Voluum Tracking Script ถูกเปลี่ยนเป็น ${d.domain ?? '—'}`
    case 'voluumScriptPartial':
      return 'Voluum Tracking Script ไม่ครบ'
    case 'clickButtonAdded':
      return `ปุ่มผ่าน /click เพิ่มเป็น ${typeof d.count === 'number' ? d.count : '—'} ปุ่ม`
    case 'clickButtonRemoved':
      return `ปุ่มผ่าน /click เหลือ ${typeof d.count === 'number' ? d.count : '—'} ปุ่ม`
    default:
      return 'มีการเปลี่ยนแปลง'
  }
}

/** newest first, for the "ประวัติ" card */
export function fouralinkEventsNewestFirst(events: FouralinkEvent[] | null | undefined): FouralinkEvent[] {
  return [...(events ?? [])].reverse()
}

// ── time ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

const BKK = 'Asia/Bangkok'

/** "8 ธ.ค. 21:40" (Bangkok time) */
export function fouralinkDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: BKK })
}

/** "7 ม.ค." (Bangkok date) */
export function fouralinkDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', timeZone: BKK })
}

/** "21:40" (Bangkok time) */
export function fouralinkTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: BKK })
}

/** "เมื่อสักครู่" · "5 นาทีที่แล้ว" · "2 ชม.ที่แล้ว" · "เมื่อวาน" · "3 วันที่แล้ว"; `—` for null */
export function fouralinkAgo(iso: string | null | undefined, nowMs: number): string {
  if (!iso) return '—'
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return '—'
  const minutes = Math.floor(Math.max(0, nowMs - t) / 60_000)
  if (minutes < 1) return 'เมื่อสักครู่'
  if (minutes < 60) return `${minutes} นาทีที่แล้ว`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} ชม.ที่แล้ว`
  const days = Math.floor(hours / 24)
  if (days === 1) return 'เมื่อวาน'
  return `${days} วันที่แล้ว`
}

// ── request failures ─────────────────────────────────────────────────────────────────────────────────────────────────

export interface FouralinkFailure {
  status: number | undefined
  body: Partial<FouralinkErrorBody> | undefined
  /** Thai sentence for a toast or an alert */
  message: string
}

/** status + body + one Thai sentence for a failed request (409 reason, 502, 503, 404, 403, 400 issue, else the fallback) */
export function fouralinkFailure(e: unknown, fallback: string): FouralinkFailure {
  const err = e as FetchError<Partial<FouralinkErrorBody>>
  const status = err.response?.status ?? err.statusCode
  const body = err.data ?? undefined
  let message: string | undefined
  if (status === 409 && body?.reason) {
    message = FOURALINK_CONFLICT_TEXT[body.reason]
    if (body.reason === 'loginBudget' && body.nextAttemptAt) message = `${message} ล็อกอินได้อีกครั้งหลัง ${fouralinkDateTime(body.nextAttemptAt)}`
    if (body.reason === 'accountNotReady' && body.status) message = `${message} (สถานะ: ${fouralinkAccountStatusText(body.status)})`
  }
  if (!message && status === 502 && body?.error === 'profileProvisionFailed') message = FOURALINK_ERROR_TEXT.profileProvisionFailed
  if (!message && status === 503 && body?.error === 'encryptionUnavailable') message = 'ระบบยังไม่ได้ตั้งค่ากุญแจเข้ารหัส บันทึกรหัสผ่านไม่ได้ แจ้งผู้ดูแลระบบ'
  if (!message && status === 404) message = 'ไม่พบรายการนี้ หรือคุณไม่มีสิทธิ์ใน workspace นี้'
  if (!message && status === 403) message = 'คุณไม่มีสิทธิ์ใช้งานส่วนนี้'
  if (!message && status === 400 && body?.reason) message = FOURALINK_VALIDATION_REASON_TEXT[body.reason]
  if (!message && status === 400) message = body?.issues?.[0]?.message
  return { status, body, message: message ?? fallback }
}

// ── Custom JS: script list, viewer, editor (v1.3 §9, spec "Addition A2") ───────────────────────────────────────────

/** FEAT-107 read limit on the normalised text: above it the API does not keep the text (`customJsTooLong: true`) */
export const FOURALINK_CUSTOM_JS_MAX = 100_000
/** FEAT-109 (H11, contract §1 `CUSTOM_JS_WRITE_MAX`): no Apollo writer puts a text with counted length `C` above this */
export const FOURALINK_CUSTOM_JS_WRITE_MAX = 8192
/** Apollo's opening marker (spec "Apollo's script block"); `GET /fouralink-links/script` → `marker` is preferred when loaded */
export const FOURALINK_MARKER = '/* apollo:clickbutton */'

export const FOURALINK_CUSTOM_JS_TEXT = {
  listTitle: 'สคริปต์ในช่อง Custom JS',
  empty: 'ช่อง Custom JS ว่าง',
  unknown: 'ยังไม่ได้อ่านโค้ด กด \'อ่านค่าใหม่\'',
  tooLong: 'ช่อง Custom JS ยาวเกิน 100,000 ตัวอักษร ระบบไม่ได้เก็บโค้ดไว้ จึงแสดงและแก้จาก Apollo ไม่ได้ แก้ได้ใน 4alink เท่านั้น',
  loading: 'กำลังโหลดโค้ด…',
  loadFailed: 'โหลดโค้ด Custom JS ไม่สำเร็จ',
  listCapped: 'แสดง 50 ส่วนแรกเท่านั้น',
  refresh: 'อ่านค่าใหม่',
  edit: 'แก้ไข Custom JS',
  saving: 'กำลังบันทึก Custom JS',
  // editor
  modalTitle: 'แก้ไข Custom JS',
  modalNote: 'โค้ดนี้จะแทนที่ช่อง Custom JS ทั้งช่องใน 4alink และทำงานบนหน้าสาธารณะของลิงก์ ระบบไม่ตรวจหรือแก้โค้ดให้',
  markerMissing: 'ไม่มีสคริปต์ ClickButton ของ Apollo — การกดปุ่มในหน้านี้จะไม่ถูกนับ',
  insertScript: 'ใส่สคริปต์ ClickButton',
  overLimit: 'ยาวเกิน 8,192 ตัวอักษร (ขึ้นบรรทัดนับเป็น 2) บันทึกไม่ได้ ต้องลดให้ไม่เกินก่อน',
  countUnit: 'ตัวอักษร (ขึ้นบรรทัดนับเป็น 2)',
  save: 'บันทึก',
  cancel: 'ยกเลิก',
  confirmNoMarker: 'บันทึกโดยไม่มีสคริปต์ ClickButton?',
  confirmNoMarkerHint: 'การกดปุ่มบนหน้านี้จะไม่ถูกนับเป็น ClickButton จนกว่าจะวางสคริปต์กลับ',
  confirmNoMarkerYes: 'บันทึกโดยไม่มีสคริปต์',
  confirmNoMarkerNo: 'กลับไปแก้',
  confirmDiscard: 'ทิ้งการแก้ไขที่ยังไม่ได้บันทึก?',
  confirmDiscardYes: 'ทิ้งการแก้ไข',
  confirmDiscardNo: 'แก้ต่อ',
  saveFailed: 'บันทึก Custom JS ไม่สำเร็จ',
  scriptLoadFailed: 'โหลดสคริปต์ ClickButton ไม่สำเร็จ',
  keptText: 'ข้อความที่พิมพ์ไว้ยังอยู่ในกล่อง คัดลอกเก็บไว้ได้',
  // results
  requested: 'สั่งบันทึก Custom JS แล้ว',
  done: 'บันทึก Custom JS แล้ว',
  failed: 'บันทึก Custom JS ไม่สำเร็จ',
  historyMarkerRemoved: 'เอาสคริปต์ ClickButton ออก',
  historyMarkerAdded: 'ใส่สคริปต์ ClickButton'
} as const

/** contract §9.1 `N(text)`: CRLF → LF, then trim — the rule the API hashes, counts and compares with */
export function fouralinkNormalizeCustomJs(text: string | null | undefined): string {
  return (text ?? '').replace(/\r\n/g, '\n').trim()
}

/** characters of the normalised text (UTF-16 units, as `String.length` on the API) — the read-side size */
export function fouralinkCustomJsCount(text: string | null | undefined): number {
  return fouralinkNormalizeCustomJs(text).length
}

/**
 * FEAT-109 contract §1 `C(text)`: the counted length = `N(text).length` + the number of `\n` in `N(text)` (every line end
 * counts 2). The editor's counter and its limit use this, exactly as the API's write check does.
 */
export function fouralinkCustomJsCounted(text: string | null | undefined): number {
  const n = fouralinkNormalizeCustomJs(text)
  let breaks = 0
  for (let i = n.indexOf('\n'); i !== -1; i = n.indexOf('\n', i + 1)) breaks++
  return n.length + breaks
}

/** the text cannot be saved: counted length above the write limit (`customJsMax` of `GET …/script`, default 8,192) */
export function fouralinkCustomJsOverLimit(text: string | null | undefined, max: number = FOURALINK_CUSTOM_JS_WRITE_MAX): boolean {
  return fouralinkCustomJsCounted(text) > max
}

/** "Script present" = the text contains Apollo's opening marker (spec "Apollo's script block") */
export function fouralinkHasMarker(text: string | null | undefined, marker: string = FOURALINK_MARKER): boolean {
  return !!marker && (text ?? '').includes(marker)
}

/**
 * "ใส่สคริปต์ ClickButton": append `block` after a newline when the text is not empty, and only when the marker is
 * absent (the same rule as the API's restore). Trailing whitespace before the block is dropped so no blank line piles up.
 */
export function fouralinkAppendBlock(text: string, block: string, marker: string = FOURALINK_MARKER): string {
  if (fouralinkHasMarker(text, marker)) return text
  const base = text.replace(/\s+$/, '')
  return base ? `${base}\n${block}` : block
}

/** the editor's text differs from the one it was opened with — compared normalised, as the API does */
export function fouralinkCustomJsDirty(text: string, original: string): boolean {
  return fouralinkNormalizeCustomJs(text) !== fouralinkNormalizeCustomJs(original)
}

export type FouralinkSaveBlock = 'submitting' | 'unchanged' | 'overLimit'

/** why "บันทึก" is disabled, `null` = enabled */
export function fouralinkCustomJsSaveBlock(
  text: string,
  original: string,
  submitting: boolean,
  max: number = FOURALINK_CUSTOM_JS_WRITE_MAX
): FouralinkSaveBlock | null {
  if (submitting) return 'submitting'
  if (fouralinkCustomJsOverLimit(text, max)) return 'overLimit'
  if (!fouralinkCustomJsDirty(text, original)) return 'unchanged'
  return null
}

/**
 * What the snapshot says about the field's text:
 *   - `unknown`: no snapshot, or read before v1.3 / an API without the keys (`customJsHash` null or missing);
 *   - `tooLong`: longer than 100,000 characters, not kept;
 *   - `notLoaded`: the hash is known but the text is not in this view (a list answer) — the panel reads the detail;
 *   - `empty` / `text`: the text is here.
 */
export type FouralinkCustomJsStatus = 'unknown' | 'tooLong' | 'notLoaded' | 'empty' | 'text'

export function fouralinkCustomJsStatus(snapshot: Partial<FouralinkSnapshot> | null | undefined): FouralinkCustomJsStatus {
  if (!snapshot) return 'unknown'
  if (snapshot.customJsTooLong === true) return 'tooLong'
  if (typeof snapshot.customJs === 'string') return snapshot.customJs.trim() ? 'text' : 'empty'
  if (snapshot.customJsHash) return 'notLoaded'
  return 'unknown'
}

/**
 * Keep the text a detail answer brought when a later list answer (always `customJs: null`) replaces the view and the
 * hash says it is the same text. Any other case returns `next` unchanged.
 */
export function fouralinkKeepCustomJs(next: FouralinkLinkView, prev: FouralinkLinkView | null | undefined): FouralinkLinkView {
  const n = next.snapshot
  const p = prev?.snapshot
  if (!n || !p) return next
  if (typeof n.customJs === 'string' || n.customJsTooLong === true || !n.customJsHash) return next
  if (typeof p.customJs !== 'string' || p.customJsHash !== n.customJsHash) return next
  return { ...next, snapshot: { ...n, customJs: p.customJs } }
}

/**
 * "แก้ไข Custom JS" is shown (spec A2 "UI"; GOD / Admin = everyone who can open the page): state `ready` /
 * `scriptPending` with a `linkId`; no open job and no failed job still waiting for its outcome; no request of this row in
 * flight; the account usable (not `notConfigured` / `badCredentials` / `blocked`, the API would answer `accountNotReady`);
 * and the text plus its hash are here (unknown, too long or not loaded yet → no button). Mirrors the 409s of §9.2.
 */
export function fouralinkCanEditCustomJs(
  view: FouralinkLinkView,
  account: Pick<FouralinkAccountView, 'status'> | null | undefined,
  requestInFlight = false
): boolean {
  if (requestInFlight) return false
  if (view.state !== 'ready' && view.state !== 'scriptPending') return false
  if (!view.linkId) return false
  if (fouralinkJobIsOpen(view.job) || fouralinkLinkAwaitsOutcome(view)) return false
  if (fouralinkCreateBlockedReason(account ?? null)) return false
  const status = fouralinkCustomJsStatus(view.snapshot)
  if (status !== 'text' && status !== 'empty') return false
  return !!view.snapshot?.customJsHash
}

/** one line of the script list (spec A2 "UI") */
export function fouralinkScriptPieceText(piece: Pick<FouralinkScriptPiece, 'kind' | 'src' | 'lines'>): string {
  const lines = `${typeof piece.lines === 'number' ? piece.lines : '—'} บรรทัด`
  switch (piece.kind) {
    case 'apollo':
      return 'ClickButton ของ Apollo'
    case 'voluum':
      return `Voluum Tracking Script · ${piece.src || '—'}`
    case 'external':
      return `สคริปต์ภายนอก · ${piece.src || '—'}`
    case 'inline':
      return `สคริปต์ในหน้า · ${lines}`
    default:
      return `โค้ดอื่น · ${lines}`
  }
}

/** "1,234" */
export function fouralinkNumber(n: number): string {
  return n.toLocaleString('en-US')
}
