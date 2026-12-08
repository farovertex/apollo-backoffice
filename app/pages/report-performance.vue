<script setup lang="ts">
/**
 * TASK-dashboard-merge (2026-12-01): the Performance page was folded into the Dashboard (`app/pages/index.vue`, tab
 * `ผลงาน`). This route only keeps old `/reports/performance` links and bookmarks working — a `replace` redirect to
 * `/?tab=perf` that carries the rest of the query (`range` / `from` / `to` / `workspaceId`) over; an old `?tab=day|
 * workspace|utm|account` is replaced by `perf`. Same pattern as `report-dashboard.vue`.
 */
definePageMeta({
  path: '/reports/performance',
  middleware: [to => navigateTo({ path: '/', query: { ...to.query, tab: 'perf' } }, { replace: true })]
})
</script>

<template>
  <div />
</template>
