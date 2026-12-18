/**
 * FEAT-110 T22 / T24 — the stored view of the central Voluum account on `/voluum` and the rules of its readers: the page's
 * loads (`GET /voluum-account` on mount, after a set's end, after a 409), the poll while a session check runs, and the
 * answers of the GOD's own actions (`PUT /voluum-account`, `POST /voluum-account/check`). Kept apart from the page so
 * that every rule is unit-tested with plain Vue reactivity (`tests/unit/voluum-account-store.test.ts`).
 *
 * **Order of answers — contract v1.3 R10** (`voluumRequestOrder`, row key `VOLUUM_ACCOUNT_ORDER_KEY`): each read carries
 * the number it took when it was sent; an answer asked before the one already stored, or before the user's last
 * accepted action, is ignored — and so is one showing the stored view's own check job at an earlier stage
 * (`voluumAccountWentBack`: running again, or its written outcome missing again). The account's `updatedAt` is never
 * compared (API host for a save / a check request, worker node for a check's result).
 *
 * **The end of a session check.** The account loop ends when the check job is over **and its outcome is in the view**:
 * the API marks a job `failed` first and writes the account a moment after, so a `failed` check keeps its loop
 * (`outcomeWait`, ≤ `VOLUUM_CHECK_OUTCOME_WAIT_MS`) until the view carries this check's `checkError` (contract v1.4 R13:
 * it ended without a verdict — status and `lastError` untouched) or a `lastError` that differs from the one in the last
 * view that still showed the check open (it ended with a verdict; T30: a `lastError` that another job — a set on the
 * same profile — rewrote while the check was open belongs to that baseline, it neither ends the wait nor is the toast's reason). `pollEnded` then gives the page either "follow again" (the loop ended on an
 * older answer while a check is still running or still without its outcome) or the toast of the end — always read
 * from the **stored** view, which is the loop's last answer unless that one was older.
 */
import { ref } from 'vue'
import type { VoluumAccountView } from '#shared/types/voluum'
import {
  voluumAccountNeedsPoll,
  voluumAccountWentBack,
  voluumCheckAwaitsOutcome,
  voluumCheckBasisNext,
  voluumCheckEnd,
  voluumCheckOutcomeWait
} from '../utils/voluum'
import type { VoluumCheckBasis, VoluumCheckEndText, VoluumRequestOrder } from '../utils/voluum'

/** the account's row key in the page's request order (set rows use their 24-hex id) */
export const VOLUUM_ACCOUNT_ORDER_KEY = 'voluum-account'

export interface VoluumAccountStoreOptions {
  /** the page's request order (shared with the sets) */
  order: VoluumRequestOrder
}

export type VoluumAccountPollEnd
  = | { follow: true }
    | { follow: false, end: VoluumCheckEndText | null }

export function useVoluumAccountStore(o: VoluumAccountStoreOptions) {
  const account = ref<VoluumAccountView | null>(null)
  /** the `lastError` of the last stored view that showed the check job open (`voluumCheckBasisNext`) */
  let basis: VoluumCheckBasis | null = null

  function store(view: VoluumAccountView) {
    account.value = view
    basis = voluumCheckBasisNext(basis, view)
  }

  /** the answer of a read numbered `seq` when it was sent; `false` = older than the stored view, ignored */
  function apply(view: VoluumAccountView, seq: number): boolean {
    const prev = account.value
    if (prev && (!o.order.accepts(VOLUUM_ACCOUNT_ORDER_KEY, seq) || voluumAccountWentBack(prev, view, basis))) return false
    o.order.applied(VOLUUM_ACCOUNT_ORDER_KEY, seq)
    store(view)
    return true
  }

  /**
   * The answer of the GOD's own accepted action (account saved, check requested): **always stored** — no rule about
   * older answers may hide what the person just did — and every request sent before this moment is stale from now on.
   * A requested check starts from this view: its basis is taken here.
   */
  function acted(view: VoluumAccountView) {
    o.order.acted(VOLUUM_ACCOUNT_ORDER_KEY)
    basis = null
    store(view)
  }

  /** `awaitOutcome` of the account loop: a failed check whose outcome (its `checkError`, or a new `lastError`) is not in this answer yet */
  function outcomeWait(view: VoluumAccountView) {
    return voluumCheckOutcomeWait(view, basis)
  }

  /**
   * The account loop ended on the answer of request `seq` (right after `apply` of the same answer, or when the
   * outcome wait ran out). `follow` = the answer was older than the stored view and that one still has a check running
   * or still waits for its outcome — follow again, announce nothing (the followed loop's reads take new numbers, so
   * this does not repeat by itself; the outcome wait running out is not "older" and ends here). Else `end` = the toast,
   * from the stored view.
   */
  function pollEnded(seq: number): VoluumAccountPollEnd {
    const cur = account.value
    if (!cur) return { follow: false, end: null }
    const older = !o.order.accepts(VOLUUM_ACCOUNT_ORDER_KEY, seq)
    if (older && (voluumAccountNeedsPoll(cur) || voluumCheckAwaitsOutcome(cur, basis))) return { follow: true }
    return { follow: false, end: voluumCheckEnd(cur, basis) }
  }

  return { account, apply, acted, outcomeWait, pollEnded }
}
