/**
 * FEAT-110 — Thai texts and pure helpers of `/voluum` (spec "UI behaviour (BO)", api-contract.md v1 §2–§4, §7).
 * The API sends codes (`status`, `state`, `job.step`, 409 `reason`, `lastError.code`, event `type`); every sentence the
 * user reads lives here, and every map has a fallback so an unknown code still prints something sensible.
 * Only type imports (and the date helper of `fouralink.ts`, itself pure) — unit-tested under `tests/unit/voluum.test.ts`.
 */
import type { FetchError } from 'ofetch'
import type {
  TrackingSetEvent,
  TrackingSetView,
  VoluumAccountView,
  VoluumErrorBody,
  VoluumErrorCode,
  VoluumJobView,
  VoluumLastError,
  VoluumUsableLink
} from '#shared/types/voluum'
import { fouralinkDateTime } from './fouralink'

type BadgeColor = 'success' | 'info' | 'warning' | 'error' | 'neutral'

/** rows per page of `GET /tracking-sets` (spec: server pagination 50) */
export const VOLUUM_LIST_LIMIT = 50
export const VOLUUM_SEARCH_DEBOUNCE_MS = 300
/** contract §3: the account's Voluum workspace when nothing else is typed */
export const VOLUUM_DEFAULT_WORKSPACE = 'Initial (default)'
export const VOLUUM_WORKSPACE_MAX = 80
export const VOLUUM_NAME_MAX = 60
/** contract §4 `POST /tracking-sets` name rule (after trim + collapsing inner spaces) */
export const VOLUUM_NAME_RE = /^[A-Za-z0-9ก-๙_.()\- ]+$/

export const VOLUUM_TEXT = {
  title: 'Voluum',
  subtitle: 'สร้าง traffic source และ lander ใน Voluum ให้ลิงก์ 4alink หนึ่งตัว',
  createOpen: '+ สร้างชุด Voluum',
  empty: 'ยังไม่มีชุด Voluum',
  noMatch: 'ไม่พบชุดที่ตรงกับคำค้นหรือ workspace ที่เลือก',
  loadFailed: 'โหลดรายการชุด Voluum ไม่สำเร็จ',
  accountLoadFailed: 'โหลดสถานะบัญชี Voluum ไม่สำเร็จ',
  retry: 'ลองใหม่',
  searchPlaceholder: 'ค้นหาชื่อชุดหรือลิงก์',
  allWorkspaces: 'ทุก workspace',
  // account strip (spec table)
  adminNote: 'ให้ GOD ตั้งค่า',
  setup: 'ตั้งค่าบัญชี Voluum',
  check: 'ตรวจ session',
  edit: 'แก้ไข',
  lineNotConfigured: 'ยังไม่มีเบราว์เซอร์กลางของ Voluum',
  // create modal (spec)
  createTitle: 'สร้างชุด Voluum',
  linkLabel: 'ลิงก์ 4alink',
  linkPlaceholder: 'เลือกลิงก์ 4alink',
  linksLoading: 'กำลังโหลดลิงก์…',
  linksLoadFailed: 'โหลดรายการลิงก์ 4alink ไม่สำเร็จ',
  noUsableLinks: 'ยังไม่มีลิงก์ 4alink ที่ใช้สร้างชุดได้ (ต้องพร้อมใช้งาน มี tracking domain และยังไม่มีชุด)',
  domainLine: 'Tracking domain ของลิงก์นี้:',
  readyOk: 'ปุ่มและสคริปต์พร้อมแล้ว',
  nameLabel: 'ชื่อชุด',
  nameHint: 'ใช้ตั้งชื่อ traffic source และ lander',
  planNote: 'offer และ campaign จะเพิ่มในขั้นถัดไป',
  planTsDetail: 'template TikTok · var1–var8 · THB · postback ปิดไว้ก่อน',
  planLanderDetail: 'แล้วกด Verify lander',
  submit: 'สร้างชุด',
  cancel: 'ยกเลิก',
  // table (spec)
  nextLanderReady: 'รอ offer + campaign (F3)',
  resume: 'ทำต่อ',
  /** title of a refused resume (toast, and the panel's `vl-panel-resume-error`) */
  resumeRefused: 'ทำต่อไม่ได้',
  // panel (spec)
  tsDetail: 'var1–var8 · THB · postback ปิด',
  remove: 'ลบแถวนี้',
  removeConfirm: 'ยืนยันลบแถวนี้',
  removeNote: 'ชุดนี้ยังไม่มีอะไรใน Voluum การลบนี้เอาแถวออกจาก Apollo เท่านั้น ไม่ส่งคำสั่งใดไปที่ Voluum และย้อนกลับไม่ได้',
  copy: 'คัดลอก',
  copied: 'คัดลอกแล้ว',
  copyFailed: 'คัดลอกไม่สำเร็จ',
  pollTimeout: 'ยังไม่เสร็จหลังรอ 15 นาที หยุดติดตามแล้ว ลองโหลดหน้าใหม่ภายหลัง',
  outcomeTimeout: 'งานจบแล้ว แต่ผลยังไม่ขึ้นหลังรอ 90 วินาที หยุดติดตามแล้ว ลองโหลดหน้าใหม่ภายหลัง',
  awaitingOutcome: 'งานจบแล้ว กำลังรอผลล่าสุด'
} as const

// ── account ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** spec "Account strip" badge texts */
export const VOLUUM_ACCOUNT_STATUS_TEXT: Record<string, string> = {
  notConfigured: 'ยังไม่ได้ตั้งค่า',
  needsLogin: 'ต้องเข้าสู่ระบบ',
  checking: 'กำลังตรวจ',
  connected: 'เชื่อมต่ออยู่',
  error: 'ตรวจไม่สำเร็จ'
}

/** spec: เทา · เหลือง · น้ำเงิน · เขียว · แดง */
export const VOLUUM_ACCOUNT_STATUS_COLOR: Record<string, BadgeColor> = {
  notConfigured: 'neutral',
  needsLogin: 'warning',
  checking: 'info',
  connected: 'success',
  error: 'error'
}

export function voluumAccountStatusText(status: string | null | undefined): string {
  return (status && VOLUUM_ACCOUNT_STATUS_TEXT[status]) || (status ?? '—')
}

export function voluumAccountStatusColor(status: string | null | undefined): BadgeColor {
  return (status && VOLUUM_ACCOUNT_STATUS_COLOR[status]) || 'neutral'
}

/** the profile name a person opens in AdsPower; a generic phrase while it is unknown */
export function voluumProfileName(account: Pick<VoluumAccountView, 'browserProfile'> | null | undefined): string {
  return account?.browserProfile?.name || 'กลางของ Voluum'
}

/**
 * The error the account strip shows: **`lastError`, only while the status is `error`** — the reason of the standing
 * status. A session check that failed without a verdict (it never read the panel) leaves the status and, since
 * contract v1.4 R13, `lastError` too: it writes `checkError`, which the strip never shows — a `connected` / `needsLogin`
 * strip keeps its own line (no red line, no `data-code`), an `error` strip keeps the reason of its `error`. Why that
 * check failed is said once, by its end toast (`voluumCheckEnd`). (v1.3 R3 wrote that reason into `lastError`; the
 * status condition here is what kept it out of a `connected` strip then, and it stays.)
 */
