/**
 * FEAT-110 BUG-153 (fix round 2) — the set panel's action state: the refusal text of "ลบแถวนี้" / "ทำต่อ" and the delete
 * confirmation, for every transition of the set under the panel.
 *
 * Round 1 fixed the reset watcher (`voluum-panel-reset.test.ts`). On the real stack the text still lived ~9 ms: the 409
 * `jobInProgress` re-read returns the set as `creating`, and the alert sat inside the `failed || canDelete` block; and it
 * came back stale when the job failed again, because nothing ever cleared it.
 *
 * Part 1: the pure rules (`voluumRefusalNext`, `voluumDeleteBlockedReason`, `voluumPanelSync`).
 * Part 2: `useVoluumPanelActions` with plain Vue reactivity in the page's shape (`byId` map, `panelSet` computed, the
 * page's `upsert`), so the watchers run as they do under the component. The template only reads this state: the two
 * alerts are rendered from `refusals.*` outside any state-dependent block (checked in the browser, bo.md → T10).
 */
import { computed, nextTick, ref, shallowRef } from 'vue'
import { describe, expect, it } from 'vitest'
import type { TrackingSetView, VoluumAccountView, VoluumJobView } from '../../shared/types/voluum'
import { useVoluumPanelActions } from '../../app/composables/useVoluumPanelActions'
import type { VoluumResumeRefused } from '../../app/composables/useVoluumPanelActions'
import {
  VOLUUM_REASON_TEXT,
  VOLUUM_TEXT,
  voluumDeleteBlockedReason,
  voluumFailure,
  voluumPanelRefusal,
  voluumPanelSync,
  voluumPollTimeoutText,
  voluumRefusalNext
} from '../../app/utils/voluum'
import type { VoluumPanelActionState, VoluumPanelRefusal } from '../../app/utils/voluum'

const ISO = '2026-12-15T10:00:00.000Z'
const LATER = '2026-12-16T03:00:00.000Z'

function job(id: string, status: VoluumJobView['status']): VoluumJobView {
  const open = status === 'pending' || status === 'waiting' || status === 'active'
  return { id, type: 'voluumSetCreate', status, step: open ? 'creatingTrafficSource' : 'checkingSession', queuedAt: ISO, finishedAt: open ? null : ISO }
}

/** a `failed` set with nothing in Voluum (deletable), its job `J1` terminal — what the person looks at */
function failed(id = 'a', o: Partial<TrackingSetView> = {}): TrackingSetView {
  return {
    id,
    workspaceId: 'w',
    workspaceName: 'Team A',
    createdBy: null,
    name: `Set ${id}`,
    state: 'failed',
    link: null,
    trackingDomain: 'example.test',
    clickUrl: null,
    voluumWorkspace: 'Initial (default)',
    trafficSource: { state: 'pending', voluumId: null, name: null, saveSentAt: null, createdAt: null },
    lander: { state: 'pending', voluumId: null, name: null, saveSentAt: null, createdAt: null, url: null, verify: null, scriptMatches: null },
    progress: { done: 0, total: 2 },
    canDelete: true,
    job: job('J1', 'failed'),
    lastError: { code: 'voluumSessionExpired', message: 'x', at: ISO },
    events: [],
    createdAt: ISO,
    updatedAt: ISO,
    ...o
  }
}
/** somebody else resumed it: `creating`, job `J2` open, nothing to delete */
const creating = (id = 'a', jobId = 'J2') => failed(id, { state: 'creating', canDelete: false, lastError: null, job: job(jobId, 'active') })
/** that job ended without its outcome written yet */
const awaitingOutcome = (id = 'a', jobId = 'J2') => failed(id, { state: 'creating', canDelete: false, lastError: null, job: job(jobId, 'failed') })
const failedAgain = (id = 'a', jobId = 'J2') => failed(id, { job: job(jobId, 'failed') })
const landerReady = (id = 'a', jobId = 'J2') => failed(id, { state: 'landerReady', canDelete: false, lastError: null, job: job(jobId, 'completed') })
/** `failed` with a traffic source saved: resumable, not deletable */
const failedWithEntity = (id = 'a', jobId = 'J2') => failed(id, {
  canDelete: false,
  job: job(jobId, 'failed'),
  trafficSource: { state: 'created', voluumId: 'ts-1', name: 'x', saveSentAt: ISO, createdAt: ISO }
})

function account(status: string, sessionCheckedAt: string | null = ISO): VoluumAccountView {
  return { configured: true, status, trackingEnabled: true, voluumWorkspace: 'Initial (default)', browserProfile: null, sessionCheckedAt, job: null, lastError: null, checkError: null, updatedAt: ISO }
}

