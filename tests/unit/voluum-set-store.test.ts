/**
 * FEAT-110 T20 (code review item 1) — `/voluum`'s set end handling: a set that leaves the open state fires the page's end
 * (toast + one `loadAccount()`) **exactly once, whichever read saw it first** — the poll, the list, the panel's detail
 * read or the re-read after a 409 — and an older answer never re-opens a finished set or hides a resumed one.
 *
 * T22 (second review, contract v1.3 R10) — "older" is the BO's own request order (the number a request took when it was
 * sent), never the row's `updatedAt`: that one is stamped by the API host for create / resume and by a worker node for
 * outcomes. The fixtures below carry `updatedAt` values that are skewed on purpose; no expectation may depend on them.
 *
 * Before T20 only the poll's `onEnd` did it: a non-poll read that stored the terminal view first made
 * `watch(openSetIds) → track()` stop the loop without `onEnd` (no toast, no account re-read: after
 * `voluumSessionExpired` the strip stayed `connected` and create stayed enabled).
 *
 * T24 (third review, contract v1.4 R16) — the table (`rowIds`, `total`) is the store's: a list answer requested before a
 * create was accepted does not remove the created row (last describe).
 *
 * The page wiring is reproduced as in `pages/voluum.vue`: `useVoluumSetStore` + a watcher on `openIds` that calls
 * `track()` of a poll stand-in whose answer step is `useMssgPoll.tick()`'s (`onUpdate` → stop + `onEnd` when the view
 * no longer needs a poll; `awaitOutcome` keeps the loop while the outcome is not written).
 */
import { nextTick, watch } from 'vue'
import { describe, expect, it } from 'vitest'
import type { TrackingSetView, VoluumJobView } from '../../shared/types/voluum'
import { useVoluumSetStore } from '../../app/composables/useVoluumSetStore'
import { voluumJobIsOpen, voluumRequestOrder, voluumSetOutcomeWait } from '../../app/utils/voluum'

const T0 = '2026-12-17T10:00:00.000Z'
const T1 = '2026-12-17T10:00:10.000Z'
const T2 = '2026-12-17T10:00:20.000Z'
const T3 = '2026-12-17T10:00:30.000Z'

function job(id: string, status: VoluumJobView['status']): VoluumJobView {
  const open = status === 'pending' || status === 'waiting' || status === 'active'
  return { id, type: 'voluumSetCreate', status, step: open ? 'creatingTrafficSource' : 'done', queuedAt: T0, finishedAt: open ? null : T1 }
}

function view(id: string, o: Partial<TrackingSetView> = {}): TrackingSetView {
  return {
    id,
    workspaceId: 'w',
    workspaceName: 'Team A',
    createdBy: null,
    name: `Set ${id}`,
    state: 'creating',
    link: null,
    trackingDomain: 'example.test',
    clickUrl: null,
    voluumWorkspace: 'Initial (default)',
    trafficSource: { state: 'pending', voluumId: null, name: null, saveSentAt: null, createdAt: null },
    lander: { state: 'pending', voluumId: null, name: null, saveSentAt: null, createdAt: null, url: null, verify: null, scriptMatches: null },
    progress: { done: 0, total: 2 },
    canDelete: false,
    job: job('J1', 'active'),
    lastError: null,
    events: [],
    createdAt: T0,
    updatedAt: T0,
    ...o
  }
}

/** J1 running (as created) */
const running = (id = 'a', jobId = 'J1', at = T0) => view(id, { job: job(jobId, 'active'), updatedAt: at })
/** the job ended `voluumSessionExpired` and the outcome is written */
const expired = (id = 'a', jobId = 'J1', at = T1) => view(id, {
  state: 'failed',
  canDelete: true,
  job: job(jobId, 'failed'),
  lastError: { code: 'voluumSessionExpired', message: 'x', at },
  updatedAt: at
})
/** the job ended, the outcome is not written yet (row still `creating`, same row write time) */
const awaiting = (id = 'a', jobId = 'J1', at = T0) => view(id, { job: job(jobId, 'failed'), updatedAt: at })
const ready = (id = 'a', jobId = 'J1', at = T1) => view(id, { state: 'landerReady', job: job(jobId, 'completed'), updatedAt: at })