export function voluumAccountShownError(account: Pick<VoluumAccountView, 'status' | 'lastError'> | null | undefined): VoluumLastError | null {
  return account?.status === 'error' ? account.lastError ?? null : null
}

/** spec "Account strip" line, per status (the status alone picks the line — `voluumAccountShownError`) */
export function voluumAccountLine(account: VoluumAccountView): string {
  switch (account.status) {
    case 'notConfigured':
      return VOLUUM_TEXT.lineNotConfigured
    case 'needsLogin':
      return `เปิดโปรไฟล์ ${voluumProfileName(account)} ใน AdsPower ของคุณ แล้วเข้าสู่ระบบ panel.voluum.com จากนั้นปิดโปรไฟล์และกด “ตรวจ session”`
    case 'checking':
      return voluumJobProgressText(account.job)
    case 'connected':
      return `บัญชีกลาง Voluum · workspace ${account.voluumWorkspace ?? VOLUUM_DEFAULT_WORKSPACE} · ตรวจล่าสุด ${fouralinkDateTime(account.sessionCheckedAt)}`
    case 'error':
      return voluumErrorText(voluumAccountShownError(account), { profileName: voluumProfileName(account), voluumWorkspace: account.voluumWorkspace })
    default:
      return voluumAccountStatusText(account.status)
  }
}

/** GOD actions of the strip: setup while not configured, check + edit for the stored statuses, none while checking */
export function voluumAccountActions(status: string | null | undefined): Array<'setup' | 'check' | 'edit'> {
  if (status === 'notConfigured') return ['setup']
  if (status === 'needsLogin' || status === 'connected' || status === 'error') return ['check', 'edit']
  return []
}

/** spec "the button is disabled with a reason line when the account is not `connected`"; `null` = allowed */
export function voluumCreateBlockedReason(account: Pick<VoluumAccountView, 'status'> | null | undefined): string | null {
  if (!account) return null // unread account: the API decides (409 `accountNotReady`)
  if (account.status === 'connected') return null
  return `บัญชี Voluum ยังไม่พร้อม — ${voluumAccountStatusText(account.status)}`
}

// ── jobs ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

export function voluumJobIsOpen(job: Pick<VoluumJobView, 'status'> | null | undefined): boolean {
  const s = job?.status
  return s === 'pending' || s === 'waiting' || s === 'active'
}

/** the account is followed while its check job is open (`checking` is the API's word for exactly that) */
export function voluumAccountNeedsPoll(view: Pick<VoluumAccountView, 'status' | 'job'>): boolean {
  return view.status === 'checking' || voluumJobIsOpen(view.job)
}

// ── answer ordering (contract v1.3 R10) ──────────────────────────────────────────────────────────────────────────────

/**
 * R10 — which of two answers about the same row is newer is decided by **the BO's own request order**, never by a time
 * the server sent. `updatedAt` (like `lastError.at`, `job.queuedAt`, `job.finishedAt`) is stamped by different hosts —
 * the API for create / resume / check, a worker node for a job's outcome — whose clocks may differ by seconds: ordered
 * by it, a genuinely newer view was thrown away (T20's `voluumViewIsOlder`, removed).
 *
 * One counter per page. A request takes the next number **when it is sent** (`sent()`). Per row (a set id, the
 * account) the order keeps one floor:
 *   - the highest request number whose answer was applied to the row (`applied()`), or
 *   - the number taken when the user's last action on the row was accepted (`acted()` — create / resume / check /
 *     account save: the 202 / 200 is in hand, so the server made that change before every request sent from now on,
 *     and a request sent earlier may or may not have seen it).
 * An answer whose number is below the row's floor is ignored (`accepts()`): it was asked before something the row
 * already shows. Numbers are only ever compared with numbers of the same page; nothing here reads a clock.
 */
export interface VoluumRequestOrder {
  /** the number of a request — take it when the request is sent, not when its answer arrives */
  sent: () => number
  /** `false` = the answer of request `seq` is older than what row `key` already shows */
  accepts: (key: string, seq: number) => boolean
  /** the answer of request `seq` was stored for row `key` */
  applied: (key: string, seq: number) => void
  /** the user's action on row `key` was accepted just now: every request sent before this moment is stale for it */
  acted: (key: string) => number
}

export function voluumRequestOrder(): VoluumRequestOrder {
  let last = 0
  const floor = new Map<string, number>()
  return {
    sent: () => ++last,
    accepts: (key, seq) => seq >= (floor.get(key) ?? 0),
    applied: (key, seq) => {
      if (seq > (floor.get(key) ?? 0)) floor.set(key, seq)
    },
    acted: (key) => {
      const seq = ++last
      floor.set(key, seq)
      return seq
    }
  }
}

/**
 * The poll engine (`useMssgPoll`, shared, not edited) hands its handlers only the answer. `read` numbers a request
 * when it is sent and remembers the number by the answer object; `seq` gives it back in `onUpdate` / `onEnd`.
 */
export function voluumNumberedReads(sent: () => number) {
  const numbers = new WeakMap<object, number>()
  return {
    read: async <T extends object>(request: () => Promise<T>): Promise<T> => {
      const seq = sent()
      const view = await request()
      if (view && typeof view === 'object') numbers.set(view, seq)
      return view
    },
    /** 0 (older than every numbered request) for an object that did not come through `read` */
    seq: (view: object): number => numbers.get(view) ?? 0
  }
}

/**
 * How far a row got **with the job its view shows**: `0` the job is open · `1` the job is over and its outcome is not
 * in the view yet · `2` settled. For one job id this only ever goes up — the facts behind it are the API's own
 * (read in `apollo-api/src/voluum`): a job that is over never opens again (`waiting → pending` stays among the open
 * statuses), a resume / a new check is a new job id written together with `creating`, and an outcome once written is
 * not unwritten.
 */
export type VoluumStage = 0 | 1 | 2

type StageJob = Pick<VoluumJobView, 'id' | 'status'>

/**
 * The one thing about two views of a row that needs neither a clock nor an order: **the same job at an earlier
 * stage is the older picture**, whatever its request number — two reads in flight together can be served in the other
 * order (the later-sent one before a change, the earlier-sent one after it). Another job id proves nothing here: the
 * request order decides.
 */
export function voluumStageWentBack(
  prev: { job: StageJob | null | undefined, stage: VoluumStage },
  next: { job: StageJob | null | undefined, stage: VoluumStage }
): boolean {
  return !!prev.job?.id && prev.job.id === next.job?.id && next.stage < prev.stage
}

type SetStageView = Pick<TrackingSetView, 'state' | 'job'>

/** `0` job `pending|waiting|active` · `1` job over, row still `creating` (outcome not written) · `2` `failed` / `landerReady` */
export function voluumSetStage(view: SetStageView): VoluumStage {
  if (voluumJobIsOpen(view.job)) return 0
  return view.state === 'creating' ? 1 : 2
}

/** `next` shows the stored view's job at an earlier stage (re-opened, or its written outcome missing again) */
export function voluumSetWentBack(prev: SetStageView | null | undefined, next: SetStageView): boolean {
  return !!prev && voluumStageWentBack({ job: prev.job, stage: voluumSetStage(prev) }, { job: next.job, stage: voluumSetStage(next) })
}

