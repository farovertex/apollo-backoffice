import type { FetchError } from 'ofetch'
import type { ApiErrorBody } from '#shared/types/auth'
import type { BcOrganization, OrganizationsResponse } from '#shared/types/tiktok-accounts'

/**
 * BUG-125 — `GET /tiktok-accounts/:id/organizations` for the surfaces that must name a BC before a top-up or a
 * balance read of a **multi-BC** login (pay popover, Edit modal). Same shape as `useTopupOptions`: one request per
 * open (`retry: 0`), cached while the surface stays open, dropped by `reset()` on close so the next open reads the
 * per-BC balances fresh.
 *
 * Unlike the options read, **a failure is a state**: without the list the BO cannot tell which BC the money goes
 * to, so callers block with `error` (the API's own text) instead of falling back to anything.
 *
 * Never called for a single-BC login whose count is known (`organizationCount <= 1`) — that path keeps its old
 * requests exactly.
 */
export function useAccountOrgs() {
  const api = useApi()

  const orgs = ref<BcOrganization[] | null>(null)
  const pending = ref(false)
  const error = ref<string | null>(null)
  const loadedFor = ref('')
  let session = 0

  /** the BCs the API counts (`missingSince === null`) */
  const live = computed(() => bcLiveOrgs(orgs.value))

  async function load(tiktokAccountId: string, force = false) {
    if (!tiktokAccountId) return
    if (!force && loadedFor.value === tiktokAccountId && (orgs.value || pending.value)) return
    const current = ++session
    loadedFor.value = tiktokAccountId
    pending.value = true
    error.value = null
    try {
      // retry: 0 — one read per open
      const res = await api<OrganizationsResponse>(`/tiktok-accounts/${encodeURIComponent(tiktokAccountId)}/organizations`, { retry: 0 })
      if (current !== session) return
      orgs.value = res.organizations ?? []
    } catch (e) {
      if (current !== session) return
      const err = e as FetchError<Partial<ApiErrorBody>>
      orgs.value = null
      error.value = err.data?.error ?? err.message ?? 'อ่านรายชื่อ BC ไม่สำเร็จ'
    } finally {
      if (current === session) pending.value = false
    }
  }

  function reset() {
    session++
    orgs.value = null
    pending.value = false
    error.value = null
    loadedFor.value = ''
  }

  return { orgs, live, pending, error, load, reset }
}