/**
 * the page: request order + store + `watch(openIds → track)` + a poll stand-in with `useMssgPoll`'s answer step.
 * `send()` = a request leaves now (its number); `read(view)` = a request that is sent and answered at once.
 */
function page() {
  const ends: TrackingSetView[] = []
  let accountReads = 0
  const order = voluumRequestOrder()
  const store = useVoluumSetStore({
    order,
    onEnd: (v) => {
      ends.push(v)
      accountReads++ // the page: notifySetEnd(v) + loadAccount()
    }
  })
  const loops = new Set<string>()
  const timedOut = new Set<string>()
  let followedAgain = 0
  function follow(id: string) {
    timedOut.delete(id)
    loops.add(id)
  }
  function track(ids: string[]) {
    for (const id of [...loops]) if (!ids.includes(id)) loops.delete(id)
    for (const id of ids) if (!timedOut.has(id)) loops.add(id)
  }
  watch(store.openIds, ids => track(ids))
  const send = () => order.sent()
  /** a detail read / 409 re-read / … sent and answered now */
  const read = (v: TrackingSetView) => store.upsert(v, send())
  /** a list request sent and answered now (`total` = the answer's own, default its row count); returns the table's ids */
  const list = (sets: TrackingSetView[], keep: string[] = [], total?: number) => listAnswer(sets, send(), keep, total)
  /** the answer of the list request numbered `seq` (the page applies only its latest list request's answer) */
  function listAnswer(sets: TrackingSetView[], seq: number, keep: string[] = [], total?: number): string[] {
    store.replaceWith(sets, seq, keep, total)
    return [...store.rowIds.value]
  }
  /** the page's `onCreated`: the 202 of `POST /tracking-sets`; `inTable` = page 1, no search, the set's workspace shown */
  const create = (v: TrackingSetView, inTable = true) => store.created(v, inTable)
  /** the page's `dropSet` (DELETE accepted / 404) */
  const remove = (id: string) => store.drop(id)
  /** the page's `onSetEnd` */
  function onSetEnd(v: TrackingSetView) {
    if (store.pollEnded(v)) {
      followedAgain++
      follow(v.id)
    }
  }
  /**
   * one answer of the set's loop (the part of `useMssgPoll.tick` after `await read()`); `seq` = the number the loop's
   * request took when it was sent (default: sent just now)
   */
  function pollAnswer(v: TrackingSetView, seq: number = send()): 'notPolling' | 'continue' | 'ended' {
    if (!loops.has(v.id)) return 'notPolling' // stopped meanwhile: the engine drops the answer
    store.upsert(v, seq)
    if (voluumJobIsOpen(v.job)) return 'continue' // the engine's `needsPoll`
    if (voluumSetOutcomeWait(v)) return 'continue' // its `awaitOutcome`
    loops.delete(v.id)
    onSetEnd(v)
    return 'ended'
  }
  function timeOut(id: string) {
    loops.delete(id)
    timedOut.add(id)
  }
  return {
    store,
    ends,
    loops,
    send,
    read,
    list,
    listAnswer,
    create,
    remove,
    pollAnswer,
    timeOut,
    get rows() {
      return [...store.rowIds.value]
    },
    get total() {
      return store.total.value
    },
    get accountReads() {
      return accountReads
    },
    get followedAgain() {
      return followedAgain
    }
  }
}

