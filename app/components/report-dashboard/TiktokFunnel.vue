<script setup lang="ts">
/**
 * "Funnel ฝั่ง TikTok" of the Dashboard's `ตอนนี้` tab (`rd-tiktok`; the TikTok half of FEAT-069's `FunnelSection`):
 * Impressions (+ CPM), Clicks (+ CTR, CPC), Conversions (+ Cost/Conv, Conv rate) and Win - Lose, each with a delta
 * vs `previousFunnel` (`lowerIsBetter` on CPM / CPC / Cost/Conv). Spend, คนสมัคร, คนฝาก and ยอดฝาก are in the shared
 * summary row above the tabs.
 */
import type { DashboardFunnel } from '#shared/types/report-dashboard'

const props = defineProps<{
  funnel: DashboardFunnel
  previous: DashboardFunnel | null
}>()

const m = computed(() => props.funnel.metrics)
const pm = computed(() => props.previous?.metrics ?? null)
</script>

<template>
  <section class="flex flex-col gap-2" data-testid="rd-tiktok">
    <h2 class="text-sm font-semibold text-highlighted">
      Funnel ฝั่ง TikTok
    </h2>
    <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <ReportsMetricTile
        testid="rd-tile-impressions"
        label="Impressions"
        :value="m.impressions"
        :previous="pm?.impressions ?? null"
        child-ids
        :help="REPORT_HELP['rd-tile-impressions']"
      >
        <ReportDashboardSubMetric
          testid="rd-sub-cpm"
          label="CPM"
          :value="m.cpm"
          :previous="pm?.cpm ?? null"
          format="thb"
          lower-is-better
        />
      </ReportsMetricTile>
      <ReportsMetricTile
        testid="rd-tile-clicks"
        label="Clicks"
        :value="m.clicks"
        :previous="pm?.clicks ?? null"
        child-ids
        :help="REPORT_HELP['rd-tile-clicks']"
      >
        <span class="flex flex-wrap gap-x-3">
          <ReportDashboardSubMetric
            testid="rd-sub-ctr"
            label="CTR"
            :value="m.ctr"
            :previous="pm?.ctr ?? null"
            format="pct"
          />
          <ReportDashboardSubMetric
            testid="rd-sub-cpc"
            label="CPC"
            :value="m.cpc"
            :previous="pm?.cpc ?? null"
            format="thb"
            lower-is-better
          />
        </span>
      </ReportsMetricTile>
      <ReportsMetricTile
        testid="rd-tile-conversions"
        label="Conversions (TikTok)"
        :value="m.conversions"
        :previous="pm?.conversions ?? null"
        child-ids
        :help="REPORT_HELP['rd-tile-conversions']"
      >
        <span class="flex flex-wrap gap-x-3">
          <ReportDashboardSubMetric
            testid="rd-sub-costConv"
            label="Cost/Conv"
            :value="m.conversionCost"
            :previous="pm?.conversionCost ?? null"
            format="thb"
            lower-is-better
          />
          <ReportDashboardSubMetric
            testid="rd-sub-convRate"
            label="Conv rate"
            :value="m.conversionRate"
            :previous="pm?.conversionRate ?? null"
            format="pct"
          />
        </span>
      </ReportsMetricTile>
      <ReportsMetricTile
        testid="rd-tile-winLose"
        label="Win - Lose"
        :value="funnel.winLose"
        :previous="previous?.winLose ?? null"
        format="dec"
        caption="ยอดฝาก − ยอดถอน"
        child-ids
        :help="REPORT_HELP['rd-tile-winLose']"
      />
    </div>
  </section>
</template>
