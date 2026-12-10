/**
 * FEAT-107 review R4 — "the job is over but its failure is not written yet": the pure rules of `app/utils/fouralink.ts`
 * and the opt-in `awaitOutcome` of the shared poll engine (`app/composables/useMssgPoll.ts`, Nuxt auto-imports stubbed).
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { effectScope, onScopeDispose, ref } from 'vue'
import type { FouralinkAccountView, FouralinkJobView, FouralinkLinkView } from '../../shared/types/fouralink'
import {
  FOURALINK_OUTCOME_QUIET_WAIT_MS,
  FOURALINK_OUTCOME_WAIT_MS,
  fouralinkAccountAwaitsOutcome,
  fouralinkAccountNeedsPoll,
  fouralinkAccountOutcomeWait,
  fouralinkErrorIsFromJob,
  fouralinkJobError,
  fouralinkLinkAwaitsOutcome,
  fouralinkLinkNeedsPoll,
  fouralinkLinkOutcomeWait
} from '../../app/utils/fouralink'

const QUEUED = '2026-12-10T10:00:00.000Z'
const OLD = '2026-12-10T09:00:00.000Z'
const NEW = '2026-12-10T10:01:00.000Z'

function job(status: FouralinkJobView['status'], type: FouralinkJobView['type'] = 'fouralinkLinkCreate'): FouralinkJobView {
  return { id: 'j1', type, status, step: 'creatingLink', queuedAt: QUEUED, finishedAt: status === 'active' ? null : NEW }
}
const err = (at: string) => ({ code: 'browserUnreachable', message: 'x', at })

type L = Pick<FouralinkLinkView, 'state' | 'job' | 'lastError'>
type A = Pick<FouralinkAccountView, 'status' | 'job' | 'lastError'>

describe('fouralinkErrorIsFromJob', () => {
  it('compares lastError.at with job.queuedAt', () => {
    expect(fouralinkErrorIsFromJob(err(NEW), job('failed'))).toBe(true)
    expect(fouralinkErrorIsFromJob(err(QUEUED), job('failed'))).toBe(true)
    expect(fouralinkErrorIsFromJob(err(OLD), job('failed'))).toBe(false)
    expect(fouralinkErrorIsFromJob(null, job('failed'))).toBe(false)
  })
  it('without queuedAt any lastError counts', () => {
    expect(fouralinkErrorIsFromJob(err(OLD), { ...job('failed'), queuedAt: null })).toBe(true)
  })
  it('fouralinkJobError drops an older error', () => {
    expect(fouralinkJobError({ job: job('failed'), lastError: err(OLD) })).toBeNull()
    expect(fouralinkJobError({ job: job('failed'), lastError: err(NEW) })?.at).toBe(NEW)
  })
})

describe('link rule', () => {
  const cases: [string, L, boolean][] = [
    ['open job', { state: 'creating', job: job('active'), lastError: null }, false],
    ['completed (written before)', { state: 'ready', job: job('completed'), lastError: null }, false],
    ['failed, still creating', { state: 'creating', job: job('failed'), lastError: null }, true],
    ['cancelled, still creating', { state: 'creating', job: job('cancelled'), lastError: null }, true],
    ['creating, job gone', { state: 'creating', job: null, lastError: null }, true],
    ['failed, row failed with this error', { state: 'failed', job: job('failed'), lastError: err(NEW) }, false],
    ['failed retry, row failed with the previous error', { state: 'failed', job: job('failed'), lastError: err(OLD) }, true],
    ['failed after step 1, scriptPending + this error', { state: 'scriptPending', job: job('failed'), lastError: err(NEW) }, false],
    ['failed after step 1, scriptPending, error not written', { state: 'scriptPending', job: job('failed'), lastError: null }, true],
    ['failed read, ready + older error', { state: 'ready', job: job('failed', 'fouralinkRead'), lastError: err(OLD) }, true],
    ['failed read, gone + this error', { state: 'gone', job: job('failed', 'fouralinkRead'), lastError: err(NEW) }, false],
    ['no job, ready', { state: 'ready', job: null, lastError: null }, false]
  ]
  for (const [name, view, awaits] of cases) {
    it(name, () => {
      expect(fouralinkLinkAwaitsOutcome(view)).toBe(awaits)
      expect(fouralinkLinkNeedsPoll(view)).toBe(awaits || view.job?.status === 'active')
      if (awaits) expect(fouralinkLinkOutcomeWait(view)).toEqual({ maxMs: FOURALINK_OUTCOME_WAIT_MS, onExpiry: 'timeout' })
    })
  }
})

describe('account rule', () => {
  const login = (s: FouralinkJobView['status']) => job(s, 'fouralinkLogin')
  it('still loggingIn after the job failed → wait, time-out notice', () => {
    const v: A = { status: 'loggingIn', job: login('failed'), lastError: null }
    expect(fouralinkAccountOutcomeWait(v)).toEqual({ maxMs: FOURALINK_OUTCOME_WAIT_MS, onExpiry: 'timeout' })
    expect(fouralinkAccountAwaitsOutcome(v)).toBe(true)
    expect(fouralinkAccountNeedsPoll(v)).toBe(true)
  })
  it('loggingIn with the job gone → wait', () => {
    expect(fouralinkAccountAwaitsOutcome({ status: 'loggingIn', job: null, lastError: null })).toBe(true)
  })
  it('error / blocked / badCredentials with this job\'s lastError → visible', () => {
    for (const status of ['error', 'blocked', 'badCredentials'] as const) {
      expect(fouralinkAccountOutcomeWait({ status, job: login('failed'), lastError: err(NEW) })).toBeNull()
    }
  })
  it('error with an older lastError → wait', () => {
    expect(fouralinkAccountAwaitsOutcome({ status: 'error', job: login('failed'), lastError: err(OLD) })).toBe(true)
  })
  it('connected without a new lastError → short quiet wait, not followed from a fresh page', () => {
    const v: A = { status: 'connected', job: login('failed'), lastError: null }
    expect(fouralinkAccountOutcomeWait(v)).toEqual({ maxMs: FOURALINK_OUTCOME_QUIET_WAIT_MS, onExpiry: 'end' })
    expect(fouralinkAccountAwaitsOutcome(v)).toBe(false)
    expect(fouralinkAccountNeedsPoll(v)).toBe(false)
  })
  it('completed / open', () => {
    expect(fouralinkAccountOutcomeWait({ status: 'connected', job: login('completed'), lastError: null })).toBeNull()
    expect(fouralinkAccountNeedsPoll({ status: 'loggingIn', job: login('active'), lastError: null })).toBe(true)
  })
})

// ── engine ───────────────────────────────────────────────────────────────────────────────────────────────────────────

const POLL_MS = 2000
let useMssgPoll: typeof import('../../app/composables/useMssgPoll').useMssgPoll

beforeAll(async () => {
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('onScopeDispose', onScopeDispose)
  vi.stubGlobal('MSSG_POLL_MS', POLL_MS)
  vi.stubGlobal('MSSG_POLL_MAX_MS', 15 * 60 * 1000)
  vi.stubGlobal('mssgNeedsPoll', () => false)
  useMssgPoll = (await import('../../app/composables/useMssgPoll')).useMssgPoll
})

afterEach(() => {
  vi.useRealTimers()
})

/** runs a loop over a scripted list of answers (the last one repeats) */
function run(answers: L[], awaitOutcome = true) {
  vi.useFakeTimers()
  let n = 0
  const reads: number[] = []
  const ends: L[] = []
  const timeouts: string[] = []
  const scope = effectScope()
  const poll = scope.run(() => useMssgPoll<L>({
    read: async () => {
      reads.push(Date.now())
      return answers[Math.min(n++, answers.length - 1)]!
    },
    onUpdate: () => {},
    onEnd: v => ends.push(v),
    onTimeout: id => timeouts.push(id),
    needsPoll: v => v.job?.status === 'pending' || v.job?.status === 'waiting' || v.job?.status === 'active',
    awaitOutcome: awaitOutcome ? fouralinkLinkOutcomeWait : undefined
  }))!
  poll.follow('r1')
  return { poll, reads, ends, timeouts, scope }
}

