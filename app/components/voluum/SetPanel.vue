<script setup lang="ts">
/**
 * FEAT-110 (spec "UI behaviour → Set panel", AC-35) — the slideover of one tracking set (`vl-panel`, full width on
 * mobile), opened from its row. It renders the page's latest view of the set (the page owns the list, the 2 s poll,
 * the detail read for the history and the resume POST, so the row and the panel never disagree).
 *
 * Header: name + state badge (`vl-panel-state`). Cards: "Traffic source" (`vl-panel-ts`: name, "var1–var8 · THB ·
 * postback ปิด", Voluum id last 4, state) and "Lander" (`vl-panel-lander`: full name, Lander URL + copy, domain, Click URL
 * + copy, "Verify: …", "Campaign Tracking Script: …"). `lastError` box (`vl-panel-error[data-code]`, Thai text of the
 * code — the session text names the central profile). History (`vl-panel-events`, newest first). Actions: "ทำต่อ"
 * (`failed`) and "ลบแถวนี้" (only when `canDelete`), which asks once more inside the panel
 * (`vl-panel-delete-confirm`) and sends one `DELETE` (Apollo's row only). A refused "ทำต่อ" / "ลบแถวนี้" keeps its
 * Thai text in the panel (`vl-panel-resume-error` / `vl-panel-delete-error`, `[data-code]`) whatever state the re-read
 * returns, until its reason is gone (BUG-153, `useVoluumPanelActions`).
 */
import type { TrackingSetView, VoluumAccountView } from '#shared/types/voluum'
import type { VoluumResumeRefused } from '~/composables/useVoluumPanelActions'

const props = defineProps<{
  set: TrackingSetView | null
  account: VoluumAccountView | null
  /** the resume POST of this set is in flight */
  resuming: boolean
  /** the page's last refused resume (a new object each time); shown here while the panel is on that set */
  resumeRefused: VoluumResumeRefused | null
  pollTimedOut: boolean
  /** the page's read of `GET /tracking-sets/:id` for this panel: `loading` / `error`, `null` = done */
  detailState: 'loading' | 'error' | null
}>()

const emit = defineEmits<{
  resume: [set: TrackingSetView]
  removed: [id: string]
  /** 409 on delete: the set moved on — the page re-reads it */
  stale: [id: string]
  reloadDetail: [id: string]
}>()

const open = defineModel<boolean>('open', { default: false })
const slideoverContent = computed(() => ({
  'data-testid': 'vl-panel',
  'data-state': props.set?.state ?? '',
  'data-set-id': props.set?.id ?? ''
}) as Record<string, unknown>)

const api = useApi()
const toast = useToast()
const { copy } = useClipboard({ legacy: true })
const T = VOLUUM_TEXT

const set = computed(() => props.set)
const jobOpen = computed(() => voluumJobIsOpen(props.set?.job))
const awaitingOutcome = computed(() => !!props.set && voluumSetAwaitsOutcome(props.set))
const badge = computed(() => (props.set ? voluumProgressBadge(props.set) : null))
const events = computed(() => voluumEventsNewestFirst(props.set?.events))
const verify = computed(() => (props.set ? voluumVerifyState(props.set) : 'notRun'))
const clickUrl = computed(() => (props.set ? voluumClickUrl(props.set) : null))
const landerName = computed(() => (props.set ? (props.set.lander?.name || voluumLanderName(props.set.name)) : ''))
/** the Lander URL Voluum holds; until it is known, the one the job will type (contract §5.2) */
const landerUrl = computed<{ url: string, planned: boolean } | null>(() => {
  const s = props.set
  if (!s) return null
  if (s.lander?.url) return { url: s.lander.url, planned: false }
  if (s.link?.url) return { url: `${s.link.url}?externalid={externalid}&campaign_id={campaign.id}`, planned: true }
  return null
})
const errorContext = computed(() => ({ profileName: voluumProfileName(props.account), voluumWorkspace: props.set?.voluumWorkspace ?? null }))
const errorText = computed(() => {
  const s = props.set
  if (!s?.lastError) return null
  return voluumErrorText(s.lastError, errorContext.value)
})

// ── copy ──
const copiedKey = ref<'lander' | 'click' | null>(null)
let copiedTimer: ReturnType<typeof setTimeout> | null = null
async function copyText(key: 'lander' | 'click', text: string | null | undefined) {
  if (!text) return
  try {
    await copy(text)
    copiedKey.value = key
    if (copiedTimer) clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => {
      copiedKey.value = null
    }, 2000)
    toast.add({ title: T.copied, description: text, color: 'success' })
  } catch {
    toast.add({ title: T.copyFailed, color: 'error' })
  }
}

