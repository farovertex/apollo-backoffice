<script setup lang="ts">
/**
 * FEAT-069 — section 3 of `/reports/performance` (`rf-now`): accounts held, advertisers banned, advertisers
 * launching. FEAT-103 v2: the BIG figure of each card is the in-range value (`rf-range-*`, from the response's
 * `inRange`, follows the range picker); the range-independent "now" value (`rf-now-*` `data-value`) is the
 * small `ตอนนี้` line. Then the "ต้องดู" box (always now, marked `ตอนนี้`) (`rf-watch`), rendered only when one of the
 * four lists has a count. TASK-dashboard-merge round 2: the box does not grow with the lists — filter chips
 * (`rf-watch-chip-<kind>` with the API `count`, a chip at 0 is disabled), at most 5 rows of the selected kind
 * (severity order, newest first), a footer with the total and "ดูทั้งหมด" (`rf-watch-all`) that opens a slideover
 * (`rf-watch-slideover`) with every loaded row; a list the API capped says so there and links to the fixing page.
 * Each row (`rf-watch-row`, `data-kind`) links to the page that fixes it.
 * Slot `balance` = one more card at the end of the row of counters (the Dashboard puts the balance tile there).
 */
import type { SlideoverProps } from '@nuxt/ui'
import type { PerfInRange, PerfNow, PerfSessionItem } from '#shared/types/report-performance'
import type { WatchKind, WatchRowData } from './WatchRow.vue'

const props = defineProps<{
  now: PerfNow
  /** FEAT-103 — what happened in the selected range (api-contract v1 §1) */
  inRange: PerfInRange
}>()

type WatchFilter = 'all' | WatchKind

/** how many rows the block itself shows — its height does not follow the size of the lists */
const WATCH_LIMIT = 5

/** severity order = the order of the chips and of the rows of "ทั้งหมด" */
const KINDS: readonly WatchKind[] = ['banned', 'needsHuman', 'loggedOut', 'notDelivering']

const KIND_LABEL: Record<WatchKind, string> = {
  banned: 'ถูกระงับ',
  needsHuman: 'ต้องให้คนเข้า',
  loggedOut: 'หลุด login',
  notDelivering: 'โฆษณาไม่ส่ง'
}

/** the page that fixes each kind — the rows' "ไปแก้" target and the slideover's "list is not complete" link */
const KIND_TO: Record<WatchKind, string> = {
  banned: '/reports/banned',
  needsHuman: '/tiktok-accounts',
  loggedOut: '/tiktok-accounts',
  notDelivering: '/ads-monitor'
}

/** newest first where the row has a time (rows without one keep the API order, after the dated ones) */
function newestFirst(list: WatchRowData[]): WatchRowData[] {
  return list
    .map((row, i) => ({ row, i }))
    .sort((a, b) => {
      if (a.row.at && b.row.at) return a.row.at < b.row.at ? 1 : a.row.at > b.row.at ? -1 : a.i - b.i
      if (a.row.at) return -1
      if (b.row.at) return 1
      return a.i - b.i
    })
    .map(x => x.row)
}

/** every row the API returned, by kind (each list is capped by the API; `count` is the real total) */
const rowsByKind = computed<Record<WatchKind, WatchRowData[]>>(() => ({
  banned: newestFirst(props.now.banned.list.map(item => ({
    key: `b-${item.advertiserId}`,
    kind: 'banned' as const,
    label: KIND_LABEL.banned,
    name: item.name ?? item.advertiserId,
    sub: [perfAccountName(item.account), item.workspace?.name].filter(Boolean).join(' · '),
    detail: `เห็นเมื่อ ${formatDateTime(item.bannedAt)}`,
    to: KIND_TO.banned,
    at: item.bannedAt
  }))),
  needsHuman: props.now.needsHuman.list.map(item => sessionRow('needsHuman', item)),
  loggedOut: props.now.loggedOut.list.map(item => sessionRow('loggedOut', item)),
  notDelivering: newestFirst(props.now.notDelivering.list.map(item => ({
    key: `nd-${item.advertiserId}`,
    kind: 'notDelivering' as const,
    label: KIND_LABEL.notDelivering,
    name: item.name ?? item.advertiserId,
    sub: [perfAccountName(item.account), item.workspace?.name].filter(Boolean).join(' · '),
    detail: [monitorReasonTexts(item.reasons).join(', ') || REPORT_DASH, item.since ? `ตั้งแต่ ${formatDateTime(item.since)}` : '']
      .filter(Boolean).join(' · '),
    to: KIND_TO.notDelivering,
    at: item.since
  })))
}))