const conflict = (reason: string, extra: Record<string, unknown> = {}) => ({ response: { status: 409 }, data: { error: 'conflict', reason, ...extra } })
const refusalOf = (action: 'delete' | 'resume', reason: string, basis = failed(), acc: VoluumAccountView | null = account('connected')) =>
  voluumPanelRefusal(action, 'request', voluumFailure(conflict(reason), 'x'), basis, acc)

/** the refusal after each view in turn: its code while it is shown, `null` once it is cleared (and it stays cleared) */
function through(refusal: VoluumPanelRefusal, views: TrackingSetView[], acc: VoluumAccountView | null = account('connected')): Array<string | null> {
  let cur: VoluumPanelRefusal | null = refusal
  return views.map((v) => {
    cur = cur ? voluumRefusalNext(cur, v, acc) : null
    return cur?.code ?? null
  })
}

describe('voluumRefusalNext — when a refusal text holds and when it is gone', () => {
  it('jobInProgress: holds on the stale view and while the job runs, gone when that job is terminal (failed → creating → failed)', () => {
    const r = refusalOf('delete', 'jobInProgress')
    expect(r.message).toBe('มีงานกำลังทำอยู่ รอให้เสร็จก่อน')
    expect(through(r, [failed(), creating(), creating(), failedAgain(), failedAgain()])).toEqual(['jobInProgress', 'jobInProgress', 'jobInProgress', null, null])
  })

  it('jobInProgress: gone when the job ends as landerReady, or ended with its outcome not written yet', () => {
    expect(through(refusalOf('delete', 'jobInProgress'), [creating(), landerReady()])).toEqual(['jobInProgress', null])
    expect(through(refusalOf('resume', 'jobInProgress'), [creating(), awaitingOutcome(), failedAgain()])).toEqual(['jobInProgress', null, null])
  })

  it('jobInProgress: a view that still shows what the person acted on (same job, closed) proves nothing — the text stays', () => {
    // the re-read failed, or an older answer (the panel\'s detail read) arrived after the 409
    expect(through(refusalOf('delete', 'jobInProgress'), [failed(), failed(), failed()])).toEqual(['jobInProgress', 'jobInProgress', 'jobInProgress'])
  })

  it('jobInProgress: the blocking job already over at the first re-read (another job id, terminal) → gone, never a wrong text', () => {
    expect(through(refusalOf('delete', 'jobInProgress'), [failedAgain()])).toEqual([null])
  })

  it('jobInProgress: does not depend on the job id changing — seen open, then closed, is enough', () => {
    expect(through(refusalOf('delete', 'jobInProgress'), [creating('a', 'J1'), failedAgain('a', 'J1')])).toEqual(['jobInProgress', null])
  })

  it('jobInProgress: once cleared it never comes back, even when another job starts', () => {
    expect(through(refusalOf('delete', 'jobInProgress'), [creating(), failedAgain(), creating('a', 'J3'), failedAgain('a', 'J3')])).toEqual(['jobInProgress', null, null, null])
  })

  it('invalidState: holds while the set is not `failed` (landerReady: for good), gone when it is `failed` again', () => {
    const r = refusalOf('delete', 'invalidState')
    expect(r.message).toBe('ทำรายการนี้ในสถานะปัจจุบันไม่ได้')
    expect(through(r, [failed(), landerReady(), landerReady(), landerReady()])).toEqual(['invalidState', 'invalidState', 'invalidState', 'invalidState'])
    expect(through(refusalOf('delete', 'invalidState'), [awaitingOutcome(), awaitingOutcome(), failedAgain()])).toEqual(['invalidState', 'invalidState', null])
    expect(through(refusalOf('resume', 'invalidState'), [creating(), failedAgain(), landerReady('a', 'J3')])).toEqual(['invalidState', null, null])
  })

  it('invalidState: the stale `failed` view of the same job keeps it; a `failed` view of another job clears it', () => {
    expect(through(refusalOf('delete', 'invalidState'), [failed(), failed()])).toEqual(['invalidState', 'invalidState'])
    expect(through(refusalOf('delete', 'invalidState'), [failedAgain()])).toEqual([null])
  })

  it('voluumEntitiesExist: holds while the set is `failed` (the advice "กด ทำต่อ แทน" applies), gone when it left `failed`', () => {
    const r = refusalOf('delete', 'voluumEntitiesExist')
    expect(r.message).toBe('ชุดนี้มีของที่สร้างใน Voluum แล้ว ลบแถวไม่ได้ — กด “ทำต่อ” แทน')
    expect(through(r, [failed(), failedWithEntity(), failedWithEntity()])).toEqual(['voluumEntitiesExist', 'voluumEntitiesExist', 'voluumEntitiesExist'])
    expect(through(r, [failedWithEntity(), creating('a', 'J3'), failedWithEntity('a', 'J3')])).toEqual(['voluumEntitiesExist', null, null])
    expect(through(r, [landerReady()])).toEqual([null])
  })

  it('accountNotReady: holds while the set is `failed` and the account is not connected anew', () => {
    const basisAccount = account('connected', ISO) // the page\'s view was stale: the API said needsLogin
    const r = voluumPanelRefusal('resume', 'request', voluumFailure(conflict('accountNotReady', { status: 'needsLogin' }), 'x'), failed(), basisAccount)
    expect(r.message).toBe('บัญชี Voluum ยังไม่พร้อม — ต้องเข้าสู่ระบบ')
    expect(r.confirmed, 'the page\'s view has not shown the reason yet').toBe(false)
    expect(voluumRefusalNext(r, failed(), basisAccount), 'the stale connected view is not news').toBe(r)
    expect(voluumRefusalNext(r, failed(), account('needsLogin', ISO)), 'the reason is seen: same text, now confirmed').toEqual({ ...r, confirmed: true })
    expect(voluumRefusalNext(r, failed(), account('checking', ISO))).toEqual({ ...r, confirmed: true })
    expect(voluumRefusalNext(r, failed(), null)).toBe(r)
    expect(voluumRefusalNext(r, failed(), account('connected', LATER)), 'a session check passed since').toBeNull()
    expect(voluumRefusalNext(r, creating(), account('needsLogin', ISO)), 'somebody resumed it: the action is not offered any more').toBeNull()
  })

  it('accountNotReady (T22, v1.3 R3): `checking` → a check that never read the panel → `connected` again with the SAME sessionCheckedAt → gone', () => {
    // the strip already showed `checking` when the person pressed "ทำต่อ"
    const seen = voluumPanelRefusal('resume', 'request', voluumFailure(conflict('accountNotReady', { status: 'checking' }), 'x'), failed(), account('checking', ISO))
    expect(seen.confirmed).toBe(true)
    expect(voluumRefusalNext(seen, failed(), account('checking', ISO))).toBe(seen)
    expect(voluumRefusalNext(seen, failed(), account('connected', ISO)), 'the check ended, the status is `connected` again: resume would be accepted').toBeNull()
    // the page's account view was stale (`connected`) at the refusal: the re-read shows `checking`, then `connected` again
    const stale = voluumPanelRefusal('resume', 'request', voluumFailure(conflict('accountNotReady', { status: 'checking' }), 'x'), failed(), account('connected', ISO))
    expect(voluumRefusalNext(stale, failed(), account('connected', ISO)), 'the stale view proves nothing').toBe(stale)
    const confirmed = voluumRefusalNext(stale, failed(), account('checking', ISO))!
    expect(confirmed.confirmed).toBe(true)
    expect(voluumRefusalNext(confirmed, failed(), account('connected', ISO))).toBeNull()
    expect(voluumRefusalNext(confirmed, failed(), account('needsLogin', ISO)), 'still not ready').toBe(confirmed)
  })

  it('any other reason / a failed request: holds while the set is `failed`, gone when it left `failed`', () => {
    for (const reason of ['trackingDisabled', 'profileMissing', 'voluumTemplateMissing', 'linkNotReady', 'noTrackingDomain', 'voluumScriptNotPlaced', 'noClickButton']) {
      const r = refusalOf('resume', reason)
      expect(r.message, reason).toBe(VOLUUM_REASON_TEXT[reason])
      expect(through(r, [failed(), failed(), creating(), failedAgain()]), reason).toEqual([reason, reason, null, null])
    }
    const network = voluumPanelRefusal('delete', 'request', voluumFailure(new Error('fetch failed'), 'ลบแถวไม่สำเร็จ'), failed(), null)
    expect([network.code, network.message]).toEqual(['', 'ลบแถวไม่สำเร็จ'])
    expect(through(network, [failed(), creating()])).toEqual(['', null])
  })

  it('returns the same object while nothing changed (no needless re-render)', () => {
    const r = refusalOf('delete', 'jobInProgress')
    expect(voluumRefusalNext(r, failed())).toBe(r)
    const seen = voluumRefusalNext(r, creating())!
    expect(seen).not.toBe(r)
    expect(voluumRefusalNext(seen, creating())).toBe(seen)
  })
})

