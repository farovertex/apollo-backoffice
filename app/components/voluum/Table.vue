<script setup lang="ts">
/**
 * FEAT-110 (spec "UI behaviour → Table", AC-34) — one table at every width; below the width it needs it scrolls inside
 * its own box (`vl-table`), never the page. Columns: ชุด · ลิงก์ · Tracking domain · สร้างใน Voluum · Verify lander ·
 * ขั้นต่อไป (no Postback column in F2). A row (`vl-row-<id>[data-state]`) opens the set panel; "ทำต่อ" of a `failed`
 * row is emitted to the page, which sends the resume. This component renders and emits; the page makes every request.
 */
import type { TrackingSetView } from '#shared/types/voluum'

const props = defineProps<{
  rows: TrackingSetView[]
  /** id → a resume POST in flight */
  requesting: Record<string, boolean>
  /** ids whose follow-up gave up */
  timedOut: string[]
  /** a list re-read is in flight (rows dim) */
  pending: boolean
  /** the central profile's name (the session-expired text names it) */
  profileName: string
}>()

const emit = defineEmits<{
  open: [id: string]
  resume: [row: TrackingSetView]
}>()

function badge(row: TrackingSetView) {
  return voluumProgressBadge(row)
}

function busy(row: TrackingSetView): boolean {
  return !!props.requesting[row.id] || voluumJobIsOpen(row.job)
}

const TH = 'border-b border-default px-3 py-2.5 text-left text-xs font-semibold whitespace-nowrap text-muted'
const TD = 'border-b border-default px-3 py-3 align-top'
</script>

<template>
  <div
    class="overflow-x-auto rounded-lg border border-default bg-default"
    data-testid="vl-table"
  >
    <table class="w-full min-w-[880px] border-separate border-spacing-0 text-sm" :class="pending ? 'opacity-60' : ''">
      <thead>
        <tr>
          <th :class="TH">
            ชุด · ลิงก์
          </th>
          <th :class="TH">
            Tracking domain
          </th>
          <th :class="TH">
            สร้างใน Voluum
          </th>
          <th :class="TH">
            Verify lander
          </th>
          <th :class="TH">
            ขั้นต่อไป
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="row in rows"
          :key="row.id"
          class="cursor-pointer hover:bg-elevated/40"
          :data-testid="`vl-row-${row.id}`"
          :data-state="row.state"
          :data-job-status="row.job?.status ?? ''"
          :data-job-step="row.job?.step ?? ''"
          :data-poll-timeout="timedOut.includes(row.id) ? 'true' : 'false'"
          @click="emit('open', row.id)"
        >
          <!-- ชุด · ลิงก์ -->
          <td :class="TD" class="min-w-48">
            <button
              type="button"
              class="max-w-64 text-left font-semibold break-words text-highlighted hover:underline focus-visible:underline focus-visible:outline-none"
              :data-testid="`vl-row-name-${row.id}`"
              @click.stop="emit('open', row.id)"
            >
              {{ row.name }}
            </button>
            <p class="text-xs whitespace-nowrap text-muted" :data-testid="`vl-row-link-${row.id}`">
              {{ voluumLinkDisplay(row.link) }}
            </p>
            <p v-if="row.workspaceName" class="max-w-56 truncate text-xs text-dimmed" :title="row.workspaceName">
              {{ row.workspaceName }}
            </p>
          </td>

          <!-- Tracking domain -->
          <td :class="TD" class="font-mono text-xs whitespace-nowrap" :data-testid="`vl-row-domain-${row.id}`">
            {{ row.trackingDomain || '—' }}
          </td>

          <!-- สร้างใน Voluum -->
          <td :class="TD" class="min-w-56">
            <UBadge
              :color="badge(row).color"
              variant="subtle"
              class="whitespace-nowrap"
              :data-testid="`vl-row-progress-${row.id}`"
              :data-kind="badge(row).kind"
              :data-step="badge(row).step"
              :data-done="row.progress?.done ?? 0"
            >
              <UIcon
                v-if="voluumJobIsOpen(row.job)"
                name="i-lucide-loader-circle"
                class="size-3.5 animate-spin"
              />
              {{ badge(row).text }}
            </UBadge>
            <p class="mt-1 text-xs text-muted" :data-testid="`vl-row-entities-${row.id}`">
              {{ voluumEntitiesLine(row) }}
            </p>
            <p
              v-if="row.state === 'failed' && row.lastError"
              class="mt-1 max-w-72 text-xs break-words text-error"
              :data-code="row.lastError.code"
            >
              {{ voluumErrorText(row.lastError, { profileName, voluumWorkspace: row.voluumWorkspace }) }}
            </p>
            <p v-if="voluumPollTimeoutText(row, timedOut.includes(row.id))" class="mt-1 text-xs text-warning">
              {{ voluumPollTimeoutText(row, timedOut.includes(row.id)) }}
            </p>
          </td>

          <!-- Verify lander -->
          <td :class="TD">
            <UBadge
              v-if="voluumVerifyState(row) !== 'notRun'"
              :color="VOLUUM_VERIFY_COLOR[voluumVerifyState(row)]"
              variant="subtle"
              class="whitespace-nowrap"
              :data-testid="`vl-row-verify-${row.id}`"
              :data-state="voluumVerifyState(row)"
            >
              {{ VOLUUM_VERIFY_TEXT[voluumVerifyState(row)] }}
            </UBadge>
            <span
              v-else
              class="text-muted"
              :data-testid="`vl-row-verify-${row.id}`"
              data-state="notRun"
            >{{ VOLUUM_VERIFY_TEXT.notRun }}</span>
          </td>

          <!-- ขั้นต่อไป -->
          <td :class="TD" :data-testid="`vl-row-next-${row.id}`" :data-next="voluumNextStep(row.state)">
            <span v-if="voluumNextStep(row.state) === 'waitF3'" class="text-xs whitespace-nowrap text-muted">
              {{ VOLUUM_TEXT.nextLanderReady }}
            </span>
            <UButton
              v-else-if="voluumNextStep(row.state) === 'resume'"
              :label="VOLUUM_TEXT.resume"
              icon="i-lucide-play"
              size="sm"
              variant="outline"
              :loading="!!requesting[row.id]"
              :disabled="busy(row)"
              :data-testid="`vl-row-resume-${row.id}`"
              @click.stop="emit('resume', row)"
            />
            <span v-else class="text-muted">–</span>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