describe('set end — exactly once, whichever read saw it first (T20 item 1)', () => {
  it('a non-poll read (panel detail) sees the end first → one end + one account re-read; the poll does not repeat it', async () => {
    const p = page()
    p.store.acted(running()) // create answer
    await nextTick()
    expect(p.loops.has('a')).toBe(true)

    expect(p.read(expired())).toBe(true) // detail read / 409 re-read
    expect(p.ends.map(v => v.state)).toEqual(['failed'])
    expect(p.ends[0]!.lastError?.code).toBe('voluumSessionExpired')
    expect(p.accountReads).toBe(1)

    await nextTick() // track() stops the loop
    expect(p.loops.has('a')).toBe(false)
    expect(p.pollAnswer(expired())).toBe('notPolling') // the loop's in-flight answer lands after the stop
    expect(p.ends).toHaveLength(1)
    expect(p.accountReads).toBe(1)
  })

  it('… also when the poll answer lands before the watcher ran (same tick)', async () => {
    const p = page()
    p.store.acted(running())
    await nextTick()
    const pollReq = p.send() // the loop's read is in flight
    p.list([expired()]) // list read, sent later, answered first
    expect(p.pollAnswer(expired(), pollReq)).toBe('ended') // loop still registered: onUpdate (older by order, ignored) + onEnd
    await nextTick()
    expect(p.ends).toHaveLength(1)
    expect(p.accountReads).toBe(1)
    expect(p.followedAgain, 'the stored view is settled: nothing to follow').toBe(0)
  })

  it('a list answer sees the end first → one end', async () => {
    const p = page()
    p.list([running()])
    await nextTick()
    p.list([ready()])
    await nextTick()
    expect(p.ends.map(v => v.state)).toEqual(['landerReady'])
    expect(p.loops.size).toBe(0)
  })

  it('the poll sees the end first → one end; a later list / detail read of the same end adds nothing', async () => {
    const p = page()
    p.store.acted(running())
    await nextTick()
    expect(p.pollAnswer(expired())).toBe('ended')
    expect(p.ends).toHaveLength(1)
    await nextTick()
    p.list([expired()])
    p.read(expired())
    await nextTick()
    expect(p.ends).toHaveLength(1)
    expect(p.accountReads).toBe(1)
  })

  it('the poll sees the end, then an OLDER detail answer (asked before the poll\'s read, job still open) lands → ignored: no re-open, no loop, no second end', async () => {
    const p = page()
    p.store.acted(running())
    await nextTick()
    const detailReq = p.send() // started before the end …
    p.pollAnswer(expired())
    await nextTick()
    expect(p.store.upsert(running('a', 'J1', T3), detailReq), '… answered after it (its updatedAt is even later: not looked at)').toBe(false)
    await nextTick()
    expect(p.store.byId.value.a!.state).toBe('failed')
    expect(p.store.openIds.value).toEqual([])
    expect(p.loops.size).toBe(0)
    expect(p.ends).toHaveLength(1)
  })

  it('two reads in flight served in the other order: the LATER-sent one shows the ended job open again → ignored (a job that is over never opens again)', async () => {
    const p = page()
    p.store.acted(running('a', 'J1', T0))
    await nextTick()
    p.read(ready('a', 'J1', T0))
    expect(p.read(running('a', 'J1', T0)), 'a higher request number, the same job at an earlier stage').toBe(false)
    await nextTick()
    expect(p.ends).toHaveLength(1)
    expect(p.loops.size).toBe(0)
  })

  it('… and the LATER-sent one shows the written outcome missing again (job over, row `creating`) → ignored: the set is not re-opened', async () => {
    const p = page()
    p.store.acted(running())
    await nextTick()
    p.pollAnswer(expired())
    await nextTick()
    expect(p.read(awaiting()), 'served before the outcome write, landed after').toBe(false)
    await nextTick()
    expect(p.store.byId.value.a!.state).toBe('failed')
    expect(p.loops.size).toBe(0)
    expect(p.ends).toHaveLength(1)
  })

  it('outcome not written yet (job over, row `creating`) is still open: no end until `failed` is written', async () => {
    const p = page()
    p.store.acted(running())
    await nextTick()
    expect(p.pollAnswer(awaiting())).toBe('continue')
    p.read(awaiting()) // the panel's detail read sees the same
    await nextTick()
    expect(p.ends).toHaveLength(0)
    expect(p.loops.has('a')).toBe(true)
    p.read(expired()) // 409 re-read sees the written outcome first
    await nextTick()
    expect(p.ends).toHaveLength(1)
    expect(p.loops.size).toBe(0)
  })

  it('the loop timed out (15 min / 90 s): the end seen later by any read still fires once', async () => {
    const p = page()
    p.store.acted(running())
    await nextTick()
    p.timeOut('a')
    p.list([running()]) // still open: not followed (timed out), no end
    await nextTick()
    expect(p.loops.size).toBe(0)
    expect(p.ends).toHaveLength(0)
    p.list([expired()])
    expect(p.ends).toHaveLength(1)
    expect(p.accountReads).toBe(1)
  })

  it('a set never seen open (a finished row of the list) never fires', async () => {
    const p = page()
    p.list([expired('a'), ready('b')])
    p.read(expired('a'))
    await nextTick()
    expect(p.ends).toHaveLength(0)
  })

  it('one end per open period: end → resume (new job) → end again = 2', async () => {
    const p = page()
    p.store.acted(running('a', 'J1', T0))
    await nextTick()
    p.pollAnswer(expired('a', 'J1', T1))
    await nextTick()
    p.store.acted(running('a', 'J2', T2)) // resume answer
    await nextTick()
    expect(p.loops.has('a')).toBe(true)
    p.read(ready('a', 'J2', T3)) // panel detail read sees J2's end first
    await nextTick()
    expect(p.pollAnswer(ready('a', 'J2', T3))).toBe('notPolling')
    expect(p.ends.map(v => `${v.job?.id}:${v.state}`)).toEqual(['J1:failed', 'J2:landerReady'])
  })

  it('the poll ends on an OLDER answer (J1 failed) after a resume stored J2 → no end, the loop is followed again — once', async () => {
    const p = page()
    p.read(expired('a', 'J1', T1)) // the person looks at a failed set
    const stray = p.send() // a read of that set leaves just before "ทำต่อ" is accepted
    p.store.acted(running('a', 'J2', T2)) // "ทำต่อ" answered
    await nextTick()
    expect(p.loops.has('a')).toBe(true)
    expect(p.pollAnswer(expired('a', 'J1', T1), stray)).toBe('ended') // a read sent before the resume was accepted
    expect(p.store.byId.value.a!.job?.id).toBe('J2') // not hidden behind J1
    expect(p.ends).toHaveLength(0)
    expect(p.loops.has('a')).toBe(true) // followed again
    expect(p.followedAgain).toBe(1)
    expect(p.pollAnswer(running('a', 'J2', T2)), 'the followed loop\'s own read has a new number: applied').toBe('continue')
    expect(p.pollAnswer(expired('a', 'J2', T3))).toBe('ended')
    expect(p.ends.map(v => v.job?.id)).toEqual(['J2'])
    expect(p.followedAgain, 'no second follow: the end was applied').toBe(1)
    expect(p.loops.size).toBe(0)
  })

  it('a set with an open job that leaves the list page (filter / search) keeps its loop and its end', async () => {
    const p = page()
    p.list([running('a'), expired('b')])
    await nextTick()
    p.list([expired('b')]) // filter: `a` not on this page
    await nextTick()
    expect(Object.keys(p.store.byId.value).sort()).toEqual(['a', 'b'])
    expect(p.loops.has('a')).toBe(true)
    p.pollAnswer(expired('a'))
    await nextTick()
    expect(p.ends.map(v => v.id)).toEqual(['a'])
    p.list([expired('b')]) // the finished off-page set is dropped by the next list answer
    expect(Object.keys(p.store.byId.value)).toEqual(['b'])
  })

  it('a dropped set (404 / deleted) never fires', async () => {
    const p = page()
    p.store.acted(running())
    await nextTick()
    p.store.drop('a')
    p.store.drop('zz') // unknown id: no-op
    await nextTick()
    expect(p.store.pollEnded(expired())).toBe(false)
    p.list([expired()]) // a later list still showing it as finished
    expect(p.ends).toHaveLength(0)
  })

  it('a list answer keeps the panel id and the history of the detail read; an older list answer does not replace the row', async () => {
    const p = page()
    const listReq = p.send() // a list request leaves …
    const withEvents = expired('a', 'J1', T1)
    withEvents.events = [{ at: T1, type: 'failed', detail: { code: 'voluumSessionExpired' } }]
    p.read(withEvents) // … the detail read is sent and answered meanwhile
    p.list([expired('b')], ['a'])
    expect(p.store.byId.value.a!.events).toHaveLength(1)
    const olderRow = view('a', { state: 'failed', job: job('J1', 'failed'), lastError: { code: 'workerLost', message: 'x', at: T3 }, updatedAt: T3 })
    p.store.replaceWith([olderRow], listReq, []) // the earlier list lands last (its row even carries a later updatedAt)
    expect(p.store.byId.value.a!.lastError?.code, 'the row asked later stays').toBe('voluumSessionExpired')
    p.list([expired('a', 'J1', T1)], []) // same row without events (list)
    expect(p.store.byId.value.a!.events).toHaveLength(1)
  })
})