describe('useMssgPoll awaitOutcome', () => {
  const open: L = { state: 'creating', job: job('active'), lastError: null }
  const failedNotWritten: L = { state: 'creating', job: job('failed'), lastError: null }
  const failedWritten: L = { state: 'failed', job: job('failed'), lastError: err(NEW) }

  it('keeps reading after the job failed until the row shows it, then ends with that answer', async () => {
    const t = run([open, failedNotWritten, failedNotWritten, failedNotWritten, failedWritten])
    await vi.advanceTimersByTimeAsync(POLL_MS * 6)
    expect(t.ends).toEqual([failedWritten])
    expect(t.timeouts).toEqual([])
    expect(t.reads.length).toBe(5)
    expect(t.poll.polling.value).toEqual([])
    t.scope.stop()
  })

  it('without the handler the first terminal answer ends the loop (other callers unchanged)', async () => {
    const t = run([open, failedNotWritten, failedWritten], false)
    await vi.advanceTimersByTimeAsync(POLL_MS * 4)
    expect(t.ends).toEqual([failedNotWritten])
    expect(t.reads.length).toBe(2)
    t.scope.stop()
  })

  it('gives up after the wait with the time-out path (timedOut + onTimeout), no onEnd', async () => {
    const t = run([open, failedNotWritten])
    await vi.advanceTimersByTimeAsync(POLL_MS * 2) // open, then the first "not written" answer
    await vi.advanceTimersByTimeAsync(FOURALINK_OUTCOME_WAIT_MS - POLL_MS)
    expect(t.timeouts).toEqual([])
    await vi.advanceTimersByTimeAsync(POLL_MS * 2)
    expect(t.timeouts).toEqual(['r1'])
    expect(t.poll.hasTimedOut('r1')).toBe(true)
    expect(t.ends).toEqual([])
    expect(t.poll.polling.value).toEqual([])
    t.scope.stop()
  })

  it('a quiet wait (`end`) ends with the last answer', async () => {
    vi.useFakeTimers()
    const login = (s: FouralinkJobView['status']) => job(s, 'fouralinkLogin')
    const answers: A[] = [
      { status: 'connected', job: login('active'), lastError: null },
      { status: 'connected', job: login('failed'), lastError: null }
    ]
    let n = 0
    const ends: A[] = []
    const timeouts: string[] = []
    const scope = effectScope()
    const poll = scope.run(() => useMssgPoll<A>({
      read: async () => answers[Math.min(n++, answers.length - 1)]!,
      onUpdate: () => {},
      onEnd: v => ends.push(v),
      onTimeout: id => timeouts.push(id),
      needsPoll: v => v.job?.status === 'active',
      awaitOutcome: fouralinkAccountOutcomeWait
    }))!
    poll.follow('account')
    await vi.advanceTimersByTimeAsync(POLL_MS * 2)
    expect(ends).toEqual([])
    await vi.advanceTimersByTimeAsync(FOURALINK_OUTCOME_QUIET_WAIT_MS + POLL_MS)
    expect(ends).toEqual([answers[1]])
    expect(timeouts).toEqual([])
    expect(poll.polling.value).toEqual([])
    scope.stop()
  })
})
