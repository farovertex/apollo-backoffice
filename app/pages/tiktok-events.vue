<script setup lang="ts">
/**
 * FEAT-111 — TikTok Events test runner (`/tiktok-events`, test-id prefix `tev-`; spec "UI behaviour", AC-19 – AC-31;
 * api-contract.md v1 §2, §3, §5).
 *
 * GOD / Admin (the `mssg-pages-access` middleware: Payment → home + "Not allowed"). One column of cards:
 *   1 `LinkCard`     mode (full · click-only · trace), link, warning, pixel select, start + confirmation → POST
 *   2 `StationsCard` the 8 stations of the open run
 *   3 `ValuesCard`   the values that were put in and what should arrive
 *   4 `GreenCard`    the green read (full runs)
 *   5 `TraceCard`    where to look for a txid (static, calls nothing; the only card in trace mode)
 *   6 `HistoryCard`  `GET /tiktok-events-test/runs` (20 per page, newest first); its `driver` drives the fake banner
 * The open run is `?run=<id>`: a history row, the 409 "open that run" link and a new run put it there, and the page
 * opens it on load. `useTiktokEventsRun` polls it (2 s while queued / running, 30 s while the green read is open,
 * paused in trace mode, stopped when the page is left). All calls go through `useApi` (`/backend` proxy).
 *
 * v1.3 (contract §9, AC-36 – AC-38): the run is drawn by `run.view` — `full` as before, `summary` = result banner, stations
 * 1–5, the green block and the closing "แจ้งรหัส run #<ref> ให้ GOD" line; the values card, trace card and the flow data
 * are not in the DOM. The history search by run code (`ref`) and the trace mode are offered to GOD only (controls, not data).
 */
import type { TteDriver, TtePageMode, TteRunListResponse, TteRunView } from '#shared/types/tiktok-events-test'

useSeoMeta({ title: 'TikTok Events' })
definePageMeta({ middleware: 'mssg-pages-access' })

const api = useApi()
const route = useRoute()
const router = useRouter()

const mode = ref<TtePageMode>('full')

// a control, not data: the run's content follows `run.view`, never this
const { admin } = useAuth()
const isGod = computed(() => (admin.value?.roles ?? []).includes('GOD'))

// ── history ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const page = ref(1)
const rows = ref<TteRunView[]>([])
const total = ref(0)
const driver = ref<TteDriver | null>(null)
/** the `ref` filter of the list (GOD's search), normalised; null = none */
const refFilter = ref<string | null>(null)
const pending = ref(true)
const loaded = ref(false)
const historyError = ref<string | null>(null)
let session = 0

async function loadHistory() {
  const s = ++session
  pending.value = true
  historyError.value = null
  try {
    // retry: 0 — exactly one request per load
    const res = await api<TteRunListResponse>('/tiktok-events-test/runs', {
      retry: 0,
      query: { page: page.value, limit: TTE_HISTORY_LIMIT, ...(refFilter.value ? { ref: refFilter.value } : {}) }
    })
    if (s !== session) return
    rows.value = res.runs ?? []
    total.value = res.total ?? rows.value.length
    driver.value = res.driver ?? null
    loaded.value = true
  } catch (e) {
    if (s !== session) return
    historyError.value = bcPixelFailure(e, TTE_HISTORY_TEXT.loadFailed).message
  } finally {
    if (s === session) pending.value = false
  }
}

watch(page, () => {
  void loadHistory()
})

/** the search field: a new code (or none) restarts the list at page 1; the same code asks nothing */
function onSearch(code: string | null) {
  if (code === refFilter.value) return
  refFilter.value = code
  if (page.value !== 1) page.value = 1 // the page watcher loads
  else void loadHistory()
}

// ── the open run ─────────────────────────────────────────────────────────────────────────────────────────────────────
const runCtl = useTiktokEventsRun()
const run = runCtl.run

const queryRun = computed(() => {
  const raw = route.query.run
  return typeof raw === 'string' && raw ? raw : null
})

watch(queryRun, (id) => {
  if (id && id !== runCtl.runId.value) void runCtl.open(id)
  if (!id && runCtl.runId.value) runCtl.close()
})

