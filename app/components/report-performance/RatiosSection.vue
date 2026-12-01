<script setup lang="ts">
/**
 * "ความคุ้มค่า" of the Dashboard's `ผลงาน` tab (`rf-ratios`; was section 2 of `/reports/performance`, FEAT-069):
 * Cost / Register, Cost / Deposit, Average deposit, Dep / Reg — computed here from `results` / `previousResults`
 * (contract §6) — and "ที่ใช้งาน (มี spend)". Spend, registers, depositors, deposit and Dep / Budget are in the
 * shared summary row above the tabs now. `previousResults: null` (range `all`) → no delta line on any tile.
 *
 * FEAT-084 — the cost ratios are THB (`฿ 12.30`).
 */
import type { PerfResults } from '#shared/types/report-performance'

const props = defineProps<{
  results: PerfResults
  previous: Omit<PerfResults, 'spendByDay'> | null
}>()

function ratioInput(r: Omit<PerfResults, 'spendByDay'> | null) {
  return r
    ? { spend: r.spend, registers: r.utm.registers, depositors: r.utm.depositors, depositAmount: r.utm.depositAmount }
    : null
}

const ratios = computed(() => perfRatios(ratioInput(props.results)))
const prevRatios = computed(() => (props.previous ? perfRatios(ratioInput(props.previous)) : null))
</script>

<template>
  <section class="flex flex-col gap-2" data-testid="rf-ratios">
    <h2 class="text-sm font-semibold text-highlighted">
      ความคุ้มค่า
    </h2>
    <div class="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <ReportsMetricTile
        testid="rf-tile-costReg"
        label="Cost / Register"
        :value="ratios.costPerRegister"
        :previous="prevRatios?.costPerRegister ?? null"
        format="thb2"
        lower-is-better
        child-ids
        :help="REPORT_HELP['rf-tile-costReg']"
      />
      <ReportsMetricTile
        testid="rf-tile-costDep"
        label="Cost / Deposit"
        :value="ratios.costPerDeposit"
        :previous="prevRatios?.costPerDeposit ?? null"
        format="thb2"
        lower-is-better
        child-ids
        :help="REPORT_HELP['rf-tile-costDep']"
      />
      <ReportsMetricTile
        testid="rf-tile-avgDep"
        label="Average deposit"
        :value="ratios.averageDeposit"
        :previous="prevRatios?.averageDeposit ?? null"
        format="dec"
        child-ids
        :help="REPORT_HELP['rf-tile-avgDep']"
      />
      <ReportsMetricTile
        testid="rf-tile-depReg"
        label="Dep / Reg"
        :value="ratios.depRegPct"
        :previous="prevRatios?.depRegPct ?? null"
        format="pct"
        child-ids
        :help="REPORT_HELP['rf-tile-depReg']"
      />
      <ReportsMetricTile
        testid="rf-tile-used"
        label="ที่ใช้งาน (มี spend)"
        :value="results.usedAdvertisers"
        :previous="previous?.usedAdvertisers ?? null"
        child-ids
        :help="REPORT_HELP['rf-tile-used']"
        class="col-span-2 lg:col-span-1"
      >
        <span class="text-xs text-muted" data-testid="rf-tile-used-sub">
          {{ formatInt(results.usedAdvertisers) }} advertiser · {{ formatInt(results.usedAccounts) }} บัญชี
        </span>
      </ReportsMetricTile>
    </div>
  </section>
</template>
