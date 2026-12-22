/**
 * FEAT-111 — the pure rules of `/tiktok-events` (`app/utils/tiktok-events-test.ts`): poll cadence (2 s / 30 s / stop),
 * the follower's stop conditions and stale-answer guard, the header chip / history result maths, the start-error
 * mapping, the client link check and the green / lander texts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TteGreen, TteRunView, TteStation } from '../../shared/types/tiktok-events-test'
import {
  createTteFollower,
  tteConversionsText,
  tteCounts,
  tteDuration,
  tteFullRunTodayText,
  tteGreenErrorText,
  tteHeaderChip,
  tteLanderPixelHint,
  tteLostValues,
  tteModeOptions,
  tteNextPollMs,
  tteResult,
  tteRunErrorText,
  tteRefFilter,
  tteRefLabel,
  tteRunIsOpen,
  tteStartFailure,
  tteStationChip,
  tteKindTagsShown,
  tteStationLineShown,
  tteSummaryBanner,
  tteSummaryNote,
  tteUrlProblem,
  tteViewOf,
  tteVisibleStations,
  TTE_POLL_GREEN_MS,
  TTE_POLL_RUN_MS
} from '../../app/utils/tiktok-events-test'

const LINES: Record<number, string> = {
  1: 'คลิกลิงก์พร้อม ttclid และ ID แอดทดสอบแล้ว',
  2: 'รับ parameter แล้วส่งต่อ',
  3: 'บันทึกคลิก ส่งต่อไป lander',
  4: 'ถึง lander · ได้ cid จากปุ่ม · ไม่สมัคร',
  5: 'Voluum รับ 2 รายการ (Registered, Deposited)'
}

function stations(spec: Partial<Record<number, Partial<TteStation>>> = {}): TteStation[] {
  return [1, 2, 3, 4, 5, 6, 7, 8].map((n) => {
    const base: TteStation = n >= 6
      ? { n, kind: 'real', status: 'notVisible', code: 'notVisible', line: n === 8 ? 'ดูใน Events Manager' : 'Apollo มองไม่เห็น' }
      : { n, kind: n === 1 || n === 5 ? 'simulated' : 'real', status: 'ok', code: null, line: LINES[n]! }
    return { ...base, ...spec[n] }
  })
}

function green(over: Partial<TteGreen> = {}): TteGreen {
  return {
    pixelId: 'p1',
    pixelName: 'pixel-a',
    pixelCodeTail: 'ABCD',
    state: 'waiting',
    error: null,
    errorText: null,
    checks: 0,
    lastCheckedAt: null,
    nextCheckAt: null,
    deadlineAt: null,
    events: [],
    ...over
  }
}

function run(over: Partial<TteRunView> = {}): TteRunView {
  return {
    id: 'r1',
    mode: 'full',
    link: 'https://example.com/TEST-AbCd12',
    status: 'completed',
    error: null,
    errorText: null,
    driver: 'fake',
    requestedBy: { id: 'a1', username: 'admin-a' },
    runner: null,
    stations: stations(),
    checked: 5,
    passed: 5,
    stoppedAt: null,
    injected: null,
    landerSeen: null,
    hops: [],
    voluumHost: null,
    landerHost: null,
    landerPixelTail: null,
    cid: null,
    events: [],
    conversionsAccepted: 2,
    postbackSent: true,
    green: null,
    createdAt: '2026-12-17T07:58:00.000Z',
    startedAt: null,
    finishedAt: null,
    durationMs: null,
    ...over
  }
}

// ── poll cadence ─────────────────────────────────────────────────────────────────────────────────────────────────────

describe('tteNextPollMs', () => {
  it('2 s while queued / running', () => {
    expect(tteNextPollMs(run({ status: 'queued' }))).toBe(TTE_POLL_RUN_MS)
    expect(tteNextPollMs(run({ status: 'running' }))).toBe(2000)
    // a running run with a green read still polls fast
    expect(tteNextPollMs(run({ status: 'running', green: green({ state: 'pending' }) }))).toBe(2000)
  })
  it('30 s while the green read is open on a completed run', () => {
    expect(tteNextPollMs(run({ green: green({ state: 'waiting' }) }))).toBe(TTE_POLL_GREEN_MS)
    expect(tteNextPollMs(run({ green: green({ state: 'pending' }) }))).toBe(30000)
  })
  it('stops on terminal states', () => {
    expect(tteNextPollMs(run())).toBeNull()
    expect(tteNextPollMs(run({ status: 'failed', error: 'noRunner' }))).toBeNull()
    for (const state of ['done', 'failed', 'skipped'] as const) {
      expect(tteNextPollMs(run({ green: green({ state }) }))).toBeNull()
    }
    // a failed run never polls for green
    expect(tteNextPollMs(run({ status: 'failed', green: green({ state: 'waiting' }) }))).toBeNull()
  })
  it('tteRunIsOpen', () => {
    expect(tteRunIsOpen(run({ status: 'queued' }))).toBe(true)
    expect(tteRunIsOpen(run({ status: 'running' }))).toBe(true)
    expect(tteRunIsOpen(run({ status: 'completed', green: green() }))).toBe(false)
    expect(tteRunIsOpen(null)).toBe(false)
  })
})

// ── follower ─────────────────────────────────────────────────────────────────────────────────────────────────────────

interface Deferred<T> {
  promise: Promise<T>
  resolve: (v: T) => void
  reject: (e: unknown) => void
}
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}
const flush = () => new Promise<void>(r => setImmediate(r))

describe('createTteFollower', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  function setup(answers: (TteRunView | Error)[]) {
    const reads: string[] = []
    const seen: TteRunView[] = []
    const schedules: (number | null)[] = []
    const gone: string[] = []
    const errors: boolean[] = []
    const follower = createTteFollower({
      read: async (id) => {
        reads.push(id)
        const a = answers.shift()
        if (!a) throw new Error('no more answers')
        if (a instanceof Error) throw a
        return a
      },
      onRun: r => seen.push(r),
      onNotFound: id => gone.push(id),
      onError: (_e, initial) => errors.push(initial),
      onSchedule: ms => schedules.push(ms)
    })
    return { follower, reads, seen, schedules, gone, errors }
  }

  it('polls every 2 s while running, then every 30 s while green waits, then stops', async () => {
    const t = setup([
      run({ status: 'queued' }),
      run({ status: 'running' }),
      run({ status: 'completed', green: green({ state: 'waiting' }) }),
      run({ status: 'completed', green: green({ state: 'done' }) })
    ])
    await t.follower.open('r1')
    expect(t.reads).toHaveLength(1)
    expect(t.schedules.at(-1)).toBe(2000)

    await vi.advanceTimersByTimeAsync(1999)
    expect(t.reads).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(t.reads).toHaveLength(2)
    expect(t.schedules.at(-1)).toBe(2000)

    await vi.advanceTimersByTimeAsync(2000)
    expect(t.reads).toHaveLength(3)
    expect(t.schedules.at(-1)).toBe(30000)

    await vi.advanceTimersByTimeAsync(29999)
    expect(t.reads).toHaveLength(3)
    await vi.advanceTimersByTimeAsync(1)
    expect(t.reads).toHaveLength(4)
    expect(t.schedules.at(-1)).toBeNull()

    await vi.advanceTimersByTimeAsync(120000)
    expect(t.reads).toHaveLength(4)
    expect(t.seen.map(r => r.status)).toEqual(['queued', 'running', 'completed', 'completed'])
  })

  it('adopt: follows the POST answer without reading it again', async () => {
    const t = setup([run({ status: 'running' }), run({ status: 'completed' })])
    t.follower.adopt(run({ status: 'queued' }))
    expect(t.reads).toHaveLength(0)
    expect(t.seen).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(2000)
    expect(t.reads).toEqual(['r1'])
    await vi.advanceTimersByTimeAsync(2000)
    expect(t.reads).toHaveLength(2)
    expect(t.schedules.at(-1)).toBeNull()
  })

  it('404 ends the follow with onNotFound', async () => {
    const e404 = Object.assign(new Error('nf'), { statusCode: 404 })
    const t = setup([e404])
    await t.follower.open('nope')
    expect(t.gone).toEqual(['nope'])
    expect(t.follower.id).toBeNull()
    await vi.advanceTimersByTimeAsync(10000)
    expect(t.reads).toHaveLength(1)
  })

  it('404 while polling also ends the follow', async () => {
    const e404 = Object.assign(new Error('nf'), { response: { status: 404 } })
    const t = setup([run({ status: 'running' }), e404])
    await t.follower.open('r1')
    await vi.advanceTimersByTimeAsync(2000)
    expect(t.gone).toEqual(['r1'])
    await vi.advanceTimersByTimeAsync(10000)
    expect(t.reads).toHaveLength(2)
  })

  it('a transient failure keeps the cadence; a failed first read ends it', async () => {
    const t = setup([run({ status: 'running' }), new Error('502'), run({ status: 'completed' })])
    await t.follower.open('r1')
    await vi.advanceTimersByTimeAsync(2000)
    expect(t.errors).toEqual([false])
    expect(t.schedules.at(-1)).toBe(2000)
    await vi.advanceTimersByTimeAsync(2000)
    expect(t.reads).toHaveLength(3)
    expect(t.seen.at(-1)?.status).toBe('completed')

    const u = setup([new Error('502')])
    await u.follower.open('r2')
    expect(u.errors).toEqual([true])
    await vi.advanceTimersByTimeAsync(10000)
    expect(u.reads).toHaveLength(1)
  })

  it('drops the answer of a run the user left (stale answer)', async () => {
    const first = deferred<TteRunView>()
    const reads: string[] = []
    const seen: string[] = []
    const follower = createTteFollower({
      read: (id) => {
        reads.push(id)
        if (id === 'old') return first.promise
        return Promise.resolve(run({ id, status: 'completed' }))
      },
      onRun: r => seen.push(r.id),
      onNotFound: () => {}
    })
    const pOld = follower.open('old')
    await follower.open('new')
    first.resolve(run({ id: 'old', status: 'running' }))
    await pOld
    await flush()
    expect(seen).toEqual(['new'])
    // the old run's answer scheduled nothing
    await vi.advanceTimersByTimeAsync(10000)
    expect(reads).toEqual(['old', 'new'])
  })

  it('close() stops the loop and drops an answer in flight', async () => {
    const d = deferred<TteRunView>()
    const seen: TteRunView[] = []
    let n = 0
    const follower = createTteFollower({
      read: () => {
        n++
        return n === 1 ? Promise.resolve(run({ status: 'running' })) : d.promise
      },
      onRun: r => seen.push(r),
      onNotFound: () => {}
    })
    await follower.open('r1')
    await vi.advanceTimersByTimeAsync(2000)
    expect(n).toBe(2)
    follower.close()
    d.resolve(run({ status: 'running' }))
    await flush()
    expect(seen).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(10000)
    expect(n).toBe(2)
  })

  it('pause: no timer reads; open still reads once; resume reads at once when needed', async () => {
    const t = setup([run({ status: 'running' }), run({ status: 'running' }), run({ status: 'running' }), run({ status: 'completed' })])
    await t.follower.open('r1')
    t.follower.pause()
    await vi.advanceTimersByTimeAsync(10000)
    expect(t.reads).toHaveLength(1)

    await t.follower.open('r1') // a row click in trace mode
    expect(t.reads).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(10000)
    expect(t.reads).toHaveLength(2)

    t.follower.resume()
    await flush()
    expect(t.reads).toHaveLength(3)
    await vi.advanceTimersByTimeAsync(2000)
    expect(t.reads).toHaveLength(4)
    expect(t.schedules.at(-1)).toBeNull()
  })

  it('resume does nothing for a terminal run', async () => {
    const t = setup([run({ status: 'completed' })])
    await t.follower.open('r1')
    t.follower.pause()
    t.follower.resume()
    await flush()
    expect(t.reads).toHaveLength(1)
  })

  it('never two requests at a time', async () => {
    let inFlight = 0
    let max = 0
    const follower = createTteFollower({
      read: async () => {
        inFlight++
        max = Math.max(max, inFlight)
        await new Promise<void>(r => setTimeout(r, 5000)) // slower than the 2 s cadence
        inFlight--
        return run({ status: 'running' })
      },
      onRun: () => {},
      onNotFound: () => {}
    })
    const p = follower.open('r1')
    await vi.advanceTimersByTimeAsync(30000)
    await p
    follower.pause()
    follower.resume()
    await vi.advanceTimersByTimeAsync(30000)
    expect(max).toBe(1)
    follower.close()
  })
})

// ── header chip / result ─────────────────────────────────────────────────────────────────────────────────────────────

describe('header chip maths', () => {
  it('full success: ผ่าน 5 / 5 ที่ตรวจได้', () => {
    expect(tteCounts(stations())).toEqual({ passed: 5, checked: 5 })
    expect(tteHeaderChip(run())).toEqual({ text: 'ผ่าน 5 / 5 ที่ตรวจได้', tone: 'success' })
  })
  it('click-only success: ผ่าน 4 / 4 ที่ตรวจได้', () => {
    const st = stations({ 5: { status: 'skipped', code: 'clickOnly', line: 'ไม่ส่ง conversion (คลิกอย่างเดียว)' } })
    expect(tteHeaderChip(run({ mode: 'clickOnly', stations: st })).text).toBe('ผ่าน 4 / 4 ที่ตรวจได้')
  })
  it('a stop at station 2 counts only checked stations: ผ่าน 1 / 2', () => {
    const st = stations({
      2: { status: 'failed', code: 'keitaroFiltered', line: 'ไม่ผ่านตัวกรองของ Keitaro (อุปกรณ์ / ประเทศ / proxy)' },
      3: { status: 'skipped', code: 'notReached', line: 'ข้าม' },
      4: { status: 'skipped', code: 'notReached', line: 'ข้าม' },
      5: { status: 'skipped', code: 'notReached', line: 'ข้าม' }
    })
    expect(tteHeaderChip(run({ stations: st }))).toEqual({ text: 'ผ่าน 1 / 2 ที่ตรวจได้', tone: 'error' })
    const r = tteResult(run({ stations: st }))
    expect(r.chip.text).toBe('หยุดที่จุด 2 · Keitaro')
    expect(r.line).toBe('ไม่ผ่านตัวกรองของ Keitaro (อุปกรณ์ / ประเทศ / proxy)')
  })
  it('valuesLost does not count as a stop: ผ่าน 4 / 5 + the lost line', () => {
    const st = stations({ 2: { status: 'failed', code: 'valuesLost', line: 'ค่าหายระหว่างทาง: externalid, ttclid, ad_id' } })
    const r = tteResult(run({ stations: st }))
    expect(r.chip).toEqual({ text: 'ผ่าน 4 / 5 ที่ตรวจได้', tone: 'error' })
    expect(r.line).toBe('ค่าหายระหว่างทาง: externalid, ttclid, ad_id')
  })
  it('valuesLost then a real stop → the real stop', () => {
    const st = stations({
      2: { status: 'failed', code: 'valuesLost', line: 'ค่าหายระหว่างทาง: ttclid' },
      4: { status: 'failed', code: 'noCid', line: 'กดปุ่มแล้วไม่ได้ cid จาก Voluum' },
      5: { status: 'skipped', code: 'notReached', line: 'ข้าม' }
    })
    expect(tteResult(run({ stations: st })).chip.text).toBe('หยุดที่จุด 4 · Lander')
  })
  it('queued / running / failed runs', () => {
    const pending = stations({ 1: { status: 'pending', line: 'รอ' }, 2: { status: 'pending', line: 'รอ' }, 3: { status: 'pending', line: 'รอ' }, 4: { status: 'pending', line: 'รอ' }, 5: { status: 'pending', line: 'รอ' } })
    expect(tteHeaderChip(run({ status: 'queued', stations: pending })).text).toBe('รอคิว')
    expect(tteHeaderChip(run({ status: 'running', stations: pending })).text).toBe('กำลังตรวจ')
    const partly = stations({ 3: { status: 'pending', line: 'รอ' }, 4: { status: 'pending', line: 'รอ' }, 5: { status: 'pending', line: 'รอ' } })
    expect(tteHeaderChip(run({ status: 'running', stations: partly })).text).toBe('กำลังตรวจ · ผ่าน 2 / 2 ที่ตรวจได้')
    expect(tteHeaderChip(run({ status: 'failed', error: 'noRunner', stations: pending }))).toEqual({ text: 'ไม่ได้รัน', tone: 'error' })
    const r = tteResult(run({ status: 'failed', error: 'noRunner', errorText: null, stations: pending }))
    expect(r.chip.text).toBe('รันไม่สำเร็จ')
    expect(r.line).toBe('ยังไม่มีเครื่องที่เปิดตัวรัน — ไม่ได้ส่งอะไรออกไป')
  })
})

describe('station chip', () => {
  it('texts per status', () => {
    expect(tteStationChip({ n: 1, status: 'ok' }, false).text).toBe('ส่งแล้ว')
    expect(tteStationChip({ n: 4, status: 'ok' }, false).text).toBe('ได้ cid')
    expect(tteStationChip({ n: 3, status: 'ok' }, false).text).toBe('ผ่าน')
    expect(tteStationChip({ n: 2, status: 'failed' }, false)).toEqual({ text: 'ไม่ผ่าน', tone: 'error' })
    expect(tteStationChip({ n: 3, status: 'skipped' }, false).text).toBe('ข้าม')
    expect(tteStationChip({ n: 6, status: 'notVisible' }, false).text).toBe('Apollo มองไม่เห็น')
    expect(tteStationChip({ n: 7, status: 'notVisible' }, true).text).toBe('Apollo มองไม่เห็น')
    expect(tteStationChip({ n: 8, status: 'notVisible' }, false).text).toBe('ดูใน Events Manager')
    expect(tteStationChip({ n: 8, status: 'notVisible' }, true).text).toBe('ดูผลด้านล่าง')
    expect(tteStationChip({ n: 2, status: 'pending' }, false).text).toBe('รอ')
  })
})

// ── texts ────────────────────────────────────────────────────────────────────────────────────────────────────────────

describe('code → text mapping', () => {
  it('run error text: the API text first, else the contract text', () => {
    expect(tteRunErrorText({ error: 'runnerLost', errorText: 'จาก API' })).toBe('จาก API')
    expect(tteRunErrorText({ error: 'runnerLost', errorText: null })).toBe('ตัวรันหยุดกลางทาง — ดูผลของแต่ละจุดเท่าที่บันทึกไว้ และไม่รันซ้ำเอง')
    expect(tteRunErrorText({ error: 'unknown', errorText: null })).toBe('เกิดข้อผิดพลาดที่ไม่คาดไว้')
    expect(tteRunErrorText({ error: 'somethingNew', errorText: null })).toBe('เกิดข้อผิดพลาดที่ไม่คาดไว้')
  })
  it('green error text: the API text first, else FEAT-102', () => {
    expect(tteGreenErrorText({ error: 'notLoggedIn', errorText: 'ข้อความ API' })).toBe('ข้อความ API')
    expect(tteGreenErrorText({ error: 'pixelMissing', errorText: null })).toBe('ไม่พบ pixel นี้ใน BC')
  })
  it('lander pixel hint only when the tails differ', () => {
    expect(tteLanderPixelHint({ landerPixelTail: null, green: green() })).toBeNull()
    expect(tteLanderPixelHint({ landerPixelTail: 'XYZW', green: null })).toBeNull()
    expect(tteLanderPixelHint({ landerPixelTail: 'abcd', green: green({ pixelCodeTail: 'ABCD' }) })).toBeNull()
    expect(tteLanderPixelHint({ landerPixelTail: 'XYZW', green: green() }))
      .toBe('pixel บน lander ลงท้าย …XYZW (เป็นแค่ข้อสังเกต — pixel ที่รับอีเวนต์คือของฟอร์มใน Voluum)')
  })
  it('conversions column', () => {
    expect(tteConversionsText(run({ conversionsAccepted: 2 }))).toBe('2 / 2')
    expect(tteConversionsText(run({ conversionsAccepted: 1 }))).toBe('1 / 2')
    expect(tteConversionsText(run({ mode: 'clickOnly', conversionsAccepted: 0 }))).toBe('–')
    expect(tteConversionsText(run({ status: 'queued', conversionsAccepted: 0 }))).toBe('–')
    expect(tteConversionsText(run({ status: 'failed', error: 'noRunner', conversionsAccepted: 0, events: [] }))).toBe('–')
    expect(tteConversionsText(run({ status: 'completed', conversionsAccepted: 0, events: [] }))).toBe('0 / 2')
  })
  it('lost values in lander names', () => {
    expect(tteLostValues({ externalid: 'missing', ttclid: 'missing', adId: 'mismatch', adsetId: 'ok', campaignId: 'ok' }))
      .toEqual(['externalid', 'ttclid', 'ad_id'])
    expect(tteLostValues(null)).toEqual([])
  })
  it('duration', () => {
    expect(tteDuration(9000)).toBe('ใช้ 9 วินาที')
    expect(tteDuration(65000)).toBe('ใช้ 1 นาที 5 วินาที')
    expect(tteDuration(120000)).toBe('ใช้ 2 นาที')
    expect(tteDuration(null)).toBe('')
  })
  it('fullRunToday line in Bangkok time', () => {
    expect(tteFullRunTodayText('2026-12-17T07:58:00.000Z')).toBe('ลิงก์นี้ยิงเต็มสายไปแล้ววันนี้ เมื่อ 14:58')
    expect(tteFullRunTodayText(null)).toBe('ลิงก์นี้ยิงเต็มสายไปแล้ววันนี้')
  })
})

describe('tteStartFailure', () => {
  const fe = (status: number, data: unknown) => ({ statusCode: status, response: { status }, data })
  it('400: url issues go under the field, the rest to the general line', () => {
    expect(tteStartFailure(fe(400, { error: 'validation', issues: [{ path: 'url', message: 'ต้องเป็น https' }] })))
      .toEqual({ kind: 'validation', field: 'ต้องเป็น https', general: null })
    expect(tteStartFailure(fe(400, { error: 'validation', issues: [{ path: ['pixelId'], message: 'not allowed' }] })))
      .toEqual({ kind: 'validation', field: null, general: 'not allowed' })
    expect(tteStartFailure(fe(400, { error: 'validation' }))).toEqual({ kind: 'validation', field: null, general: 'ข้อมูลไม่ถูกต้อง' })
  })
  it('409 fullRunToday with and without runId', () => {
    expect(tteStartFailure(fe(409, { error: 'x', reason: 'fullRunToday', firstRunAt: '2026-12-17T07:58:00.000Z', runId: 'r9' })))
      .toEqual({ kind: 'fullRunToday', firstRunAt: '2026-12-17T07:58:00.000Z', runId: 'r9' })
    expect(tteStartFailure(fe(409, { error: 'x', reason: 'fullRunToday', firstRunAt: '2026-12-17T07:58:00.000Z' })))
      .toEqual({ kind: 'fullRunToday', firstRunAt: '2026-12-17T07:58:00.000Z', runId: null })
  })
  it('409 pixel preconditions → the API text; 404 → pixel not found; other → API text or fallback', () => {
    expect(tteStartFailure(fe(409, { error: 'pixel นี้ถูกแทนด้วย pixel ใหม่แล้ว', reason: 'superseded' })))
      .toEqual({ kind: 'other', status: 409, message: 'pixel นี้ถูกแทนด้วย pixel ใหม่แล้ว' })
    expect(tteStartFailure(fe(409, { reason: 'noProfile' })))
      .toEqual({ kind: 'other', status: 409, message: 'บัญชีนี้ยังไม่มีโปรไฟล์ที่พร้อมใช้' })
    expect(tteStartFailure(fe(404, { error: 'ไม่พบ' }))).toEqual({ kind: 'pixelNotFound' })
    expect(tteStartFailure(fe(500, {}))).toEqual({ kind: 'other', status: 500, message: 'เริ่มตรวจไม่สำเร็จ' })
    expect(tteStartFailure(new Error('network'))).toEqual({ kind: 'other', status: undefined, message: 'เริ่มตรวจไม่สำเร็จ' })
  })
})

describe('tteUrlProblem (the API rule)', () => {
  it('accepts https links on public host names, with query / fragment', () => {
    expect(tteUrlProblem('https://example.com/TEST-AbCd12')).toBeNull()
    expect(tteUrlProblem('  https://example.com/TEST-AbCd12?a=1#x  ')).toBeNull()
    expect(tteUrlProblem('https://sub.example.co.th/x')).toBeNull()
    expect(tteUrlProblem('https://example.com:443/x')).toBeNull() // default port is normalised away
  })
  it('refuses the rest', () => {
    expect(tteUrlProblem('')).not.toBeNull()
    expect(tteUrlProblem('example.com/x')).not.toBeNull()
    expect(tteUrlProblem('http://example.com/x')).toBe('ลิงก์ต้องขึ้นต้นด้วย https://')
    expect(tteUrlProblem('https://localhost/x')).toBe('ใช้ localhost ไม่ได้')
    expect(tteUrlProblem('https://10.0.0.1/x')).toBe('ใช้ที่อยู่ IP ไม่ได้ ต้องเป็นชื่อโดเมน')
    expect(tteUrlProblem('https://[::1]/x')).toBe('ใช้ที่อยู่ IP ไม่ได้ ต้องเป็นชื่อโดเมน')
    expect(tteUrlProblem('https://intranet/x')).toBe('ชื่อโดเมนต้องมีจุด เช่น example.com')
    expect(tteUrlProblem('https://u:p@example.com/x')).toBe('ลิงก์ต้องไม่มีชื่อผู้ใช้หรือรหัสผ่าน')
    expect(tteUrlProblem('https://example.com:8443/x')).toBe('ลิงก์ต้องไม่ระบุพอร์ต')
    expect(tteUrlProblem(`https://example.com/${'a'.repeat(2048)}`)).toBe('ลิงก์ยาวเกิน 2048 ตัวอักษร')
  })
})

// ── v1.3 (contract §9): view by role, run code ──────────────────────────────────────────────────────────────────────────

describe('tteViewOf', () => {
  it('reads the view the API sent, never a role', () => {
    expect(tteViewOf({ view: 'full' })).toBe('full')
    expect(tteViewOf({ view: 'summary' })).toBe('summary')
  })
  it('a missing view (old API) is full', () => {
    expect(tteViewOf({})).toBe('full')
    expect(tteViewOf({ view: undefined })).toBe('full')
    expect(tteViewOf(null)).toBe('full')
  })
  it('an unknown value shows less, never more', () => {
    expect(tteViewOf({ view: 'weird' as never })).toBe('summary')
  })
})

describe('tteRefLabel', () => {
  it('prefixes # and is empty without a code', () => {
    expect(tteRefLabel({ ref: '3fa9c2' })).toBe('#3fa9c2')
    expect(tteRefLabel({})).toBe('')
    expect(tteRefLabel({ ref: '' })).toBe('')
    expect(tteRefLabel(null)).toBe('')
  })
})

describe('tteRefFilter (the GOD search field)', () => {
  it('accepts 6 hex with or without #, in any case, trimmed → lower case, no #', () => {
    expect(tteRefFilter('3fa9c2')).toEqual({ ref: '3fa9c2', error: null })
    expect(tteRefFilter('#3fa9c2')).toEqual({ ref: '3fa9c2', error: null })
    expect(tteRefFilter('  #3FA9C2 ')).toEqual({ ref: '3fa9c2', error: null })
    expect(tteRefFilter('ABCDEF')).toEqual({ ref: 'abcdef', error: null })
  })
  it('empty clears the filter without an error', () => {
    expect(tteRefFilter('')).toEqual({ ref: null, error: null })
    expect(tteRefFilter('   ')).toEqual({ ref: null, error: null })
    expect(tteRefFilter(undefined)).toEqual({ ref: null, error: null })
    expect(tteRefFilter('#')).not.toEqual({ ref: null, error: null }) // a lone # is malformed, not empty
  })
  it('a malformed value is a field error and no ref', () => {
    for (const bad of ['3fa9c', '3fa9c22', 'zzzzzz', '3fa 9c2', '##3fa9c2', '#3fa9c2#', '3fa9c2\n3fa9c2', 'ทดสอบ12ก']) {
      const f = tteRefFilter(bad)
      expect(f.ref, bad).toBeNull()
      expect(f.error, bad).toBeTruthy()
    }
  })
})

describe('summary rendering rules', () => {
  const all = stations()

  it('summary draws stations 1-5 only; full draws all 8', () => {
    expect(tteVisibleStations(all, 'summary').map(s => s.n)).toEqual([1, 2, 3, 4, 5])
    expect(tteVisibleStations(all, 'full').map(s => s.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('a station line is shown in summary only when the station is not ok', () => {
    expect(tteStationLineShown({ status: 'ok' }, 'summary')).toBe(false)
    for (const status of ['failed', 'skipped', 'pending'] as const) expect(tteStationLineShown({ status }, 'summary')).toBe(true)
    for (const status of ['ok', 'failed', 'skipped', 'pending', 'notVisible'] as const) expect(tteStationLineShown({ status }, 'full')).toBe(true)
  })

  it('T15: the kind tags and the legend are drawn in full only', () => {
    expect(tteKindTagsShown('summary')).toBe(false)
    expect(tteKindTagsShown('full')).toBe(true)
  })

  it('the closing line names the code', () => {
    expect(tteSummaryNote('#3fa9c2')).toBe('รายละเอียดการไหลของข้อมูลเปิดดูได้เฉพาะ GOD — แจ้งรหัส run #3fa9c2 ให้ GOD เพื่อไล่ต่อ')
    expect(tteSummaryNote('')).toBe('รายละเอียดการไหลของข้อมูลเปิดดูได้เฉพาะ GOD — แจ้งรหัส run ให้ GOD เพื่อไล่ต่อ')
  })

  const base = { status: 'completed', error: null, errorText: null } as const

  it('banner: success when every checked station passed', () => {
    const b = tteSummaryBanner({ ...base, stations: all })
    expect(b).toMatchObject({ state: 'success', tone: 'success', line: null })
  })
  it('banner: not successful names the station and the line', () => {
    const b = tteSummaryBanner({
      ...base,
      stations: stations({
        2: { status: 'failed', code: 'unreachable', line: 'ต่อ Keitaro ไม่ได้' },
        3: { status: 'skipped', code: 'notReached', line: 'ข้าม' }
      })
    })
    expect(b.state).toBe('failed')
    expect(b.tone).toBe('error')
    expect(b.title).toContain('จุด 2')
    expect(b.title).toContain('Keitaro')
    expect(b.line).toBe('ต่อ Keitaro ไม่ได้')
  })
  it('banner: lost values are not a success (the run went on, the values did not arrive)', () => {
    const b = tteSummaryBanner({
      ...base,
      stations: stations({ 2: { status: 'failed', code: 'valuesLost', line: 'ค่าบางตัวหายระหว่างทาง' } })
    })
    expect(b.state).toBe('failed')
    expect(b.line).toBe('ค่าบางตัวหายระหว่างทาง')
  })
  it('banner: queued / running / failed run', () => {
    expect(tteSummaryBanner({ ...base, status: 'queued', stations: all }).state).toBe('queued')
    expect(tteSummaryBanner({ ...base, status: 'running', stations: all }).state).toBe('running')
    const f = tteSummaryBanner({ status: 'failed', error: 'noRunner', errorText: 'ยังไม่มีเครื่องที่เปิดตัวรัน', stations: all })
    expect(f).toMatchObject({ state: 'failed', tone: 'error', line: 'ยังไม่มีเครื่องที่เปิดตัวรัน' })
  })
  it('banner: a station 6-8 never decides the result', () => {
    const b = tteSummaryBanner({ ...base, stations: stations({ 7: { status: 'failed', line: 'x' } }) })
    expect(b.state).toBe('success')
  })
})

describe('tteModeOptions', () => {
  it('trace mode is offered to GOD only', () => {
    expect(tteModeOptions(true).map(o => o.value)).toEqual(['full', 'clickOnly', 'trace'])
    expect(tteModeOptions(false).map(o => o.value)).toEqual(['full', 'clickOnly'])
  })
})
