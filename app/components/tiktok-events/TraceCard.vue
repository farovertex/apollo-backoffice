<script setup lang="ts">
/**
 * FEAT-111 card 5 "ดูร่องรอยของ txid (trace)" (spec "UI behaviour" 5, AC-27). A static checklist of the brief's four
 * places ("Where to look"); the txid input is prefilled from the open run and echoed, with copy buttons, into the rows
 * where a person searches by it. **Calls nothing** — no API client in this component.
 */
import type { TteRunView } from '#shared/types/tiktok-events-test'

const props = defineProps<{ run: TteRunView | null }>()

const txid = ref('')
/** the user typed: a later prefill of the same run does not overwrite it */
let typed = false
let prefilledFor: string | null = null

const runTxids = computed(() => (props.run?.events ?? []).map(e => ({ type: e.type, txid: e.txid })))

watch(() => [props.run?.id ?? null, runTxids.value[0]?.txid ?? ''] as const, ([id, first]) => {
  if (id !== prefilledFor) {
    prefilledFor = id
    typed = false
    txid.value = first
    return
  }
  if (!typed && !txid.value && first) txid.value = first
}, { immediate: true })

function onInput(v: string | number) {
  typed = true
  txid.value = String(v)
}

const shown = computed(() => txid.value.trim())
</script>

<template>
  <section
    aria-labelledby="tev-h-trace"
    class="flex min-w-0 flex-col gap-3 rounded-lg border border-default bg-default p-4 sm:p-5"
    data-testid="tev-trace"
  >
    <div class="flex flex-col gap-1">
      <h2 id="tev-h-trace" class="text-base font-bold text-highlighted">
        {{ TTE_TRACE_TEXT.title }}
      </h2>
      <p class="text-sm text-muted">
        {{ TTE_TRACE_TEXT.intro }}
      </p>
    </div>

    <div class="flex flex-wrap items-end gap-2">
      <UFormField :label="TTE_TRACE_TEXT.txidLabel" name="txid" class="min-w-0 grow basis-64">
        <UInput
          :model-value="txid"
          autocomplete="off"
          spellcheck="false"
          size="xl"
          class="w-full"
          :ui="{ base: 'min-h-11 font-mono' }"
          :placeholder="TTE_TRACE_TEXT.txidPlaceholder"
          data-testid="tev-trace-input"
          @update:model-value="onInput"
        />
      </UFormField>
      <div v-if="runTxids.length > 1" class="flex flex-wrap gap-1">
        <UButton
          v-for="t in runTxids"
          :key="t.type"
          :label="t.type"
          size="sm"
          class="min-h-11"
          :color="txid === t.txid ? 'primary' : 'neutral'"
          :variant="txid === t.txid ? 'subtle' : 'outline'"
          :data-testid="`tev-trace-pick-${t.type}`"
          @click="onInput(t.txid)"
        />
      </div>
    </div>

    <div class="hidden grid-cols-[2rem_1.1fr_1fr_1.6fr_1.2fr] gap-x-4 px-3 text-xs font-semibold text-muted lg:grid" aria-hidden="true">
      <span>#</span>
      <span>ที่ไหน</span>
      <span>เปิดอะไร</span>
      <span>เห็นอะไร</span>
      <span>ใครเปิดได้</span>
    </div>
    <ol class="flex flex-col gap-2" data-testid="tev-trace-list">
      <li
        v-for="row in TTE_TRACE_ROWS"
        :key="row.n"
        class="grid grid-cols-1 gap-x-4 gap-y-1 rounded-lg border border-default px-3 py-2.5 text-sm md:grid-cols-[2rem_1fr_1fr] lg:grid-cols-[2rem_1.1fr_1fr_1.6fr_1.2fr]"
        :data-testid="`tev-trace-row-${row.n}`"
      >
        <span class="font-bold text-muted">{{ row.n }}</span>
        <span class="min-w-0">
          <span class="block text-xs text-muted lg:hidden">ที่ไหน</span>
          <span class="font-semibold text-highlighted" :data-testid="`tev-trace-where-${row.n}`">{{ row.where }}</span>
        </span>
        <span class="min-w-0">
          <span class="block text-xs text-muted lg:hidden">เปิดอะไร</span>
          <span :data-testid="`tev-trace-open-${row.n}`">{{ row.open }}</span>
          <span v-if="row.echo && shown" class="mt-1 flex flex-wrap items-center gap-1 text-xs">
            <span class="text-muted">{{ TTE_TRACE_TEXT.searchFor }}</span>
            <TiktokEventsCopyValue
              :value="shown"
              label="txid"
              :testid="`tev-trace-txid-${row.n}`"
              :copy-testid="`tev-trace-copy-${row.n}`"
            />
          </span>
        </span>
        <span class="min-w-0 break-words md:col-start-2 lg:col-start-auto">
          <span class="block text-xs text-muted lg:hidden">เห็นอะไร</span>
          <span :data-testid="`tev-trace-shows-${row.n}`">{{ row.shows }}</span>
        </span>
        <span class="min-w-0 break-words">
          <span class="block text-xs text-muted lg:hidden">ใครเปิดได้</span>
          <span :data-testid="`tev-trace-who-${row.n}`">{{ row.who }}</span>
        </span>
      </li>
    </ol>
  </section>
</template>
