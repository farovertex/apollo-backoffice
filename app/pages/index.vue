<script setup lang="ts">
/**
 * Dashboard — the home page (`/`, test-id prefix `rd`; tab content of the old Performance page keeps `rf-*`).
 * TASK-dashboard-merge (2026-12-01): `/reports/performance` is folded in, ONE page with two tabs split by question,
 * not by role — `ตอนนี้` (`?tab=now`, what needs fixing right now: the "ต้องดู" block + balance, the TikTok funnel,
 * today by hour, delivery, per-account table) and `ผลงาน` (`?tab=perf`, who / which UTM pays off: the five value
 * ratios, daily chart + table, per-person table (GOD only), per-UTM table). The role only decides the default tab
 * (Admin `now`, GOD `perf`, never written to the URL) and the data scope; both roles can open both tabs. Above the
 * tabs one shared summary row (Dep/Budget lead card + Spend, คนสมัคร, คนฝาก, ยอดฝาก with their previous-period delta).
 * History: TASK-dashboard-home moved the FEAT-069 dashboard here from `/reports/dashboard`; spec FEAT-069 "UI
 * behaviour", api-contract.md v1 §2 / §3 / §4 / §6.
 *
 * Every load (URL change of `range/from/to/workspaceId`, the refresh button, the 5-minute tick) sends exactly
 * **three** requests in parallel under one session counter — `GET /reports/dashboard` (range + workspace),
 * `GET /reports/dashboard/now` (workspace only) and `GET /reports/performance` (range + workspace) — whichever tab
 * is open; switching the tab (`?tab=`) sends nothing. An invalid custom pair sends nothing. A failure of any
 * request shows `rd-error` and the previous answer stays whole (the three answers are applied together or not at
 * all; the UTM links and the account table's page reset follow the range of that kept answer, not the URL); a 403 on
 * any shows `rd-forbidden` — the API is the authority: a Payment-only admin lands here too and sees the API text with a shortcut to Top-ups, no redirect.
 */
import type { DashboardNowResponse, DashboardResponse, DashboardTab } from '#shared/types/report-dashboard'
import type { PerformanceResponse } from '#shared/types/report-performance'
import type { ReportRangeState } from '#shared/types/reports'

useSeoMeta({ title: 'Dashboard' })

const TABS: readonly DashboardTab[] = ['now', 'perf']
const TAB_LABEL: Record<DashboardTab, string> = { now: 'ตอนนี้', perf: 'ผลงาน' }
const TAB_NOTE = {
  day: 'Spend และ advertiser ที่ใช้นับจากยอดรวมต่อวันของ advertiser · ถูกระงับ = วันที่รอบ kpi เห็น ไม่ใช่วันที่ TikTok ระงับจริง · Runs = build ที่สั่งในวันนั้น แสดงผลตอนนี้',
  workspace: 'ยอดสมัคร/ฝากของ UTM ที่หลาย workspace ใช้ร่วมกัน นับเต็มให้ทุก workspace · แถวรวมนับ UTM ครั้งเดียว · spend เป็น THB · ยอดเป็นของ workspace ปัจจุบันของ advertiser',
  utm: 'ยอดสมัคร/ฝากนับเต็มของ UTM นั้น · Spend คือค่าโฆษณาของทุก ads ที่ใช้ UTM นี้ (ทุก workspace) เป็น THB · "—" คือ UTM ที่ยังไม่มี ads จากระบบ'
}
const LOAD_FALLBACK = 'โหลดรายงานไม่สำเร็จ'
const EMPTY_TEXT = 'ไม่มี spend และไม่มียอด UTM ในช่วงนี้ — ลองเลือกช่วงวันอื่น'
// FEAT-084 — the currency sentence comes from the response's `fx` (`fxReportCaption`); the timing sentences stay
const NOTE_TIMING = 'วันของ spend ตัดตามเวลาของรอบ kpi ยอด UTM ตัดเวลาไทย · ยอด UTM ของ key ที่หลาย workspace ใช้ร่วมนับเต็มให้ทุก workspace'

const api = useApi()
// the role only picks the default tab (GOD `perf`, Admin `now`); it is omitted from the URL like the range default
const scope = useReportScopeState({ key: 'tab', values: TABS, fallback: ({ isGod }) => (isGod ? 'perf' : 'now') })
const { isGod, rangeState, rangeInvalid, workspaceId } = scope
const tab = scope.extraValue

const report = ref<DashboardResponse | null>(null)
const nowState = ref<DashboardNowResponse | null>(null)
const perf = ref<PerformanceResponse | null>(null)
const pending = ref(true)
const error = ref<string | null>(null)
const forbidden = ref<string | null>(null)
const workspaces = ref<DashboardResponse['scope']['workspaces']>([])
/** the range / workspace the kept answer belongs to (the URL may already be on the next one after a failed load) */
const loaded = ref<{ range: ReportRangeState, workspaceId: string, key: string } | null>(null)
let session = 0

