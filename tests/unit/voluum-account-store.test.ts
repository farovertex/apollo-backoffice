/**
 * FEAT-110 T22 / T24 (second and third review; contract v1.3 R10, R5, v1.4 R13) — the account of `/voluum`
 * (`useVoluumAccountStore`): which answer of `GET /voluum-account` / `PUT` / `POST …/check` is shown, when the loop of
 * a session check ends and what its end toast says.
 *
 *  1. Order = the BO's own request order (the number a request took when it was sent) and the user's last accepted
 *     action; never `updatedAt` — the API host stamps a save / a check request, a worker node stamps a check's result.
 *     The fixtures carry skewed `updatedAt` values on purpose.
 *  2. A check that failed without a verdict leaves status, `sessionCheckedAt` **and `lastError`** and writes
 *     `checkError` (R13); the toast says `checkError.code` (R5 texts), the strip keeps the unchanged status and — under
 *     `error` — its standing `lastError`. A check that failed with a verdict writes the status and `lastError`. The API
 *     marks the job `failed` first and writes the account a moment after — the loop does not end between the two
 *     writes, and "written by this check" is never decided by comparing two hosts' times.
 *
 * The page wiring is reproduced as in `pages/voluum.vue`: store + a poll stand-in whose answer step is
 * `useMssgPoll.tick()`'s (`onUpdate` → `needsPoll` → `awaitOutcome` → `onEnd`).
 */
import { describe, expect, it } from 'vitest'
import type { VoluumAccountView, VoluumJobView, VoluumLastError } from '../../shared/types/voluum'
import { useVoluumAccountStore } from '../../app/composables/useVoluumAccountStore'
import type { VoluumAccountPollEnd } from '../../app/composables/useVoluumAccountStore'
import {
  VOLUUM_CHECK_FAILED_TEXT,
  VOLUUM_CHECK_OUTCOME_WAIT_MS,
  voluumAccountLine,
  voluumAccountNeedsPoll,
  voluumAccountShownError,
  voluumCreateBlockedReason,
  voluumRequestOrder
} from '../../app/utils/voluum'

/** API host clock */
const API = (s: number) => `2026-12-17T10:00:${String(s).padStart(2, '0')}.000Z`
/** the worker node's clock is 3 s behind / ahead of the API's */
const BEHIND = (s: number) => API(s - 3)
const AHEAD = (s: number) => API(s + 3)

function checkJob(id: string, status: VoluumJobView['status'], queuedAt = API(10)): VoluumJobView {
  const open = status === 'pending' || status === 'waiting' || status === 'active'
  return { id, type: 'voluumSessionCheck', status, step: open ? 'checkingSession' : 'done', queuedAt, finishedAt: open ? null : queuedAt }
}

function account(o: Partial<VoluumAccountView> = {}): VoluumAccountView {
  return {
    configured: true,
    status: 'connected',
    trackingEnabled: true,
    voluumWorkspace: 'Initial (default)',
    browserProfile: { id: 'p1', name: 'voluum-central-x7k2', runState: 'closed' },
    sessionCheckedAt: API(0),
    job: checkJob('C0', 'completed', API(0)),
    lastError: null,
    checkError: null,
    updatedAt: API(0),
    ...o
  }
}

const err = (code: string, at: string, message = 'x'): VoluumLastError => ({ code, message, at })
/** `checking` is the API's word for "the check job is open", shown instead of the stored status */
const checking = (jobId: string, o: Partial<VoluumAccountView> = {}) => account({ status: 'checking', job: checkJob(jobId, 'active'), ...o })

const PROFILE_BUSY = 'โปรไฟล์กลางของ Voluum กำลังถูกใช้งานอยู่ รอสักครู่แล้วลองใหม่'