describe('voluumDeleteBlockedReason / voluumPanelSync — the delete confirmation against the view', () => {
  it('gives the reason in the API\'s order: job open → not failed → something exists in Voluum', () => {
    expect(voluumDeleteBlockedReason(failed())).toBeNull()
    expect(voluumDeleteBlockedReason(creating())).toBe('jobInProgress')
    expect(voluumDeleteBlockedReason(awaitingOutcome())).toBe('invalidState')
    expect(voluumDeleteBlockedReason(landerReady())).toBe('invalidState')
    expect(voluumDeleteBlockedReason(failedWithEntity())).toBe('voluumEntitiesExist')
  })

  const idle: VoluumPanelActionState = { confirmDelete: false, deleting: false, refusals: { delete: null, resume: null } }

  it('changes nothing (same object) while the set stays deletable or nothing is open', () => {
    const asking = { ...idle, confirmDelete: true }
    expect(voluumPanelSync(asking, failed())).toBe(asking)
    expect(voluumPanelSync(idle, creating())).toBe(idle)
  })

  it('withdraws an open confirmation with the reason when the view no longer allows the delete', () => {
    const asking = { ...idle, confirmDelete: true }
    for (const [view, code] of [[creating(), 'jobInProgress'], [landerReady(), 'invalidState'], [failedWithEntity(), 'voluumEntitiesExist']] as const) {
      const next = voluumPanelSync(asking, view)
      expect(next.confirmDelete, code).toBe(false)
      expect(next.refusals.delete, code).toMatchObject({ action: 'delete', origin: 'view', code, message: VOLUUM_REASON_TEXT[code] })
    }
  })

  it('leaves the confirmation alone while the DELETE is in flight (its answer decides)', () => {
    const sending = { ...idle, confirmDelete: true, deleting: true }
    expect(voluumPanelSync(sending, creating())).toBe(sending)
  })

  it('a withdrawn confirmation does not reopen and its text goes when the job ends', () => {
    let s = voluumPanelSync({ ...idle, confirmDelete: true }, creating())
    expect(s.refusals.delete?.code).toBe('jobInProgress')
    s = voluumPanelSync(s, creating())
    expect(s.refusals.delete?.code).toBe('jobInProgress')
    s = voluumPanelSync(s, failedAgain()) // deletable again
    expect(s).toEqual(idle)
  })
})