function sessionRow(kind: 'needsHuman' | 'loggedOut', item: PerfSessionItem): WatchRowData {
  return {
    key: `${kind}-${item.accountId}`,
    kind,
    label: KIND_LABEL[kind],
    name: perfAccountName({ id: item.accountId, label: item.label, loginEmail: item.loginEmail }),
    sub: item.workspace?.name ?? '',
    detail: item.lastLoginError ?? REPORT_DASH,
    to: KIND_TO[kind],
    at: null
  }
}

/** the chip counts are the API's `count` (the real totals), never the length of the capped list */
const counts = computed<Record<WatchKind, number>>(() => ({
  banned: props.now.banned.count,
  needsHuman: props.now.needsHuman.count,
  loggedOut: props.now.loggedOut.count,
  notDelivering: props.now.notDelivering.count
}))
const total = computed(() => KINDS.reduce((acc, k) => acc + counts.value[k], 0))

/** the selected chip is local UI state (not in the URL); a chip that dropped to 0 on a refresh falls back to "ทั้งหมด" */
const picked = ref<WatchFilter>('all')
const filter = computed<WatchFilter>(() => (picked.value !== 'all' && counts.value[picked.value] === 0 ? 'all' : picked.value))
const chips = computed(() => [
  { value: 'all' as const, label: 'ทั้งหมด', count: total.value },
  ...KINDS.map(k => ({ value: k, label: KIND_LABEL[k], count: counts.value[k] }))
])
const filterLabel = computed(() => chips.value.find(c => c.value === filter.value)!.label)
const filterCount = computed(() => chips.value.find(c => c.value === filter.value)!.count)

/** every loaded row of the selected kind(s), severity order — the slideover's list */
const selectedRows = computed(() => (filter.value === 'all' ? KINDS.flatMap(k => rowsByKind.value[k]) : rowsByKind.value[filter.value]))
const shownRows = computed(() => selectedRows.value.slice(0, WATCH_LIMIT))

/** kinds of the selection whose API list is shorter than its `count` — the slideover must not pretend to be complete */
const truncated = computed(() => (filter.value === 'all' ? KINDS : [filter.value]).filter(k => counts.value[k] > rowsByKind.value[k].length)
  .map(k => ({ kind: k, label: KIND_LABEL[k], loaded: rowsByKind.value[k].length, count: counts.value[k], to: KIND_TO[k] })))

const slideoverOpen = ref(false)
// USlideover's root is renderless: `content` is v-bound onto the DialogContent element QA locates as `rf-watch-slideover`
const slideoverContent = { 'data-testid': 'rf-watch-slideover' } as SlideoverProps['content']
</script>