/**
 * T22 item 1 — the reviewer's cases. API host (create / resume / check) and worker node (outcomes) stamp `updatedAt`
 * with their own clocks; 2–3 s apart is normal. T20's `voluumViewIsOlder` compared them.
 */
describe('order of answers = the BO\'s request order, not `updatedAt` (T22, contract v1.3 R10)', () => {
  const API = (s: number) => `2026-12-17T10:00:${String(s).padStart(2, '0')}.000Z`
  /** the worker node's clock is 3 s behind the API's */
  const BEHIND = (s: number) => API(s - 3)
  /** the worker node's clock is 3 s ahead of the API's */
  const AHEAD = (s: number) => API(s + 3)

  it('worker clock BEHIND: the outcome carries an EARLIER updatedAt than the create answer → it is applied: one end, the loop is over', async () => {
    const p = page()
    p.store.acted(running('a', 'J1', API(10))) // 202 of create, stamped by the API at :10
    await nextTick()
    expect(p.loops.has('a')).toBe(true)
    const outcome = expired('a', 'J1', BEHIND(12)) // written 2 s later by the node, whose clock says :09
    expect(Date.parse(outcome.updatedAt)).toBeLessThan(Date.parse(p.store.byId.value.a!.updatedAt))
    expect(p.pollAnswer(outcome)).toBe('ended')
    await nextTick()
    expect(p.store.byId.value.a!.state, 'T20 dropped this view: the row stayed `creating`').toBe('failed')
    expect(p.ends.map(v => v.lastError?.code)).toEqual(['voluumSessionExpired'])
    expect(p.accountReads).toBe(1)
    expect(p.followedAgain, 'T20 re-followed here with a fresh 15 min deadline, forever').toBe(0)
    expect(p.loops.size).toBe(0)
  })

  it('worker clock BEHIND, each progress view older-stamped than the last applied one: all applied in request order', async () => {
    const p = page()
    p.store.acted(running('a', 'J1', API(10)))
    await nextTick()
    expect(p.pollAnswer(view('a', { job: { ...job('J1', 'active'), step: 'creatingLander' }, updatedAt: BEHIND(11) }))).toBe('continue')
    expect(p.store.byId.value.a!.job?.step).toBe('creatingLander')
    expect(p.pollAnswer(ready('a', 'J1', BEHIND(12)))).toBe('ended')
    expect(p.ends.map(v => v.state)).toEqual(['landerReady'])
  })

  it('worker clock AHEAD: a quick "ทำต่อ" answers with an EARLIER updatedAt than the failure it follows → the resume is shown and followed', async () => {
    const p = page()
    p.list([expired('a', 'J1', AHEAD(10))]) // J1's failure, stamped :13 by the node
    await nextTick()
    const resumed = running('a', 'J2', API(11)) // the person presses "ทำต่อ" 1 s later; the API stamps :11
    expect(Date.parse(resumed.updatedAt)).toBeLessThan(Date.parse(p.store.byId.value.a!.updatedAt))
    p.store.acted(resumed)
    await nextTick()
    expect(p.store.byId.value.a!.job?.id, 'T20 ignored this answer').toBe('J2')
    expect(p.store.byId.value.a!.state).toBe('creating')
    expect(p.loops.has('a')).toBe(true)
    expect(p.pollAnswer(ready('a', 'J2', AHEAD(20)))).toBe('ended')
    expect(p.ends.map(v => `${v.job?.id}:${v.state}`)).toEqual(['J2:landerReady'])
  })

  it('worker clock AHEAD: the previous job\'s end, asked before the resume was accepted, lands after it with a LATER updatedAt → still ignored (T20: resume hidden)', async () => {
    const p = page()
    p.list([expired('a', 'J1', AHEAD(10))])
    await nextTick()
    const detailReq = p.send() // the panel's detail read leaves …
    p.store.acted(running('a', 'J2', API(11))) // … "ทำต่อ" is accepted (stamped :11) …
    await nextTick()
    const late = expired('a', 'J1', AHEAD(10)) // … and the detail answer still shows J1's end, stamped :13
    expect(Date.parse(late.updatedAt)).toBeGreaterThan(Date.parse(p.store.byId.value.a!.updatedAt))
    expect(p.store.upsert(late, detailReq), 'ordered by updatedAt this would hide J2').toBe(false)
    await nextTick()
    expect(p.store.byId.value.a!.job?.id).toBe('J2')
    expect(p.loops.has('a')).toBe(true)
    expect(p.ends).toHaveLength(0)
  })

  it('worker clock BEHIND: a stale `creating` answer (asked before the end) carries a LATER updatedAt than the outcome → still ignored (T20: stale answer after the end)', async () => {
    const p = page()
    p.store.acted(running('a', 'J1', API(10)))
    await nextTick()
    const listReq = p.send()
    p.pollAnswer(expired('a', 'J1', BEHIND(12))) // outcome stamped :09
    await nextTick()
    const stale = running('a', 'J1', API(10)) // the list row as the API wrote it at :10
    expect(Date.parse(stale.updatedAt)).toBeGreaterThan(Date.parse(p.store.byId.value.a!.updatedAt))
    p.store.replaceWith([stale], listReq)
    await nextTick()
    expect(p.store.byId.value.a!.state).toBe('failed')
    expect(p.loops.size).toBe(0)
    expect(p.ends).toHaveLength(1)
  })

  it('equal request numbers are not "older": one list answer stores every row it carries; the same answer twice is harmless', async () => {
    const p = page()
    const req = p.send()
    p.store.replaceWith([running('a'), expired('b')], req)
    p.store.replaceWith([running('a'), expired('b')], req)
    expect(Object.keys(p.store.byId.value).sort()).toEqual(['a', 'b'])
    expect(p.store.upsert(expired('a'), req)).toBe(true)
    expect(p.ends).toHaveLength(1)
  })

  it('the user\'s accepted action outranks every request sent before it, also one sent after the action\'s own request', async () => {
    const p = page()
    p.read(expired('a', 'J1', T1))
    // "ทำต่อ" is sent; a poll of another reader is sent right after it and served BEFORE the API applied the resume
    const afterResumeWasSent = p.send()
    p.store.acted(running('a', 'J2', T0)) // the 202 arrives
    expect(p.store.upsert(expired('a', 'J1', T1), afterResumeWasSent)).toBe(false)
    expect(p.store.byId.value.a!.job?.id).toBe('J2')
    expect(p.read(running('a', 'J2', T0)), 'a read sent after the 202 is news').toBe(true)
  })

  it('the 202 of the person\'s own action is always stored — also when a faster read already showed that job over (one read later: one end)', async () => {
    const p = page()
    p.read(expired('a', 'J1', T1))
    p.read(expired('a', 'J2', T3)) // J2 failed at once; a list read saw it before the 202 arrived
    expect(p.ends).toHaveLength(0) // never seen open
    p.store.acted(running('a', 'J2', T2))
    await nextTick()
    expect(p.store.byId.value.a!.state, 'what the person just did is shown').toBe('creating')
    expect(p.loops.has('a')).toBe(true)
    expect(p.pollAnswer(expired('a', 'J2', T3))).toBe('ended')
    expect(p.ends.map(v => v.job?.id), 'the person\'s action ended: said once').toEqual(['J2'])
    expect(p.loops.size).toBe(0)
  })

  it('… and when the answer re-uses the id of the job that just ended (not the API\'s way; a stub\'s) — the action is still shown and followed', async () => {
    const p = page()
    p.list([expired('a', 'J1', T1)])
    p.store.acted(running('a', 'J1', T1)) // same job id, same updatedAt
    await nextTick()
    expect(p.store.byId.value.a!.state).toBe('creating')
    expect(p.loops.has('a')).toBe(true)
    expect(p.pollAnswer(running('a', 'J1', T1))).toBe('continue')
    expect(p.pollAnswer(ready('a', 'J1', T1))).toBe('ended')
    expect(p.ends.map(v => v.state)).toEqual(['landerReady'])
  })

  it('a removed set stays removed for a list that was asked before the removal; a list asked after it decides again', async () => {
    const p = page()
    p.list([expired('a'), expired('b')])
    const listReq = p.send() // a list request is in flight …
    p.store.drop('a') // … DELETE accepted
    expect(p.listAnswer([expired('a'), expired('b')], listReq), 'the row does not come back').toEqual(['b'])
    expect(Object.keys(p.store.byId.value)).toEqual(['b'])
    expect(p.store.upsert(expired('a'), listReq), 'nor through a single read asked before').toBe(false)
    expect(p.list([expired('a'), expired('b')]), 'the API still lists it for a request sent afterwards').toEqual(['a', 'b'])
    expect(Object.keys(p.store.byId.value).sort()).toEqual(['a', 'b'])
  })

  it('… and the count follows the table: −1 at the removal, the stale answer\'s `total` without the removed row', async () => {
    const p = page()
    p.list([expired('a'), expired('b')], [], 60) // 60 sets in all, two shown here
    expect(p.total).toBe(60)
    const listReq = p.send()
    expect(p.remove('a'), 'it was a row of the table').toBe(true)
    expect(p.rows).toEqual(['b'])
    expect(p.total).toBe(59)
    p.listAnswer([expired('a'), expired('b')], listReq, [], 60) // asked before the removal: still counts the row
    expect(p.rows).toEqual(['b'])
    expect(p.total).toBe(59)
    expect(p.remove('zz'), 'not a row: nothing to count').toBe(false)
    expect(p.total).toBe(59)
  })
})

