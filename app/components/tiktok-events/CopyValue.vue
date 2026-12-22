<script setup lang="ts">
/**
 * FEAT-111 — a monospace value with a copy button (ttclid, txid, cid, the trace card's txid). `testid` names the shown
 * value, `copyTestid` the button (default `<testid>-copy`). `boxed` keeps a long value (the 346-character ttclid) whole
 * but in a small scrolling box.
 */
const props = defineProps<{
  value: string
  /** what is copied, for the toast and the button's accessible name */
  label: string
  testid: string
  copyTestid?: string
  boxed?: boolean
}>()

const toast = useToast()
const { copy } = useClipboard({ legacy: true })

function onCopy() {
  void copy(props.value)
  toast.add({ title: `คัดลอก ${props.label} แล้ว`, color: 'success' })
}
</script>

<template>
  <span class="inline-flex max-w-full min-w-0 items-start gap-1">
    <span
      class="min-w-0 font-mono text-xs break-all text-highlighted"
      :class="boxed ? 'block max-h-16 overflow-y-auto pe-1' : ''"
      :data-testid="testid"
    >{{ value }}</span>
    <UButton
      icon="i-lucide-copy"
      color="neutral"
      variant="ghost"
      size="sm"
      class="-my-1 shrink-0"
      :aria-label="`คัดลอก ${label}`"
      :data-testid="copyTestid ?? `${testid}-copy`"
      @click.stop="onCopy"
    />
  </span>
</template>