/**
 * R10 — may the answer of request `seq` replace the stored view `prev` of this set? Recorded as applied when yes.
 * `/voluum` reads one set through several readers (list, poll, panel detail, re-read after a 409) whose answers land
 * in any order; an older one must not overwrite a newer one (it would re-open a finished set and fire its end twice,
 * or hide a resumed job behind the previous job's end). Older = asked before something the row already shows
 * (`VoluumRequestOrder`), or the same job at an earlier stage. Without a stored view there is nothing to be older than.
 */
export function voluumSetAnswerApplies(
  order: VoluumRequestOrder,
  seq: number,
  prev: SetStageView | null | undefined,
  next: SetStageView & Pick<TrackingSetView, 'id'>
): boolean {
  if (prev && (!order.accepts(next.id, seq) || voluumSetWentBack(prev, next))) return false
  order.applied(next.id, seq)
  return true
}

// ── session check: its outcome and its end toast ─────────────────────────────────────────────────────────────────────

/**
 * What the account's `lastError` was in the **last view that still showed the check job open** (the 202 of "ตรวจ session",
 * or the first `checking` view of a check started elsewhere, then refreshed by every later stored view of the same job
 * while it is still open — `voluumCheckBasisNext`). "Was this error written by the check's end?" is answered against it
 * by inequality of the API's own value — not by comparing an error's `at` (the outcome writer's clock) with
 * `job.queuedAt` (the API's clock), which T20 did. Why the last open view and not the first (T30, fourth review): the API
 * marks a check job `failed` **first** and writes the account after, so whatever `lastError` the account got while the
 * check was still open is not the check's — typically a `voluumSetCreate` job that failed on the same central profile
 * while the check was queued (it rewrites `lastError` and the status). It belongs to the baseline, not to the check.
 *
 * (T30 also dropped the `checkError` half of the basis: the API clears `checkError` in the very update that binds the new
 * `jobId`, so no view of a new check job ever carries an earlier check's `checkError`.)
 */
export interface VoluumCheckBasis {
  jobId: string
  /** `voluumErrorToken` of the `lastError` in the last view that showed this job open */
  lastError: string
}

type CheckView = Pick<VoluumAccountView, 'job' | 'lastError'> & { checkError?: VoluumLastError | null }

function voluumErrorToken(e: VoluumLastError | null | undefined): string {
  return e ? `${e.code}\n${e.at}` : ''
}

/**
 * the basis after one more stored view of the account: taken at a job's first open view; while that job is still open
 * each stored view moves the baseline to its `lastError` (the same object when nothing moved); once the job is over it
 * is kept as it was. Another job → a new basis, or `null` when that job was never seen open.
 */
export function voluumCheckBasisNext(basis: VoluumCheckBasis | null, view: CheckView): VoluumCheckBasis | null {
  const job = view.job
  if (!job) return null
  const lastError = voluumErrorToken(view.lastError)
  if (basis?.jobId === job.id) return voluumJobIsOpen(job) && basis.lastError !== lastError ? { jobId: job.id, lastError } : basis
  return voluumJobIsOpen(job) ? { jobId: job.id, lastError } : null
}

/**
 * `true` / `false` = the view's `lastError` differs / does not differ from the one in the last view that showed the job
 * open — i.e. it was written after the job ended (the verdict of a check that read the page); `null` = that job was
 * never seen open
 */
export function voluumCheckErrorIsNew(view: CheckView, basis: VoluumCheckBasis | null | undefined): boolean | null {
  const job = view.job
  if (!job || !basis || basis.jobId !== job.id) return null
  return voluumErrorToken(view.lastError) !== basis.lastError
}

/**
 * contract v1.4 R13 — the view's `checkError` when it is **this check's**: the check job is `failed` and the field is
 * set. The API clears `checkError` in the same conditional update that binds the check's `jobId`, so a view of this job
 * never carries an earlier check's. `null` = none (a check that ended with a verdict, one whose outcome is not written
 * yet, a cancelled / completed one, an API without the field).
 */
export function voluumCheckOwnError(view: CheckView): VoluumLastError | null {
  const e = view.checkError
  return e && view.job?.status === 'failed' ? e : null
}

/**
 * How long the account loop keeps reading after its check job turned `failed` while the job's outcome is not in the
 * view. The API marks the job `failed` first and writes the account a moment after — `checkError` for a check that
 * ended without a verdict (R13), the status and `lastError` for one that read the panel. A loop that stopped on the
 * job's end alone could stop between the two writes: a toast without the reason and a strip that keeps the status of
 * before the check.
 */
export const VOLUUM_CHECK_OUTCOME_WAIT_MS = 10_000

/**
 * a failed check whose outcome is not in the view yet: neither its own `checkError` (no verdict) nor a `lastError`
 * written after the job's last open view (verdict). The end is the check job's own end plus what the check wrote: a
 * `lastError` that another job rewrote while this check was open is in the baseline and neither ends the wait nor says
 * why the check ended. A `cancelled` check writes nothing, a completed one wrote the account before it completed —
 * neither waits.
 */
export function voluumCheckAwaitsOutcome(view: CheckView, basis: VoluumCheckBasis | null | undefined): boolean {
  return view.job?.status === 'failed' && !voluumCheckOwnError(view) && voluumCheckErrorIsNew(view, basis) === false
}

/** `awaitOutcome` of the account loop (`useMssgPoll`): bounded; when it runs out the loop ends with what it has */
export function voluumCheckOutcomeWait(view: CheckView, basis: VoluumCheckBasis | null | undefined): { maxMs: number, onExpiry: 'end' } | null {
  return voluumCheckAwaitsOutcome(view, basis) ? { maxMs: VOLUUM_CHECK_OUTCOME_WAIT_MS, onExpiry: 'end' } : null
}

/** `0` the check job is open · `1` it `failed` and its outcome (`checkError` or `lastError`) is not in the view yet · `2` settled */
export function voluumAccountStage(view: CheckView, basis: VoluumCheckBasis | null | undefined): VoluumStage {
  if (voluumJobIsOpen(view.job)) return 0
  return voluumCheckAwaitsOutcome(view, basis) ? 1 : 2
}

/** `next` shows the stored view's check job at an earlier stage (running again, or its written outcome missing again) */
export function voluumAccountWentBack(prev: CheckView | null | undefined, next: CheckView, basis: VoluumCheckBasis | null | undefined): boolean {
  return !!prev && voluumStageWentBack({ job: prev.job, stage: voluumAccountStage(prev, basis) }, { job: next.job, stage: voluumAccountStage(next, basis) })
}

/** the line of a check that ended without a reason of its own */
export const VOLUUM_CHECK_FAILED_TEXT = 'ตรวจ session ไม่สำเร็จ ลองใหม่อีกครั้ง'

export interface VoluumCheckEndText {
  ok: boolean
  title: string
  description: string
}