describe('voluumPollTimeoutText — the "stopped following" notice of a row', () => {
  it('is said only while the set still waits, with the text of what it waits for', () => {
    expect(voluumPollTimeoutText(creating(), false)).toBeNull()
    expect(voluumPollTimeoutText(creating(), true)).toBe(VOLUUM_TEXT.pollTimeout)
    expect(voluumPollTimeoutText(awaitingOutcome(), true)).toBe(VOLUUM_TEXT.outcomeTimeout)
  })

  it('is moot once a later view shows the end (the id stays in the engine\'s timed-out list until a reload)', () => {
    expect(voluumPollTimeoutText(failedAgain(), true)).toBeNull()
    expect(voluumPollTimeoutText(landerReady(), true)).toBeNull()
  })
})

// ── the composable, wired as the page wires the panel ───────────────────────────────────────────────────────────────

function mount(initial: Record<string, TrackingSetView> = { a: failed('a'), b: failed('b') }) {
  const byId = ref<Record<string, TrackingSetView>>(initial)
  const panelId = ref<string | null>('a')
  const open = ref(true)
  const acc = ref<VoluumAccountView | null>(account('connected'))
  const resumeRefused = shallowRef<VoluumResumeRefused | null>(null)
  const set = computed(() => (panelId.value ? byId.value[panelId.value] ?? null : null))

  const log = { deletes: [] as string[], removed: [] as Array<[string, boolean]>, stale: [] as string[], resumed: [] as string[], closed: 0 }
  /** the pending DELETE: `answer.ok()` / `answer.fail(error)` */
  let answer: { ok: () => void, fail: (e: unknown) => void } | null = null

  const panel = useVoluumPanelActions({
    open: () => open.value,
    set: () => set.value,
    account: () => acc.value,
    resumeRefused: () => resumeRefused.value,
    deleteSet: id => new Promise<void>((resolve, reject) => {
      log.deletes.push(id)
      answer = { ok: resolve, fail: reject }
    }),
    onRemoved: (s, deleted) => log.removed.push([s.id, deleted]),
    onStale: id => log.stale.push(id),
    onResume: s => log.resumed.push(s.id),
    close: () => {
      log.closed++
      open.value = false
    }
  })

  /** the page\'s `upsert`: a new map and a new object for that id (re-read, poll tick, detail read) */
  const upsert = async (view: TrackingSetView) => {
    byId.value = { ...byId.value, [view.id]: { ...view } }
    await nextTick()
  }
  /** the page\'s `resume()` catch: the refusal is handed down, then the page re-reads */
  const refuseResume = async (basis: TrackingSetView, e: unknown) => {
    resumeRefused.value = { id: basis.id, failure: voluumFailure(e, 'สั่งทำต่อไม่สำเร็จ'), basis }
    await nextTick()
  }
  const settle = async () => {
    await new Promise(resolve => setTimeout(resolve, 0))
    await nextTick()
  }
  const answerDelete = async (how: 'ok' | unknown) => {
    if (how === 'ok') answer!.ok()
    else answer!.fail(how)
    await settle()
  }
  const shown = () => ({ delete: panel.refusals.value.delete?.code ?? null, resume: panel.refusals.value.resume?.code ?? null, confirm: panel.confirmDelete.value })
  return { byId, panelId, open, acc, set, panel, log, upsert, refuseResume, answerDelete, settle, shown }
}

