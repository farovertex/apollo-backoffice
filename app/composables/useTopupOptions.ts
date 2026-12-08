import type { FetchError } from 'ofetch'
import type { ApiErrorBody } from '#shared/types/auth'
import type { TopupOptionsResponse } from '#shared/types/topups'

/**
 * FEAT-053 (api-contract §1, AC-22) — `GET /topups/options?tiktokAccountId=…`: the server's own QR minimum,
 * per-currency card limits and how much of the per-day cap this account has left today.
 *
 * Why a composable and not `useLazyAsyncData`: the two surfaces that need it are a popover and a modal that open
 * and close many times per page, always for **one** account, and the contract asks for exactly **one** request
 * per open (same rule as `GET payment-cards` in `CardPayModal`). So:
 *   - `load(accountId)` fires one request (`retry: 0`) and caches it for as long as that surface stays open;
 *     calling it again with the same id while a request is in flight (or already answered) does nothing.
 *   - `reset()` on close drops the cache, so the next open reads fresh numbers.
 *   - **a failure is not an error state**: `options` stays `null`, nothing is shown to the admin, and every
 *     caller falls back to `TOPUP_CARD_LIMITS` / `TOPUP_MIN_AMOUNT` (spec assumption 9 — the new endpoint must
 *     never block a payment or invent a number). BUG-133 (human decision 2026-12-04): the **pay popover** no longer
 *     uses that fallback to enable a payment — when its read fails it blocks with `ta-adv-topup-bc-reason` and offers
 *     `ta-adv-topup-options-retry`; the composable itself is unchanged (`error` keeps status + text for that).
 *
 * FEAT-077 (api-contract §6.5) — the same answer now carries `telegram { available, chatTitle, reason }`; it is passed
 * through untouched (the pay popover shows its "ส่ง Telegram" switch only for `available === true`). No new request.
 *
 * BUG-125 — `load(accountId, bcOrgId)` asks for the numbers **of that BC** of a multi-BC login
 * (`?tiktokAccountId=&bcOrgId=`); without `bcOrgId` the query is byte for byte the old one. The cache is keyed by
 * both, so picking another BC re-fetches (and drops the previous BC's answer at once — a stale currency must never
 * be shown next to the new BC). `error` keeps the status and the API's text of the last failure: a 404 on a scoped
 * read means "this org is not this login's" and the multi-BC callers block on it; every other caller ignores it.
 */
export function useTopupOptions() {
  const api = useApi()

  const options = ref<TopupOptionsResponse | null>(null)
  const pending = ref(false)
  /** BUG-125 — the last failure (status + the API's text); `null` after an answer */
  const error = ref<{ status: number | null, message: string } | null>(null)
  /** the account (+ BC) the cached answer belongs to (`''` = nothing cached) */
  const loadedFor = ref('')
  let session = 0

  async function load(tiktokAccountId: string, bcOrgId?: string | null) {
    if (!tiktokAccountId) return
    const key = bcOrgId ? `${tiktokAccountId}|${bcOrgId}` : tiktokAccountId
    if (loadedFor.value === key && (options.value || pending.value)) return
    const current = ++session
    if (loadedFor.value !== key) options.value = null
    loadedFor.value = key
    pending.value = true
    error.value = null
    try {
      // retry: 0 — one read per open, whatever happens
      const res = await api<TopupOptionsResponse>('/topups/options', {
        retry: 0,
        query: bcOrgId ? { tiktokAccountId, bcOrgId } : { tiktokAccountId }
      })
      if (current !== session) return
      options.value = res
    } catch (e) {
      // silent fallback: the hint table in `app/utils/topup.ts` takes over (AC-22)
      if (current !== session) return
      const err = e as FetchError<Partial<ApiErrorBody>>
      options.value = null
      error.value = { status: err.response?.status ?? err.statusCode ?? null, message: err.data?.error ?? err.message ?? '' }
    } finally {
      if (current === session) pending.value = false
    }
  }

  function reset() {
    session++
    options.value = null
    pending.value = false
    error.value = null
    loadedFor.value = ''
  }

  return { options, pending, error, load, reset }
}