/** the page: request order + store + the account loop's answer step */
function page() {
  const order = voluumRequestOrder()
  const store = useVoluumAccountStore({ order })
  const toasts: Array<{ ok: boolean, description: string }> = []
  let polling = false
  let followedAgain = 0
  let waitedMs = 0
  const send = () => order.sent()
  /** what the page does with a stored view */
  function stored(view: VoluumAccountView) {
    if (voluumAccountNeedsPoll(view)) polling = true
  }
  /** `loadAccount()` sent and answered now, or the answer of an earlier `send()` */
  function read(view: VoluumAccountView, seq: number = send()): boolean {
    if (!store.apply(view, seq)) return false
    stored(view)
    return true
  }
  /** "ตรวจ session" / account saved: the 202 / 200 arrives */
  function acted(view: VoluumAccountView) {
    store.acted(view)
    stored(view)
  }
  function onEnd(r: VoluumAccountPollEnd) {
    polling = false
    if (r.follow) {
      followedAgain++
      polling = true
    } else if (r.end) {
      toasts.push({ ok: r.end.ok, description: r.end.description })
    }
  }
  /** one answer of the account loop (the part of `useMssgPoll.tick` after `await read()`) */
  function pollAnswer(view: VoluumAccountView, seq: number = send()): 'notPolling' | 'continue' | 'waiting' | 'ended' {
    if (!polling) return 'notPolling'
    read(view, seq)
    if (voluumAccountNeedsPoll(view)) return 'continue'
    const wait = store.outcomeWait(view)
    if (wait) {
      waitedMs = wait.maxMs
      expect(wait.onExpiry).toBe('end')
      return 'waiting'
    }
    onEnd(store.pollEnded(seq))
    return 'ended'
  }
  /** the engine's outcome wait ran out: `onEnd(loop.last)` */
  function waitRanOut(lastSeq: number) {
    onEnd(store.pollEnded(lastSeq))
  }
  return {
    store,
    toasts,
    send,
    read,
    acted,
    pollAnswer,
    waitRanOut,
    get view() {
      return store.account.value!
    },
    get polling() {
      return polling
    },
    get followedAgain() {
      return followedAgain
    },
    get waitedMs() {
      return waitedMs
    }
  }
}

