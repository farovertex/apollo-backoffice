<script setup lang="ts">
/**
 * FEAT-107 (spec "UI behaviour → Create modal", AC-9, AC-11, AC-13; contract §4 `POST /fouralink-links`, `…/retry`).
 *
 * Phases (`data-phase` on `fl-create-modal`):
 *   - `form`: Workspace (required) + optional alias with the `4alink.info/` prefix (client rule
 *     `^[A-Za-z0-9_-]{1,64}$`) + the "Apollo จะทำให้" box → `POST /fouralink-links` (one request per click, `retry: 0`);
 *   - `progress`: the two steps "ขั้น 1/2 · กำลังสร้างลิงก์" → "ขั้น 2/2 · กำลังวางสคริปต์", driven by the page's polled view
 *     of the row (`state`, `job.step`); closing the modal cancels nothing (the row keeps its badge);
 *   - `done`: `state: ready` and the job completed;
 *   - `partial`: step 1 done but step 2 failed (`scriptPending` + `lastError`) — the row offers "วางสคริปต์อีกครั้ง".
 *     Only for a row with a `linkId` (review R4).
 *
 * Review R4: a `failed|cancelled` job whose outcome the API has not written yet (`fouralinkLinkAwaitsOutcome`: row still
 * `creating`, or `lastError` not from this job) keeps the modal in `progress` ("งานจบแล้ว กำลังรอผลล่าสุด",
 * `fl-create-progress[data-awaiting-outcome=true]`); the decision is taken on the view that shows the outcome. If the
 * page's wait for it runs out, the modal stays in `progress` with `fl-create-poll-timeout`.
 *
 * A failed step 1 (`state: failed`) returns to `form` with the Thai error — `fouralinkAliasTaken` / 409 `aliasTaken` /
 * `fouralinkAliasRejected` inline under the alias — and from then on the modal is bound to that row: the next submit is
 * `POST /fouralink-links/:id/retry` with `{ alias }` (key always sent, `null` = let 4alink pick) for the **same row**, so
 * no second row appears (AC-11). Opened from a failed row's "ลองใหม่" it starts bound to that row. The workspace of a
 * bound row cannot change (the retry keeps it), so the select is locked then.
 *
 * The page owns the 2 s poll (the job outlives the modal) and hands the latest view of the row back in as `link`.
 */
import * as z from 'zod'
import type { Form, FormSubmitEvent, ModalProps } from '@nuxt/ui'
import type { FouralinkCreateBody, FouralinkLinkView, FouralinkRetryBody } from '#shared/types/fouralink'

const props = defineProps<{
  /** the workspaces the caller can access (`GET /workspaces`) */
  workspaces: { id: string, name: string }[]
  /** preselected workspace for a new link */
  defaultWorkspaceId: string
  /** the page's latest view of the row this modal follows (after the 202) or retries (opened from "ลองใหม่") */
  link: FouralinkLinkView | null
  /** opened from a failed row: bound to `link` from the start */
  retryMode: boolean
  /** "+ สร้างลิงก์" is blocked by the account (409 `accountNotReady` would follow) */
  blockedReason: string | null
  /** the page's 15 min follow-up of this row gave up */
  pollTimedOut: boolean
}>()

const emit = defineEmits<{
  /** 202 of create / retry: the page upserts the view, follows its job and passes it back as `link` */
  requested: [view: FouralinkLinkView]
}>()

const open = defineModel<boolean>('open', { default: false })

type Phase = 'form' | 'progress' | 'done' | 'partial'
const phase = ref<Phase>('form')
/** the failed row the next submit retries; `null` = the next submit creates a new row */
const boundRowId = ref<string | null>(null)
/** the job this modal ordered; `null` = nothing ordered since the form was shown */
const orderedJobId = ref<string | null>(null)
const requesting = ref(false)
const formError = ref<string | null>(null)
const formErrorCode = ref<string>('')
const serverErrors = ref<Record<string, string>>({})

const modalContent = computed(() => ({
  'data-testid': 'fl-create-modal',
  'data-phase': phase.value,
  'data-mode': boundRowId.value ? 'retry' : 'create',
  'data-link-id': props.link?.id ?? ''
}) as ModalProps['content'])

