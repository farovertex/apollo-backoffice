<script setup lang="ts">
/**
 * FEAT-111 v1.3 (AC-36, AC-38) — the closing line of the `summary` view: the flow details are for GOD, with the run
 * code (`#<ref>`) to hand over and a button that copies it. The button is ≥ 44 px (C10).
 */
import type { TteRunView } from '#shared/types/tiktok-events-test'

const props = defineProps<{ run: TteRunView }>()

const refLabel = computed(() => tteRefLabel(props.run))
const note = computed(() => tteSummaryNote(refLabel.value))

const toast = useToast()
const { copy } = useClipboard({ legacy: true })

function onCopy() {
  if (!refLabel.value) return
  void copy(refLabel.value)
  toast.add({ title: TTE_SUMMARY_TEXT.copied, color: 'success' })
}
</script>

<template>
  <section
    class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-dashed border-default bg-elevated/30 p-4 sm:p-5"
    data-testid="tev-summary-closing"
  >
    <p class="min-w-0 flex-[1_1_16rem] text-sm break-words text-toned" data-testid="tev-summary-note">
      {{ note }}
    </p>
    <UButton
      v-if="refLabel"
      icon="i-lucide-copy"
      color="neutral"
      variant="outline"
      class="min-h-11 min-w-11 justify-center"
      :label="refLabel"
      :aria-label="`${TTE_SUMMARY_TEXT.copy} ${refLabel}`"
      data-testid="tev-summary-copy"
      @click="onCopy"
    />
  </section>
</template>
