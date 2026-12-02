<script setup lang="ts">
/**
 * FEAT-069 — `rd-table-account`: per advertiser Account · Workspace (GOD) · Advertiser · Spend · Impr · Clicks ·
 * Conv · Register · Deposit · Amount · Dep/Budget · Status now (`perfStateBadge`), "UTM ร่วม" chip
 * (`rd-utm-shared`) when the advertiser's UTM key is shared; default sort Dep/Budget desc (nulls last) then spend desc.
 *
 * TASK-dashboard-merge round 2 — built for long lists (the API sends up to 5000 rows), everything client-side on the
 * loaded rows and local (not in the URL): a debounced search (`rd-account-search`: account label / login email,
 * advertiser name / TikTok advertiser id, UTM campaign), status chips (`rd-account-status-<key>`), the checkbox
 * "ซ่อนบัญชีที่ไม่มี spend ในช่วง" (`rd-account-hide-idle`, ON by default; "has spend" = the API's rule for
 * `usedAdvertisers`: RAW spend > 0, i.e. `Σ spendByCurrency` — an unconverted currency still counts). Under the
 * ถูกระงับ chip the checkbox is NOT applied (banned advertisers usually have no spend in the range, so ANDing hid
 * every one of them): all banned rows matching the search are listed, `hiddenIdle` is 0, and the checkbox is shown
 * disabled with its value kept — it applies again as soon as another chip is picked. sortable numeric
 * headers (`rd-account-sort-<col>`, a click on the active column flips the direction, on another one sorts it
 * descending; nothing picked = the default sort), 50 rows per page (`UPagination`, `rd-account-pagination`) and the
 * caption `rd-account-caption`. The footer totals sum ALL rows matching the filters, not only the page. The page goes
 * back to 1 when search / status / checkbox / sort or `resetKey` (the page passes its range + workspace key) changes.
 *
 * "UTM campaign" column (`rd-account-utm`): the campaigns of the advertiser's UTM keys, from the performance
 * response (`byAccount[].utmCampaigns`) joined by advertiser id through `utmCampaigns` — the dashboard's own
 * `byAccount` row has no equivalent; an advertiser the performance response does not list shows `—`.
 *
 * FEAT-084 — `metrics.spend` is THB (the API sums `spendThb`), so Dep/Budget and the sort already use THB; the
 * spend cell is a `MoneyCell` (`฿ 665` / `20.10 USD`, `+n ?` for `spendUnconverted`), the footer `฿` total with
 * the merged raw breakdown.
 */
import type { DashboardAccountRow } from '#shared/types/report-dashboard'

const props = defineProps<{
  rows: DashboardAccountRow[]
  isGod: boolean
  /** advertiser id → campaign names (from `GET /reports/performance` `byAccount[]`) */
  utmCampaigns?: Record<string, string[]>
  /** changes when the range / workspace changes (not on a refresh) → back to page 1 */
  resetKey?: string
}>()

function campaignsOf(row: DashboardAccountRow): string {
  return (props.utmCampaigns?.[row.advertiser.id] ?? []).join(', ')
}

function depBudget(row: DashboardAccountRow): number | null {
  return perfRatios({ spend: row.metrics.spend, registers: 0, depositors: 0, depositAmount: row.utm.depositAmount }).depPerBudget
}

type SortCol = 'spend' | 'impressions' | 'clicks' | 'conversions' | 'registers' | 'depositors' | 'depositAmount' | 'depBudget'
type StatusFilter = 'all' | 'launching' | 'notDelivering' | 'banned'

const PAGE_SIZE = 50
const SEARCH_DEBOUNCE_MS = 250

/**
 * status chips → the row's existing `state` (`perfStateBadge`): กำลังยิง = `launching`, ไม่ส่ง = `notDelivering`,
 * ถูกระงับ = `banned`. `needsHuman` (ต้องมีคน) / `loggedOut` (หลุด login) / `idle` (ปกติ) have no obvious chip of
 * their own, so they only show under ทุกสถานะ.
 */
const STATUS_CHIPS: { value: StatusFilter, label: string }[] = [
  { value: 'all', label: 'ทุกสถานะ' },
  { value: 'launching', label: 'กำลังยิง' },
  { value: 'notDelivering', label: 'ไม่ส่ง' },
  { value: 'banned', label: 'ถูกระงับ' }
]

const search = ref('')
/** what the list is filtered by: `search` after the debounce (set at once when the filters are cleared) */
const query = ref('')
watchDebounced(search, (value) => {
  query.value = value
}, { debounce: SEARCH_DEBOUNCE_MS })
const status = ref<StatusFilter>('all')
const hideIdle = ref(true)
/** `null` = the default sort (Dep/Budget desc, nulls last, then spend desc) */
const sortCol = ref<SortCol | null>(null)
const sortDir = ref<1 | -1>(-1)
const page = ref(1)