describe('account — order of answers = the BO\'s request order, not `updatedAt` (T22 item 1, contract v1.3 R10)', () => {
  it('worker clock BEHIND: the check\'s result carries an EARLIER updatedAt than the 202 of the check → applied, the check ends once', () => {
    const p = page()
    p.read(account({ updatedAt: API(0) }))
    p.acted(checking('C1', { updatedAt: API(10) })) // POST check answered by the API at :10
    expect(p.view.status).toBe('checking')
    const done = account({ job: checkJob('C1', 'completed'), sessionCheckedAt: BEHIND(12), updatedAt: BEHIND(12) }) // node clock says :09
    expect(Date.parse(done.updatedAt!)).toBeLessThan(Date.parse(p.view.updatedAt!))
    expect(p.pollAnswer(done)).toBe('ended')
    expect(p.view.status, 'T20 dropped this view: the strip stayed `checking` and the loop was followed again forever').toBe('connected')
    expect(p.toasts).toEqual([{ ok: true, description: 'workspace Initial (default)' }])
    expect(p.followedAgain).toBe(0)
    expect(p.polling).toBe(false)
  })

  it('worker clock AHEAD: a quick second "ตรวจ session" answers with an EARLIER updatedAt than the result it follows → shown and followed', () => {
    const p = page()
    p.read(account({ status: 'needsLogin', job: checkJob('C1', 'failed'), lastError: err('voluumSessionExpired', AHEAD(10)), updatedAt: AHEAD(10) })) // stamped :13
    const again = checking('C2', { updatedAt: API(11), lastError: err('voluumSessionExpired', AHEAD(10)) }) // the API stamps :11
    expect(Date.parse(again.updatedAt!)).toBeLessThan(Date.parse(p.view.updatedAt!))
    p.acted(again)
    expect(p.view.job?.id, 'T20 ignored this answer').toBe('C2')
    expect(p.view.status).toBe('checking')
    expect(p.polling).toBe(true)
  })

  it('a read asked before the check was accepted lands after its 202 → ignored, whatever updatedAt it carries', () => {
    const p = page()
    p.read(account())
    const stray = p.send() // e.g. the account re-read after a set's end
    p.acted(checking('C1', { updatedAt: API(10) }))
    const before = account({ updatedAt: AHEAD(10) }) // the state of before the check, stamped later than the 202
    expect(p.read(before, stray)).toBe(false)
    expect(p.view.status).toBe('checking')
    expect(p.polling).toBe(true)
  })

  it('two loads in flight: the one sent later wins whichever lands first', () => {
    const a = page()
    a.read(account())
    const l1 = a.send()
    const l2 = a.send()
    expect(a.read(account({ voluumWorkspace: 'B', updatedAt: BEHIND(5) }), l2)).toBe(true)
    expect(a.read(account({ voluumWorkspace: 'A', updatedAt: API(9) }), l1), 'sent earlier, later-stamped').toBe(false)
    expect(a.view.voluumWorkspace).toBe('B')

    const b = page()
    b.read(account())
    const m1 = b.send()
    const m2 = b.send()
    expect(b.read(account({ voluumWorkspace: 'A' }), m1)).toBe(true)
    expect(b.read(account({ voluumWorkspace: 'B', updatedAt: BEHIND(1) }), m2)).toBe(true)
    expect(b.view.voluumWorkspace).toBe('B')
  })

  it('the first answer is always stored; a save (PUT) is an accepted action: reads sent before it are stale', () => {
    const p = page()
    const early = p.send()
    expect(p.read(account({ configured: false, status: 'notConfigured', job: null, updatedAt: null }))).toBe(true)
    p.acted(account({ status: 'needsLogin', job: null, sessionCheckedAt: null, voluumWorkspace: 'Team X' })) // first save
    expect(p.read(account({ configured: false, status: 'notConfigured', job: null, updatedAt: null }), early)).toBe(false)
    expect(p.view.status).toBe('needsLogin')
    expect(p.view.voluumWorkspace).toBe('Team X')
  })

  it('the loop ends on an answer asked before a NEW check was accepted → nothing announced, the new check is followed (once)', () => {
    const p = page()
    p.read(account())
    p.acted(checking('C1'))
    const tick = p.send() // the loop's read is in flight
    p.read(account({ job: checkJob('C1', 'cancelled') })) // another read saw C1 end …
    p.acted(checking('C2')) // … and the GOD pressed "ตรวจ session" again
    expect(p.pollAnswer(account({ job: checkJob('C1', 'cancelled') }), tick)).toBe('ended')
    expect(p.toasts, 'C1\'s end is not announced over the running C2').toEqual([])
    expect(p.followedAgain).toBe(1)
    expect(p.view.job?.id).toBe('C2')
    expect(p.pollAnswer(checking('C2'))).toBe('continue')
    expect(p.pollAnswer(account({ job: checkJob('C2', 'completed'), sessionCheckedAt: API(20) }))).toBe('ended')
    expect(p.toasts).toEqual([{ ok: true, description: 'workspace Initial (default)' }])
    expect(p.followedAgain).toBe(1)
  })

  it('a stub-style check that re-uses the id of the previous check job: the 202 is still shown, followed and ended once', () => {
    const p = page()
    p.read(account({ status: 'needsLogin', sessionCheckedAt: null, job: checkJob('C1', 'completed'), lastError: err('voluumSessionExpired', API(0)) }))
    p.acted(checking('C1', { sessionCheckedAt: null })) // same job id, open again
    expect(p.view.status).toBe('checking')
    expect(p.pollAnswer(checking('C1', { sessionCheckedAt: null }))).toBe('continue')
    expect(p.pollAnswer(account({ job: checkJob('C1', 'completed'), sessionCheckedAt: API(12) }))).toBe('ended')
    expect(p.view.status).toBe('connected')
    expect(p.toasts).toEqual([{ ok: true, description: 'workspace Initial (default)' }])
  })

  it('two reads served in the other order: the later-sent one shows the ended check running again → ignored', () => {
    const p = page()
    p.read(account())
    p.acted(checking('C1'))
    expect(p.pollAnswer(account({ job: checkJob('C1', 'completed'), sessionCheckedAt: API(12) }))).toBe('ended')
    expect(p.read(checking('C1')), 'a higher request number, the same job at an earlier stage').toBe(false)
    expect(p.view.status).toBe('connected')
    expect(p.polling).toBe(false)
    expect(p.toasts).toHaveLength(1)
  })
})