// ── actions: "ทำต่อ", "ลบแถวนี้" and the refusal text of each (BUG-153 — state model in `useVoluumPanelActions`) ──
const { confirmDelete, deleting, refusals, askDelete, cancelDelete, sendDelete, resume } = useVoluumPanelActions({
  open: () => open.value,
  set: () => props.set,
  account: () => props.account,
  resumeRefused: () => props.resumeRefused,
  deleteSet: id => api<{ ok: boolean }>(`/tracking-sets/${encodeURIComponent(id)}`, { method: 'DELETE', retry: 0 }),
  onRemoved: (s, deleted) => {
    if (deleted) toast.add({ title: 'ลบแถวแล้ว', description: s.name, color: 'success' })
    emit('removed', s.id)
  },
  onStale: id => emit('stale', id),
  onResume: s => emit('resume', s),
  close: () => {
    open.value = false
  }
})

onUnmounted(() => {
  if (copiedTimer) clearTimeout(copiedTimer)
})

const CARD = 'flex min-w-0 flex-col gap-2 rounded-lg border border-default p-4'
const ROW = 'flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm'
const LABEL = 'w-32 shrink-0 text-xs text-muted'
</script>

<template>
  <USlideover
    v-model:open="open"
    :content="slideoverContent"
    :ui="{ content: 'w-full max-w-full sm:max-w-xl' }"
  >
    <template #header>
      <div class="flex w-full min-w-0 items-start gap-2">
        <div class="min-w-0 flex-1 space-y-1">
          <h2 class="text-base font-semibold break-words text-highlighted" data-testid="vl-panel-title">
            {{ set?.name ?? 'Voluum' }}
          </h2>
          <div v-if="set" class="flex flex-wrap items-center gap-2">
            <UBadge
              :color="VOLUUM_SET_STATE_COLOR[set.state] ?? 'neutral'"
              variant="subtle"
              class="whitespace-nowrap"
              data-testid="vl-panel-state"
              :data-state="set.state"
            >
              {{ VOLUUM_SET_STATE_TEXT[set.state] ?? set.state }}
            </UBadge>
            <span v-if="badge" class="text-xs text-muted" data-testid="vl-panel-progress">{{ badge.text }}</span>
          </div>
          <p v-if="set" class="text-xs break-words text-muted" data-testid="vl-panel-meta">
            {{ voluumLinkDisplay(set.link) }} · {{ set.workspaceName ?? set.workspaceId }} · Voluum workspace {{ set.voluumWorkspace }}<template v-if="set.createdBy?.name">
              · สร้างโดย {{ set.createdBy.name }}
            </template>
          </p>
        </div>
        <UButton
          icon="i-lucide-x"
          color="neutral"
          variant="ghost"
          size="sm"
          aria-label="ปิด"
          data-testid="vl-panel-close"
          @click="open = false"
        />
      </div>
    </template>

    <template #body>
      <div v-if="!set" class="flex flex-col items-center gap-3 py-10 text-center" data-testid="vl-panel-missing">
        <UIcon name="i-lucide-search-x" class="size-8 text-dimmed" />
        <p class="text-sm text-muted">
          ไม่พบชุดนี้ในรายการแล้ว
        </p>
      </div>

      <div v-else class="flex min-w-0 flex-col gap-3">
        <UAlert
          v-if="jobOpen || awaitingOutcome"
          color="info"
          variant="subtle"
          icon="i-lucide-loader-circle"
          :ui="{ icon: 'animate-spin' }"
          :title="badge?.text ?? ''"
          :description="jobOpen ? 'Apollo กำลังทำงานใน Voluum ผ่านเบราว์เซอร์กลาง ค่าด้านล่างอัปเดตเอง' : T.awaitingOutcome"
          data-testid="vl-panel-progress-box"
        />
        <p v-if="(jobOpen || awaitingOutcome) && pollTimedOut" class="text-xs text-warning" data-testid="vl-panel-poll-timeout">
          {{ jobOpen ? T.pollTimeout : T.outcomeTimeout }}
        </p>

        <UAlert
          v-if="errorText && set.state !== 'landerReady'"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="errorText"
          data-testid="vl-panel-error"
          :data-code="set.lastError?.code ?? ''"
        />

        <!-- actions: the buttons follow the set's state; the confirmation follows `confirmDelete` alone (the view
             withdraws it through `voluumPanelSync`, with a reason) -->
        <div v-if="set.state === 'failed' || set.canDelete || confirmDelete" class="flex flex-col gap-2">
          <div class="flex flex-wrap gap-2">
            <UButton
              v-if="set.state === 'failed'"
              :label="T.resume"
              icon="i-lucide-play"
              :loading="resuming"
              :disabled="resuming || jobOpen || deleting"
              data-testid="vl-panel-resume"
              @click="resume"
            />
            <UButton
              v-if="set.canDelete && !confirmDelete"
              :label="T.remove"
              icon="i-lucide-trash-2"
              color="error"
              variant="outline"
              :disabled="resuming || jobOpen || deleting"
              data-testid="vl-panel-delete"
              @click="askDelete"
            />
          </div>
          <div
            v-if="confirmDelete"
            class="flex flex-col gap-2 rounded-lg border border-error/40 bg-error/5 px-4 py-3"
            role="alertdialog"
            aria-label="ยืนยันลบแถวนี้"
          >
            <p class="text-sm text-toned">
              {{ T.removeNote }}
            </p>
            <div class="flex flex-wrap justify-end gap-2">
              <UButton
                :label="T.cancel"
                color="neutral"
                variant="outline"
                size="sm"
                :disabled="deleting"
                data-testid="vl-panel-delete-cancel"
                @click="cancelDelete"
              />
              <UButton
                :label="T.removeConfirm"
                color="error"
                size="sm"
                :loading="deleting"
                data-testid="vl-panel-delete-confirm"
                @click="sendDelete"
              />
            </div>
          </div>
        </div>

        <!-- BUG-153: the refusal of an action lives outside the actions block — the re-read after a 409 may return
             a state that offers no action at all (`creating`, `landerReady`), and the text must still be read -->
        <UAlert
          v-if="refusals.resume"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="T.resumeRefused"
          :description="refusals.resume.message"
          role="alert"
          data-testid="vl-panel-resume-error"
          :data-code="refusals.resume.code"
        />
        <UAlert
          v-if="refusals.delete"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="refusals.delete.message"
          role="alert"
          data-testid="vl-panel-delete-error"
          :data-code="refusals.delete.code"
          :data-origin="refusals.delete.origin"
        />

        <!-- Traffic source -->
        <section :class="CARD" data-testid="vl-panel-ts" :data-state="set.trafficSource?.state ?? ''">
          <div class="flex items-center gap-2">
            <h3 class="min-w-0 flex-1 text-sm font-semibold text-highlighted">
              Traffic source
            </h3>
            <UBadge :color="voluumEntityStateColor(set.trafficSource?.state)" variant="subtle" class="whitespace-nowrap">
              {{ voluumEntityStateText(set.trafficSource?.state) }}
            </UBadge>
          </div>
          <p class="font-medium break-words text-highlighted" data-testid="vl-panel-ts-name">
            {{ set.trafficSource?.name || set.name }}
          </p>
          <p class="text-xs text-muted">
            {{ T.tsDetail }}
          </p>
          <div :class="ROW">
            <span :class="LABEL">Voluum id</span>
            <span class="font-mono text-xs" data-testid="vl-panel-ts-id">{{ voluumIdLast4(set.trafficSource?.voluumId) }}</span>
          </div>
          <p v-if="set.trafficSource?.state === 'pending' && set.trafficSource?.saveSentAt" class="text-xs text-warning">
            กดบันทึกใน Voluum แล้วแต่ยังไม่ได้คำตอบ — “ทำต่อ” จะตรวจในรายการ Voluum ก่อน ไม่สร้างซ้ำ
          </p>
        </section>

        <!-- Lander -->
        <section :class="CARD" data-testid="vl-panel-lander" :data-state="set.lander?.state ?? ''">
          <div class="flex items-center gap-2">
            <h3 class="min-w-0 flex-1 text-sm font-semibold text-highlighted">
              Lander
            </h3>
            <UBadge :color="voluumEntityStateColor(set.lander?.state)" variant="subtle" class="whitespace-nowrap">
              {{ voluumEntityStateText(set.lander?.state) }}
            </UBadge>
          </div>
          <p class="font-medium break-words text-highlighted" data-testid="vl-panel-lander-name">
            {{ landerName }}
          </p>
          <div :class="ROW">
            <span :class="LABEL">Voluum id</span>
            <span class="font-mono text-xs" data-testid="vl-panel-lander-id">{{ voluumIdLast4(set.lander?.voluumId) }}</span>
          </div>

          <div class="flex min-w-0 flex-col gap-1 rounded-md border border-default bg-elevated/40 px-3 py-2">
            <span class="text-xs text-muted">Lander URL<template v-if="landerUrl?.planned"> (ที่จะใช้)</template></span>
            <div class="flex min-w-0 flex-wrap items-center gap-2">
              <code
                class="min-w-0 flex-1 basis-48 font-mono text-xs break-all text-highlighted"
                data-testid="vl-panel-lander-url"
                :data-planned="landerUrl?.planned ? 'true' : 'false'"
              >{{ landerUrl?.url ?? '—' }}</code>
              <UButton
                :label="copiedKey === 'lander' ? T.copied : T.copy"
                :icon="copiedKey === 'lander' ? 'i-lucide-check' : 'i-lucide-copy'"
                color="neutral"
                variant="outline"
                size="xs"
                :disabled="!landerUrl"
                data-testid="vl-panel-lander-url-copy"
                @click="copyText('lander', landerUrl?.url)"
              />
            </div>
          </div>

          <div :class="ROW">
            <span :class="LABEL">Tracking domain</span>
            <span class="min-w-0 font-mono text-xs break-all" data-testid="vl-panel-domain">{{ set.trackingDomain || '—' }}</span>
          </div>

          <div class="flex min-w-0 flex-col gap-1 rounded-md border border-default bg-elevated/40 px-3 py-2">
            <span class="text-xs text-muted">Click URL</span>
            <div class="flex min-w-0 flex-wrap items-center gap-2">
              <code
                class="min-w-0 flex-1 basis-48 font-mono text-xs break-all text-highlighted"
                data-testid="vl-panel-click-url"
              >{{ clickUrl ?? '—' }}</code>
              <UButton
                :label="copiedKey === 'click' ? T.copied : T.copy"
                :icon="copiedKey === 'click' ? 'i-lucide-check' : 'i-lucide-copy'"
                color="neutral"
                variant="outline"
                size="xs"
                :disabled="!clickUrl"
                data-testid="vl-panel-click-url-copy"
                @click="copyText('click', clickUrl)"
              />
            </div>
          </div>

          <p class="text-sm" data-testid="vl-panel-verify" :data-state="verify">
            <span class="text-muted">Verify: </span>
            <span
              class="font-medium"
              :class="verify === 'passed' ? 'text-success' : verify === 'failed' ? 'text-error' : 'text-muted'"
            >{{ VOLUUM_VERIFY_TEXT[verify] }}</span>
          </p>
          <p
            class="text-sm"
            data-testid="vl-panel-script"
            :data-state="set.lander?.scriptMatches === true ? 'match' : set.lander?.scriptMatches === false ? 'mismatch' : 'unknown'"
          >
            <span class="text-muted">Campaign Tracking Script: </span>
            <span
              class="font-medium"
              :class="set.lander?.scriptMatches === true ? 'text-success' : set.lander?.scriptMatches === false ? 'text-error' : 'text-muted'"
            >{{ voluumScriptText(set.lander?.scriptMatches) }}</span>
          </p>
        </section>

        <!-- history -->
        <section :class="CARD" data-testid="vl-panel-events" :data-count="events.length">
          <h3 class="text-sm font-semibold text-highlighted">
            ประวัติ
          </h3>
          <ol v-if="events.length" class="flex flex-col gap-1.5">
            <li
              v-for="(ev, i) in events"
              :key="`${ev.at}-${ev.type}-${i}`"
              class="flex flex-wrap gap-x-3 gap-y-0.5 text-sm"
              data-testid="vl-panel-event"
              :data-type="ev.type"
              :data-at="ev.at"
            >
              <span class="w-28 shrink-0 text-xs leading-5 whitespace-nowrap text-muted">{{ fouralinkDateTime(ev.at) }}</span>
              <span class="min-w-0 flex-1 basis-48 break-words text-toned">{{ voluumEventText(ev, errorContext) }}</span>
            </li>
          </ol>
          <div v-else-if="detailState === 'error'" class="flex flex-wrap items-center gap-2 text-sm text-error" data-testid="vl-panel-events-error">
            <span>โหลดประวัติไม่สำเร็จ</span>
            <UButton
              :label="T.retry"
              icon="i-lucide-rotate-ccw"
              color="neutral"
              variant="outline"
              size="xs"
              data-testid="vl-panel-events-retry"
              @click="emit('reloadDetail', set.id)"
            />
          </div>
          <p v-else-if="detailState === 'loading'" class="flex items-center gap-1.5 text-sm text-muted">
            <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
            กำลังโหลดประวัติ…
          </p>
          <p v-else class="text-sm text-muted">
            ยังไม่มีประวัติ
          </p>
        </section>
      </div>
    </template>

    <template #footer>
      <p class="w-full text-right text-[11px] text-dimmed">
        Apollo ไม่แก้ ไม่ลบ และไม่ archive อะไรใน Voluum · อัปเดตทุก 2 วิ ขณะมีงานทำอยู่
      </p>
    </template>
  </USlideover>
</template>
