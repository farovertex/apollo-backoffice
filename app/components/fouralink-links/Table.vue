<script setup lang="ts">
/**
 * FEAT-107 (spec "UI behaviour → Table", AC-16, AC-19, AC-25, AC-28) — one table at every width; below the width it
 * needs it scrolls inside its own box (`fl-table`), never the page. Columns: ลิงก์ · Workspace · ผู้สร้าง · สคริปต์ ·
 * ปุ่ม · Pixel · อ่านล่าสุด · actions. Row states (`data-state` on `fl-row-<id>`):
 *   - `creating` (and a `scriptPending` row whose create job still runs): "กำลังสร้าง…" + "ชื่อที่ขอ: …" and the progress
 *     badge "ขั้น 1/2 · กำลังสร้างลิงก์" / "ขั้น 2/2 · กำลังวางสคริปต์" across the three middle columns;
 *   - `scriptPending` / `ready`: script badge (รอวาง / วางแล้ว / ถูกลบออก), counts, pixels, "รีเฟรช", "วางสคริปต์กลับ"
 *     (only when the API would accept it), "เปิดใน 4alink";
 *   - `failed`: the Thai error across the middle columns, "ลองใหม่" + "ลบออกจากรายการ";
 *   - `gone`: "ไม่พบใน 4alink แล้ว", "รีเฟรช" + "ลบออกจากรายการ".
 * This component renders and emits; the page makes every request.
 *
 * FEAT-109 (spec "UI behaviour → Table", AC-28) — for rows with a tracking domain only (a FEAT-107 row shows none):
 *   - under the link name the domain (`fl-row-domain-<id>`, every state);
 *   - under the script badge "Voluum Tracking · วางแล้ว / ถูกลบออก / โดเมนไม่ตรง / ไม่ครบ" (`fl-row-voluum-<id>[data-state]`,
 *     rows with a snapshot that carries the Voluum state);
 *   - under the button count "/click n ปุ่ม" (`fl-row-click-<id>[data-count]`), red at 0;
 *   - "วางสคริปต์กลับ" for a missing ClickButton **or** Voluum `absent` (`fouralinkCanRestore`; never for `otherDomain` /
 *     `partial` alone); `data-restore` = what it would write;
 *   - the create badge counts 3 steps when a first button was asked for, and stays while step 3 runs on a `ready` row.
 */
import type { FouralinkLinkView, FouralinkRowAction } from '#shared/types/fouralink'

const props = defineProps<{
  rows: FouralinkLinkView[]
  nowMs: number
  /** id → the action whose POST is in flight */
  requesting: Record<string, FouralinkRowAction>
  /** ids whose 15 min follow-up (or the R4 wait for a failed job's outcome) gave up */
  timedOut: string[]
  /** a list re-read is in flight (rows dim) */
  pending: boolean
}>()

const emit = defineEmits<{
  open: [id: string]
  refresh: [row: FouralinkLinkView]
  restore: [row: FouralinkLinkView]
  retry: [row: FouralinkLinkView]
  remove: [row: FouralinkLinkView]
}>()

function readAgo(row: FouralinkLinkView): string {
  if (row.snapshot?.readAt) return fouralinkAgo(row.snapshot.readAt, props.nowMs)
  if (row.state === 'creating') return fouralinkAgo(row.createdAt, props.nowMs)
  return '—'
}

/** the open job's kind, for the spinner on its button */
function jobKind(row: FouralinkLinkView): FouralinkRowAction | null {
  if (!fouralinkJobIsOpen(row.job)) return null
  if (row.job?.type === 'fouralinkRead') return 'refresh'
  if (row.job?.type === 'fouralinkScriptRestore') return 'restore'
  return null
}

function busy(row: FouralinkLinkView, action: FouralinkRowAction): boolean {
  return props.requesting[row.id] === action || jobKind(row) === action
}

function anyBusy(row: FouralinkLinkView): boolean {
  return !!props.requesting[row.id] || fouralinkJobIsOpen(row.job)
}