const api = useApi()

const schema = z.object({
  workspaceId: z.string({ error: 'เลือก workspace' }).regex(/^[a-f0-9]{24}$/i, 'เลือก workspace'),
  alias: z.string().trim().refine(v => v === '' || FOURALINK_ALIAS_RE.test(v), FOURALINK_TEXT.aliasRule)
})
type Schema = z.output<typeof schema>

const state = reactive({ workspaceId: '', alias: '' })
const form = useTemplateRef<Form<Schema>>('form')

watch(() => state.alias, () => {
  delete serverErrors.value.alias
})
watch(() => state.workspaceId, () => {
  delete serverErrors.value.workspaceId
})

const workspaceItems = computed(() => {
  const items = props.workspaces.map(w => ({ label: w.name, value: w.id }))
  // a bound row's workspace may be one the list does not carry (request failed): still show its name
  const link = props.link
  if (boundRowId.value && link && !items.some(i => i.value === link.workspaceId)) {
    items.unshift({ label: link.workspaceName ?? link.workspaceId, value: link.workspaceId })
  }
  return items
})

function showJobFailure(view: FouralinkLinkView) {
  const code = view.lastError?.code ?? ''
  formErrorCode.value = code
  if (view.job?.status === 'cancelled' && !code) {
    formError.value = 'งานถูกยกเลิก ลองใหม่อีกครั้ง'
    return
  }
  if (code === 'fouralinkAliasTaken' || code === 'fouralinkAliasRejected') {
    serverErrors.value = { alias: code === 'fouralinkAliasTaken' ? FOURALINK_TEXT.aliasTaken : fouralinkErrorText(code) }
    formError.value = null
    return
  }
  formError.value = fouralinkErrorText(code)
}

function reset() {
  phase.value = 'form'
  orderedJobId.value = null
  requesting.value = false
  formError.value = null
  formErrorCode.value = ''
  serverErrors.value = {}
  form.value?.clear()
  const link = props.link
  if (props.retryMode && link && link.state === 'failed') {
    boundRowId.value = link.id
    state.workspaceId = link.workspaceId
    state.alias = link.requestedAlias ?? ''
    showJobFailure(link)
    // the alias watcher would drop the inline error set above on the next tick: keep it
    const keep = { ...serverErrors.value }
    void nextTick(() => {
      serverErrors.value = keep
    })
  } else {
    boundRowId.value = null
    const ids = props.workspaces.map(w => w.id)
    state.workspaceId = ids.includes(props.defaultWorkspaceId) ? props.defaultWorkspaceId : (ids[0] ?? '')
    state.alias = ''
  }
}

watch(open, (isOpen) => {
  if (isOpen) reset()
})

/**
 * the job of `link` is over and its outcome is visible: done / back to the form with the error / partial.
 * `partial` only for a row that has a `linkId` (something exists in 4alink); a row without one is a failed create.
 */
function settle(link: FouralinkLinkView) {
  if (link.state === 'ready') {
    phase.value = 'done'
    return
  }
  if (link.state === 'failed' || !link.linkId) {
    boundRowId.value = link.state === 'failed' ? link.id : null
    phase.value = 'form'
    showJobFailure(link)
    return
  }
  // scriptPending (step 2 failed) or gone, with a linkId
  phase.value = 'partial'
}

const awaitingOutcome = computed(() => !!props.link && fouralinkLinkAwaitsOutcome(props.link))

// ── follow the ordered job through the page's view ──────────────────────────────────────────────────────────────────
watch(
  () => [props.link?.id, props.link?.state, props.link?.job?.id, props.link?.job?.status, props.link?.lastError?.at] as const,
  () => {
    if (!open.value || phase.value !== 'progress' || !orderedJobId.value) return
    const link = props.link
    if (!link) {
      // removed meanwhile (the page got a 404)
      phase.value = 'form'
      boundRowId.value = null
      orderedJobId.value = null
      formError.value = 'ไม่พบรายการนี้แล้ว อาจถูกลบออกจากรายการไปแล้ว'
      return
    }
    if (link.job && link.job.id !== orderedJobId.value) return
    if (fouralinkJobIsOpen(link.job)) return
    // R4: the job ended but its failure is not written yet — wait for the view that shows it
    if (fouralinkLinkAwaitsOutcome(link)) return
    orderedJobId.value = null
    settle(link)
  }
)

