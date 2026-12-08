<script setup lang="ts">
/**
 * BUG-140 (N-10) — the warning every retry confirmation shows when the stopped round says ยืนยัน was already clicked
 * (`topupSaysConfirmClicked()`): a bill may already exist on TikTok, the admin checks the TikTok page first, and a retry
 * presses ยืนยัน again and creates another bill. It never blocks anything — it only sits above the confirm button.
 * `testid` is set by each surface (`ta-adv-topup-confirm-warning` · `tp-card-confirm-warning` · `tp-bulk-confirm-warning`).
 */
withDefaults(defineProps<{
  testid: string
  /** `sm` for the narrow popover, `md` for the dialogs */
  size?: 'sm' | 'md'
}>(), {
  size: 'md'
})
</script>

<template>
  <div
    class="flex min-w-0 items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-2 py-1.5 text-warning"
    :class="size === 'sm' ? 'text-xs' : 'text-sm'"
    role="alert"
    :data-testid="testid"
  >
    <UIcon name="i-lucide-triangle-alert" class="mt-0.5 size-4 shrink-0" />
    <div class="min-w-0 break-words">
      <p class="font-medium" data-testid="topup-confirm-warning-title">
        {{ TOPUP_CONFIRM_CLICKED_WARNING_TITLE }}
      </p>
      <p>{{ TOPUP_CONFIRM_CLICKED_WARNING_TEXT }}</p>
    </div>
  </div>
</template>