function depBudgetOf(row: DashboardAccountRow): number | null {
  return depBudget(row)
}

/** the API's "has spend" rule (`rawSpend > 0`): the raw per-currency sum, so an unconverted currency counts too */
function hasSpend(row: DashboardAccountRow): boolean {
  const raw = Object.values(row.spendByCurrency ?? {}).filter(v => typeof v === 'number' && Number.isFinite(v))
  const total = raw.length > 0 ? raw.reduce((acc, v) => acc + v, 0) : row.metrics.spend + unconvertedTotal(row.spendUnconverted)
  return total > 0
}

function matchesSearch(row: DashboardAccountRow, q: string): boolean {
  if (!q) return true
  const hay = [
    row.account?.label, row.account?.loginEmail, row.advertiser.name, row.advertiser.tiktokAdvertiserId, campaignsOf(row)
  ]
  return hay.some(v => typeof v === 'string' && v.toLowerCase().includes(q))
}

/** search + status applied, before the "no spend" checkbox (so the caption can say how many it hides) */
const searched = computed(() => {
  const q = query.value.trim().toLowerCase()
  return props.rows.filter(r => (status.value === 'all' || r.state === status.value) && matchesSearch(r, q))
})
/** the checkbox is not in effect under the ถูกระงับ chip (it keeps its value and applies again on another chip) */
const idleHidden = computed(() => hideIdle.value && status.value !== 'banned')
const hiddenIdle = computed(() => (idleHidden.value ? searched.value.filter(r => !hasSpend(r)).length : 0))
const filtered = computed(() => (idleHidden.value ? searched.value.filter(hasSpend) : searched.value))

const SORT_VALUE: Record<SortCol, (row: DashboardAccountRow) => number | null> = {
  spend: r => r.metrics.spend,
  impressions: r => r.metrics.impressions,
  clicks: r => r.metrics.clicks,
  conversions: r => r.metrics.conversions,
  registers: r => r.utm.registers,
  depositors: r => r.utm.depositors,
  depositAmount: r => r.utm.depositAmount,
  depBudget: depBudgetOf
}

function defaultOrder(a: DashboardAccountRow, b: DashboardAccountRow): number {
  return perfCompare(depBudget(a), depBudget(b), -1) || b.metrics.spend - a.metrics.spend
}

const sorted = computed(() => {
  const col = sortCol.value
  const dir = sortDir.value
  const list = [...filtered.value]
  if (col === null) return list.sort(defaultOrder)
  const value = SORT_VALUE[col]
  return list.sort((a, b) => perfCompare(value(a), value(b), dir) || defaultOrder(a, b))
})

function toggleSort(col: SortCol) {
  if (sortCol.value === col) {
    sortDir.value = sortDir.value === 1 ? -1 : 1
  } else {
    sortCol.value = col
    sortDir.value = -1
  }
}

function ariaSort(col: SortCol) {
  return sortCol.value === col ? perfAriaSort(true, sortDir.value) : 'none'
}

const total = computed(() => sorted.value.length)
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / PAGE_SIZE)))
/** a refresh that shrinks the list never leaves the page past the end */
const currentPage = computed(() => Math.min(page.value, pageCount.value))
const shown = computed(() => sorted.value.slice((currentPage.value - 1) * PAGE_SIZE, currentPage.value * PAGE_SIZE))
const rangeFrom = computed(() => (total.value === 0 ? 0 : (currentPage.value - 1) * PAGE_SIZE + 1))
const rangeTo = computed(() => Math.min(currentPage.value * PAGE_SIZE, total.value))

watch([query, status, hideIdle, sortCol, sortDir, () => props.resetKey], () => {
  page.value = 1
})

/** back to "everything": the checkbox goes off too, otherwise an all-idle range would still show nothing */
function clearFilters() {
  search.value = ''
  query.value = ''
  status.value = 'all'
  hideIdle.value = false
}

/** FEAT-069 (T2c) — the 8 numeric columns in the order they are rendered below */
const NUM_HEADERS: { label: string, key: string, col: SortCol }[] = [
  { label: 'Spend', key: 'rd-table-account-col-spend', col: 'spend' },
  { label: 'Impr', key: 'rd-table-account-col-impressions', col: 'impressions' },
  { label: 'Clicks', key: 'rd-table-account-col-clicks', col: 'clicks' },
  { label: 'Conv', key: 'rd-table-account-col-conversions', col: 'conversions' },
  { label: 'Register', key: 'rd-table-account-col-registers', col: 'registers' },
  { label: 'Deposit', key: 'rd-table-account-col-depositors', col: 'depositors' },
  { label: 'Amount', key: 'rd-table-account-col-depositAmount', col: 'depositAmount' },
  { label: 'Dep/Budget', key: 'rd-table-account-col-depBudget', col: 'depBudget' }
]