/**
 * The end toast of a session check (`POST /voluum-account/check` followed to its end). **The job says how the check
 * ended, the status does not** (a check that failed without a verdict leaves the status, so a `connected` view is then
 * not a success):
 *   - job `failed`, its own `checkError` in the view (v1.4 R13: no verdict — `profileBusy`, `browserUnreachable`,
 *     `voluumTimeout`, …) → the text of `checkError.code` (R5 texts). `lastError` is not read for it: it is the reason
 *     of the standing status, an earlier check's;
 *   - job `failed` without one → the check ended with a verdict: the text of the `lastError` it wrote with the status
 *     (`voluumSessionExpired` → `needsLogin`, `voluumPageChanged` → `error`) — only a `lastError` that differs from the
 *     one in the last view that showed the check open (T30: a `lastError` another job wrote while the check was queued
 *     is not the check's); the generic line when there is none, when it is the one the account already carried, or when
 *     the check was never seen open here (nothing to tell it by);
 *   - job `cancelled` → the generic line (a cancelled check writes nothing; an error in the view is an earlier check's);
 *   - else by the status: `connected` = success · `needsLogin` = the login line · `error` = its code's text.
 * Nothing here compares two times.
 */
export function voluumCheckEnd(view: VoluumAccountView, basis?: VoluumCheckBasis | null): VoluumCheckEndText {
  const jobStatus = view.job?.status
  const title = 'ตรวจ session ไม่ผ่าน'
  const ctx = { profileName: voluumProfileName(view), voluumWorkspace: view.voluumWorkspace }
  const err = view.lastError
  if (jobStatus === 'failed') {
    const noVerdict = voluumCheckOwnError(view)
    if (noVerdict) return { ok: false, title, description: voluumErrorText(noVerdict, ctx) }
    const own = !!err && voluumCheckErrorIsNew(view, basis) === true
    return { ok: false, title, description: own ? voluumErrorText(err, ctx) : VOLUUM_CHECK_FAILED_TEXT }
  }
  if (jobStatus === 'cancelled') return { ok: false, title, description: VOLUUM_CHECK_FAILED_TEXT }
  if (view.status === 'connected') {
    return { ok: true, title: 'เชื่อมต่อ Voluum แล้ว', description: `workspace ${view.voluumWorkspace ?? VOLUUM_DEFAULT_WORKSPACE}` }
  }
  if (view.status === 'needsLogin') return { ok: false, title, description: voluumAccountLine(view) }
  return { ok: false, title, description: voluumErrorText(err, ctx) }
}

/**
 * How long a set's loop keeps reading after its job turned terminal while the row still says `creating` (the outcome
 * service writes `failed` a moment after; the sweeper repairs a stuck row as `workerLost`). 90 s, then the time-out notice.
 */
export const VOLUUM_OUTCOME_WAIT_MS = 90_000

/** a set whose job is over but whose row still says `creating` (or has no job at all) — its outcome is not written yet */
export function voluumSetAwaitsOutcome(view: Pick<TrackingSetView, 'state' | 'job'>): boolean {
  return view.state === 'creating' && !voluumJobIsOpen(view.job)
}

/** `awaitOutcome` of the poll loop (`useMssgPoll`): wait for the written outcome, bounded */
export function voluumSetOutcomeWait(view: Pick<TrackingSetView, 'state' | 'job'>): { maxMs: number, onExpiry: 'timeout' } | null {
  return voluumSetAwaitsOutcome(view) ? { maxMs: VOLUUM_OUTCOME_WAIT_MS, onExpiry: 'timeout' } : null
}

/** a set is followed while its job is `pending|waiting|active` (spec "Polling"), or its outcome is not written yet */
export function voluumSetNeedsPoll(view: Pick<TrackingSetView, 'state' | 'job'>): boolean {
  return voluumJobIsOpen(view.job) || voluumSetAwaitsOutcome(view)
}

/**
 * The notice of a follow-up that gave up (15 min with the job open / 90 s without the outcome), for a row or the panel.
 * Said only while the set still waits: once a later view (list re-read, the panel's detail read) shows the end, the
 * notice is moot — the poll engine keeps the id in `timedOut` until the next reload (BUG-153 round 2, same class).
 */
export function voluumPollTimeoutText(view: Pick<TrackingSetView, 'state' | 'job'>, timedOut: boolean): string | null {
  if (!timedOut) return null
  if (voluumJobIsOpen(view.job)) return VOLUUM_TEXT.pollTimeout
  return voluumSetAwaitsOutcome(view) ? VOLUUM_TEXT.outcomeTimeout : null
}

/** `job.step` → what the worker does now (short, used after "ขั้น n / 2 ·") */
export const VOLUUM_STEP_TEXT: Record<string, string> = {
  queued: 'รอคิว',
  openingProfile: 'กำลังเปิดเบราว์เซอร์กลาง',
  checkingSession: 'กำลังตรวจ session',
  creatingTrafficSource: 'สร้าง traffic source',
  creatingLander: 'สร้าง lander',
  verifyingLander: 'Verify lander',
  savingLander: 'บันทึก lander',
  done: 'เสร็จแล้ว'
}

/** one line for a job: queue state first, then the worker's step */
export function voluumJobProgressText(job: VoluumJobView | null | undefined): string {
  if (!job) return VOLUUM_STEP_TEXT.queued!
  if (job.status === 'pending') return 'รอคิว'
  if (job.status === 'waiting') return 'กำลังจะเริ่ม'
  if (job.status === 'failed' || job.status === 'cancelled') return VOLUUM_TEXT.awaitingOutcome
  if (job.step && VOLUUM_STEP_TEXT[job.step]) return VOLUUM_STEP_TEXT[job.step]!
  return 'กำลังทำงาน'
}

// ── set progress (table column "สร้างใน Voluum", panel header) ─────────────────────────────────────────────────────

/** the entity exists in Voluum (saved by Apollo / adopted, or present with a differing value) */
export function voluumEntityExists(state: string | null | undefined): boolean {
  return state === 'created' || state === 'mismatch'
}

/** which step (1 = traffic source, 2 = lander) a set is in or stopped at */
export function voluumSetStep(view: Pick<TrackingSetView, 'trafficSource' | 'job'>): 1 | 2 {
  const step = view.job?.step
  if (step === 'creatingTrafficSource') return 1
  if (step === 'creatingLander' || step === 'verifyingLander' || step === 'savingLander') return 2
  return view.trafficSource?.state === 'created' ? 2 : 1
}

export interface VoluumProgressBadge {
  kind: 'done' | 'running' | 'stopped'
  color: BadgeColor
  text: string
  step: number
}

/**
 * spec "สร้างใน Voluum": "ครบ 2 / 2" green · "ขั้น n / 2 · <กำลังทำอะไร>" amber while a job runs · "ค้างที่ขั้น n / 2" red
 * when `failed`. A `creating` row whose job ended (outcome not written yet) stays amber with "รอผล".
 */
export function voluumProgressBadge(view: Pick<TrackingSetView, 'state' | 'trafficSource' | 'job' | 'progress'>): VoluumProgressBadge {
  const total = view.progress?.total || 2
  if (view.state === 'landerReady') return { kind: 'done', color: 'success', text: `ครบ ${total} / ${total}`, step: total }
  const step = voluumSetStep(view)
  if (view.state === 'failed') return { kind: 'stopped', color: 'error', text: `ค้างที่ขั้น ${step} / ${total}`, step }
  const doing = voluumJobIsOpen(view.job) ? voluumJobProgressText(view.job) : 'รอผล'
  return { kind: 'running', color: 'warning', text: `ขั้น ${step} / ${total} · ${doing}`, step }
}