const currentStep = computed<1 | 2>(() => (props.link ? fouralinkCreateStep(props.link) : 1))
type StepState = 'todo' | 'active' | 'done' | 'failed'
const steps = computed<{ n: 1 | 2, label: string, state: StepState }[]>(() => {
  const s1: StepState = phase.value === 'progress' ? (currentStep.value === 1 ? 'active' : 'done') : 'done'
  let s2: StepState = 'todo'
  if (phase.value === 'done') s2 = 'done'
  else if (phase.value === 'partial') s2 = 'failed'
  else if (phase.value === 'progress' && currentStep.value === 2) s2 = 'active'
  return [
    { n: 1, label: 'สร้าง bio link เปล่าในบัญชีกลาง', state: s1 },
    { n: 2, label: 'วางสคริปต์ ClickButton ในช่อง Custom JS', state: s2 }
  ]
})
const STEP_ICON: Record<StepState, string> = {
  todo: 'i-lucide-circle',
  active: 'i-lucide-loader-circle',
  done: 'i-lucide-circle-check',
  failed: 'i-lucide-circle-x'
}
const STEP_CLASS: Record<StepState, string> = {
  todo: 'text-dimmed',
  active: 'animate-spin text-primary',
  done: 'text-success',
  failed: 'text-error'
}

const progressTitle = computed(() => fouralinkCreateStepText(currentStep.value))
const progressDetail = computed(() => fouralinkJobProgressText(props.link?.job))

// ── submit ───────────────────────────────────────────────────────────────────────────────────────────────────────────
function showRequestError(e: unknown) {
  const failure = fouralinkFailure(e, boundRowId.value ? 'สั่งลองใหม่ไม่สำเร็จ' : 'สร้างลิงก์ไม่สำเร็จ')
  const { status, body } = failure
  formErrorCode.value = body?.reason ?? body?.error ?? ''
  if (status === 409 && body?.reason === 'aliasTaken') {
    serverErrors.value = { alias: FOURALINK_TEXT.aliasTaken }
    formError.value = null
    return
  }
  if (status === 400 && body?.issues?.length) {
    const next: Record<string, string> = {}
    const other: string[] = []
    for (const issue of body.issues) {
      if (issue.path === 'alias' || issue.path === 'workspaceId') next[issue.path] = issue.message
      else other.push(issue.path ? `${issue.path}: ${issue.message}` : issue.message)
    }
    serverErrors.value = next
    formError.value = other.length ? other.join(' · ') : null
    return
  }
  if (status === 404 && boundRowId.value) {
    // the failed row is gone (removed elsewhere / out of scope): the next submit creates a new one
    boundRowId.value = null
  }
  formError.value = failure.message
}

async function onSubmit(event: FormSubmitEvent<Schema>) {
  if (requesting.value) return
  requesting.value = true
  formError.value = null
  formErrorCode.value = ''
  serverErrors.value = {}
  const alias = event.data.alias
  try {
    let view: FouralinkLinkView
    const rowId = boundRowId.value
    if (rowId) {
      const body: FouralinkRetryBody = { alias: alias || null }
      view = await api<FouralinkLinkView>(`/fouralink-links/${encodeURIComponent(rowId)}/retry`, { method: 'POST', body, retry: 0 })
    } else {
      const body: FouralinkCreateBody = { workspaceId: event.data.workspaceId }
      if (alias) body.alias = alias
      view = await api<FouralinkLinkView>('/fouralink-links', { method: 'POST', body, retry: 0 })
    }
    boundRowId.value = view.id
    emit('requested', view)
    if (fouralinkJobIsOpen(view.job) || fouralinkLinkAwaitsOutcome(view)) {
      orderedJobId.value = view.job?.id ?? null
      phase.value = 'progress'
    } else {
      settle(view)
    }
  } catch (e) {
    showRequestError(e)
  } finally {
    requesting.value = false
  }
}