const VOLUUM_CLASS: Record<string, string> = {
  success: 'text-success',
  warning: 'text-warning',
  error: 'text-error',
  neutral: 'text-muted'
}

const TH = 'border-b border-default px-3 py-2.5 text-left text-xs font-semibold whitespace-nowrap text-muted'
const TD = 'border-b border-default px-3 py-3 align-top'
</script>

<template>
  <div
    class="overflow-x-auto rounded-lg border border-default bg-default"
    data-testid="fl-table"
  >
    <table class="w-full min-w-[960px] border-separate border-spacing-0 text-sm" :class="pending ? 'opacity-60' : ''">
      <thead>
        <tr>
          <th :class="TH">
            ลิงก์
          </th>
          <th :class="TH">
            Workspace · ผู้สร้าง
          </th>
          <th :class="TH">
            สคริปต์
          </th>
          <th :class="TH">
            ปุ่ม
          </th>
          <th :class="TH">
            Pixel
          </th>
          <th :class="TH">
            อ่านล่าสุด
          </th>
          <th :class="TH">
            <span class="sr-only">การทำงาน</span>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="row in rows"
          :key="row.id"
          class="hover:bg-elevated/40"
          :data-testid="`fl-row-${row.id}`"
          :data-state="row.state"
          :data-script="fouralinkScriptState(row)"
          :data-job-status="row.job?.status ?? ''"
          :data-job-type="row.job?.type ?? ''"
          :data-poll-timeout="timedOut.includes(row.id) ? 'true' : 'false'"
          :data-awaiting-outcome="fouralinkLinkAwaitsOutcome(row) ? 'true' : 'false'"
        >
          <!-- ลิงก์ -->
          <td :class="TD" class="min-w-44">
            <template v-if="row.state === 'creating' || row.state === 'failed'">
              <p class="font-semibold text-highlighted" :data-testid="`fl-row-title-${row.id}`">
                {{ row.state === 'creating' ? FOURALINK_TEXT.creating : FOURALINK_TEXT.createFailed }}
              </p>
              <p class="text-xs whitespace-nowrap text-muted" :data-testid="`fl-row-requested-${row.id}`">
                ชื่อที่ขอ: {{ row.requestedAlias || 'ให้ 4alink สุ่ม' }}
              </p>
              <p
                v-if="row.trackingDomain"
                class="font-mono text-xs whitespace-nowrap text-muted"
                :data-testid="`fl-row-domain-${row.id}`"
              >
                {{ row.trackingDomain }}
              </p>
            </template>
            <template v-else>
              <button
                type="button"
                class="text-left font-semibold whitespace-nowrap text-primary hover:underline focus-visible:underline focus-visible:outline-none"
                :data-testid="`fl-row-open-${row.id}`"
                @click="emit('open', row.id)"
              >
                {{ fouralinkDisplayUrl(row) }}
              </button>
              <p class="text-xs whitespace-nowrap text-muted">
                <span v-if="row.linkId" :data-testid="`fl-row-link-id-${row.id}`">id {{ row.linkId }}</span>
                <span v-if="row.previousAlias" :data-testid="`fl-row-previous-${row.id}`"> · เปลี่ยนชื่อจาก {{ row.previousAlias }}</span>
              </p>
              <p
                v-if="row.trackingDomain"
                class="font-mono text-xs whitespace-nowrap text-muted"
                :data-testid="`fl-row-domain-${row.id}`"
              >
                {{ row.trackingDomain }}
              </p>
            </template>
          </td>

          <!-- Workspace · ผู้สร้าง -->
          <td :class="TD" class="max-w-48">
            <p class="truncate text-highlighted" :title="row.workspaceName ?? ''" :data-testid="`fl-row-workspace-${row.id}`">
              {{ row.workspaceName ?? '—' }}
            </p>
            <p class="truncate text-xs text-muted" :data-testid="`fl-row-creator-${row.id}`">
              {{ row.createdBy?.name ?? '—' }}
            </p>
          </td>

          <!-- middle columns -->
          <td
            v-if="fouralinkIsCreating(row)"
            :class="TD"
            colspan="3"
          >
            <UBadge
              color="warning"
              variant="subtle"
              class="whitespace-nowrap"
              :data-testid="`fl-row-progress-${row.id}`"
              :data-step="fouralinkCreateStep(row)"
              :data-total="fouralinkCreateStepTotal(row)"
            >
              <UIcon
                v-if="fouralinkJobIsOpen(row.job)"
                name="i-lucide-loader-circle"
                class="size-3.5 animate-spin"
              />
              {{ fouralinkCreateStepText(fouralinkCreateStep(row), fouralinkCreateStepTotal(row)) }}
            </UBadge>
            <!-- queue / login detail only; "กำลังสร้างลิงก์" / "กำลังวางสคริปต์" / "กำลังสร้างปุ่มแรก" would repeat the badge -->
            <p
              v-if="!['creatingLink', 'placingScript', 'creatingButton'].includes(row.job?.step ?? '') || row.job?.status !== 'active'"
              class="mt-1 text-xs text-muted"
            >
              {{ fouralinkJobProgressText(row.job) }}
            </p>
            <p v-if="timedOut.includes(row.id)" class="mt-1 text-xs text-warning">
              {{ fouralinkLinkAwaitsOutcome(row) ? FOURALINK_TEXT.outcomeTimeout : FOURALINK_TEXT.pollTimeout }}
            </p>
          </td>
          <td
            v-else-if="row.state === 'failed'"
            :class="TD"
            colspan="3"
          >
            <p
              class="flex items-start gap-1.5 text-sm break-words text-error"
              :data-testid="`fl-row-error-${row.id}`"
              :data-code="row.lastError?.code ?? ''"
            >
              <UIcon name="i-lucide-circle-x" class="mt-0.5 size-4 shrink-0" />
              {{ fouralinkErrorText(row.lastError?.code) }}
            </p>
          </td>
          <td
            v-else-if="row.state === 'gone'"
            :class="TD"
            colspan="3"
          >
            <p class="flex items-start gap-1.5 text-sm text-error" :data-testid="`fl-row-gone-${row.id}`">
              <UIcon name="i-lucide-link-2-off" class="mt-0.5 size-4 shrink-0" />
              {{ FOURALINK_TEXT.gone }}
            </p>
            <p class="mt-0.5 text-xs text-muted">
              ค่าล่าสุดที่อ่านได้ยังดูได้ในแผงของลิงก์
            </p>
          </td>
          <template v-else>
            <td :class="TD" class="min-w-44">
              <UBadge
                :color="FOURALINK_SCRIPT_COLOR[fouralinkScriptState(row)]"
                variant="subtle"
                class="whitespace-nowrap"
                :data-testid="`fl-row-script-${row.id}`"
                :data-script="fouralinkScriptState(row)"
              >
                {{ FOURALINK_SCRIPT_TEXT[fouralinkScriptState(row)] }}
              </UBadge>
              <p
                v-if="fouralinkVoluumState(row)"
                class="mt-1 text-xs whitespace-nowrap"
                :class="VOLUUM_CLASS[fouralinkVoluumStateColor(fouralinkVoluumState(row)!)]"
                :data-testid="`fl-row-voluum-${row.id}`"
                :data-state="fouralinkVoluumState(row)"
              >
                {{ fouralinkVoluumRowText(fouralinkVoluumState(row)!) }}
              </p>
              <p
                v-if="row.lastError && row.state === 'scriptPending'"
                class="mt-1 max-w-56 text-xs break-words text-error"
                :data-testid="`fl-row-error-${row.id}`"
                :data-code="row.lastError.code"
              >
                {{ fouralinkErrorText(row.lastError.code) }}
              </p>
              <p
                v-else-if="row.lastError && row.state === 'ready'"
                class="mt-1 max-w-56 text-xs break-words text-warning"
                :data-testid="`fl-row-error-${row.id}`"
                :data-code="row.lastError.code"
              >
                งานล่าสุดไม่สำเร็จ: {{ fouralinkErrorText(row.lastError.code) }}
              </p>
            </td>
            <td :class="TD" class="tabular-nums">
              <span :data-testid="`fl-row-buttons-${row.id}`">{{ row.snapshot ? row.snapshot.buttons.length : '—' }}</span>
              <p
                v-if="fouralinkClickButtons(row) !== null"
                class="mt-1 text-xs whitespace-nowrap"
                :class="fouralinkClickButtons(row) === 0 ? 'font-medium text-error' : 'text-muted'"
                :data-testid="`fl-row-click-${row.id}`"
                :data-count="fouralinkClickButtons(row)"
              >
                {{ fouralinkClickButtonsText(fouralinkClickButtons(row)!) }}
              </p>
            </td>
            <td :class="TD">
              <div class="flex max-w-48 flex-wrap gap-1" :data-testid="`fl-row-pixels-${row.id}`">
                <template v-if="row.snapshot?.pixelCodesLast4.length">
                  <UBadge
                    v-for="code in row.snapshot.pixelCodesLast4"
                    :key="code"
                    color="success"
                    variant="subtle"
                    class="font-mono whitespace-nowrap"
                  >
                    …{{ code }}
                  </UBadge>
                </template>
                <UBadge
                  v-else
                  color="neutral"
                  variant="subtle"
                  class="whitespace-nowrap"
                >
                  ยังไม่มี
                </UBadge>
              </div>
            </td>
          </template>

          <!-- อ่านล่าสุด -->
          <td
            :class="TD"
            class="text-xs whitespace-nowrap text-muted"
            :title="row.snapshot?.readAt ?? ''"
            :data-testid="`fl-row-read-${row.id}`"
          >
            {{ readAgo(row) }}
          </td>

          <!-- actions -->
          <td :class="TD">
            <div class="flex flex-nowrap items-center justify-end gap-1.5">
              <UButton
                v-if="row.state === 'failed'"
                label="ลองใหม่"
                icon="i-lucide-rotate-ccw"
                color="primary"
                variant="outline"
                size="sm"
                :disabled="anyBusy(row)"
                :data-testid="`fl-row-retry-${row.id}`"
                @click="emit('retry', row)"
              />
              <UButton
                v-if="row.state === 'scriptPending' || row.state === 'ready' || row.state === 'gone'"
                label="รีเฟรช"
                icon="i-lucide-refresh-cw"
                color="neutral"
                variant="outline"
                size="sm"
                :loading="busy(row, 'refresh')"
                :disabled="!fouralinkCanRefresh(row) || anyBusy(row)"
                :data-testid="`fl-row-refresh-${row.id}`"
                @click="emit('refresh', row)"
              />
              <UButton
                v-if="fouralinkCanRestore(row) || busy(row, 'restore')"
                :label="fouralinkRestoreLabel(row)"
                icon="i-lucide-clipboard-paste"
                color="primary"
                variant="outline"
                size="sm"
                :loading="busy(row, 'restore')"
                :disabled="anyBusy(row)"
                :data-testid="`fl-row-restore-${row.id}`"
                :data-restore="fouralinkRestoreKind(fouralinkRestorePlan(row))"
                @click="emit('restore', row)"
              />
              <UButton
                v-if="fouralinkCanRemove(row) || requesting[row.id] === 'remove'"
                label="ลบออกจากรายการ"
                icon="i-lucide-trash-2"
                color="error"
                variant="ghost"
                size="sm"
                :loading="busy(row, 'remove')"
                :disabled="anyBusy(row)"
                :data-testid="`fl-row-remove-${row.id}`"
                @click="emit('remove', row)"
              />
              <UButton
                v-if="(row.state === 'scriptPending' || row.state === 'ready') && fouralinkSafeHref(row.editUrl)"
                label="เปิดใน 4alink"
                icon="i-lucide-external-link"
                color="neutral"
                variant="link"
                size="sm"
                :to="fouralinkSafeHref(row.editUrl)"
                target="_blank"
                rel="noopener noreferrer"
                :data-testid="`fl-row-edit-${row.id}`"
              />
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