async function load() {
  if (rangeInvalid.value) {
    session++
    pending.value = false
    return
  }
  const s = ++session
  pending.value = true
  const query = scope.requestQuery.value
  const [main, live, performance] = await Promise.allSettled([
    api<DashboardResponse>('/reports/dashboard', { retry: 0, query }),
    api<DashboardNowResponse>('/reports/dashboard/now', {
      retry: 0,
      query: workspaceId.value ? { workspaceId: workspaceId.value } : {}
    }),
    api<PerformanceResponse>('/reports/performance', { retry: 0, query })
  ])
  if (s !== session) return
  pending.value = false
  const failures = [main, live, performance].filter((r): r is PromiseRejectedResult => r.status === 'rejected')
    .map(r => reportFailure(r.reason, LOAD_FALLBACK))
  const denied = failures.find(f => f.status === 403)
  if (denied) {
    forbidden.value = denied.message
    error.value = null
    report.value = null
    nowState.value = null
    perf.value = null
    loaded.value = null
    return
  }
  forbidden.value = null
  // all three answers or none: a partial answer would put two ranges / workspaces on one screen
  if (main.status === 'fulfilled' && live.status === 'fulfilled' && performance.status === 'fulfilled') {
    report.value = main.value
    nowState.value = live.value
    perf.value = performance.value
    workspaces.value = main.value.scope.workspaces
    loaded.value = { range: rangeState.value, workspaceId: workspaceId.value, key: scope.loadKey.value }
    error.value = null
    auto.markLoaded()
    return
  }
  error.value = failures[0]?.message ?? null
}

const auto = useReportAutoRefresh(load)

watch(scope.loadKey, () => {
  void load()
})

onMounted(() => {
  void load()
})

onUnmounted(() => {
  session++
})

const noteText = computed(() => `${fxReportCaption(report.value?.fx)} · ${NOTE_TIMING}`)

const ready = computed(() => report.value !== null && nowState.value !== null && perf.value !== null)
const showSkeleton = computed(() => pending.value && !ready.value && !error.value && !forbidden.value)
const isEmpty = computed(() => {
  const f = report.value?.funnel
  return !!f && !f.metrics.spend && !f.utm.registers && !f.utm.depositors && !f.utm.depositAmount
})
const isAll = computed(() => report.value?.range.key === 'all')
const scopeIds = computed(() => loaded.value?.workspaceId
  ? [loaded.value.workspaceId]
  : (report.value?.scope.workspaces ?? []).map(ws => ws.id))
const today = bangkokToday()
/** advertiser id → UTM campaigns, from the performance response (the dashboard's own account rows carry none) */
const utmCampaigns = computed<Record<string, string[]>>(() => Object.fromEntries(
  (perf.value?.byAccount ?? []).map(row => [row.advertiser.id, row.utmCampaigns])))
const pageState = computed(() => {
  if (forbidden.value) return 'forbidden'
  if (error.value && !ready.value) return 'error'
  if (showSkeleton.value) return 'loading'
  if (isEmpty.value) return 'empty'
  return 'ready'
})
</script>

