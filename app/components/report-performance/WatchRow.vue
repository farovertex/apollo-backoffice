<script setup lang="ts">
/**
 * One row of the "ต้องดู" list (`rf-watch-row`, `data-kind`): kind badge · name · sub line · detail · "ไปแก้ →" link to
 * the page that fixes it. Used by `NowBlock` in the block itself (≤ 5 rows) and in its "ดูทั้งหมด" slideover
 * (`testid="rf-watch-all-row"`), so the two can never drift apart.
 */
export type WatchKind = 'banned' | 'needsHuman' | 'loggedOut' | 'notDelivering'

export interface WatchRowData {
  key: string
  kind: WatchKind
  label: string
  name: string
  sub: string
  detail: string
  to: string
  /** ISO time the row is ordered by (newest first); null when the API gives the row none */
  at: string | null
}

const KIND_COLOR: Record<WatchKind, ReportColor> = {
  banned: 'error',
  needsHuman: 'warning',
  loggedOut: 'warning',
  notDelivering: 'warning'
}

defineProps<{
  row: WatchRowData
  testid?: string
}>()
</script>

<template>
  <li
    class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-sm"
    :data-testid="testid ?? 'rf-watch-row'"
    :data-kind="row.kind"
  >
    <UBadge
      :label="row.label"
      :color="KIND_COLOR[row.kind]"
      variant="subtle"
      size="sm"
    />
    <span class="min-w-0 truncate font-medium text-highlighted">{{ row.name }}</span>
    <span v-if="row.sub" class="min-w-0 truncate text-xs text-muted">{{ row.sub }}</span>
    <span class="min-w-0 truncate text-xs text-muted" data-testid="rf-watch-detail">{{ row.detail }}</span>
    <NuxtLink :to="row.to" class="ml-auto text-xs text-primary hover:underline">
      ไปแก้ →
    </NuxtLink>
  </li>
</template>
