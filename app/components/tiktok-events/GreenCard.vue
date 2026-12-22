<script setup lang="ts">
/**
 * FEAT-111 card 4 "อ่านสถานะเขียว" (spec "UI behaviour" 4, AC-26; contract §3.3). Full runs only. No pixel → one line.
 * Otherwise the pixel name + code tail, the read's state (`waiting`: checks · next check · deadline) and per event
 * (`CompleteRegistration`, `Purchase`): รอเขียว / เขียวแล้ว (count, last received) / เขียวอยู่ก่อนแล้ว… / ยังไม่เขียว
 * (pointing to rows 2–3 of the trace card). A `failed` read shows the API's Thai error. The lander-pixel hint appears
 * only when the tails differ. The 30 s poll is the page's (`useTiktokEventsRun`).
 */
import type { TteGreenEvent, TteRunView } from '#shared/types/tiktok-events-test'

const props = defineProps<{ run: TteRunView }>()

const green = computed(() => props.run.green)
const hint = computed(() => tteLanderPixelHint(props.run))
/** v1.3 `summary`: the "ดูแถว 2–3 ของ trace" hint points at a card that view does not have */
const isSummary = computed(() => tteViewOf(props.run) === 'summary')

const STATE_TONE = { pending: 'neutral', waiting: 'info', done: 'success', failed: 'error', skipped: 'neutral' } as const

const events = computed<TteGreenEvent[]>(() => {
  const g = green.value
  if (!g) return []
  return TTE_GREEN_EVENT_CODES.map(code => g.events.find(e => e.eventCode === code)
    ?? { eventCode: code, state: 'waiting', statusRaw: null, totalEvents: null, lastReceivedAt: null })
})

const doneTone = computed(() => {
  const g = green.value
  if (!g || g.state !== 'done') return null
  return g.events.every(e => e.state === 'green') ? 'success' : 'warning'
})
</script>

<template>
  <section
    aria-labelledby="tev-h-green"
    class="flex min-w-0 flex-col gap-3 rounded-lg border border-default bg-default p-4 sm:p-5"
    data-testid="tev-green"
    :data-state="green?.state ?? 'none'"
  >
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
      <h2 id="tev-h-green" class="text-base font-bold text-highlighted">
        {{ TTE_GREEN_TEXT.title }}
      </h2>
      <UBadge
        v-if="green"
        :color="doneTone ?? STATE_TONE[green.state] ?? 'neutral'"
        variant="subtle"
        class="whitespace-nowrap"
        data-testid="tev-green-chip"
        :data-state="green.state"
      >
        <UIcon v-if="green.state === 'waiting'" name="i-lucide-loader-circle" class="size-3 animate-spin" />
        {{ TTE_GREEN_STATE_TEXT[green.state] ?? green.state }}
      </UBadge>
    </div>

    <p v-if="!green" class="text-sm text-muted" data-testid="tev-green-none">
      {{ TTE_GREEN_TEXT.none }}
    </p>

    <template v-else>
      <p class="text-sm" data-testid="tev-green-pixel">
        <span class="font-semibold text-highlighted">{{ green.pixelName }}</span>
        <span class="font-mono text-xs text-muted"> …{{ green.pixelCodeTail }}</span>
      </p>

      <p v-if="green.state === 'pending'" class="text-sm text-muted" data-testid="tev-green-pending">
        {{ TTE_GREEN_TEXT.pending }}
      </p>
      <p v-else-if="green.state === 'skipped'" class="text-sm text-muted" data-testid="tev-green-skipped">
        {{ TTE_GREEN_TEXT.skipped }}
      </p>
      <p
        v-else-if="green.state === 'failed'"
        class="rounded-md bg-error/10 px-3 py-2 text-sm text-error"
        role="alert"
        data-testid="tev-green-error"
        :data-error="green.error ?? ''"
      >
        {{ tteGreenErrorText(green) }}
      </p>

      <p v-if="green.state === 'waiting'" class="text-sm text-muted" data-testid="tev-green-info">
        ตรวจแล้ว <span data-testid="tev-green-checks">{{ green.checks }}</span> ครั้ง
        <template v-if="green.nextCheckAt">
          · ครั้งต่อไป <span data-testid="tev-green-next">{{ tteTime(green.nextCheckAt) }}</span>
        </template>
        <template v-if="green.deadlineAt">
          · หมดเวลา <span data-testid="tev-green-deadline">{{ tteTime(green.deadlineAt) }}</span>
        </template>
      </p>
      <p v-else-if="green.checks > 0 && green.state !== 'skipped'" class="text-xs text-muted">
        ตรวจไป {{ green.checks }} ครั้ง<template v-if="green.lastCheckedAt">
          · ล่าสุด {{ tteTime(green.lastCheckedAt) }}
        </template>
      </p>

      <ul v-if="green.state !== 'skipped'" class="flex flex-col gap-2">
        <li
          v-for="ev in events"
          :key="ev.eventCode"
          class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-default px-3 py-2.5"
          :data-testid="`tev-green-${ev.eventCode}`"
          :data-state="ev.state"
        >
          <span class="w-44 shrink-0">
            <span class="block font-mono text-sm font-semibold text-highlighted">{{ ev.eventCode }}</span>
            <span class="block text-xs text-muted">จาก {{ tteEventForGreen(ev.eventCode) }}</span>
          </span>
          <UBadge
            :color="TTE_GREEN_EVENT_TONE[ev.state] ?? 'neutral'"
            variant="subtle"
            class="whitespace-normal"
            :data-testid="`tev-green-state-${ev.eventCode}`"
          >
            {{ TTE_GREEN_EVENT_TEXT[ev.state] ?? ev.state }}
          </UBadge>
          <span v-if="ev.state === 'green' || ev.state === 'greenBefore'" class="text-xs text-muted" :data-testid="`tev-green-detail-${ev.eventCode}`">
            <template v-if="ev.totalEvents !== null">{{ ev.totalEvents }} อีเวนต์</template>
            <template v-if="ev.lastReceivedAt"> · รับล่าสุด {{ tteDateTime(ev.lastReceivedAt) }}</template>
          </span>
          <span v-else-if="ev.state === 'notGreen' && !isSummary" class="text-xs text-error" :data-testid="`tev-green-detail-${ev.eventCode}`">
            {{ TTE_GREEN_TEXT.notGreenHint }}
          </span>
        </li>
      </ul>

      <p v-if="hint" class="text-xs text-muted" data-testid="tev-green-hint">
        {{ hint }}
      </p>
    </template>
  </section>
</template>