<template>
  <UDashboardPanel id="dashboard">
    <template #header>
      <UDashboardNavbar title="Dashboard">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <UButton
            label="รีเฟรช"
            aria-label="รีเฟรช"
            icon="i-lucide-refresh-cw"
            color="neutral"
            variant="outline"
            :loading="pending"
            :ui="{ label: 'hidden sm:inline' }"
            data-testid="rd-refresh"
            @click="load()"
          />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div
        data-testid="rd-page"
        :data-state="pageState"
        :data-range="rangeState.range"
        :data-tab="tab"
        :data-pending="pending ? 'true' : 'false'"
        class="flex min-w-0 flex-1 flex-col gap-5"
      >
        <ReportPerformanceToolbar
          v-if="!forbidden"
          prefix="rd"
          :range="rangeState"
          :pending="pending"
          :is-god="isGod"
          :workspaces="workspaces"
          :workspace-id="workspaceId"
          :last-loaded-at="auto.lastLoadedAt.value"
          @range="scope.onRange"
          @workspace="scope.onWorkspace"
        />

        <UAlert
          v-if="forbidden"
          color="error"
          variant="subtle"
          icon="i-lucide-shield-alert"
          :title="forbidden"
          description="Dashboard สำหรับ GOD / Admin — งานของคุณอยู่ที่ Top-ups"
          data-testid="rd-forbidden"
        >
          <template #actions>
            <UButton
              label="ไปที่ Top-ups"
              icon="i-lucide-wallet"
              color="error"
              size="xs"
              to="/topups"
              data-testid="rd-forbidden-topups"
            />
          </template>
        </UAlert>

        <template v-else>
          <UAlert
            v-if="error"
            color="error"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            title="โหลดรายงานไม่สำเร็จ"
            :description="error"
            data-testid="rd-error"
          >
            <template #actions>
              <UButton
                label="ลองใหม่"
                icon="i-lucide-refresh-cw"
                color="error"
                size="xs"
                :loading="pending"
                data-testid="rd-retry"
                @click="load()"
              />
            </template>
          </UAlert>

          <div v-if="showSkeleton" class="flex flex-col gap-3" data-testid="rd-loading">
            <div class="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,3fr)]">
              <USkeleton class="h-28" />
              <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <USkeleton v-for="i in 4" :key="i" class="h-28" />
              </div>
            </div>
            <USkeleton class="h-9 w-56" />
            <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <USkeleton v-for="i in 4" :key="i" class="h-20" />
            </div>
            <USkeleton class="h-72 w-full" />
          </div>

          <div
            v-else-if="report && nowState && perf"
            class="flex min-w-0 flex-col gap-5 transition-opacity"
            :class="pending ? 'opacity-70' : ''"
            data-testid="rd-content"
          >
            <p
              v-if="isEmpty"
              class="rounded-lg border border-dashed border-default p-3 text-sm text-muted"
              data-testid="rd-empty"
            >
              {{ EMPTY_TEXT }}
            </p>

            <MoneyNote mode="thb" :fx="report.fx" class="self-start" />

            <ReportDashboardSummary :funnel="report.funnel" :previous="report.previousFunnel" :fx="report.fx" />

            <div
              role="tablist"
              aria-label="มุมมอง"
              class="flex flex-wrap gap-1 border-b border-default pb-2"
              data-testid="rd-tabs"
              :data-tab="tab"
            >
              <UButton
                v-for="t in TABS"
                :key="t"
                role="tab"
                :aria-selected="tab === t"
                :label="TAB_LABEL[t]"
                size="md"
                :color="tab === t ? 'primary' : 'neutral'"
                :variant="tab === t ? 'soft' : 'ghost'"
                :data-testid="`rd-tab-${t}`"
                @click="scope.setExtra(t)"
              />
            </div>

            <template v-if="tab === 'now'">
              <ReportPerformanceNowBlock :now="perf.now" :in-range="perf.inRange">
                <template #balance>
                  <ReportDashboardBalanceTile :now="report.now" :by-workspace="report.byWorkspace" />
                </template>
              </ReportPerformanceNowBlock>

              <ReportDashboardTiktokFunnel :funnel="report.funnel" :previous="report.previousFunnel" />

              <section class="flex min-w-0 flex-col gap-2">
                <h2 class="text-sm font-semibold text-highlighted">
                  วันนี้รายชั่วโมง
                </h2>
                <ReportDashboardChartCard mode="hourly" :daily="report.daily" :hourly="report.hourly" />
              </section>

              <ReportDashboardDeliveryBlock :now="nowState" :in-range="report.inRange" />

              <section class="flex min-w-0 flex-col gap-2">
                <h2 class="text-sm font-semibold text-highlighted">
                  แยกตามบัญชี
                </h2>
                <ReportDashboardAccountTable
                  :rows="report.byAccount"
                  :is-god="isGod"
                  :utm-campaigns="utmCampaigns"
                  :reset-key="loaded?.key"
                />
              </section>
            </template>

            <template v-else>
              <ReportPerformanceRatiosSection :results="perf.results" :previous="perf.previousResults" />

              <section class="flex min-w-0 flex-col gap-2">
                <h2 class="text-sm font-semibold text-highlighted">
                  รายวัน
                </h2>
                <ReportDashboardChartCard mode="daily" :daily="report.daily" :hourly="report.hourly" />
                <ReportPerformanceDayTable
                  :rows="perf.byDay"
                  :is-all="isAll"
                  :used-total="perf.results.usedAdvertisers"
                  :today="today"
                />
                <p class="text-xs text-muted" data-testid="rf-note-day">
                  {{ TAB_NOTE.day }}
                </p>
              </section>

              <section v-if="isGod" class="flex min-w-0 flex-col gap-2">
                <h2 class="text-sm font-semibold text-highlighted">
                  แยกตามคน
                </h2>
                <ReportPerformanceWorkspaceTable
                  :rows="perf.byWorkspace"
                  :results="perf.results"
                  :now="perf.now"
                  @pick="scope.onWorkspace"
                />
                <p class="text-xs text-muted" data-testid="rf-note-workspace">
                  {{ TAB_NOTE.workspace }}
                </p>
              </section>

              <section class="flex min-w-0 flex-col gap-2">
                <h2 class="text-sm font-semibold text-highlighted">
                  แยกตาม UTM
                </h2>
                <ReportPerformanceUtmTable :rows="perf.byUtm" :range="loaded?.range ?? rangeState" :scope-ids="scopeIds" />
                <p class="text-xs text-muted" data-testid="rf-note-utm">
                  {{ TAB_NOTE.utm }}
                </p>
              </section>
            </template>

            <p class="text-xs text-muted" data-testid="rd-note">
              {{ noteText }}
            </p>
          </div>
        </template>
      </div>
    </template>
  </UDashboardPanel>
</template>
