/**
 * FEAT-111 (spec "UI behaviour → polling", AC-22, AC-26, AC-28) — the one open run of `/tiktok-events`.
 *
 * `GET /tiktok-events-test/runs/:id` (`retry: 0`) every 2 s while the run is `queued` / `running`, every 30 s while its
 * green read is open, nothing once terminal; one request at a time; answers of a run the user left are dropped;
 * everything stops when the page's scope is disposed. The rules live in `createTteFollower` (`app/utils/tiktok-events-test.ts`).
 */
import type { TteRunResponse, TteRunView } from '#shared/types/tiktok-events-test'

export function useTiktokEventsRun() {
  const api = useApi()

  const run = ref<TteRunView | null>(null)
  /** the id the page asked for (kept while loading, for `?run=`) */
  const runId = ref<string | null>(null)
  const loading = ref(false)
  const notFound = ref(false)
  /** the first read of a run failed (not 404) */
  const loadError = ref<string | null>(null)
  /** the delay now scheduled (data attribute for QA), `null` = not polling */
  const pollMs = ref<number | null>(null)

  const follower = createTteFollower({
    read: async (id) => {
      const res = await api<TteRunResponse>(`/tiktok-events-test/runs/${encodeURIComponent(id)}`, { retry: 0 })
      return res.run
    },
    onRun: (view) => {
      run.value = view
      notFound.value = false
      loadError.value = null
    },
    onNotFound: () => {
      run.value = null
      notFound.value = true
    },
    onError: (e, initial) => {
      if (!initial) return // transient: the next tick reads again
      run.value = null
      const err = e as { data?: { error?: string } }
      loadError.value = typeof err?.data?.error === 'string' && err.data.error ? err.data.error : TTE_TEXT.runLoadFailed
    },
    onSchedule: (ms) => {
      pollMs.value = ms
    },
    onLoading: (v) => {
      loading.value = v
    }
  })

  function open(id: string) {
    runId.value = id
    run.value = null
    notFound.value = false
    loadError.value = null
    return follower.open(id)
  }

  function adopt(view: TteRunView) {
    runId.value = view.id
    notFound.value = false
    loadError.value = null
    follower.adopt(view)
  }

  function close() {
    follower.close()
    runId.value = null
    run.value = null
    notFound.value = false
    loadError.value = null
  }

  onScopeDispose(() => follower.close())

  return {
    run,
    runId,
    loading,
    notFound,
    loadError,
    pollMs,
    open,
    adopt,
    close,
    pause: () => follower.pause(),
    resume: () => follower.resume()
  }
}
