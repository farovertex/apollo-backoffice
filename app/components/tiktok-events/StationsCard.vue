<script setup lang="ts">
/**
 * FEAT-111 card 2 "2 · ผลทีละจุดของสาย" (spec "UI behaviour" 2, AC-22, AC-23). The 8 stations of the draft: number,
 * name + sub-line, kind badge from the API (`simulated` → จำลอง, `real` → ของจริง), the API's `line` as it is, a status
 * chip. Header chip by `tteHeaderChip`, time · duration · "จุด 6–8 ต้องดูเอง". A `failed` run adds a red line.
 *
 * v1.3: `run.view === 'summary'` draws stations 1–5 only (6–8, the redirect path and the "จุด 6–8" note are not in the
 * DOM), a station's `line` only under one that is not `ok`; the `#<ref>` code sits in the header in both views.
 * T15: `summary` also has no kind tag per station and no legend line (absent from the DOM; `full` keeps both).
 */
import type { TteRunView } from '#shared/types/tiktok-events-test'

const props = defineProps<{ run: TteRunView }>()

const chip = computed(() => tteHeaderChip(props.run))
const hasGreen = computed(() => !!props.run.green)
const view = computed(() => tteViewOf(props.run))
const isSummary = computed(() => view.value === 'summary')
const showKindTags = computed(() => tteKindTagsShown(view.value))
const refLabel = computed(() => tteRefLabel(props.run))
const stations = computed(() => tteVisibleStations(props.run.stations, view.value))
const meta = computed(() => {
  const parts = [tteDateTime(props.run.startedAt ?? props.run.createdAt)]
  const d = tteDuration(props.run.durationMs)
  if (d) parts.push(d)
  if (!isSummary.value) parts.push('จุด 6–8 ต้องดูเอง')
  return parts.join(' · ')
})
const hops = computed(() => (isSummary.value ? [] : (props.run.hops ?? [])))

const KIND_CLASS = {
  simulated: 'border border-dashed border-warning bg-warning/10 text-warning',
  real: 'bg-info text-inverted'
} as const
</script>

<template>
  <section
    aria-labelledby="tev-h-run"
    class="flex min-w-0 flex-col gap-3 rounded-lg border border-default bg-default p-4 sm:p-5"
    data-testid="tev-stations"
    :data-status="run.status"
  >
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
      <h2 id="tev-h-run" class="text-base font-bold text-highlighted">
        2 · ผลทีละจุดของสาย
      </h2>
      <UBadge
        :color="chip.tone"
        variant="subtle"
        class="whitespace-nowrap"
        data-testid="tev-run-chip"
        :data-tone="chip.tone"
      >
        {{ chip.text }}
      </UBadge>
      <span class="text-xs text-muted" data-testid="tev-run-meta">{{ meta }}</span>
      <code
        v-if="refLabel"
        class="rounded-md bg-elevated px-2 py-0.5 font-mono text-xs font-semibold text-highlighted"
        :title="TTE_REF_TEXT.searchLabel"
        data-testid="tev-run-ref"
      >{{ refLabel }}</code>
    </div>

    <p class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
      <span class="font-mono break-all text-toned" data-testid="tev-run-link">{{ tteLinkShort(run.link) }}</span>
      <span>·</span>
      <span data-testid="tev-run-mode">{{ TTE_MODE_TEXT[run.mode] }}</span>
      <span>·</span>
      <span>{{ run.requestedBy.username }}</span>
      <UBadge
        :color="run.driver === 'fake' ? 'info' : 'neutral'"
        variant="outline"
        size="sm"
        class="whitespace-nowrap"
        data-testid="tev-run-driver"
      >
        {{ run.driver === 'fake' ? 'จำลอง (fake)' : 'ยิงจริง (http)' }}
      </UBadge>
    </p>

    <p
      v-if="run.status === 'queued'"
      class="flex items-center gap-2 text-sm text-muted"
      data-testid="tev-run-queued"
    >
      <UIcon name="i-lucide-hourglass" class="size-4" />
      รอคิว — ตัวรันทำได้ทีละรายการ
    </p>

    <p
      v-if="run.status === 'failed'"
      class="rounded-md bg-error/10 px-3 py-2 text-sm text-error"
      role="alert"
      data-testid="tev-run-error"
      :data-error="run.error ?? ''"
    >
      {{ tteRunErrorText(run) }}
    </p>

    <ol class="flex flex-col gap-2" data-testid="tev-stations-list">
      <li
        v-for="st in stations"
        :key="st.n"
        class="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border px-3 py-2.5"
        :class="st.status === 'failed' ? 'border-error/40 bg-error/5' : 'border-default'"
        :data-testid="`tev-station-${st.n}`"
        :data-status="st.status"
        :data-code="st.code ?? ''"
        :data-kind="st.kind"
      >
        <span class="min-w-5 font-bold text-muted">{{ st.n }}</span>
        <span class="w-32 shrink-0 sm:w-40">
          <span class="block font-semibold text-highlighted">{{ TTE_STATIONS[st.n]?.name ?? `จุด ${st.n}` }}</span>
          <span class="block text-xs text-muted">{{ TTE_STATIONS[st.n]?.sub ?? '' }}</span>
        </span>
        <span
          v-if="showKindTags"
          class="rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap"
          :class="KIND_CLASS[st.kind] ?? KIND_CLASS.real"
          :data-testid="`tev-station-badge-${st.n}`"
        >
          {{ TTE_KIND_TEXT[st.kind] ?? st.kind }}
        </span>
        <span
          v-if="tteStationLineShown(st, view)"
          class="min-w-0 flex-[1_1_12rem] text-sm break-words"
          :class="[st.status === 'failed' ? 'text-error' : 'text-toned', isSummary ? 'order-last basis-full!' : '']"
          :data-testid="`tev-station-line-${st.n}`"
        >{{ st.line }}</span>
        <UBadge
          :color="tteStationChip(st, hasGreen).tone"
          variant="subtle"
          class="ms-auto whitespace-nowrap"
          :data-testid="`tev-station-chip-${st.n}`"
        >
          <UIcon
            v-if="st.status === 'pending' && run.status === 'running'"
            name="i-lucide-loader-circle"
            class="size-3 animate-spin"
          />
          {{ tteStationChip(st, hasGreen).text }}
        </UBadge>
      </li>
    </ol>

    <p v-if="!isSummary && hops.length" class="text-xs break-words text-muted" data-testid="tev-hops">
      เส้นทาง:
      <template v-for="(h, i) in hops" :key="i">
        <span v-if="i" aria-hidden="true"> → </span>
        <span class="font-mono">{{ h.host }}</span> <span>({{ h.status }})</span>
      </template>
    </p>

    <p v-if="showKindTags" class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted" data-testid="tev-legend">
      <span class="rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap" :class="KIND_CLASS.real">{{ TTE_KIND_TEXT.real }}</span>
      {{ TTE_LEGEND.real }} ·
      <span class="rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap" :class="KIND_CLASS.simulated">{{ TTE_KIND_TEXT.simulated }}</span>
      {{ TTE_LEGEND.simulated }}
    </p>
  </section>
</template>