/** spec: under the badge "which of 'source · lander' exist" */
export function voluumEntitiesLine(view: Pick<TrackingSetView, 'trafficSource' | 'lander'>): string {
  const ts = view.trafficSource?.state
  const ld = view.lander?.state
  const parts: string[] = []
  if (voluumEntityExists(ts)) parts.push(ts === 'mismatch' ? 'source (ค่าไม่ตรง)' : 'source')
  if (voluumEntityExists(ld)) parts.push(ld === 'mismatch' ? 'lander (ค่าไม่ตรง)' : 'lander')
  if (!parts.length) return 'ยังไม่มีใน Voluum'
  if (ts === 'created' && ld === 'created') return 'source · lander'
  return `${parts.join(' · ')} มีแล้ว`
}

/** "Verify lander" column / panel line: ผ่าน · ไม่ผ่าน · – */
export function voluumVerifyState(view: Pick<TrackingSetView, 'lander'>): 'passed' | 'failed' | 'notRun' {
  const s = view.lander?.verify?.state
  return s === 'passed' || s === 'failed' ? s : 'notRun'
}

export const VOLUUM_VERIFY_TEXT: Record<'passed' | 'failed' | 'notRun', string> = { passed: 'ผ่าน', failed: 'ไม่ผ่าน', notRun: '–' }
export const VOLUUM_VERIFY_COLOR: Record<'passed' | 'failed' | 'notRun', BadgeColor> = { passed: 'success', failed: 'error', notRun: 'neutral' }

/** "Campaign Tracking Script: ตรงกับแม่แบบ / ไม่ตรง / –" */
export function voluumScriptText(scriptMatches: boolean | null | undefined): string {
  if (scriptMatches === true) return 'ตรงกับแม่แบบ'
  if (scriptMatches === false) return 'ไม่ตรง'
  return '–'
}

/** spec "ขั้นต่อไป": `landerReady` grey text · `failed` the resume button · `creating` "–" */
export function voluumNextStep(state: string): 'waitF3' | 'resume' | 'none' {
  if (state === 'landerReady') return 'waitF3'
  if (state === 'failed') return 'resume'
  return 'none'
}

/** set state badge of the panel header (not in the spec table; same colours as the progress badge) */
export const VOLUUM_SET_STATE_TEXT: Record<string, string> = {
  creating: 'กำลังสร้าง',
  failed: 'ไม่สำเร็จ',
  landerReady: 'lander พร้อม'
}
export const VOLUUM_SET_STATE_COLOR: Record<string, BadgeColor> = {
  creating: 'warning',
  failed: 'error',
  landerReady: 'success'
}

/** entity state of a panel card */
export const VOLUUM_ENTITY_STATE_TEXT: Record<string, string> = {
  pending: 'ยังไม่มีใน Voluum',
  created: 'สร้างแล้ว',
  mismatch: 'ค่าไม่ตรง'
}
export const VOLUUM_ENTITY_STATE_COLOR: Record<string, BadgeColor> = {
  pending: 'neutral',
  created: 'success',
  mismatch: 'error'
}

export function voluumEntityStateText(state: string | null | undefined): string {
  return (state && VOLUUM_ENTITY_STATE_TEXT[state]) || '—'
}

export function voluumEntityStateColor(state: string | null | undefined): BadgeColor {
  return (state && VOLUUM_ENTITY_STATE_COLOR[state]) || 'neutral'
}

/** "…5612" — Voluum ids are shown by their last 4 characters */
export function voluumIdLast4(id: string | null | undefined): string {
  if (!id) return '—'
  return `…${id.slice(-4)}`
}