/**
 * T24 — contract v1.4 R16: "a list answer requested before a create was accepted does not remove the created row from
 * the table". Before: `loadList` took `rowIds` / `total` from the answer as it was — the set the page had just put on
 * top vanished from the table while its job ran (it stayed in the map, followed, invisible).
 */
describe('a set created here stays in the table (T24, contract v1.4 R16)', () => {
  it('a list requested BEFORE the create\'s 202 and answered AFTER it: the created row stays on top and stays counted', async () => {
    const p = page()
    p.list([expired('a'), expired('b')], [], 2)
    const listReq = p.send() // a list request leaves (retry, a re-read after another set's change, …)
    p.create(running('n', 'J9')) // the 202 of POST /tracking-sets
    await nextTick()
    expect(p.rows).toEqual(['n', 'a', 'b'])
    expect(p.total).toBe(3)
    expect(p.listAnswer([expired('a'), expired('b')], listReq, [], 2), 'the stale answer does not know the new set').toEqual(['n', 'a', 'b'])
    expect(p.total, 'the answer\'s total + the row it did not know').toBe(3)
    expect(p.store.byId.value.n!.job?.id).toBe('J9')
    await nextTick()
    expect(p.loops.has('n'), 'and its job is still followed').toBe(true)
  })

  it('… with more sets than one page: `total` is the answer\'s + 1, not the number of rows shown', async () => {
    const p = page()
    p.list([expired('a'), expired('b')], [], 60)
    const listReq = p.send()
    p.create(running('n', 'J9'))
    expect(p.total).toBe(61)
    p.listAnswer([expired('a'), expired('b')], listReq, [], 60)
    expect(p.rows).toEqual(['n', 'a', 'b'])
    expect(p.total).toBe(61)
  })

  it('the first load is still in flight (empty table): the stale empty answer does not empty it again', async () => {
    const p = page()
    const firstLoad = p.send()
    p.create(running('n', 'J9'))
    expect(p.rows).toEqual(['n'])
    expect(p.total).toBe(1)
    expect(p.listAnswer([], firstLoad, [], 0)).toEqual(['n'])
    expect(p.total).toBe(1)
  })

  it('the list was requested before the 202 arrived but served after the insert (it carries the row): no second row, the answer\'s count, the 202\'s view kept', async () => {
    const p = page()
    p.list([expired('a')], [], 1)
    const listReq = p.send()
    p.create(view('n', { job: { ...job('J9', 'active'), step: 'creatingLander' } })) // what the person's action answered
    p.listAnswer([running('n', 'J9'), expired('a')], listReq, [], 2) // the row as the list saw it a moment earlier
    expect(p.rows).toEqual(['n', 'a'])
    expect(p.total).toBe(2)
    expect(p.store.byId.value.n!.job?.step, 'asked before the accepted action: its view of the row is not applied (R10)').toBe('creatingLander')
  })

  it('… and when that answer lands before the 202: the row is not added twice, nor counted twice', async () => {
    const p = page()
    p.list([running('n', 'J9'), expired('a')], [], 2) // a list served after the insert, answered before the 202
    p.create(running('n', 'J9'))
    expect(p.rows).toEqual(['n', 'a'])
    expect(p.total).toBe(2)
  })

  it('a list requested AFTER the 202 decides: it was served after the insert, with the page\'s filter', async () => {
    const p = page()
    p.list([expired('a')], [], 1)
    p.create(running('n', 'J9'))
    expect(p.list([running('n', 'J9'), expired('a')], [], 2)).toEqual(['n', 'a'])
    expect(p.total).toBe(2)
    // the person then searches: the answer of that request does not carry the set → it leaves the table (still followed)
    expect(p.list([expired('a')], [], 1)).toEqual(['a'])
    expect(p.total).toBe(1)
    await nextTick()
    expect(p.loops.has('n')).toBe(true)
    expect(p.store.byId.value.n, 'open: stays in the map').toBeTruthy()
  })

  it('once a list requested after the 202 has decided, the set is an ordinary row again (nothing keeps it against a later answer)', async () => {
    const p = page()
    const before = p.send()
    p.create(running('n', 'J9'))
    expect(p.list([expired('a')], [], 1), 'asked after the 202, without the set (another filter)').toEqual(['a'])
    // not a sequence of the page (it applies only its latest list request's answer) — the rule itself: the memory is gone
    expect(p.listAnswer([expired('a')], before, [], 1)).toEqual(['a'])
    expect(p.total).toBe(1)
  })

  it('a set created while it does not belong to the table (search / another workspace / page 2) is not put there — nor by a stale answer', async () => {
    const p = page()
    p.list([expired('a')], [], 1)
    const listReq = p.send()
    p.create(running('n', 'J9'), false)
    expect(p.rows).toEqual(['a'])
    expect(p.total).toBe(1)
    expect(p.listAnswer([expired('a')], listReq, [], 1)).toEqual(['a'])
    expect(p.total).toBe(1)
    await nextTick()
    expect(p.loops.has('n'), 'followed all the same').toBe(true)
  })

  it('two sets created while one list request is in flight: both stay, the newer one on top, both counted', async () => {
    const p = page()
    p.list([expired('a')], [], 1)
    const listReq = p.send()
    p.create(running('n1', 'J8'))
    p.create(running('n2', 'J9'))
    expect(p.rows).toEqual(['n2', 'n1', 'a'])
    expect(p.listAnswer([expired('a')], listReq, [], 1)).toEqual(['n2', 'n1', 'a'])
    expect(p.total).toBe(3)
    // a list asked between the two 202s: the API had n1 by then, n2 maybe not
    const q = page()
    q.list([expired('a')], [], 1)
    q.create(running('n1', 'J8'))
    const between = q.send()
    q.create(running('n2', 'J9'))
    expect(q.listAnswer([running('n1', 'J8'), expired('a')], between, [], 2)).toEqual(['n2', 'n1', 'a'])
    expect(q.total).toBe(3)
  })

  it('the created set\'s job ended before the stale list answer landed: the row still stays (and is not pruned from the map); one end', async () => {
    const p = page()
    p.list([expired('a')], [], 1)
    const listReq = p.send()
    p.create(running('n', 'J9'))
    await nextTick()
    expect(p.pollAnswer(expired('n', 'J9'))).toBe('ended') // e.g. `accountNotReady` race: failed at once
    expect(p.ends.map(v => v.id)).toEqual(['n'])
    expect(p.listAnswer([expired('a')], listReq, [], 1)).toEqual(['n', 'a'])
    expect(p.store.byId.value.n?.state, 'no longer open — kept because it is a row').toBe('failed')
    expect(p.total).toBe(2)
    expect(p.ends).toHaveLength(1)
  })

  it('created, then removed (deleted here / 404) before the stale answer: it stays removed and is not counted', async () => {
    const p = page()
    p.list([expired('a')], [], 1)
    const listReq = p.send()
    p.create(running('n', 'J9'))
    expect(p.remove('n')).toBe(true)
    expect(p.rows).toEqual(['a'])
    expect(p.total).toBe(1)
    expect(p.listAnswer([expired('a')], listReq, [], 1)).toEqual(['a'])
    expect(p.total).toBe(1)
    expect(p.store.byId.value.n).toBeUndefined()
  })

  it('"ทำต่อ" is not a create: a resumed set that the list does not carry (another page / filter) is not put in the table', async () => {
    const p = page()
    p.read(expired('z', 'J1')) // known through the open panel only
    p.list([expired('a')], ['z'], 1)
    const listReq = p.send()
    p.store.acted(running('z', 'J2')) // resume answer
    expect(p.listAnswer([expired('a')], listReq, ['z'], 1)).toEqual(['a'])
    expect(p.total).toBe(1)
  })
})
