<script setup lang="ts">
/**
 * The summary row of the Dashboard, above the tabs and shared by both (`rd-summary`; was the hero + first tiles of
 * FEAT-069's `FunnelSection` and section 1 of `/reports/performance`): the **Dep/Budget** lead card
 * (`rd-hero` / `rd-tile-depBudget`, depositAmount ÷ spend × 100 as a percent — TASK-dep-budget-pct) and
 * Spend, คนสมัคร, คนฝาก (FTD), ยอดฝาก (`rd-tile-<key>`), each with its delta vs `previousFunnel` (absent for `range=all`).
 *
 * FEAT-084 — spend is THB (the API sums `spendThb`): the raw `THB x + USD y` breakdown and the yellow `+n ?` of
 * `spendUnconverted` sit under the figure, the caption is the THB wording of `fx`.
 */
import type { FxReportBlock } from '#shared/types/fx'
import type { DashboardFunnel } from '#shared/types/report-dashboard'

const props = defineProps<{
  funnel: DashboardFunnel
  previous: DashboardFunnel | null
  /** FEAT-084 — response-level `fx` (absent on an older API → "ทุกยอดเป็น THB") */
  fx?: FxReportBlock | null
}>()

const spendCaption = computed(() => fxReportCaption(props.fx))

function ratiosOf(f: DashboardFunnel | null) {
  if (!f) return null
  return perfRatios({ spend: f.metrics.spend, registers: f.utm.registers, depositors: f.utm.depositors, depositAmount: f.utm.depositAmount })
}

const r = computed(() => ratiosOf(props.funnel)!)
const p = computed(() => ratiosOf(props.previous))

const sharedNote = computed(() => {
  const f = props.funnel
  if (f.sharedUtms <= 0) return null
  return `ใช้ UTM ร่วมกับ ${f.sharedWith.map(ws => ws.name ?? ws.id).join(', ') || REPORT_DASH} ${f.sharedUtms} ตัว — ยอดสมัคร/ฝากนับเต็มของ UTM นั้น`
})
</script>

<template>
  <section class="flex flex-col gap-2" data-testid="rd-summary">
    <div class="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,3fr)]">
      <div
        class="relative flex rounded-xl border border-primary/30 bg-primary/5 p-3"
        data-testid="rd-hero"
        :data-value="r.depPerBudget ?? ''"
      >
        <ReportsInfoHint id="rd-hero" :text="REPORT_HELP['rd-hero']!" class="absolute right-2 top-2 z-[1]" />
        <ReportsMetricTile
          testid="rd-tile-depBudget"
          label="Dep / Budget"
          :value="r.depPerBudget"
          :previous="p?.depPerBudget ?? null"
          format="pct"
          caption="ยอดฝาก ÷ spend × 100"
          child-ids
          :help="REPORT_HELP['rd-tile-depBudget']"
          class="w-full bg-default"
        />
      </div>
      <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <ReportsMetricTile
          testid="rd-tile-spend"
          label="Spend"
          :value="funnel.metrics.spend"
          :previous="previous?.metrics.spend ?? null"
          format="thb"
          :caption="spendCaption"
          child-ids
          :help="REPORT_HELP['rd-tile-spend']"
        >
          <MoneySubLine :by-currency="funnel.spendByCurrency" :unconverted="funnel.spendUnconverted ?? null" />
        </ReportsMetricTile>
        <ReportsMetricTile
          testid="rd-tile-registers"
          label="คนสมัคร"
          :value="funnel.utm.registers"
          :previous="previous?.utm.registers ?? null"
          child-ids
          :help="REPORT_HELP['rd-tile-registers']"
        />
        <ReportsMetricTile
          testid="rd-tile-depositors"
          label="คนฝาก (FTD)"
          :value="funnel.utm.depositors"
          :previous="previous?.utm.depositors ?? null"
          child-ids
          :help="REPORT_HELP['rd-tile-depositors']"
        />
        <ReportsMetricTile
          testid="rd-tile-deposit"
          label="ยอดฝาก"
          :value="funnel.utm.depositAmount"
          :previous="previous?.utm.depositAmount ?? null"
          format="dec"
          child-ids
          :help="REPORT_HELP['rd-tile-deposit']"
        />
      </div>
    </div>
    <p v-if="sharedNote" class="text-xs text-warning" data-testid="rd-shared-note">
      ⚠ {{ sharedNote }}
    </p>
  </section>
</template>