describe('session check that failed without a verdict — `checkError` (T24, contract v1.4 R13 + R5; T22 item 2)', () => {
  it('`connected` stays `connected`: the toast says why (`checkError.code`), `lastError` stays null, the strip shows no error', () => {
    const p = page()
    p.read(account())
    p.acted(checking('C1'))
    const after = account({ job: checkJob('C1', 'failed'), checkError: err('profileBusy', BEHIND(11)) }) // `at` before `queuedAt` (:10) on the node's clock
    expect(Date.parse(after.checkError!.at)).toBeLessThan(Date.parse(after.job!.queuedAt!))
    expect(p.pollAnswer(after)).toBe('ended')
    expect(p.toasts, 'no time is compared: the node\'s clock is behind').toEqual([{ ok: false, description: PROFILE_BUSY }])
    // the strip: the unchanged status, no error line, no data-code; create stays allowed
    expect(p.view.status).toBe('connected')
    expect(p.view.lastError).toBeNull()
    expect(voluumAccountShownError(p.view)).toBeNull()
    expect(voluumAccountLine(p.view)).toMatch(/^บัญชีกลาง Voluum · workspace Initial \(default\) · ตรวจล่าสุด /)
    expect(voluumCreateBlockedReason(p.view)).toBeNull()
  })

  it('R13, the review\'s case — the account was already `error`: the toast says this check\'s `checkError`, the strip keeps the reason of the standing `error`', () => {
    const p = page()
    const gate = err('voluumPageChanged', API(1), 'session gate: neither panel nor login')
    p.read(account({ status: 'error', job: checkJob('C0', 'failed', API(0)), lastError: gate }))
    p.acted(checking('C1', { lastError: gate })) // the 202: `checkError` cleared by the accept, `lastError` untouched
    // between the API's two writes: nothing of this check yet — `lastError` will never move for it, the loop must wait for `checkError`
    expect(p.pollAnswer(account({ status: 'error', job: checkJob('C1', 'failed'), lastError: gate }))).toBe('waiting')
    expect(p.toasts).toEqual([])
    expect(p.pollAnswer(account({ status: 'error', job: checkJob('C1', 'failed'), lastError: gate, checkError: err('profileBusy', BEHIND(11)) }))).toBe('ended')
    expect(p.toasts, 'not "หน้า Voluum ไม่ตรงกับที่ระบบรู้จัก …": that is the standing status\'s reason').toEqual([{ ok: false, description: PROFILE_BUSY }])
    expect(p.view.status).toBe('error')
    expect(voluumAccountShownError(p.view), 'the strip\'s line and data-code stay the standing error\'s').toEqual(gate)
    expect(voluumAccountLine(p.view)).toBe('หน้า Voluum ไม่ตรงกับที่ระบบรู้จัก (session gate: neither panel nor login)')
  })

  it('`needsLogin` stays `needsLogin` with its `lastError`: the toast says `browserUnreachable`, the strip keeps the login line', () => {
    const p = page()
    const expired = err('voluumSessionExpired', API(1))
    p.read(account({ status: 'needsLogin', sessionCheckedAt: null, job: null, lastError: expired }))
    p.acted(checking('C1', { sessionCheckedAt: null, lastError: expired }))
    expect(p.pollAnswer(account({ status: 'needsLogin', sessionCheckedAt: null, job: checkJob('C1', 'failed'), lastError: expired, checkError: err('browserUnreachable', AHEAD(11)) }))).toBe('ended')
    expect(p.toasts).toEqual([{ ok: false, description: 'เปิดเบราว์เซอร์ของโปรไฟล์กลางไม่ได้ ลองใหม่อีกครั้ง' }])
    expect(voluumAccountShownError(p.view)).toBeNull()
    expect(voluumAccountLine(p.view)).toContain('เปิดโปรไฟล์ voluum-central-x7k2 ใน AdsPower')
  })

  it('the answer between the API\'s two writes (job `failed`, account not written yet): the loop does not end there', () => {
    const p = page()
    p.read(account())
    p.acted(checking('C1'))
    expect(p.pollAnswer(checking('C1'))).toBe('continue')
    // read between "job → failed" and "account ← checkError": the account is still that of before the check
    expect(p.pollAnswer(account({ job: checkJob('C1', 'failed') }))).toBe('waiting')
    expect(p.waitedMs).toBe(VOLUUM_CHECK_OUTCOME_WAIT_MS)
    expect(p.toasts, 'no toast without the reason').toEqual([])
    expect(p.polling).toBe(true)
    expect(p.pollAnswer(account({ job: checkJob('C1', 'failed'), checkError: err('profileBusy', API(12)) }))).toBe('ended')
    expect(p.toasts).toEqual([{ ok: false, description: PROFILE_BUSY }])
  })

  it('a check that ended WITH a verdict writes the status and `lastError`, no `checkError`: the loop waits for that write, the strip is not left `connected`', () => {
    const p = page()
    p.read(account())
    p.acted(checking('C1'))
    expect(p.pollAnswer(account({ job: checkJob('C1', 'failed') }))).toBe('waiting')
    expect(p.view.status, 'still the status of before the check — and the loop goes on').toBe('connected')
    expect(p.pollAnswer(account({ status: 'needsLogin', job: checkJob('C1', 'failed'), lastError: err('voluumSessionExpired', API(12)) }))).toBe('ended')
    expect(p.view.status).toBe('needsLogin')
    expect(p.view.checkError).toBeNull()
    expect(voluumCreateBlockedReason(p.view)).toBe('บัญชี Voluum ยังไม่พร้อม — ต้องเข้าสู่ระบบ')
    expect(p.toasts).toHaveLength(1)
    expect(p.toasts[0]!.description).toContain('ให้คนเปิดโปรไฟล์ voluum-central-x7k2 แล้วเข้าสู่ระบบ Voluum')
  })

  it('… the same verdict again on an account that already carried it (`lastError` rewritten): said as this check\'s', () => {
    const p = page()
    const old = err('voluumPageChanged', API(1), 'session gate: old')
    p.read(account({ status: 'error', job: checkJob('C0', 'failed', API(0)), lastError: old }))
    p.acted(checking('C1', { lastError: old }))
    expect(p.pollAnswer(account({ status: 'error', job: checkJob('C1', 'failed'), lastError: old }))).toBe('waiting')
    expect(p.pollAnswer(account({ status: 'error', job: checkJob('C1', 'failed'), lastError: err('voluumPageChanged', BEHIND(11), 'session gate: again') }))).toBe('ended')
    expect(p.toasts).toEqual([{ ok: false, description: 'หน้า Voluum ไม่ตรงกับที่ระบบรู้จัก (session gate: again)' }])
  })

  it('two checks in a row that both end without a verdict, same code: the accept clears `checkError`, the second one\'s is its own', () => {
    const p = page()
    p.read(account())
    p.acted(checking('C1'))
    expect(p.pollAnswer(account({ job: checkJob('C1', 'failed'), checkError: err('profileBusy', API(12)) }))).toBe('ended')
    p.acted(checking('C2')) // the 202: `checkError: null`
    expect(p.view.checkError).toBeNull()
    expect(p.pollAnswer(account({ job: checkJob('C2', 'failed') })), 'job failed, this check\'s `checkError` not written yet').toBe('waiting')
    expect(p.pollAnswer(account({ job: checkJob('C2', 'failed'), checkError: err('profileBusy', BEHIND(14)) }))).toBe('ended')
    expect(p.toasts).toEqual([{ ok: false, description: PROFILE_BUSY }, { ok: false, description: PROFILE_BUSY }])
  })

  it('T30 (fourth review): a set job rewrites `lastError` while the check is still queued → the check\'s own `checkError` is announced, not the set\'s reason', () => {
    const p = page()
    const gate = err('voluumPageChanged', API(1), 'session gate: old')
    p.read(account({ status: 'error', job: checkJob('C0', 'failed', API(0)), lastError: gate }))
    p.acted(checking('C1', { lastError: gate })) // the 202; a `voluumSetCreate` job is ahead of the check on the central profile
    const setsReason = err('voluumSessionExpired', API(11), 'set: session expired') // the set job failed → account `needsLogin` + this `lastError`
    expect(p.pollAnswer(checking('C1', { lastError: setsReason }))).toBe('continue') // the check is still open: the write is seen as the baseline
    // the poll tick between "check job → failed" and "account ← checkError": job over, `lastError` is the set job\'s
    expect(p.pollAnswer(account({ status: 'needsLogin', job: checkJob('C1', 'failed'), lastError: setsReason }))).toBe('waiting')
    expect(p.waitedMs).toBe(VOLUUM_CHECK_OUTCOME_WAIT_MS)
    expect(p.toasts, 'the set\'s reason must not be said as the check\'s').toEqual([])
    expect(p.polling).toBe(true)
    expect(p.pollAnswer(account({ status: 'needsLogin', job: checkJob('C1', 'failed'), lastError: setsReason, checkError: err('profileBusy', BEHIND(14)) }))).toBe('ended')
    expect(p.toasts).toEqual([{ ok: false, description: PROFILE_BUSY }])
    expect(p.view.status, 'the strip keeps the status and `lastError` the set job wrote').toBe('needsLogin')
    expect(p.view.lastError).toEqual(setsReason)
  })

  it('T30: … and when the check\'s outcome never comes, the 10 s wait ends on the generic line — still not the set\'s reason', () => {
    const p = page()
    p.read(account())
    p.acted(checking('C1'))
    const setsReason = err('voluumSessionExpired', API(11), 'set: session expired')
    expect(p.pollAnswer(checking('C1', { lastError: setsReason }))).toBe('continue')
    const last = p.send()
    expect(p.pollAnswer(account({ status: 'needsLogin', job: checkJob('C1', 'failed'), lastError: setsReason }), last)).toBe('waiting')
    p.waitRanOut(last)
    expect(p.toasts).toEqual([{ ok: false, description: VOLUUM_CHECK_FAILED_TEXT }])
  })

  it('T30: a verdict written after the check ended is still said as the check\'s, also on top of a set job\'s earlier write', () => {
    const p = page()
    p.read(account())
    p.acted(checking('C1'))
    const setsReason = err('voluumPageChanged', API(11), 'session gate: set')
    expect(p.pollAnswer(checking('C1', { lastError: setsReason }))).toBe('continue')
    expect(p.pollAnswer(account({ status: 'error', job: checkJob('C1', 'failed'), lastError: setsReason }))).toBe('waiting')
    expect(p.pollAnswer(account({ status: 'needsLogin', job: checkJob('C1', 'failed'), lastError: err('voluumSessionExpired', API(14)) }))).toBe('ended')
    expect(p.toasts).toHaveLength(1)
    expect(p.toasts[0]!.description).toContain('ให้คนเปิดโปรไฟล์ voluum-central-x7k2 แล้วเข้าสู่ระบบ Voluum')
  })

  it('T30: a check that failed with a `checkError` seen on the very first view of the failed job (no wait) — the API cleared any earlier one when it accepted the check', () => {
    const p = page()
    p.read(account({ job: checkJob('C0', 'failed', API(0)), checkError: err('browserUnreachable', API(1)) }))
    p.acted(checking('C1')) // the 202: `checkError: null` — written in the update that bound C1
    expect(p.view.checkError).toBeNull()
    expect(p.pollAnswer(account({ job: checkJob('C1', 'failed'), checkError: err('profileBusy', BEHIND(14)) }))).toBe('ended')
    expect(p.toasts).toEqual([{ ok: false, description: PROFILE_BUSY }])
  })

  it('the outcome never comes (10 s): the loop ends with the generic line — not with the standing `lastError`', () => {
    const p = page()
    const old = err('voluumPageChanged', API(1), 'session gate: old')
    p.read(account({ status: 'error', job: checkJob('C0', 'failed', API(0)), lastError: old }))
    p.acted(checking('C1', { lastError: old }))
    const last = p.send()
    expect(p.pollAnswer(account({ status: 'error', job: checkJob('C1', 'failed'), lastError: old }), last)).toBe('waiting')
    p.waitRanOut(last)
    expect(p.toasts).toEqual([{ ok: false, description: VOLUUM_CHECK_FAILED_TEXT }])
    expect(p.followedAgain, 'the wait running out is an end, not "an older answer"').toBe(0)
    expect(p.polling).toBe(false)
  })

  it('whichever write the API does first: a `checkError` already seen while the job was still open is this check\'s — no wait at the end', () => {
    const p = page()
    p.read(account())
    p.acted(checking('C1'))
    const busy = err('profileBusy', API(12))
    expect(p.pollAnswer(checking('C1', { checkError: busy })), 'account written, job not marked failed yet').toBe('continue')
    expect(p.pollAnswer(account({ job: checkJob('C1', 'failed'), checkError: busy }))).toBe('ended')
    expect(p.toasts).toEqual([{ ok: false, description: PROFILE_BUSY }])
  })

  it('a cancelled check writes nothing: no wait, the generic line (also over an earlier error in either field)', () => {
    const p = page()
    p.read(account())
    p.acted(checking('C1'))
    expect(p.pollAnswer(account({ job: checkJob('C1', 'cancelled') }))).toBe('ended')
    expect(p.toasts).toEqual([{ ok: false, description: VOLUUM_CHECK_FAILED_TEXT }])
    expect(p.view.status).toBe('connected')

    const q = page()
    const old = err('voluumPageChanged', API(1), 'session gate: old')
    q.read(account({ status: 'error', lastError: old }))
    q.acted(checking('C1', { lastError: old }))
    expect(q.pollAnswer(account({ status: 'error', job: checkJob('C1', 'cancelled'), lastError: old }))).toBe('ended')
    expect(q.toasts).toEqual([{ ok: false, description: VOLUUM_CHECK_FAILED_TEXT }])

    const r = page()
    const stale = err('profileBusy', API(1))
    r.read(account({ checkError: stale }))
    r.read(checking('C1', { checkError: stale }))
    expect(r.pollAnswer(account({ job: checkJob('C1', 'cancelled'), checkError: stale }))).toBe('ended')
    expect(r.toasts).toEqual([{ ok: false, description: VOLUUM_CHECK_FAILED_TEXT }])
  })

  it('a completed check: no wait, success (the API cleared `checkError`)', () => {
    const p = page()
    p.read(account({ status: 'needsLogin', sessionCheckedAt: null, checkError: err('profileBusy', API(1)) }))
    p.acted(checking('C1', { sessionCheckedAt: null }))
    expect(p.pollAnswer(account({ job: checkJob('C1', 'completed'), sessionCheckedAt: BEHIND(12) }))).toBe('ended')
    expect(p.toasts).toEqual([{ ok: true, description: 'workspace Initial (default)' }])
  })

  it('a check started elsewhere, first seen here while it runs: same rules from its first `checking` view', () => {
    const p = page()
    p.read(account())
    p.read(checking('C7')) // e.g. the account re-read after a set's end
    expect(p.polling).toBe(true)
    expect(p.pollAnswer(account({ job: checkJob('C7', 'failed') }))).toBe('waiting')
    expect(p.pollAnswer(account({ job: checkJob('C7', 'failed'), checkError: err('profileBusy', API(12)) }))).toBe('ended')
    expect(p.toasts).toEqual([{ ok: false, description: PROFILE_BUSY }])
  })

  it('after the end: a later-sent read that was served before the outcome write does not take the outcome away again', () => {
    const p = page()
    p.read(account())
    p.acted(checking('C1'))
    expect(p.pollAnswer(account({ job: checkJob('C1', 'failed'), checkError: err('profileBusy', API(12)) }))).toBe('ended')
    expect(p.read(account({ job: checkJob('C1', 'failed') })), 'job failed, `checkError` missing again: the older picture').toBe(false)
    expect(p.view.checkError?.code).toBe('profileBusy')

    const q = page()
    q.read(account())
    q.acted(checking('C1'))
    expect(q.pollAnswer(account({ status: 'needsLogin', job: checkJob('C1', 'failed'), lastError: err('voluumSessionExpired', API(12)) }))).toBe('ended')
    expect(q.read(account({ job: checkJob('C1', 'failed') })), 'job failed, the verdict missing again').toBe(false)
    expect(q.view.status).toBe('needsLogin')
    expect(q.toasts).toHaveLength(1)
  })

  it('the loop ends on an answer asked BEFORE the stored one while that one still waits for the outcome → followed again, one toast in the end', () => {
    const p = page()
    p.read(account())
    p.acted(checking('C1'))
    const tick = p.send() // the loop's read is in flight …
    p.read(account({ job: checkJob('C1', 'failed') })) // … a read sent later is served between the two writes and lands first
    const outcome = account({ job: checkJob('C1', 'failed'), checkError: err('profileBusy', API(12)) })
    expect(p.pollAnswer(outcome, tick), 'asked earlier: not stored, and the engine ends its loop on it').toBe('ended')
    expect(p.toasts, 'nothing is announced from an answer that was not stored').toEqual([])
    expect(p.followedAgain).toBe(1)
    expect(p.pollAnswer(outcome), 'the followed loop\'s own read has a new number').toBe('ended')
    expect(p.toasts).toEqual([{ ok: false, description: PROFILE_BUSY }])
    expect(p.followedAgain).toBe(1)
    expect(p.polling).toBe(false)
  })

  it('an API without `checkError` (v1.3 R3: the reason written into `lastError`, status unchanged) still gets the reason said', () => {
    const legacy = (v: VoluumAccountView) => ({ ...v, checkError: undefined }) as unknown as VoluumAccountView
    const p = page()
    p.read(legacy(account()))
    p.acted(legacy(checking('C1')))
    expect(p.pollAnswer(legacy(account({ job: checkJob('C1', 'failed') })))).toBe('waiting')
    expect(p.pollAnswer(legacy(account({ job: checkJob('C1', 'failed'), lastError: err('profileBusy', BEHIND(11)) })))).toBe('ended')
    expect(p.toasts).toEqual([{ ok: false, description: PROFILE_BUSY }])
    expect(voluumAccountShownError(p.view), 'and the strip of a `connected` account still shows no error').toBeNull()
  })
})
