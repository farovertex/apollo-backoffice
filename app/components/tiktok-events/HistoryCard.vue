<script setup lang="ts">
/**
 * FEAT-111 "ที่ตรวจไปแล้ว" (spec "UI behaviour" 6, AC-28). The page owns `GET /tiktok-events-test/runs`; this renders it:
 * เวลา · ผู้ตรวจ · ลิงก์แคมเปญ · โหมด · Conversion ที่ Voluum รับ · ผล · เขียว. Skeleton on the first load, "ยังไม่มีการตรวจ"
 * when empty, error + "ลองใหม่". A row (click / Enter) asks the page to open that run. The table scrolls inside its box.
 *
 * v1.3: every row shows its run code `#<ref>` (`tev-history-ref`, inside the row); with `showSearch` (GOD) a field above the list
 * ("ค้นด้วยรหัส run") emits `search` with the normalised code or null; a malformed value shows the field error and emits
 * nothing (the page sends no request).
 */
import type { TteGreenEventState, TteRunView } from '#shared/types/tiktok-events-test'

const props = defineProps<{
  rows: TteRunView[]
  total: number
  page: number
  pending: boolean
  loaded: boolean
  error: string | null
  selectedId: string | null
  /** the GOD's search field (a control, not data) */
  showSearch?: boolean
  /** the `ref` filter the list was last asked with (for the "no match" text) */
  refFilter?: string | null
}>()

const emit = defineEmits<{
  'open': [id: string]
  'retry': []
  'update:page': [page: number]
  'search': [ref: string | null]
}>()

// ── v1.3 search by run code ─────────────────────────────────────────────────────────────────────────────────────────
const SEARCH_DEBOUNCE_MS = 400
const searchText = ref('')
const searchError = ref<string | null>(null)
let searchTimer: ReturnType<typeof setTimeout> | null = null

function applySearch() {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = null
  const f = tteRefFilter(searchText.value)
  searchError.value = f.error
  if (f.error) return
  emit('search', f.ref)
}
function onSearchInput(v: string | number) {
  searchText.value = String(v)
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(applySearch, SEARCH_DEBOUNCE_MS)
}
onUnmounted(() => {
  if (searchTimer) clearTimeout(searchTimer)
})
const searchUi = { base: 'min-h-11 font-mono' }

const pages = computed(() => Math.max(1, Math.ceil(props.total / TTE_HISTORY_LIMIT)))

const DOT_CLASS: Record<TteGreenEventState, string> = {
  waiting: 'bg-info animate-pulse',
  green: 'bg-success',
  greenBefore: 'bg-warning',
  notGreen: 'bg-error'
}

function greenEvents(run: TteRunView) {
  const g = run.green
  if (!g) return []
  return TTE_GREEN_EVENT_CODES.map(code => ({
    code,
    state: (g.events.find(e => e.eventCode === code)?.state ?? 'waiting') as TteGreenEventState
  }))
}
</script>