<template>
  <section class="flex flex-col gap-2" data-testid="rf-now">
    <div class="flex flex-wrap items-baseline gap-2">
      <h2 class="text-sm font-semibold text-highlighted">
        บัญชีและ advertiser
      </h2>
      <span class="text-xs text-muted">ตัวเลขใหญ่ = ในช่วงวันที่เลือก · "ตอนนี้" = สถานะล่าสุด ไม่ขึ้นกับช่วงวัน</span>
    </div>

    <div class="grid grid-cols-1 gap-3" :class="$slots.balance ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'">
      <NuxtLink
        to="/tiktok-accounts"
        class="flex min-w-0 flex-col gap-0.5 rounded-lg border border-default p-3 hover:bg-elevated/50"
        data-testid="rf-now-accounts"
        :data-value="now.accounts"
      >
        <span class="flex items-center gap-1 text-xs text-muted">
          <span>บัญชีที่ถืออยู่</span>
          <ReportsInfoHint id="rf-now-accounts" :text="REPORT_HELP['rf-now-accounts']!" />
        </span>
        <span
          class="flex min-w-0 flex-col gap-0.5"
          data-testid="rf-range-accounts"
          :data-value="inRange.accounts"
          :data-advertisers="inRange.advertisers"
        >
          <span class="flex flex-wrap items-center gap-x-1">
            <span class="text-xl font-semibold tabular-nums text-highlighted">{{ formatInt(inRange.accounts) }} บัญชี</span>
            <ReportsInfoHint id="rf-range-accounts" :text="REPORT_HELP['rf-range-accounts']!" />
          </span>
          <span class="text-xs text-muted">{{ formatInt(inRange.advertisers) }} advertiser</span>
        </span>
        <span class="mt-1 border-t border-default pt-1 text-xs text-muted">ตอนนี้ {{ formatInt(now.accounts) }} บัญชี · {{ formatInt(now.advertisers) }} advertiser</span>
      </NuxtLink>
      <NuxtLink
        to="/reports/banned"
        class="flex min-w-0 flex-col gap-0.5 rounded-lg border border-default p-3 hover:bg-elevated/50"
        data-testid="rf-now-banned"
        :data-value="now.banned.count"
      >
        <span class="flex items-center gap-1 text-xs text-muted">
          <span>Advertiser ถูกระงับ</span>
          <ReportsInfoHint id="rf-now-banned" :text="REPORT_HELP['rf-now-banned']!" />
        </span>
        <span
          class="flex flex-wrap items-center gap-x-1"
          data-testid="rf-range-banned"
          :data-value="inRange.banned"
          :data-lifted="inRange.lifted"
        >
          <span
            class="text-xl font-semibold tabular-nums"
            :class="inRange.banned > 0 ? 'text-error' : 'text-highlighted'"
          >ระงับ {{ formatInt(inRange.banned) }} · ปลด {{ formatInt(inRange.lifted) }}</span>
          <ReportsInfoHint id="rf-range-banned" :text="REPORT_HELP['rf-range-banned']!" />
        </span>
        <span class="mt-1 border-t border-default pt-1 text-xs text-muted">
          ตอนนี้ถูกระงับอยู่ <span :class="now.banned.count > 0 ? 'font-semibold text-error' : ''">{{ formatInt(now.banned.count) }}</span> · ดูรายการ →
        </span>
      </NuxtLink>
      <NuxtLink
        to="/ads-monitor"
        class="flex min-w-0 flex-col gap-0.5 rounded-lg border border-default p-3 hover:bg-elevated/50"
        data-testid="rf-now-launching"
        :data-value="now.launching"
      >
        <span class="flex items-center gap-1 text-xs text-muted">
          <span>Advertiser กำลังยิง</span>
          <ReportsInfoHint id="rf-now-launching" :text="REPORT_HELP['rf-now-launching']!" />
        </span>
        <span
          class="flex flex-wrap items-center gap-x-1"
          data-testid="rf-range-launching"
          :data-value="inRange.launching"
        >
          <span class="text-xl font-semibold tabular-nums text-success">{{ formatInt(inRange.launching) }}<span class="ml-1 text-xs font-normal text-muted">advertiser</span></span>
          <ReportsInfoHint id="rf-range-launching" :text="REPORT_HELP['rf-range-launching']!" />
        </span>
        <span class="mt-1 border-t border-default pt-1 text-xs text-muted">ตอนนี้ {{ formatInt(now.launching) }} advertiser</span>
        <span
          v-if="now.notDelivering.count > 0"
          class="text-xs text-warning"
          data-testid="rf-now-launching-nd"
        >ตอนนี้ไม่ส่ง {{ formatInt(now.notDelivering.count) }}</span>
        <span v-else class="text-xs text-muted">ตอนนี้ build คิว {{ formatInt(now.builds.queued) }} · กำลังทำ {{ formatInt(now.builds.running) }}</span>
      </NuxtLink>
      <slot name="balance" />
    </div>

    <div
      v-if="total > 0"
      class="rounded-lg border border-warning/40 bg-warning/5 p-3"
      data-testid="rf-watch"
      :data-total="total"
      :data-filter="filter"
    >
      <div class="mb-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h3 class="flex items-center gap-1 text-xs font-semibold text-warning">
          <span>ต้องดู</span>
          <span class="font-normal text-muted">ตอนนี้</span>
          <ReportsInfoHint id="rf-watch" :text="REPORT_HELP['rf-watch']!" />
        </h3>
        <span class="text-xs text-muted">รวม {{ formatInt(total) }} รายการ · กดประเภทเพื่อกรอง</span>
      </div>

      <div
        class="mb-2 flex flex-wrap gap-1.5"
        role="group"
        aria-label="ประเภทที่ต้องดู"
        data-testid="rf-watch-chips"
      >
        <UButton
          v-for="chip in chips"
          :key="chip.value"
          size="xs"
          :color="filter === chip.value ? 'warning' : 'neutral'"
          :variant="filter === chip.value ? 'soft' : 'outline'"
          :disabled="chip.count === 0"
          :aria-pressed="filter === chip.value"
          :data-testid="`rf-watch-chip-${chip.value}`"
          :data-count="chip.count"
          @click="picked = chip.value"
        >
          <span>{{ chip.label }}</span>
          <span class="tabular-nums opacity-80">{{ formatInt(chip.count) }}</span>
        </UButton>
      </div>

      <ul class="flex flex-col divide-y divide-default" data-testid="rf-watch-list">
        <ReportPerformanceWatchRow v-for="row in shownRows" :key="row.key" :row="row" />
      </ul>

      <div class="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-default pt-2 text-xs text-muted">
        <span data-testid="rf-watch-footer">แสดง {{ formatInt(shownRows.length) }} รายการล่าสุดของ “{{ filterLabel }}” จาก {{ formatInt(filterCount) }}</span>
        <UButton
          :label="`ดูทั้งหมด ${formatInt(filterCount)} รายการ`"
          size="xs"
          color="neutral"
          variant="link"
          trailing-icon="i-lucide-panel-right-open"
          data-testid="rf-watch-all"
          @click="slideoverOpen = true"
        />
      </div>

      <USlideover
        v-model:open="slideoverOpen"
        :title="`ต้องดู ตอนนี้ · ${filterLabel}`"
        :ui="{ content: 'sm:max-w-xl', body: 'flex flex-col gap-3' }"
        :content="slideoverContent"
      >
        <template #description>
          <span data-testid="rf-watch-slideover-count">แสดง {{ formatInt(selectedRows.length) }} จาก {{ formatInt(filterCount) }}</span>
        </template>
        <template #body>
          <div
            v-if="truncated.length > 0"
            class="rounded-lg border border-warning/40 bg-warning/5 p-2 text-xs text-muted"
            data-testid="rf-watch-truncated"
          >
            <p>รายการจาก API ถูกจำกัดจำนวน — ยังไม่ใช่ทั้งหมด</p>
            <ul class="mt-1 flex flex-col gap-0.5">
              <li v-for="t in truncated" :key="t.kind" :data-testid="`rf-watch-truncated-${t.kind}`">
                {{ t.label }}: แสดง {{ formatInt(t.loaded) }} จาก {{ formatInt(t.count) }} ·
                <NuxtLink :to="t.to" class="text-primary hover:underline">
                  ดูทั้งหมดที่หน้านี้ →
                </NuxtLink>
              </li>
            </ul>
          </div>
          <ul class="flex flex-col divide-y divide-default" data-testid="rf-watch-all-list">
            <ReportPerformanceWatchRow
              v-for="row in selectedRows"
              :key="row.key"
              :row="row"
              testid="rf-watch-all-row"
            />
          </ul>
        </template>
      </USlideover>
    </div>
  </section>
</template>