/** "ลบแถวนี้" → "ยืนยันลบแถวนี้" → the API refuses with `reason` */
async function refusedDelete(t: ReturnType<typeof mount>, reason: string) {
  t.panel.askDelete()
  void t.panel.sendDelete()
  await t.answerDelete(conflict(reason))
}

describe('useVoluumPanelActions — a refused delete', () => {
  it('the real-stack sequence: 409 jobInProgress → re-read `creating` → polls → `failed` again', async () => {
    const t = mount()
    await nextTick()
    await refusedDelete(t, 'jobInProgress')
    expect(t.log.stale, 'the page is asked to re-read').toEqual(['a'])
    expect(t.shown()).toEqual({ delete: 'jobInProgress', resume: null, confirm: false })
    expect(t.panel.refusals.value.delete).toMatchObject({ origin: 'request', message: 'มีงานกำลังทำอยู่ รอให้เสร็จก่อน' })

    await t.upsert(creating()) // the re-read: no action is offered in this state — the text must survive it
    expect(t.shown().delete).toBe('jobInProgress')
    for (let i = 0; i < 5; i++) await t.upsert(creating()) // the set is polled every 2 s
    expect(t.shown().delete).toBe('jobInProgress')

    await t.upsert(failedAgain()) // the job ended: no job runs, the text must go
    expect(t.shown()).toEqual({ delete: null, resume: null, confirm: false })
    await t.upsert(failedAgain())
    await t.upsert(creating('a', 'J3')) // and it does not come back with the next job
    expect(t.shown().delete).toBeNull()
  })

  it('409 jobInProgress → the job completes (`landerReady`): text shown while it runs, gone after', async () => {
    const t = mount()
    await nextTick()
    await refusedDelete(t, 'jobInProgress')
    await t.upsert(creating())
    expect(t.shown().delete).toBe('jobInProgress')
    await t.upsert(landerReady())
    expect(t.shown().delete).toBeNull()
  })

  it('409 invalidState → re-read `landerReady`: the text stays as long as the panel shows that set', async () => {
    const t = mount()
    await nextTick()
    await refusedDelete(t, 'invalidState')
    expect(t.shown().delete).toBe('invalidState')
    for (let i = 0; i < 4; i++) await t.upsert(landerReady())
    expect(t.shown().delete).toBe('invalidState')
  })

  it('409 invalidState → `creating` with the outcome not written → `failed`: held, then gone', async () => {
    const t = mount()
    await nextTick()
    await refusedDelete(t, 'invalidState')
    await t.upsert(awaitingOutcome())
    await t.upsert(awaitingOutcome())
    expect(t.shown().delete).toBe('invalidState')
    await t.upsert(failedAgain())
    expect(t.shown().delete).toBeNull()
  })

  it('409 voluumEntitiesExist → re-read `failed`, canDelete false: held; "ลบแถวนี้" is not possible; gone once it is resumed', async () => {
    const t = mount()
    await nextTick()
    await refusedDelete(t, 'voluumEntitiesExist')
    await t.upsert(failedWithEntity())
    await t.upsert(failedWithEntity()) // the panel\'s own detail read
    expect(t.shown()).toEqual({ delete: 'voluumEntitiesExist', resume: null, confirm: false })
    t.panel.askDelete()
    expect(t.panel.confirmDelete.value, 'no confirmation for a set that cannot be deleted').toBe(false)

    t.panel.resume() // the person follows the advice
    expect(t.log.resumed).toEqual(['a'])
    expect(t.shown().delete, 'still true until the resume is accepted').toBe('voluumEntitiesExist')
    await t.upsert(creating('a', 'J3'))
    expect(t.shown().delete).toBeNull()
  })

  it('the stubbed case of round 1 (409, the set stays `failed` and deletable): held across re-reads, cleared by asking again', async () => {
    const t = mount()
    await nextTick()
    await refusedDelete(t, 'voluumEntitiesExist')
    await t.upsert(failed())
    await t.upsert(failed())
    expect(t.shown().delete).toBe('voluumEntitiesExist')
    t.panel.askDelete()
    expect(t.shown()).toEqual({ delete: null, resume: null, confirm: true })
  })

  it('a failed request (network / 5xx): its text is held while the set is `failed`; a second attempt replaces it', async () => {
    const t = mount()
    await nextTick()
    t.panel.askDelete()
    void t.panel.sendDelete()
    await t.answerDelete(new Error('fetch failed'))
    expect(t.log.stale, 'no re-read for a non-409').toEqual([])
    expect(t.panel.refusals.value.delete).toMatchObject({ code: '', message: 'ลบแถวไม่สำเร็จ' })
    await t.upsert(failed())
    expect(t.shown().delete).toBe('')

    t.panel.askDelete()
    void t.panel.sendDelete()
    expect(t.shown().delete, 'cleared when the person acts again').toBeNull()
    await t.answerDelete('ok')
    expect(t.log.removed).toEqual([['a', true]])
    expect(t.log.closed).toBe(1)
  })

  it('404: the row is already gone — reported as removed, panel closed, no text', async () => {
    const t = mount()
    await nextTick()
    t.panel.askDelete()
    void t.panel.sendDelete()
    await t.answerDelete({ response: { status: 404 }, data: { error: 'notFound' } })
    expect(t.log.removed).toEqual([['a', false]])
    expect(t.log.closed).toBe(1)
    expect(t.shown().delete).toBeNull()
  })

  it('the view changes while the DELETE is in flight: the confirmation waits for the answer, then the API\'s reason is shown', async () => {
    const t = mount()
    await nextTick()
    t.panel.askDelete()
    void t.panel.sendDelete()
    await t.upsert(creating())
    expect(t.shown()).toEqual({ delete: null, resume: null, confirm: true })
    expect(t.panel.deleting.value).toBe(true)
    await t.answerDelete(conflict('jobInProgress'))
    expect(t.shown()).toEqual({ delete: 'jobInProgress', resume: null, confirm: false })
    expect(t.panel.refusals.value.delete?.origin).toBe('request')
    expect(t.panel.deleting.value).toBe(false)
  })

  it('a failed request on a set that moved on meanwhile: the reason the view gives, not silence', async () => {
    const t = mount()
    await nextTick()
    t.panel.askDelete()
    void t.panel.sendDelete()
    await t.upsert(creating())
    await t.answerDelete(new Error('fetch failed'))
    expect(t.panel.refusals.value.delete).toMatchObject({ origin: 'view', code: 'jobInProgress' })
    expect(t.panel.confirmDelete.value).toBe(false)
  })

  it('an answer that arrives after the panel moved to another set is not shown there (and does not close it)', async () => {
    const t = mount()
    await nextTick()
    t.panel.askDelete()
    void t.panel.sendDelete()
    t.panelId.value = 'b'
    await nextTick()
    await t.answerDelete(conflict('jobInProgress'))
    expect(t.log.stale, 'set a is still re-read').toEqual(['a'])
    expect(t.shown()).toEqual({ delete: null, resume: null, confirm: false })

    t.panelId.value = 'a'
    await nextTick()
    t.panel.askDelete()
    void t.panel.sendDelete()
    t.panelId.value = 'b'
    await nextTick()
    await t.answerDelete('ok')
    expect(t.log.removed).toEqual([['a', true]])
    expect(t.log.closed, 'the panel of set b stays open').toBe(0)
    expect(t.open.value).toBe(true)
  })
})