function scrollToRun() {
  void nextTick(() => {
    document.getElementById('tev-run-anchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}

function openRun(id: string) {
  if (id !== queryRun.value) void router.replace({ query: { ...route.query, run: id } })
  else if (id !== runCtl.runId.value) void runCtl.open(id)
  scrollToRun()
}

function onCreated(view: TteRunView) {
  // adopt first: the `?run=` watcher then sees the same id and does not read it again
  runCtl.adopt(view)
  void router.replace({ query: { ...route.query, run: view.id } })
  if (page.value !== 1) page.value = 1
  else void loadHistory()
  scrollToRun()
}

/** keep the history row of the open run in step with the poll */
watch(run, (view) => {
  if (!view) return
  const i = rows.value.findIndex(r => r.id === view.id)
  if (i === -1) return
  const next = rows.value.slice()
  next[i] = view
  rows.value = next
})

// trace mode sends nothing but the history list (AC-27): no timer reads while it is shown
watch(mode, (m) => {
  if (m === 'trace') runCtl.pause()
  else runCtl.resume()
})

const runOpen = computed(() => tteRunIsOpen(run.value))
const isTrace = computed(() => mode.value === 'trace')
/** `full` | `summary` of the open run; null while none is open */
const view = computed(() => (run.value ? tteViewOf(run.value) : null))
const isSummary = computed(() => view.value === 'summary')
const showRunArea = computed(() => !isTrace.value && (!!runCtl.runId.value || !!run.value))
// the trace checklist is the flow's map: never with a `summary` run, never for a role that may not see the flow
const showTrace = computed(() => !isSummary.value && isGod.value && (isTrace.value || !!run.value))

// a role without trace mode never stays in it
watch([isGod, mode], ([god, m]) => {
  if (!god && m === 'trace') mode.value = 'full'
}, { immediate: true })

onMounted(() => {
  void loadHistory()
  if (queryRun.value) void runCtl.open(queryRun.value)
})

onUnmounted(() => {
  session++
})
</script>

<template>
  <UDashboardPanel id="tiktok-events">
    <template #header>
      <UDashboardNavbar :title="TTE_TEXT.title">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div
        class="flex min-w-0 flex-1 flex-col gap-4"
        data-testid="tev-page"
        :data-mode="mode"
        :data-run-id="runCtl.runId.value ?? ''"
        :data-run-status="run?.status ?? ''"
        :data-poll-ms="runCtl.pollMs.value ?? ''"
        :data-driver="driver ?? ''"
        :data-view="view ?? undefined"
      >
        <p class="text-sm text-muted" data-testid="tev-subtitle">
          {{ TTE_TEXT.subtitle }}
        </p>

        <TiktokEventsLinkCard
          v-model:mode="mode"
          :driver="driver"
          :run-open="runOpen"
          :trace-allowed="isGod"
          @created="onCreated"
          @open-run="openRun"
        />

        <div id="tev-run-anchor" class="-mt-2 scroll-mt-4" />

        <template v-if="showRunArea">
          <div v-if="runCtl.loading.value && !run" class="flex flex-col gap-2" data-testid="tev-run-loading">
            <USkeleton class="h-10 w-1/2" />
            <USkeleton v-for="n in 4" :key="n" class="h-12 w-full" />
          </div>

          <UAlert
            v-else-if="runCtl.notFound.value"
            color="neutral"
            variant="subtle"
            icon="i-lucide-search-x"
            :title="TTE_TEXT.runNotFound"
            data-testid="tev-not-found"
          />

          <UAlert
            v-else-if="runCtl.loadError.value"
            color="error"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            :title="TTE_TEXT.runLoadFailed"
            :description="runCtl.loadError.value"
            data-testid="tev-run-load-error"
          >
            <template #actions>
              <UButton
                :label="TTE_TEXT.retry"
                icon="i-lucide-refresh-cw"
                color="error"
                variant="solid"
                size="xs"
                data-testid="tev-run-retry"
                @click="runCtl.runId.value && runCtl.open(runCtl.runId.value)"
              />
            </template>
          </UAlert>

          <template v-else-if="run">
            <TiktokEventsSummaryBanner v-if="isSummary" :run="run" />
            <TiktokEventsStationsCard :run="run" />
            <TiktokEventsValuesCard v-if="!isSummary" :run="run" />
            <TiktokEventsGreenCard v-if="run.mode === 'full'" :run="run" />
            <TiktokEventsSummaryNote v-if="isSummary" :run="run" />
          </template>
        </template>

        <TiktokEventsTraceCard v-if="showTrace" :run="run" />

        <TiktokEventsHistoryCard
          :rows="rows"
          :total="total"
          :page="page"
          :pending="pending"
          :loaded="loaded"
          :error="historyError"
          :selected-id="runCtl.runId.value"
          :show-search="isGod"
          :ref-filter="refFilter"
          @open="openRun"
          @retry="loadHistory"
          @update:page="(p: number) => page = p"
          @search="onSearch"
        />
      </div>
    </template>
  </UDashboardPanel>
</template>