const submitDisabled = computed(() => !!props.blockedReason || requesting.value)
const doneLink = computed(() => (phase.value === 'done' || phase.value === 'partial' ? props.link : null))
const partialDescription = computed(() => {
  const link = doneLink.value
  if (!link || link.state === 'gone') return undefined
  return `${fouralinkErrorText(link.lastError?.code)} · กด "วางสคริปต์อีกครั้ง" ที่แถวของลิงก์นี้`
})
</script>

<template>
  <UModal
    v-model:open="open"
    title="สร้างลิงก์ 4alink"
    :description="boundRowId ? 'ลองใหม่กับรายการเดิม (ไม่สร้างแถวซ้ำ)' : 'Apollo สร้าง bio link ในบัญชีกลางแล้ววางสคริปต์ ClickButton ให้'"
    :dismissible="!requesting"
    :close="!requesting"
    :ui="{ content: 'max-w-lg', title: 'wrap-anywhere', description: 'wrap-anywhere' }"
    :content="modalContent"
  >
    <template #body>
      <!-- form -->
      <UForm
        v-if="phase === 'form'"
        ref="form"
        :schema="schema"
        :state="state"
        :validate-on="['input']"
        class="flex flex-col gap-4"
        data-testid="fl-create-form"
        @submit="onSubmit"
      >
        <UFormField
          label="Workspace"
          name="workspaceId"
          required
          :error="serverErrors['workspaceId']"
          :hint="boundRowId ? 'workspace เดิมของรายการนี้' : undefined"
        >
          <USelect
            v-model="state.workspaceId"
            :items="workspaceItems"
            placeholder="เลือก workspace"
            class="w-full"
            size="lg"
            :disabled="requesting || !!boundRowId"
            data-testid="fl-create-workspace"
          />
        </UFormField>

        <UFormField
          name="alias"
          :error="serverErrors['alias']"
        >
          <template #label>
            ชื่อ URL ย่อ <span class="font-normal text-muted">(ไม่บังคับ)</span>
          </template>
          <UFieldGroup class="w-full" size="lg">
            <UBadge
              color="neutral"
              variant="outline"
              label="4alink.info/"
              class="shrink-0"
            />
            <UInput
              v-model="state.alias"
              class="w-full min-w-0"
              placeholder="เช่น summer-01"
              autocomplete="off"
              spellcheck="false"
              :disabled="requesting"
              data-testid="fl-create-alias"
            />
          </UFieldGroup>
          <!-- not `help`: UFormField drops `help` whenever an `#error` slot exists -->
          <p class="mt-2 text-xs text-muted" data-testid="fl-create-alias-hint">
            {{ FOURALINK_TEXT.aliasHint }}
          </p>
          <template #error="{ error: e }">
            <span v-if="e" data-testid="fl-create-alias-error">{{ e }}</span>
          </template>
        </UFormField>

        <div class="flex flex-col gap-1.5 rounded-lg border border-default bg-elevated/40 px-4 py-3 text-sm" data-testid="fl-create-plan">
          <p class="font-semibold text-highlighted">
            Apollo จะทำให้
          </p>
          <p class="text-toned">
            1. สร้าง bio link เปล่าในบัญชีกลาง
          </p>
          <p class="text-toned">
            2. วางสคริปต์ ClickButton ในช่อง Custom JS
          </p>
          <p class="text-xs text-muted">
            ปุ่ม ธีม และค่าอื่น ไปตั้งเองใน 4alink · ยังไม่ผูก pixel ในขั้นนี้
          </p>
        </div>

        <UAlert
          v-if="formError"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="formError"
          role="alert"
          data-testid="fl-create-error"
          :data-code="formErrorCode"
        />
        <p v-if="blockedReason" class="text-sm text-warning" data-testid="fl-create-blocked">
          {{ blockedReason }}
        </p>

        <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <UButton
            label="ยกเลิก"
            color="neutral"
            variant="outline"
            class="justify-center"
            :disabled="requesting"
            data-testid="fl-create-cancel"
            @click="open = false"
          />
          <UButton
            type="submit"
            :label="boundRowId ? 'ลองใหม่' : 'สร้างลิงก์'"
            class="justify-center"
            :loading="requesting"
            :disabled="submitDisabled"
            data-testid="fl-create-submit"
          />
        </div>
      </UForm>

      <!-- progress / done / partial -->
      <div v-else class="flex flex-col gap-4">
        <ol class="flex flex-col gap-2" aria-label="ขั้นตอน" data-testid="fl-create-steps">
          <li
            v-for="s in steps"
            :key="s.n"
            class="flex items-start gap-2 text-sm"
            :aria-current="s.state === 'active' ? 'step' : undefined"
            :data-testid="`fl-create-step-${s.n}`"
            :data-state="s.state"
          >
            <UIcon :name="STEP_ICON[s.state]" class="mt-0.5 size-4 shrink-0" :class="STEP_CLASS[s.state]" />
            <span :class="s.state === 'todo' ? 'text-muted' : 'text-highlighted'">ขั้น {{ s.n }}/2 · {{ s.label }}</span>
          </li>
        </ol>

        <div
          v-if="phase === 'progress'"
          class="flex flex-col gap-1 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3"
          role="status"
          data-testid="fl-create-progress"
          :data-step="currentStep"
          :data-job-status="link?.job?.status ?? ''"
          :data-job-step="link?.job?.step ?? ''"
          :data-awaiting-outcome="awaitingOutcome ? 'true' : 'false'"
        >
          <p class="font-semibold text-highlighted">
            {{ progressTitle }}
          </p>
          <p class="text-sm text-muted">
            {{ progressDetail }}
          </p>
          <p class="text-xs text-dimmed">
            ปิดหน้าต่างนี้ได้ งานยังทำต่อ และแถวในรายการจะอัปเดตเอง
          </p>
        </div>
        <UAlert
          v-if="phase === 'progress' && pollTimedOut"
          color="warning"
          variant="subtle"
          icon="i-lucide-clock-alert"
          :title="awaitingOutcome ? FOURALINK_TEXT.outcomeTimeout : FOURALINK_TEXT.pollTimeout"
          data-testid="fl-create-poll-timeout"
        />

        <div
          v-if="phase === 'done' && doneLink"
          class="flex flex-col gap-2 rounded-lg border border-success/30 bg-success/5 px-4 py-3"
          data-testid="fl-create-done"
        >
          <p class="font-semibold text-highlighted">
            สร้างลิงก์และวางสคริปต์แล้ว
          </p>
          <p class="text-sm break-all text-toned" data-testid="fl-create-done-url">
            {{ fouralinkDisplayUrl(doneLink) }}
          </p>
          <p class="text-xs text-muted">
            เพิ่มปุ่ม ธีม และค่าอื่นต่อเองใน 4alink แล้วกด "รีเฟรช" ที่แถวเพื่ออ่านค่ากลับ
          </p>
        </div>

        <UAlert
          v-if="phase === 'partial' && doneLink"
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="doneLink.state === 'gone' ? FOURALINK_TEXT.gone : 'สร้างลิงก์แล้ว แต่ยังวางสคริปต์ไม่สำเร็จ'"
          :description="partialDescription"
          data-testid="fl-create-partial"
          :data-code="doneLink.lastError?.code ?? ''"
        />

        <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <UButton
            v-if="doneLink && fouralinkSafeHref(doneLink.editUrl)"
            label="เปิดใน 4alink"
            icon="i-lucide-external-link"
            color="neutral"
            variant="outline"
            class="justify-center"
            :to="fouralinkSafeHref(doneLink.editUrl)"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="fl-create-open"
          />
          <UButton
            :label="phase === 'progress' ? 'ปิด (งานยังทำต่อ)' : 'ปิด'"
            :color="phase === 'progress' ? 'neutral' : 'primary'"
            :variant="phase === 'progress' ? 'subtle' : 'solid'"
            class="justify-center"
            data-testid="fl-create-close"
            @click="open = false"
          />
        </div>
      </div>
    </template>
  </UModal>
</template>
