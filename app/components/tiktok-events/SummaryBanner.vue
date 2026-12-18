<script setup lang="ts">
/**
 * FEAT-111 v1.3 (AC-36) — the result banner of the `summary` view: success / not successful, and for a failure which
 * station and why. Read from the run's stations and error only (`tteSummaryBanner`); rendered only when `run.view`
 * is `summary`.
 */
import type { TteRunView } from '#shared/types/tiktok-events-test'

const props = defineProps<{ run: TteRunView }>()

const banner = computed(() => tteSummaryBanner(props.run))

const ICON = {
  queued: 'i-lucide-hourglass',
  running: 'i-lucide-loader-circle',
  success: 'i-lucide-circle-check',
  failed: 'i-lucide-circle-x'
} as const
const BOX = {
  neutral: 'border-default bg-elevated/40 text-toned',
  info: 'border-info/40 bg-info/10 text-info',
  success: 'border-success/40 bg-success/10 text-success',
  warning: 'border-warning/40 bg-warning/10 text-warning',
  error: 'border-error/40 bg-error/10 text-error'
} as const
</script>

<template>
  <section
    class="flex min-w-0 items-start gap-3 rounded-lg border p-4 sm:p-5"
    :class="BOX[banner.tone]"
    role="status"
    data-testid="tev-summary-banner"
    :data-state="banner.state"
    :data-tone="banner.tone"
  >
    <UIcon
      :name="ICON[banner.state]"
      class="mt-0.5 size-6 shrink-0"
      :class="banner.state === 'running' ? 'animate-spin' : ''"
    />
    <div class="flex min-w-0 flex-col gap-0.5">
      <p class="text-base font-bold break-words" data-testid="tev-summary-banner-title">
        {{ banner.title }}
      </p>
      <p v-if="banner.line" class="text-sm break-words text-toned" data-testid="tev-summary-banner-line">
        {{ banner.line }}
      </p>
    </div>
  </section>
</template>
