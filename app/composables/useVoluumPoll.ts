/**
 * FEAT-110 (spec "UI behaviour → Polling", AC-31, AC-32, AC-35) — the job follow-up of `/voluum`.
 *
 * Two pollers on the shared loop engine of `useMssgPoll` (not edited; same engine as `useFouralinkPoll`): one loop per
 * id, never two requests of one loop at a time, 2 s interval, 15 min deadline (`onTimeout`), a 404 ends the loop with
 * `onGone`, a failed read is transient (no toast — the next tick reads again), every loop cleared when the owning scope
 * is disposed (leaving the page).
 *   - `sets`: `GET /tracking-sets/:id` per set whose `job.status` is `pending|waiting|active`; a row that still says
 *     `creating` after its job turned terminal keeps its loop until the outcome is written (≤ 90 s, `voluumSetOutcomeWait`);
 *   - `account`: `GET /voluum-account` while the account is `checking` (one loop, id `account`); a check job that
 *     turned `failed` keeps the loop until its outcome is in the view (`accountOutcomeWait`, ≤ 10 s — T22; the outcome
 *     is the check's `checkError` or a new `lastError`, T24).
 * Each read is one request with `retry: 0`. The page declares the open sets with `sets.track(ids)` and starts the
 * account loop with `account.follow(VOLUUM_ACCOUNT_LOOP_ID)`.
 *
 * T22 (contract v1.3 R10): every read takes its request number from `sent()` **when it is sent**, and each handler
 * gets that number with the answer — the page orders answers by it, never by a time in the view.
 */
import type { TrackingSetView, VoluumAccountView } from '#shared/types/voluum'
import type { PollOutcomeWait } from './useMssgPoll'

export const VOLUUM_ACCOUNT_LOOP_ID = 'account'

export interface VoluumPollHandlers {
  /** the page's request order: the number of a read, taken when it is sent */
  sent: () => number
  onSet: (view: TrackingSetView, seq: number) => void
  /** the answer that ended a set's loop (job terminal and its outcome written) */
  onSetEnd?: (view: TrackingSetView, seq: number) => void
  /** 404 of a followed set: deleted elsewhere, or out of scope now */
  onSetGone?: (id: string) => void
  onSetTimeout?: (id: string) => void
  onAccount: (view: VoluumAccountView, seq: number) => void
  /** the answer the account loop ended on (check job over and its outcome in the view, or the outcome wait ran out) */
  onAccountEnd?: (view: VoluumAccountView, seq: number) => void
  onAccountTimeout?: () => void
  /** asked when the check job is over: is its outcome still missing from this answer? `null` = no, the loop ends */
  accountOutcomeWait?: (view: VoluumAccountView) => PollOutcomeWait | null
}

export function useVoluumPoll(handlers: VoluumPollHandlers) {
  const api = useApi()
  const numbered = voluumNumberedReads(handlers.sent)

  const sets = useMssgPoll<TrackingSetView>({
    read: id => numbered.read(() => api<TrackingSetView>(`/tracking-sets/${encodeURIComponent(id)}`, { retry: 0 })),
    onUpdate: view => handlers.onSet(view, numbered.seq(view)),
    onEnd: view => handlers.onSetEnd?.(view, numbered.seq(view)),
    onGone: handlers.onSetGone,
    onTimeout: handlers.onSetTimeout,
    needsPoll: view => voluumJobIsOpen(view.job),
    awaitOutcome: voluumSetOutcomeWait
  })

  const account = useMssgPoll<VoluumAccountView>({
    read: () => numbered.read(() => api<VoluumAccountView>('/voluum-account', { retry: 0 })),
    onUpdate: view => handlers.onAccount(view, numbered.seq(view)),
    onEnd: view => handlers.onAccountEnd?.(view, numbered.seq(view)),
    onTimeout: () => handlers.onAccountTimeout?.(),
    needsPoll: voluumAccountNeedsPoll,
    awaitOutcome: view => handlers.accountOutcomeWait?.(view) ?? null
  })

  return { sets, account }
}