describe('useVoluumPanelActions — a refused resume ("ทำต่อ")', () => {
  it('409 jobInProgress: shown in the panel, held through `creating` and its polls, gone when the job ends', async () => {
    const t = mount()
    await nextTick()
    const basis = t.set.value!
    t.panel.resume()
    expect(t.log.resumed).toEqual(['a'])
    await t.refuseResume(basis, conflict('jobInProgress'))
    expect(t.shown()).toEqual({ delete: null, resume: 'jobInProgress', confirm: false })
    expect(t.panel.refusals.value.resume?.message).toBe('มีงานกำลังทำอยู่ รอให้เสร็จก่อน')
    await t.upsert(creating()) // the page\'s re-read after the 409: "ทำต่อ" is not offered in this state
    for (let i = 0; i < 3; i++) await t.upsert(creating())
    expect(t.shown().resume).toBe('jobInProgress')
    await t.upsert(failedAgain())
    expect(t.shown().resume).toBeNull()
  })

  it('409 invalidState (it is `landerReady` now): held while the panel shows the set', async () => {
    const t = mount()
    await nextTick()
    const basis = t.set.value!
    t.panel.resume()
    await t.refuseResume(basis, conflict('invalidState', { state: 'landerReady' }))
    await t.upsert(landerReady())
    await t.upsert(landerReady())
    expect(t.shown().resume).toBe('invalidState')
  })

  it('409 accountNotReady: held across the re-read, the detail read and the account re-read; cleared by pressing "ทำต่อ" again', async () => {
    const t = mount()
    await nextTick()
    const basis = t.set.value!
    t.panel.resume()
    await t.refuseResume(basis, conflict('accountNotReady', { status: 'needsLogin' }))
    expect(t.panel.refusals.value.resume?.message).toBe('บัญชี Voluum ยังไม่พร้อม — ต้องเข้าสู่ระบบ')
    await t.upsert(failed())
    t.acc.value = account('needsLogin', ISO) // the page re-read the account
    await nextTick()
    await t.upsert(failed())
    expect(t.shown().resume).toBe('accountNotReady')

    t.panel.resume()
    expect(t.shown().resume, 'the person acts again: the old answer goes').toBeNull()
    expect(t.log.resumed).toEqual(['a', 'a'])
  })

  it('409 accountNotReady: gone when the account is connected by a later session check', async () => {
    const t = mount()
    t.acc.value = account('checking', ISO)
    await nextTick()
    const basis = t.set.value!
    t.panel.resume()
    await t.refuseResume(basis, conflict('accountNotReady', { status: 'checking' }))
    expect(t.shown().resume).toBe('accountNotReady')
    t.acc.value = account('checking', ISO) // account poll tick
    await nextTick()
    expect(t.shown().resume).toBe('accountNotReady')
    t.acc.value = account('connected', LATER)
    await nextTick()
    expect(t.shown().resume).toBeNull()
  })

  it('409 accountNotReady (T22): gone when the check that made it `checking` fails before reading the panel — `connected` again, same sessionCheckedAt', async () => {
    const t = mount()
    t.acc.value = account('checking', ISO)
    await nextTick()
    const basis = t.set.value!
    t.panel.resume()
    await t.refuseResume(basis, conflict('accountNotReady', { status: 'checking' }))
    expect(t.shown().resume).toBe('accountNotReady')
    await t.upsert(failed()) // the 409 re-read of the set
    expect(t.shown().resume).toBe('accountNotReady')
    t.acc.value = account('connected', ISO) // v1.3 R3: the status is the stored one again, nothing else changed
    await nextTick()
    expect(t.shown().resume, 'not left under an account that is ready').toBeNull()
  })

  it('a delete refusal and a resume refusal are separate: each is cleared by its own action', async () => {
    const t = mount({ a: failedWithEntity('a', 'J1'), b: failed('b') })
    await nextTick()
    const basis = t.set.value!
    t.panel.resume()
    await t.refuseResume(basis, conflict('noClickButton'))
    expect(t.shown().resume).toBe('noClickButton')
    await t.upsert(failed('a')) // (a stub world) deletable again
    await refusedDelete(t, 'voluumEntitiesExist')
    expect(t.shown()).toEqual({ delete: 'voluumEntitiesExist', resume: 'noClickButton', confirm: false })
    t.panel.askDelete()
    expect(t.shown()).toEqual({ delete: null, resume: 'noClickButton', confirm: true })
  })

  it('a refusal of another set, or one that arrives while the panel is closed, is not shown', async () => {
    const t = mount()
    await nextTick()
    await t.refuseResume(t.byId.value.b!, conflict('jobInProgress')) // the row button of set b
    expect(t.shown().resume).toBeNull()

    const basis = t.set.value!
    t.panel.resume()
    t.open.value = false
    await nextTick()
    await t.refuseResume(basis, conflict('jobInProgress'))
    expect(t.shown().resume).toBeNull()
    t.open.value = true
    await nextTick()
    expect(t.shown().resume, 'reopening does not bring an old answer back').toBeNull()
  })
})