<template>
  <section aria-labelledby="tev-h-history" class="flex min-w-0 flex-col gap-3" data-testid="tev-history">
    <h2 id="tev-h-history" class="text-base font-bold text-highlighted">
      {{ TTE_HISTORY_TEXT.title }}
    </h2>

    <UFormField
      v-if="showSearch"
      name="ref"
      :label="TTE_REF_TEXT.searchLabel"
      :help="searchError ? undefined : TTE_REF_TEXT.searchHelp"
      :error="searchError ?? undefined"
      class="max-w-sm"
    >
      <UInput
        :model-value="searchText"
        icon="i-lucide-search"
        autocomplete="off"
        spellcheck="false"
        size="xl"
        class="w-full"
        :ui="searchUi"
        :placeholder="TTE_REF_TEXT.searchPlaceholder"
        data-testid="tev-history-search"
        @update:model-value="onSearchInput"
        @keydown.enter.prevent="applySearch"
        @blur="applySearch"
      />
      <template #error="{ error: fieldError }">
        <span v-if="fieldError" data-testid="tev-history-search-error">{{ fieldError }}</span>
      </template>
    </UFormField>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      icon="i-lucide-triangle-alert"
      :title="TTE_HISTORY_TEXT.loadFailed"
      :description="error"
      data-testid="tev-history-error"
    >
      <template #actions>
        <UButton
          :label="TTE_TEXT.retry"
          icon="i-lucide-refresh-cw"
          color="error"
          variant="solid"
          size="xs"
          :loading="pending"
          data-testid="tev-history-retry"
          @click="emit('retry')"
        />
      </template>
    </UAlert>

    <div v-else-if="pending && !loaded" class="flex flex-col gap-2" data-testid="tev-history-skeleton">
      <USkeleton v-for="n in 4" :key="n" class="h-12 w-full" />
    </div>

    <p
      v-else-if="loaded && total === 0"
      class="rounded-lg border border-dashed border-default px-4 py-6 text-center text-sm text-muted"
      data-testid="tev-history-empty"
      :data-filtered="refFilter ? 'true' : 'false'"
    >
      {{ refFilter ? TTE_REF_TEXT.searchNoMatch : TTE_HISTORY_TEXT.empty }}
    </p>

    <div
      v-else-if="loaded"
      class="overflow-x-auto rounded-lg border border-default bg-default"
      data-testid="tev-history-scroll"
    >
      <table class="w-full min-w-240 border-collapse text-left text-sm" :class="pending ? 'opacity-60' : ''" data-testid="tev-history-table">
        <thead>
          <tr class="bg-elevated/50 text-xs text-muted">
            <th scope="col" class="px-3 py-2 font-semibold whitespace-nowrap">
              เวลา
            </th>
            <th scope="col" class="px-3 py-2 font-semibold whitespace-nowrap">
              รหัส
            </th>
            <th scope="col" class="px-3 py-2 font-semibold whitespace-nowrap">
              ผู้ตรวจ
            </th>
            <th scope="col" class="px-3 py-2 font-semibold whitespace-nowrap">
              ลิงก์แคมเปญ
            </th>
            <th scope="col" class="px-3 py-2 font-semibold whitespace-nowrap">
              โหมด
            </th>
            <th scope="col" class="px-3 py-2 font-semibold">
              Conversion ที่ Voluum รับ
            </th>
            <th scope="col" class="px-3 py-2 font-semibold whitespace-nowrap">
              ผล
            </th>
            <th scope="col" class="px-3 py-2 font-semibold whitespace-nowrap">
              เขียว
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in rows"
            :key="row.id"
            class="cursor-pointer border-t border-default align-top hover:bg-elevated/40 focus-visible:outline-2 focus-visible:outline-primary"
            :class="row.id === selectedId ? 'bg-primary/5' : ''"
            tabindex="0"
            :data-testid="`tev-history-row-${row.id}`"
            :data-id="row.id"
            :data-status="row.status"
            :data-mode="row.mode"
            :data-selected="row.id === selectedId ? 'true' : 'false'"
            @click="emit('open', row.id)"
            @keydown.enter="emit('open', row.id)"
          >
            <td class="px-3 py-2 whitespace-nowrap" :title="row.createdAt">
              {{ tteDateTime(row.createdAt) }}
            </td>
            <td class="px-3 py-2 whitespace-nowrap">
              <code
                v-if="tteRefLabel(row)"
                class="font-mono text-xs font-semibold text-highlighted"
                data-testid="tev-history-ref"
              >{{ tteRefLabel(row) }}</code>
            </td>
            <td class="px-3 py-2 whitespace-nowrap">
              {{ row.requestedBy.username }}
            </td>
            <td class="max-w-64 px-3 py-2">
              <span class="block truncate font-mono text-xs" :title="row.link" :data-testid="`tev-history-link-${row.id}`">{{ tteLinkShort(row.link) }}</span>
            </td>
            <td class="px-3 py-2 whitespace-nowrap" :data-testid="`tev-history-mode-${row.id}`">
              {{ TTE_MODE_TEXT[row.mode] ?? row.mode }}
            </td>
            <td class="px-3 py-2 whitespace-nowrap" :data-testid="`tev-history-conversions-${row.id}`">
              {{ tteConversionsText(row) }}
            </td>
            <td class="min-w-56 px-3 py-2" :data-testid="`tev-history-result-${row.id}`">
              <UBadge
                :color="tteResult(row).chip.tone"
                variant="subtle"
                class="whitespace-nowrap"
              >
                {{ tteResult(row).chip.text }}
              </UBadge>
              <span v-if="tteResult(row).line" class="mt-0.5 block text-xs break-words text-muted">{{ tteResult(row).line }}</span>
            </td>
            <td class="px-3 py-2 whitespace-nowrap" :data-testid="`tev-history-green-${row.id}`">
              <span v-if="!row.green">–</span>
              <span v-else class="flex items-center gap-1.5">
                <span
                  v-for="ev in greenEvents(row)"
                  :key="ev.code"
                  class="inline-block size-2.5 rounded-full"
                  :class="DOT_CLASS[ev.state]"
                  :title="`${ev.code}: ${TTE_GREEN_EVENT_TEXT[ev.state]}`"
                  :aria-label="`${ev.code}: ${TTE_GREEN_EVENT_TEXT[ev.state]}`"
                  :data-testid="`tev-history-green-${row.id}-${ev.code}`"
                  :data-state="ev.state"
                />
              </span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div
      v-if="!error && loaded && total > 0"
      class="flex flex-wrap items-center justify-between gap-3 text-sm text-muted"
    >
      <span data-testid="tev-history-count">{{ total }} รายการ</span>
      <nav
        v-if="pages > 1"
        class="flex items-center gap-2"
        aria-label="หน้าของรายการที่ตรวจไปแล้ว"
        data-testid="tev-history-pager"
      >
        <UButton
          icon="i-lucide-chevron-left"
          color="neutral"
          variant="outline"
          class="min-h-11 min-w-11 justify-center"
          aria-label="หน้าก่อน"
          :disabled="page <= 1 || pending"
          data-testid="tev-history-prev"
          @click="emit('update:page', page - 1)"
        />
        <span class="text-sm whitespace-nowrap" data-testid="tev-history-page">หน้า {{ page }} / {{ pages }}</span>
        <UButton
          icon="i-lucide-chevron-right"
          color="neutral"
          variant="outline"
          class="min-h-11 min-w-11 justify-center"
          aria-label="หน้าถัดไป"
          :disabled="page >= pages || pending"
          data-testid="tev-history-next"
          @click="emit('update:page', page + 1)"
        />
      </nav>
    </div>
    <p class="text-xs text-muted">
      {{ TTE_HISTORY_TEXT.footer }}
    </p>
  </section>
</template>
