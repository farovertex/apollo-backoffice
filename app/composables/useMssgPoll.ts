/**
 * FEAT-100 (spec "UI behaviour → Polling", AC-30) — the job follow-up of `/mssg-pages`.
 *
 * `GET /mssg-accounts/:id` every 2 s while that account's `job.status` is `pending|waiting|active`, and (contract v2)
 * while its status is `disconnecting`, whose end is the 404 of the deleted account (`onGone`). Same shape as the
 * FEAT-098 unlink loops of `tiktok-accounts.vue`: **one loop per account** (a second `follow()` of the same id is a
 * no-op), never two requests of one loop at a time (`retry: 0` is the caller's), stopped on a terminal job, on a 404
 * (account gone), on `stop()` / `stopAll()` and when the owning scope is disposed (leaving the page). Like
 * `useProfilesPoll`, each loop has a hard deadline (15 min): when it passes the loop stops, the id is kept in
 * `timedOut` and `onTimeout` fires once; a timed-out id is not restarted by `track()` until `resetTimeouts()`.
 *
 * FEAT-101: generic over the followed view. The editor follows `GET /mssg-sites/:id` with `needsPoll` = "the site's
 * job is open"; without `needsPoll` the FEAT-100 account rule (`mssgNeedsPoll`) applies, so `/mssg-pages` is unchanged.
 */
import type { MssgAccountView } from '#shared/types/mssg-accounts'

interface Loop<T> {
  timer: ReturnType<typeof setInterval>
  inFlight: boolean
  deadline: number
  /** FEAT-107 R4 — set by the first answer that showed the job over without its outcome (`awaitOutcome`) */
  outcome?: { until: number, onExpiry: 'timeout' | 'end' }
  last?: T
}

/** FEAT-107 R4 — see `MssgPollHandlers.awaitOutcome` */
export interface PollOutcomeWait {
  maxMs: number
  onExpiry: 'timeout' | 'end'
}

export interface MssgPollHandlers<T = MssgAccountView> {
  /** one read of the account (the page passes `api('/mssg-accounts/:id', { retry: 0 })`) */
  read: (id: string) => Promise<T>
  /** every answer, open or terminal */
  onUpdate: (view: T) => void
  /** the answer that ended the loop (terminal job and not `disconnecting`, or no job at all) */
  onEnd?: (view: T) => void
  /** 404: the account no longer exists — v2: the normal end of an unlink (`disconnecting`), else unlinked elsewhere */
  onGone?: (id: string) => void
  /** the 15 min deadline passed */
  onTimeout?: (id: string) => void
  /** FEAT-101 — keep following after this answer? Default: the account rule `mssgNeedsPoll` */
  needsPoll?: (view: T) => boolean
  /**
   * FEAT-107 R4 — asked when `needsPoll` is false: the job is over, but its outcome may not be in the view yet (an API
   * that writes a failure a moment after the job turned terminal). `null` = it is, the loop ends with `onEnd` as before.
   * Otherwise the loop keeps reading for at most `maxMs` from the first such answer (the 15 min deadline still applies);
   * when that passes it ends like the deadline (`timeout`: `timedOut` + `onTimeout`) or with `onEnd` and the last
   * answer (`end`). Without this handler nothing changes.
   */
  awaitOutcome?: (view: T) => PollOutcomeWait | null
}

export function useMssgPoll<T = MssgAccountView>(handlers: MssgPollHandlers<T>) {
  const needsPoll = handlers.needsPoll ?? ((view: T) => mssgNeedsPoll(view as unknown as MssgAccountView))
  const loops = new Map<string, Loop<T>>()
  /** ids with a running loop (reactive copy of `loops`' keys, for data attributes and the UI) */
  const polling = ref<string[]>([])
  /** ids whose loop hit the deadline */
  const timedOut = ref<string[]>([])

  function syncPolling() {
    polling.value = [...loops.keys()]
  }

  function stop(id: string) {
    const loop = loops.get(id)
    if (loop) clearInterval(loop.timer)
    loops.delete(id)
    syncPolling()
  }

  function stopAll() {
    for (const id of [...loops.keys()]) stop(id)
  }

  function timeOut(id: string) {
    stop(id)
    if (!timedOut.value.includes(id)) timedOut.value = [...timedOut.value, id]
    handlers.onTimeout?.(id)
  }

  /** the R4 wait ran out: `true` when the loop ended here */
  function outcomeExpired(id: string, loop: Loop<T>): boolean {
    if (!loop.outcome || Date.now() < loop.outcome.until) return false
    if (loop.outcome.onExpiry === 'end' && loop.last !== undefined) {
      stop(id)
      handlers.onEnd?.(loop.last)
    } else {
      timeOut(id)
    }
    return true
  }

  async function tick(id: string) {
    const loop = loops.get(id)
    if (!loop) return
    if (Date.now() >= loop.deadline) {
      timeOut(id)
      return
    }
    if (loop.inFlight) return
    if (outcomeExpired(id, loop)) return // also when the reads keep failing meanwhile
    loop.inFlight = true
    try {
      const view = await handlers.read(id)
      if (loops.get(id) !== loop) return // stopped meanwhile (page left, area switched, unlinked)
      handlers.onUpdate(view)
      loop.last = view
      if (needsPoll(view)) {
        loop.outcome = undefined // a job is open (again)
      } else {
        const wait = handlers.awaitOutcome?.(view) ?? null
        if (!wait) {
          stop(id)
          handlers.onEnd?.(view)
        } else {
          loop.outcome ??= { until: Date.now() + wait.maxMs, onExpiry: wait.onExpiry }
          outcomeExpired(id, loop)
        }
      }
    } catch (e) {
      const status = (e as { statusCode?: number, response?: { status?: number } }).response?.status
        ?? (e as { statusCode?: number }).statusCode
      if (status === 404 && loops.get(id) === loop) {
        stop(id)
        handlers.onGone?.(id)
      }
      // anything else is transient: the next tick reads again, the deadline ends the loop
    } finally {
      loop.inFlight = false
    }
  }

  /** start following one account (no-op when a loop already runs for it); clears an earlier time-out of that id */
  function follow(id: string) {
    if (timedOut.value.includes(id)) timedOut.value = timedOut.value.filter(x => x !== id)
    if (loops.has(id)) return
    loops.set(id, {
      timer: setInterval(() => {
        void tick(id)
      }, MSSG_POLL_MS),
      inFlight: false,
      deadline: Date.now() + MSSG_POLL_MAX_MS
    })
    syncPolling()
  }

  /**
   * Declare which accounts currently have an open job (call it from a watcher on the list). New ids start a loop,
   * ids that are no longer listed stop theirs. Timed-out ids are left alone until `resetTimeouts()`.
   */
  function track(openIds: string[]) {
    const wanted = new Set(openIds)
    for (const id of [...loops.keys()]) {
      if (!wanted.has(id)) stop(id)
    }
    for (const id of wanted) {
      if (!timedOut.value.includes(id)) follow(id)
    }
  }

  /** forget every time-out (the user reloaded the list on purpose) */
  function resetTimeouts() {
    timedOut.value = []
  }

  onScopeDispose(stopAll)

  return {
    polling,
    timedOut,
    isPolling: (id: string) => polling.value.includes(id),
    hasTimedOut: (id: string) => timedOut.value.includes(id),
    follow,
    track,
    stop,
    stopAll,
    resetTimeouts
  }
}