describe('useVoluumPanelActions — the delete confirmation', () => {
  it('survives polls and re-reads that leave the set deletable (round 1)', async () => {
    const t = mount()
    await nextTick()
    t.panel.askDelete()
    for (let i = 0; i < 5; i++) await t.upsert(failed())
    await t.upsert(failed('b'))
    expect(t.shown()).toEqual({ delete: null, resume: null, confirm: true })
  })

  it('is withdrawn with the reason when the view stops allowing the delete, and does not reopen by itself', async () => {
    const t = mount()
    await nextTick()
    t.panel.askDelete()
    await t.upsert(creating()) // e.g. the panel\'s detail read: a job was started elsewhere
    expect(t.shown()).toEqual({ delete: 'jobInProgress', resume: null, confirm: false })
    expect(t.panel.refusals.value.delete).toMatchObject({ origin: 'view', message: 'มีงานกำลังทำอยู่ รอให้เสร็จก่อน' })
    expect(t.log.deletes, 'nothing was sent').toEqual([])
    await t.upsert(creating())
    expect(t.shown().delete).toBe('jobInProgress')
    await t.upsert(failedAgain()) // deletable again: the text goes, the confirmation stays closed
    expect(t.shown()).toEqual({ delete: null, resume: null, confirm: false })
  })

  it('is withdrawn as invalidState (`landerReady`) and as voluumEntitiesExist (`failed`, something saved)', async () => {
    const t = mount()
    await nextTick()
    t.panel.askDelete()
    await t.upsert(landerReady())
    expect(t.shown()).toEqual({ delete: 'invalidState', resume: null, confirm: false })

    const u = mount()
    await nextTick()
    u.panel.askDelete()
    await u.upsert(failedWithEntity())
    expect(u.shown()).toEqual({ delete: 'voluumEntitiesExist', resume: null, confirm: false })
    expect(u.panel.refusals.value.delete?.message).toBe('ชุดนี้มีของที่สร้างใน Voluum แล้ว ลบแถวไม่ได้ — กด “ทำต่อ” แทน')
  })

  it('"ทำต่อ" closes an open confirmation: the person\'s own resume is not reported as a refused delete', async () => {
    const t = mount()
    await nextTick()
    t.panel.askDelete()
    t.panel.resume()
    expect(t.panel.confirmDelete.value).toBe(false)
    await t.upsert(creating('a', 'J3')) // the 202 view
    expect(t.shown()).toEqual({ delete: null, resume: null, confirm: false })
  })

  it('cancel closes it and leaves no text', async () => {
    const t = mount()
    await nextTick()
    t.panel.askDelete()
    t.panel.cancelDelete()
    expect(t.shown()).toEqual({ delete: null, resume: null, confirm: false })
  })
})