const totals = computed(() => {
  const t = { spend: 0, impressions: 0, clicks: 0, conversions: 0, registers: 0, depositors: 0, depositAmount: 0 }
  for (const r of filtered.value) {
    t.spend += r.metrics.spend
    t.impressions += r.metrics.impressions
    t.clicks += r.metrics.clicks
    t.conversions += r.metrics.conversions
    t.registers += r.utm.registers
    t.depositors += r.utm.depositors
    t.depositAmount += r.utm.depositAmount
  }
  return t
})

const footerByCurrency = computed(() => mergeByCurrency(filtered.value.map(r => r.spendByCurrency)))
const footerUnconverted = computed(() => mergeUnconverted(filtered.value.map(r => r.spendUnconverted)))
</script>

<template>
  <div class="flex min-w-0 flex-col gap-3" data-testid="rd-account-section">
    <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
      <UInput
        v-model="search"
        type="search"
        icon="i-lucide-search"
        placeholder="ค้นหา บัญชี, advertiser, UTM"
        aria-label="ค้นหา บัญชี, advertiser, UTM"
        class="w-full sm:w-72"
        data-testid="rd-account-search"
      />
      <div
        class="flex flex-wrap gap-1.5"
        role="group"
        aria-label="สถานะ"
        data-testid="rd-account-status"
      >
        <UButton
          v-for="chip in STATUS_CHIPS"
          :key="chip.value"
          :label="chip.label"
          size="xs"
          :color="status === chip.value ? 'primary' : 'neutral'"
          :variant="status === chip.value ? 'soft' : 'outline'"
          :aria-pressed="status === chip.value"
          :data-testid="`rd-account-status-${chip.value}`"
          @click="status = chip.value"
        />
      </div>
      <UCheckbox
        v-model="hideIdle"
        label="ซ่อนบัญชีที่ไม่มี spend ในช่วง"
        :disabled="status === 'banned'"
        :class="status === 'banned' ? 'opacity-50' : ''"
        :title="status === 'banned' ? 'ไม่ใช้กับสถานะถูกระงับ — แสดงทุกบัญชีที่ถูกระงับ' : undefined"
        data-testid="rd-account-hide-idle"
      />
    </div>

    <div
      v-if="rows.length > 0 && total === 0"
      class="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-default p-3 text-sm text-muted"
      data-testid="rd-account-nomatch"
    >
      <span>ไม่มีบัญชีที่ตรงกับตัวกรอง<template v-if="hiddenIdle > 0"> · ซ่อนอยู่ {{ formatInt(hiddenIdle) }} บัญชีที่ไม่มี spend</template></span>
      <UButton
        label="ล้างตัวกรอง"
        icon="i-lucide-x"
        size="xs"
        color="neutral"
        variant="outline"
        data-testid="rd-account-clear"
        @click="clearFilters"
      />
    </div>

    <div v-else class="min-w-0 overflow-x-auto rounded-lg border border-default">
      <table class="w-full text-sm whitespace-nowrap" data-testid="rd-table-account">
        <thead>
          <tr class="border-b border-default text-xs font-medium text-muted uppercase">
            <th scope="col" class="sticky left-0 z-[2] bg-elevated px-3 py-2 text-left">
              Account
            </th>
            <th v-if="isGod" scope="col" class="bg-elevated px-3 py-2 text-left">
              Workspace
            </th>
            <th scope="col" class="bg-elevated px-3 py-2 text-left">
              Advertiser
            </th>
            <th scope="col" class="bg-elevated px-3 py-2 text-left">
              UTM campaign
            </th>
            <ReportPerformanceSortTh
              v-for="h in NUM_HEADERS"
              :key="h.label"
              :testid="`rd-account-sort-${h.col}`"
              :label="h.label"
              :sort-state="ariaSort(h.col)"
              numeric
              :help-id="h.key"
              :help-text="REPORT_HELP[h.key]!"
              @sort="toggleSort(h.col)"
            />
            <th scope="col" class="bg-elevated px-3 py-2 text-left">
              <span class="inline-flex items-center gap-1">
                <span>Status now</span>
                <ReportsInfoHint id="rd-table-account-col-state" :text="REPORT_HELP['rd-table-account-col-state']!" />
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="rows.length === 0">
            <td :colspan="isGod ? 13 : 12" class="px-3 py-4 text-center text-sm text-muted">
              ไม่มีบัญชีในช่วงนี้
            </td>
          </tr>
          <tr
            v-for="row in shown"
            :key="row.advertiser.id"
            class="border-b border-default/60"
            data-testid="rd-account-row"
            :data-id="row.advertiser.id"
            :data-state="row.state"
          >
            <td class="sticky left-0 z-[1] max-w-52 truncate bg-default px-3 py-2 font-medium text-highlighted">
              {{ perfAccountName(row.account) }}
            </td>
            <td v-if="isGod" class="max-w-40 truncate px-3 py-2 text-muted">
              {{ row.workspace?.name ?? REPORT_DASH }}
            </td>
            <td class="max-w-52 px-3 py-2">
              <div class="flex items-center gap-1">
                <span class="truncate">{{ row.advertiser.name ?? REPORT_DASH }}</span>
                <UBadge
                  v-if="row.utmShared"
                  label="UTM ร่วม"
                  color="warning"
                  variant="subtle"
                  size="sm"
                  data-testid="rd-utm-shared"
                />
              </div>
              <div class="text-xs text-muted">
                {{ last4(row.advertiser.tiktokAdvertiserId) }}
              </div>
            </td>
            <td
              class="max-w-48 truncate px-3 py-2 text-muted"
              :title="campaignsOf(row)"
              data-testid="rd-account-utm"
            >
              {{ campaignsOf(row) || REPORT_DASH }}
            </td>
            <td class="px-3 py-2 text-right">
              <MoneyCell
                data-testid="rd-account-spend"
                :thb="row.metrics.spend"
                :by-currency="row.spendByCurrency ?? {}"
                :unconverted="row.spendUnconverted ?? null"
              />
            </td>
            <td class="px-3 py-2 text-right tabular-nums">
              {{ formatInt(row.metrics.impressions) }}
            </td>
            <td class="px-3 py-2 text-right tabular-nums">
              {{ formatInt(row.metrics.clicks) }}
            </td>
            <td class="px-3 py-2 text-right tabular-nums">
              {{ formatInt(row.metrics.conversions) }}
            </td>
            <td class="px-3 py-2 text-right tabular-nums">
              {{ formatInt(row.utm.registers) }}
            </td>
            <td class="px-3 py-2 text-right tabular-nums">
              {{ formatInt(row.utm.depositors) }}
            </td>
            <td class="px-3 py-2 text-right tabular-nums">
              {{ formatDecimal(row.utm.depositAmount) }}
            </td>
            <td class="px-3 py-2 text-right font-semibold tabular-nums" data-testid="rd-account-depBudget">
              {{ formatPercent(depBudget(row)) }}
            </td>
            <td class="px-3 py-2">
              <ReportPerformanceStateBadge :state="row.state" testid="rd-account-state" />
            </td>
          </tr>
        </tbody>
        <tfoot v-if="total > 0">
          <tr class="border-t border-default bg-elevated/50 font-semibold" data-testid="rd-account-footer">
            <td class="sticky left-0 z-[1] bg-elevated px-3 py-2">
              รวม {{ formatInt(total) }} advertiser
            </td>
            <td v-if="isGod" />
            <td />
            <td />
            <td class="px-3 py-2 text-right">
              <MoneyCell
                total
                :thb="totals.spend"
                :by-currency="footerByCurrency"
                :unconverted="footerUnconverted"
              />
            </td>
            <td class="px-3 py-2 text-right tabular-nums">
              {{ formatInt(totals.impressions) }}
            </td>
            <td class="px-3 py-2 text-right tabular-nums">
              {{ formatInt(totals.clicks) }}
            </td>
            <td class="px-3 py-2 text-right tabular-nums">
              {{ formatInt(totals.conversions) }}
            </td>
            <td class="px-3 py-2 text-right tabular-nums">
              {{ formatInt(totals.registers) }}
            </td>
            <td class="px-3 py-2 text-right tabular-nums">
              {{ formatInt(totals.depositors) }}
            </td>
            <td class="px-3 py-2 text-right tabular-nums">
              {{ formatDecimal(totals.depositAmount) }}
            </td>
            <td />
            <td />
          </tr>
        </tfoot>
      </table>
    </div>

    <div
      v-if="rows.length > 0"
      class="flex flex-wrap items-center justify-between gap-3 text-xs text-muted"
    >
      <span data-testid="rd-account-caption" :data-total="total" :data-hidden="hiddenIdle">
        แถว {{ formatInt(rangeFrom) }}–{{ formatInt(rangeTo) }} จาก {{ formatInt(total) }}<template v-if="hiddenIdle > 0"> · ซ่อนอยู่ {{ formatInt(hiddenIdle) }} บัญชีที่ไม่มี spend</template> · แถวรวม = ทุกแถวที่ตรงตัวกรอง ไม่ใช่เฉพาะหน้านี้
      </span>
      <UPagination
        v-if="total > PAGE_SIZE"
        :page="currentPage"
        :items-per-page="PAGE_SIZE"
        :total="total"
        data-testid="rd-account-pagination"
        @update:page="page = $event"
      />
    </div>
  </div>
</template>
