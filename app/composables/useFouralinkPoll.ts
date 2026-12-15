/**
 * FEAT-107 (spec "UI behaviour → Polling", AC-27) — the job follow-up of `/fouralink-links`.
 *
 * Two pollers on the shared loop engine of `useMssgPoll` (one loop per id, never two requests of one loop at a time,
 * 2 s interval, 15 min deadline with `onTimeout`, a 404 ends the loop with `onGone`, every loop cleared when the
 * owning scope is disposed = leaving the page):
 *   - `links`: `GET /fouralink-links/:id` per link whose `job.status` is `pending|waiting|active`;
 *   - `account`: `GET /fouralink-account` while the login job is open (one loop, id `account`).
 * Review R4: a job that turned `failed|cancelled` does not end its loop until the view shows the failure the API writes
 * a moment later (`fouralinkLinkOutcomeWait` / `fouralinkAccountOutcomeWait`, at most 90 s, then `onTimeout` — or, for
 * the quiet `connected` account case, `onEnd` after 10 s). `onLinkEnd` / `onAccountEnd` therefore get the outcome.
 * Each read is one request with `retry: 0`. The page declares which links are open with `links.track(ids)` and
 * starts the account loop with `account.follow(FOURALINK_ACCOUNT_LOOP_ID)`.
 */
import type { FouralinkAccountView, FouralinkLinkView } from '#shared/types/fouralink'

export const FOURALINK_ACCOUNT_LOOP_ID = 'account'

export interface FouralinkPollHandlers {
  onLink: (view: FouralinkLinkView) => void
  /** the answer that ended a link's loop (job terminal and, for a failure, its outcome visible) */
  onLinkEnd?: (view: FouralinkLinkView) => void
  /** 404 of a followed link: removed elsewhere, or out of scope now */
  onLinkGone?: (id: string) => void
  onLinkTimeout?: (id: string) => void
  onAccount: (view: FouralinkAccountView) => void
  onAccountEnd?: (view: FouralinkAccountView) => void
  onAccountTimeout?: () => void
}

export function useFouralinkPoll(handlers: FouralinkPollHandlers) {
  const api = useApi()

  const links = useMssgPoll<FouralinkLinkView>({
    read: id => api<FouralinkLinkView>(`/fouralink-links/${encodeURIComponent(id)}`, { retry: 0 }),
    onUpdate: handlers.onLink,
    onEnd: handlers.onLinkEnd,
    onGone: handlers.onLinkGone,
    onTimeout: handlers.onLinkTimeout,
    needsPoll: view => fouralinkJobIsOpen(view.job),
    awaitOutcome: fouralinkLinkOutcomeWait
  })

  const account = useMssgPoll<FouralinkAccountView>({
    read: () => api<FouralinkAccountView>('/fouralink-account', { retry: 0 }),
    onUpdate: handlers.onAccount,
    onEnd: handlers.onAccountEnd,
    onTimeout: () => handlers.onAccountTimeout?.(),
    needsPoll: view => fouralinkJobIsOpen(view.job),
    awaitOutcome: fouralinkAccountOutcomeWait
  })

  return { links, account }
}