describe('useVoluumPanelActions — reset', () => {
  it('closing, reopening, another set or a dropped set clears both texts and the confirmation', async () => {
    const t = mount()
    await nextTick()
    const arm = async () => {
      const basis = t.set.value!
      await refusedDelete(t, 'voluumEntitiesExist')
      t.panel.resume()
      await t.refuseResume(basis, conflict('noClickButton'))
      t.panel.askDelete()
      expect(t.shown()).toEqual({ delete: null, resume: 'noClickButton', confirm: true })
    }
    const clean = { delete: null, resume: null, confirm: false }

    await arm()
    t.open.value = false
    await nextTick()
    expect(t.shown()).toEqual(clean)
    t.open.value = true
    await nextTick()
    expect(t.shown()).toEqual(clean)

    await arm()
    t.panelId.value = 'b'
    await nextTick()
    expect(t.shown()).toEqual(clean)

    await arm()
    t.byId.value = { a: t.byId.value.a! } // set b dropped (404 re-read) → the panel shows "missing"
    await nextTick()
    expect(t.shown()).toEqual(clean)
  })

  it('switching from a set with an open confirmation to one that is not deletable leaves no text on the new set', async () => {
    const t = mount({ a: failed('a'), b: creating('b') })
    await nextTick()
    t.panel.askDelete()
    t.panelId.value = 'b'
    await nextTick()
    expect(t.shown()).toEqual({ delete: null, resume: null, confirm: false })
  })
})