// ── link display ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** "4alink.info/w8qz3" — the public URL without the scheme; the alias as fallback */
export function voluumLinkDisplay(link: { url?: string | null, alias?: string | null } | null | undefined): string {
  if (!link) return '—'
  if (link.url) return link.url.replace(/^https?:\/\//i, '').replace(/\/$/, '')
  if (link.alias) return `4alink.info/${link.alias}`
  return '—'
}

/** create-modal select label: `4alink.info/<alias> · <workspace>` */
export function voluumUsableLinkLabel(link: Pick<VoluumUsableLink, 'url' | 'alias' | 'workspaceName' | 'workspaceId'>): string {
  return `${voluumLinkDisplay(link)} · ${link.workspaceName || link.workspaceId}`
}

/** contract §2.2: `clickUrl = https://<domain>/click` (the view's own value first) */
export function voluumClickUrl(view: { clickUrl?: string | null, trackingDomain?: string | null }): string | null {
  if (view.clickUrl) return view.clickUrl
  return view.trackingDomain ? `https://${view.trackingDomain}/click` : null
}

/** `full lander name` = `Global - <set name>` (Voluum's locked prefix) */
export function voluumLanderName(setName: string): string {
  return `Global - ${setName}`
}

export type VoluumLinkReadiness = 'ready' | 'voluumScriptNotPlaced' | 'noClickButton'

/**
 * spec "link readiness line from the link's last snapshot", in the API's order (contract §4 checks 8, 9): Voluum script
 * not `placed` first, then no `/click` button; a link the API marks `usable: false` with a reason keeps that reason.
 */
export function voluumLinkReadiness(link: Pick<VoluumUsableLink, 'voluumScriptState' | 'clickButtons' | 'usable' | 'reason'>): VoluumLinkReadiness {
  if (link.voluumScriptState !== 'placed') return 'voluumScriptNotPlaced'
  if (!(typeof link.clickButtons === 'number' && link.clickButtons >= 1)) return 'noClickButton'
  if (link.usable === false) return link.reason === 'voluumScriptNotPlaced' ? 'voluumScriptNotPlaced' : 'noClickButton'
  return 'ready'
}

export function voluumReadinessText(r: VoluumLinkReadiness): string {
  return r === 'ready' ? VOLUUM_TEXT.readyOk : voluumReasonText(r)
}

// ── set name (contract §4) ───────────────────────────────────────────────────────────────────────────────────────────

/** trimmed, inner runs of spaces collapsed to one — what the API stores and what the plan box shows */
export function voluumNormalizeName(raw: string | null | undefined): string {
  return (raw ?? '').trim().replace(/ {2,}/g, ' ')
}

export const VOLUUM_NAME_TEXT = {
  required: 'กรอกชื่อชุด',
  tooLong: `ชื่อชุดยาวได้ไม่เกิน ${VOLUUM_NAME_MAX} ตัวอักษร`,
  chars: 'ใช้ได้เฉพาะตัวอักษร ตัวเลข ภาษาไทย ช่องว่าง และ _ . ( ) -',
  dash: 'ชื่อชุดขึ้นต้นหรือลงท้ายด้วย - ไม่ได้'
} as const

/** the client copy of the API's name rule; `null` = valid (checked on the normalised name) */
export function voluumNameError(raw: string | null | undefined): string | null {
  const name = voluumNormalizeName(raw)
  if (!name) return VOLUUM_NAME_TEXT.required
  if (name.length > VOLUUM_NAME_MAX) return VOLUUM_NAME_TEXT.tooLong
  if (!VOLUUM_NAME_RE.test(name)) return VOLUUM_NAME_TEXT.chars
  if (name.startsWith('-') || name.endsWith('-')) return VOLUUM_NAME_TEXT.dash
  return null
}

/** account workspace rule (contract §3): trimmed, 1..80, no control characters; `null` = valid */
export function voluumWorkspaceError(raw: string | null | undefined): string | null {
  const v = (raw ?? '').trim()
  if (!v) return 'กรอก workspace ของ Voluum'
  if (v.length > VOLUUM_WORKSPACE_MAX) return `workspace ยาวได้ไม่เกิน ${VOLUUM_WORKSPACE_MAX} ตัวอักษร`
  for (let i = 0; i < v.length; i++) {
    const c = v.charCodeAt(i)
    if (c < 32 || c === 127) return 'workspace มีอักขระควบคุมไม่ได้'
  }
  return null
}

// ── refusal / error texts (contract §4 table, §7) ────────────────────────────────────────────────────────────────────

/** contract §4 "Reason → Thai text" (also used for `lastError.code` where the word is the same) */
export const VOLUUM_REASON_TEXT: Record<string, string> = {
  trackingDisabled: 'ยังไม่ได้เปิดใช้ tracking domain ใน Settings',
  accountNotReady: 'บัญชี Voluum ยังไม่พร้อม',
  notConfigured: 'ยังไม่ได้ตั้งค่าบัญชี Voluum',
  profileMissing: 'ไม่พบเบราว์เซอร์กลางของ Voluum — ให้ GOD ตั้งค่าบัญชี Voluum ใหม่',
  profileProvisionFailed: 'สร้างเบราว์เซอร์กลางของ Voluum ไม่สำเร็จ',
  voluumTemplateMissing: 'ยังไม่ได้บันทึกสคริปต์ Voluum ใน Settings',
  linkNotReady: 'ลิงก์ 4alink นี้ยังไม่พร้อมใช้งาน',
  noTrackingDomain: 'ลิงก์นี้ไม่มี tracking domain (ลิงก์รุ่นเก่า)',
  voluumScriptNotPlaced: 'สคริปต์ Voluum ของลิงก์นี้ไม่อยู่ในสถานะวางแล้ว',
  noClickButton: 'ลิงก์นี้ยังไม่มีปุ่มที่วิ่งผ่าน /click — เพิ่มปุ่มใน 4alink แล้วกดอ่านลิงก์ใหม่',
  linkHasSet: 'ลิงก์นี้มีชุด Voluum อยู่แล้ว',
  nameTaken: 'มีชุดชื่อนี้อยู่แล้ว',
  jobInProgress: 'มีงานกำลังทำอยู่ รอให้เสร็จก่อน',
  invalidState: 'ทำรายการนี้ในสถานะปัจจุบันไม่ได้',
  voluumEntitiesExist: 'ชุดนี้มีของที่สร้างใน Voluum แล้ว ลบแถวไม่ได้ — กด “ทำต่อ” แทน'
}

/** own entries only: a code such as `toString` must not read `Object.prototype` (T20) */
function ownText(map: Record<string, string>, key: string): string | undefined {
  return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined
}

/** `reason` → Thai; `accountNotReady` carries the status text (`บัญชี Voluum ยังไม่พร้อม — <ข้อความของสถานะ>`) */
export function voluumReasonText(reason: string | null | undefined, extra?: { status?: string | null }): string {
  if (!reason) return 'ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง'
  if (reason === 'accountNotReady') {
    return extra?.status ? `บัญชี Voluum ยังไม่พร้อม — ${voluumAccountStatusText(extra.status)}` : VOLUUM_REASON_TEXT.accountNotReady!
  }
  return ownText(VOLUUM_REASON_TEXT, reason) ?? 'ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง'
}

export const VOLUUM_ERROR_FALLBACK = 'ทำงานกับ Voluum ไม่สำเร็จ'

export interface VoluumErrorContext {
  /** the central profile's name (`voluumSessionExpired`) */
  profileName?: string | null
  /** the set's / account's Voluum workspace (`voluumWorkspaceNotAvailable`) */
  voluumWorkspace?: string | null
}

type VoluumErrorInput = Pick<VoluumLastError, 'code'> & Partial<Pick<VoluumLastError, 'message'>>

/** contract v1.2 R5 — one text for every way a job is stopped from outside ("กด ทำต่อ" applies to a set) */
const VOLUUM_STOPPED_TEXT = 'งานถูกหยุดกลางทาง กด "ทำต่อ" เพื่อทำอีกครั้ง'

/**
 * contract §7 + v1.2 R5 — one entry per `VoluumErrorCode` (typed as a full `Record`, so a code added to the union
 * without a text does not compile). Placeholders are filled from the context / the error's own message.
 */
export const VOLUUM_ERROR_TEXT: Record<VoluumErrorCode, (error: VoluumErrorInput, ctx: VoluumErrorContext) => string> = {
  voluumSessionExpired: (_e, ctx) => `session ของ Voluum หมดอายุ — ให้คนเปิดโปรไฟล์ ${ctx.profileName || 'กลางของ Voluum'} แล้วเข้าสู่ระบบ Voluum จากนั้นกด “ตรวจ session” และ “ทำต่อ”`,
  voluumPageChanged: e => `หน้า Voluum ไม่ตรงกับที่ระบบรู้จัก (${e.message || '—'})`,
  voluumGuardBlocked: () => 'ระบบหยุดเพราะหน้า Voluum พยายามทำสิ่งที่ไม่อนุญาต',
  voluumLinkNotReady: () => 'ลิงก์ 4alink ของชุดนี้ไม่พร้อม (สถานะ / โดเมนเปลี่ยน)',
  voluumTemplateMissing: () => 'ยังไม่ได้บันทึกสคริปต์ Voluum ใน Settings',
  voluumNameTaken: () => 'มีรายการชื่อนี้อยู่ใน Voluum แล้ว (ไม่ใช่ของชุดนี้)',
  voluumDuplicateName: () => 'พบรายการชื่อซ้ำใน Voluum มากกว่าหนึ่งตัว ต้องให้คนตรวจ',
  voluumWorkspaceNotAvailable: (_e, ctx) => `ไม่พบ workspace ${ctx.voluumWorkspace || '—'} ใน Voluum`,
  voluumFormMismatch: () => 'ค่าที่กรอกในฟอร์ม Voluum ไม่ตรงกับที่ตั้งใจ ยังไม่ได้บันทึก',
  voluumQuotaExceeded: () => 'traffic source ของบัญชี Voluum เต็มโควตา (150) — ต้องให้เจ้าของบัญชีคืนโควตาก่อน',
  voluumSaveFailed: () => 'บันทึกใน Voluum ไม่สำเร็จ — กด “ทำต่อ” เพื่อตรวจและทำต่อ',
  voluumReadbackMismatch: () => 'ค่าที่ Voluum บันทึกไม่ตรงกับที่กรอก — ให้คนแก้ใน Voluum แล้วกด “ทำต่อ”',
  // v1.4 R12 — a `mismatch` entity that is gone from Voluum goes back to pending
  voluumEntityMissing: () => 'ไม่พบรายการนี้ใน Voluum แล้ว กด "ทำต่อ" เพื่อสร้างใหม่ หรือลบชุดนี้',
  voluumDomainNotAvailable: () => 'tracking domain ของชุดเลือกไม่ได้ใน workspace นี้ของ Voluum',
  voluumClickUrlMismatch: () => 'Click URL ที่ Voluum แสดงไม่ตรงกับโดเมนของชุด',
  voluumScriptMismatch: () => 'สคริปต์ที่ Voluum แสดงไม่ตรงกับแม่แบบใน Settings',
  voluumLanderVerifyFailed: () => 'Verify lander ไม่ผ่าน — หน้า 4alink ไม่มีปุ่มที่วิ่งผ่าน /click',
  voluumVerifyTimeout: () => 'Verify lander ไม่ตอบภายในเวลา',
  voluumTimeout: () => 'งานใช้เวลานานเกินกำหนด',
  voluumQueueTimeout: () => 'รอคิวนานเกินกำหนด',
  profileProvisionFailed: () => 'สร้างเบราว์เซอร์กลางไม่สำเร็จ',
  // v1.2 R5 (overrides the §7 text of `workerLost`)
  profileBusy: () => 'โปรไฟล์กลางของ Voluum กำลังถูกใช้งานอยู่ รอสักครู่แล้วลองใหม่',
  browserUnreachable: () => 'เปิดเบราว์เซอร์ของโปรไฟล์กลางไม่ได้ ลองใหม่อีกครั้ง',
  workerLost: () => VOLUUM_STOPPED_TEXT,
  claimLost: () => VOLUUM_STOPPED_TEXT,
  forceClose: () => VOLUUM_STOPPED_TEXT,
  cancelled: () => 'ยกเลิกแล้ว',
  // R5: `unknown` keeps the fallback
  unknown: () => VOLUUM_ERROR_FALLBACK
}

/** contract §7 + v1.2 R5 — `lastError.code` → Thai; an unlisted code (a newer API) → a §4 reason text or the fallback */
export function voluumErrorText(error: VoluumErrorInput | null | undefined, ctx: VoluumErrorContext = {}): string {
  const code = error?.code
  if (!code) return VOLUUM_ERROR_FALLBACK
  if (Object.prototype.hasOwnProperty.call(VOLUUM_ERROR_TEXT, code)) return VOLUUM_ERROR_TEXT[code as VoluumErrorCode](error, ctx)
  return ownText(VOLUUM_REASON_TEXT, code) ?? VOLUUM_ERROR_FALLBACK
}

// ── request failures ─────────────────────────────────────────────────────────────────────────────────────────────────

export interface VoluumFailure {
  status: number | undefined
  body: Partial<VoluumErrorBody> | undefined
  /** the code for `data-code`: the 409 `reason`, else the `error` word */
  code: string
  /** Thai sentence for a toast or an alert */
  message: string
}

/** status + body + one Thai sentence for a failed request (409 reason, 502, 404, 403, 400, else the fallback) */
export function voluumFailure(e: unknown, fallback: string): VoluumFailure {
  const err = e as FetchError<Partial<VoluumErrorBody>> | null | undefined
  const status = err?.response?.status ?? err?.statusCode
  const body = (err?.data ?? undefined) as Partial<VoluumErrorBody> | undefined
  const code = body?.reason ?? body?.error ?? ''
  let message: string | undefined
  if (status === 409 && body?.reason) message = voluumReasonText(body.reason, { status: body.status })
  if (!message && status === 502 && body?.error === 'profileProvisionFailed') message = VOLUUM_REASON_TEXT.profileProvisionFailed
  if (!message && status === 404) message = 'ไม่พบรายการนี้ หรือคุณไม่มีสิทธิ์ใน workspace นี้'
  if (!message && status === 403) message = 'คุณไม่มีสิทธิ์ใช้งานส่วนนี้'
  if (!message && status === 400) message = 'ข้อมูลไม่ผ่านการตรวจของระบบ'
  return { status, body, code, message: message ?? fallback }
}

// ── set panel: refused actions (BUG-153) ─────────────────────────────────────────────────────────────────────────────

export type VoluumPanelAction = 'delete' | 'resume'

/**
 * One refused action of the set panel ("ลบแถวนี้" / "ทำต่อ"), kept until its reason is gone (`voluumRefusalNext`).
 * `origin`: `request` = the API (or the network) refused the request · `view` = an open delete confirmation was withdrawn
 * because the set's view stopped allowing the delete (nothing was sent).
 * `basis…` = what the person saw when they acted: a later view is "news" once its job id differs.
 */
export interface VoluumPanelRefusal {
  action: VoluumPanelAction
  origin: 'request' | 'view'
  /** 409 `reason`, else the `error` word, else `''` (network) — `data-code` */
  code: string
  /** Thai sentence */
  message: string
  basisJobId: string | null
  /** `accountNotReady`: the account's `sessionCheckedAt` when the API refused (compared for change only, never ordered) */
  basisSessionCheckedAt: string | null
  /**
   * a view has shown the reason itself (`jobInProgress`: an open job · `invalidState`: a state other than `failed` ·
   * `accountNotReady`: an account that is not `connected`)
   */
  confirmed: boolean
}

type RefusalSetView = Pick<TrackingSetView, 'state' | 'job'>
type RefusalAccountView = Pick<VoluumAccountView, 'status' | 'sessionCheckedAt'> | null | undefined

/** does this view of the set itself show the reason? `null` = the reason is not about the set's state / job */
function voluumRefusalSeenIn(code: string, set: RefusalSetView): boolean | null {
  if (code === 'jobInProgress') return voluumJobIsOpen(set.job)
  if (code === 'invalidState') return set.state !== 'failed'
  return null
}

/** `basis` = the view the person acted on (`request`) or the view that withdrew the confirmation (`view`) */
export function voluumPanelRefusal(
  action: VoluumPanelAction,
  origin: VoluumPanelRefusal['origin'],
  failure: Pick<VoluumFailure, 'code' | 'message'>,
  basis: RefusalSetView,
  account: RefusalAccountView
): VoluumPanelRefusal {
  return {
    action,
    origin,
    code: failure.code,
    message: failure.message,
    basisJobId: basis.job?.id ?? null,
    basisSessionCheckedAt: account?.sessionCheckedAt ?? null,
    confirmed: voluumRefusalSeenIn(failure.code, basis) === true || (failure.code === 'accountNotReady' && !!account && account.status !== 'connected')
  }
}

/**
 * The refusal after the panel got this view of the same set (the 409 re-read, a poll tick, the detail read) or of the
 * account: the same object while its reason still holds, an updated one once a view confirms it, `null` when the
 * reason is observably gone. A cleared refusal never comes back (the caller stores the result).
 *
 * | code | holds while | gone when |
 * |---|---|---|
 * | `jobInProgress` | the set's job is open | a view shows no open job — after one showed it open, or for another job than the person saw |
 * | `invalidState` | the set is not `failed` | a view shows `failed` again — after one showed another state, or for another job |
 * | `accountNotReady` | the set is `failed` | the account reads `connected` — after a view showed it not connected, or with another `sessionCheckedAt` than the person's view had — or the set left `failed` |
 * | any other (`voluumEntitiesExist`, link / settings reasons, 403, 5xx, network) | the set is `failed` | the set left `failed` (the action is no longer offered) |
 *
 * A view that still shows what the person acted on (same job, reason never seen) is older than the API's answer — or
 * the re-read failed — and proves nothing: the text stays.
 *
 * `accountNotReady` (T22): the API decides it by the account's status alone, and since v1.3 R3 a check that failed
 * before it read the panel puts a `checking` account back to `connected` **without** a new `sessionCheckedAt` — so
 * "connected again" is also news once a view has shown the account not connected (same rule as the two above).
 */
export function voluumRefusalNext(refusal: VoluumPanelRefusal, set: RefusalSetView, account?: RefusalAccountView): VoluumPanelRefusal | null {
  const seen = voluumRefusalSeenIn(refusal.code, set)
  if (seen !== null) {
    if (seen) return refusal.confirmed ? refusal : { ...refusal, confirmed: true }
    return !refusal.confirmed && (set.job?.id ?? null) === refusal.basisJobId ? refusal : null
  }
  let next = refusal
  if (refusal.code === 'accountNotReady' && account) {
    if (account.status !== 'connected') {
      if (!refusal.confirmed) next = { ...refusal, confirmed: true }
    } else if (refusal.confirmed || (account.sessionCheckedAt ?? null) !== refusal.basisSessionCheckedAt) {
      return null
    }
  }
  return set.state === 'failed' ? next : null
}

/**
 * Why "ลบแถวนี้" is not possible for this view, in the API's own order (contract §4 `DELETE /tracking-sets/:id`,
 * §2.2 `canDelete`): a job is open → the set is not `failed` → something exists in Voluum. `null` = deletable.
 */
export function voluumDeleteBlockedReason(view: Pick<TrackingSetView, 'state' | 'job' | 'canDelete'>): 'jobInProgress' | 'invalidState' | 'voluumEntitiesExist' | null {
  if (view.canDelete) return null
  if (voluumJobIsOpen(view.job)) return 'jobInProgress'
  if (view.state !== 'failed') return 'invalidState'
  return 'voluumEntitiesExist'
}

/** the delete refusal the view itself gives (`origin: 'view'`, the contract's Thai text of the reason); `null` = deletable */
export function voluumDeleteBlockedRefusal(
  set: Pick<TrackingSetView, 'state' | 'job' | 'canDelete'>,
  account?: RefusalAccountView
): VoluumPanelRefusal | null {
  const code = voluumDeleteBlockedReason(set)
  return code ? voluumPanelRefusal('delete', 'view', { code, message: voluumReasonText(code) }, set, account) : null
}

export interface VoluumPanelActionState {
  /** the delete confirmation is open */
  confirmDelete: boolean
  /** the DELETE is in flight (its answer decides, the view does not) */
  deleting: boolean
  refusals: Record<VoluumPanelAction, VoluumPanelRefusal | null>
}

/**
 * The panel's action state after a new view of the **same** set (or of the account): each refusal through
 * `voluumRefusalNext`; and a delete confirmation that is open on a set that can no longer be deleted is withdrawn
 * with the reason the API would give (`origin: 'view'`) — it must neither stay open nor vanish without a word, and
 * it must not come back by itself when the set is deletable again. Returns the same object when nothing changed.
 */
export function voluumPanelSync(
  state: VoluumPanelActionState,
  set: Pick<TrackingSetView, 'state' | 'job' | 'canDelete'>,
  account?: RefusalAccountView
): VoluumPanelActionState {
  let confirmDelete = state.confirmDelete
  let del = state.refusals.delete ? voluumRefusalNext(state.refusals.delete, set, account) : null
  const res = state.refusals.resume ? voluumRefusalNext(state.refusals.resume, set, account) : null
  const blocked = confirmDelete && !state.deleting ? voluumDeleteBlockedRefusal(set, account) : null
  if (blocked) {
    confirmDelete = false
    del = blocked
  }
  if (confirmDelete === state.confirmDelete && del === state.refusals.delete && res === state.refusals.resume) return state
  return { confirmDelete, deleting: state.deleting, refusals: { delete: del, resume: res } }
}

// ── events (contract §2.3) ───────────────────────────────────────────────────────────────────────────────────────────

const ENTITY_TEXT: Record<string, string> = { trafficSource: 'traffic source', lander: 'lander' }

function str(v: unknown): string | null {
  return typeof v === 'string' && v ? v : null
}

/** one Thai line per event (detail keys of contract §2.3; ids by their last 4) */
export function voluumEventText(event: TrackingSetEvent, ctx: VoluumErrorContext = {}): string {
  const d = (event.detail ?? {}) as Record<string, unknown>
  const id = str(d.voluumId)
  const by = (d.by && typeof d.by === 'object' ? str((d.by as Record<string, unknown>).name) : null)
  switch (event.type) {
    case 'requested':
      return by ? `สั่งสร้างชุดโดย ${by}` : 'สั่งสร้างชุด'
    case 'resumeRequested':
      return by ? `สั่งทำต่อโดย ${by}` : 'สั่งทำต่อ'
    case 'trafficSourceCreated':
      return `สร้าง traffic source ใน Voluum แล้ว (id ${voluumIdLast4(id)})`
    case 'trafficSourceAdopted':
      return `พบ traffic source ที่ Apollo กดบันทึกไว้ ใช้ตัวนั้นต่อ (id ${voluumIdLast4(id)})`
    case 'landerVerified':
      return 'Verify lander ผ่าน'
    case 'landerVerifyFailed': {
      const n = typeof d.missingClickUrls === 'number' ? ` (ขาด Click URL ${d.missingClickUrls})` : ''
      return `Verify lander ไม่ผ่าน${n}`
    }
    case 'landerCreated':
      return `สร้าง lander ใน Voluum แล้ว (id ${voluumIdLast4(id)})`
    case 'landerAdopted':
      return `พบ lander ที่ Apollo กดบันทึกไว้ ใช้ตัวนั้นต่อ (id ${voluumIdLast4(id)})`
    case 'mismatch': {
      const entity = ENTITY_TEXT[str(d.entity) ?? ''] ?? 'รายการ'
      const fields = Array.isArray(d.fields) ? d.fields.filter(f => typeof f === 'string') : []
      return `${entity} ใน Voluum มีค่าไม่ตรงกับที่กรอก${fields.length ? `: ${fields.join(', ')}` : ''}`
    }
    case 'trafficSourceMissing':
      return 'ไม่พบ traffic source ใน Voluum แล้ว กลับเป็นรอสร้าง'
    case 'landerMissing':
      return 'ไม่พบ lander ใน Voluum แล้ว กลับเป็นรอสร้าง'
    case 'failed':
      return `งานไม่สำเร็จ: ${voluumErrorText({ code: str(d.code) ?? '' }, ctx)}`
    case 'dryRun':
      return `ทดลองกรอก (ไม่บันทึก): traffic source ${str(d.trafficSourceForm) ?? '—'} · lander ${str(d.landerForm) ?? '—'} · verify ${str(d.verify) ?? '—'}`
    default:
      return String(event.type)
  }
}

export function voluumEventsNewestFirst(events: TrackingSetEvent[] | null | undefined): TrackingSetEvent[] {
  return [...(events ?? [])].reverse()
}

/**
 * List rows carry `events: []` (contract §2.2); a list answer must not wipe the history the panel read from
 * `GET /tracking-sets/:id`. Keeps the previous events while the next view has none.
 */
export function voluumKeepEvents(next: TrackingSetView, prev: TrackingSetView | null | undefined): TrackingSetView {
  if (next.events?.length || !prev?.events?.length) return next
  return { ...next, events: prev.events }
}
