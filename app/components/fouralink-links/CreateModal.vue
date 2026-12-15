<script setup lang="ts">
/**
 * FEAT-107 (spec "UI behaviour → Create modal", AC-9, AC-11, AC-13; contract §4 `POST /fouralink-links`, `…/retry`).
 *
 * Phases (`data-phase` on `fl-create-modal`):
 *   - `form`: Workspace (required) + optional alias with the `4alink.info/` prefix (client rule
 *     `^[A-Za-z0-9_-]{1,64}$`) + the "Apollo จะทำให้" box → `POST /fouralink-links` (one request per click, `retry: 0`);
 *   - `progress`: the steps "ขั้น 1/n · กำลังสร้างลิงก์" → "ขั้น 2/n · กำลังวางสคริปต์" (→ "ขั้น 3/3 · กำลังสร้างปุ่มแรก"),
 *     driven by the page's polled view of the row (`state`, `job.step`); closing the modal cancels nothing;
 *   - `done`: `state: ready` and the job completed (FEAT-109: a failed first button still ends here, with its line);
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
 * FEAT-109 (spec "UI behaviour → Create modal", AC-26, AC-27; contract v1 §2, §4.3, §4.4) — three modes:
 *   - `create`: `GET /tracking-domains` on open (non-hidden domains + `templateReady`). "Tracking domain" (required
 *     select, `fl-create-domain`; the admin's last choice from `localStorage` when still offered, else the first) and
 *     "ชื่อปุ่มแรก (ไม่บังคับ)" (`fl-create-button-text`, ≤ 60). The plan box lists four lines and the Click URL of the
 *     chosen domain (`fl-create-click-url`). With no domain or `templateReady: false` the form is replaced by
 *     `fl-create-unready` (GOD: `fl-create-unready-link` → `/settings/tracking-domains`; Admin: "ให้ GOD ตั้งค่าก่อน") and
 *     "สร้างลิงก์" stays disabled. Body `{ workspaceId, alias?, trackingDomain, buttonText }` (`buttonText: null` = no button).
 *     409 `noTrackingDomain` / `voluumTemplateMissing` and 400 `trackingDomainNotListed` → Thai message (`fl-create-error`,
 *     `data-code` = the reason) and the list is read again.
 *   - `retryDomain` (a bound `failed` row with a domain): the domain read-only, the button name editable; body
 *     `{ alias, buttonText }` (both keys always sent).
 *   - `retryLegacy` (a FEAT-107 `failed` row, no domain): as FEAT-107, without the two fields; body `{ alias }`.
 *
 * The page owns the 2 s poll (the job outlives the modal) and hands the latest view of the row back in as `link`.
 */
import * as z from 'zod'
import type { Form, FormSubmitEvent, ModalProps } from '@nuxt/ui'
import type { FouralinkLinkView, FouralinkRetryBody } from '#shared/types/fouralink'
import type { TrackingDomainsResponse, TrackingDomainView } from '#shared/types/tracking-domains'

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
  /** Addition B: the switch as the page read it from `GET /tracking-domains` (a failed read = off) */
  trackingEnabled?: boolean
}>()

const emit = defineEmits<{
  /** 202 of create / retry: the page upserts the view, follows its job and passes it back as `link` */
  requested: [view: FouralinkLinkView]
  /** Addition B: the switch as `GET /tracking-domains` just answered it (the page keeps its own copy) */
  trackingEnabled: [enabled: boolean]
}>()

const open = defineModel<boolean>('open', { default: false })

const V = FOURALINK_VOLUUM_TEXT
const auth = useAuth()
const isGod = computed(() => (auth.admin.value?.roles ?? []).includes('GOD'))
const adminId = computed(() => auth.admin.value?.id ?? null)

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

/** the bound row as the page sees it now */
const boundLink = computed(() => (boundRowId.value && props.link?.id === boundRowId.value ? props.link : null))
type Mode = 'create' | 'retryDomain' | 'retryLegacy'
const mode = computed<Mode>(() => {
  if (!boundRowId.value) return 'create'
  return boundLink.value?.trackingDomain ? 'retryDomain' : 'retryLegacy'
})

const api = useApi()

// ── tracking domains (create mode) ──────────────────────────────────────────────────────────────────────────────────
/**
 * Addition B: while the switch is off this modal is FEAT-107's (no domain, no button name, no Click URL, no plan box with
 * FEAT-109 lines). `liveEnabled` is what this open's own read of `GET /tracking-domains` said (`null` = not answered:
 * the page's copy decides, a failed read leaves it there); the answer also goes back to the page.
 */
const liveEnabled = ref<boolean | null>(null)
const trackingOn = computed(() => liveEnabled.value ?? props.trackingEnabled === true)
/** domain select + button name + Click URL are part of the form: create while on, or a retry of a row that has a domain */
const showTracking = computed(() => mode.value === 'retryDomain' || (mode.value === 'create' && trackingOn.value))
const domains = ref<TrackingDomainView[]>([])
const templateReady = ref(false)
const domainsState = ref<'idle' | 'loading' | 'error' | 'ready'>('idle')
const domainsError = ref<string | null>(null)
let domainsSeq = 0

async function loadDomains() {
  const s = ++domainsSeq
  domainsState.value = 'loading'
  domainsError.value = null
  try {
    const res = await api<TrackingDomainsResponse>('/tracking-domains', { retry: 0 })
    if (s !== domainsSeq) return
    domains.value = (res.domains ?? []).filter(d => !d.hidden)
    templateReady.value = res.templateReady === true
    liveEnabled.value = trackingEnabledOf(res)
    emit('trackingEnabled', liveEnabled.value)
    domainsState.value = 'ready'
    state.trackingDomain = fouralinkPickDomain(domains.value.map(d => d.domain), state.trackingDomain, fouralinkReadLastDomain(adminId.value))
  } catch (e) {
    if (s !== domainsSeq) return
    domainsState.value = 'error'
    domainsError.value = fouralinkFailure(e, V.domainsLoadFailed).message
  }
}

const domainItems = computed(() => domains.value.map(d => ({ label: d.domain, value: d.domain })))

/** AC-27: no domain to offer or no template saved (create mode only; a retry keeps its row's domain) */
const unreadyReason = computed<'noDomain' | 'noTemplate' | 'both' | null>(() => {
  if (mode.value !== 'create' || !trackingOn.value || domainsState.value !== 'ready') return null
  const noDomain = domains.value.length === 0
  const noTemplate = !templateReady.value
  if (noDomain && noTemplate) return 'both'
  if (noDomain) return 'noDomain'
  if (noTemplate) return 'noTemplate'
  return null
})

function rememberDomain(value: unknown) {
  if (typeof value === 'string' && value) fouralinkWriteLastDomain(adminId.value, value)
}

// ── form ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const modalContent = computed(() => ({
  'data-testid': 'fl-create-modal',
  'data-phase': phase.value,
  'data-mode': boundRowId.value ? 'retry' : 'create',
  'data-retry-kind': mode.value,
  'data-link-id': props.link?.id ?? ''
}) as ModalProps['content'])

function hasControlChar(v: string): boolean {
  for (let i = 0; i < v.length; i++) {
    const c = v.charCodeAt(i)
    if (c < 32 || c === 127) return true
  }
  return false
}

const schema = z.object({
  workspaceId: z.string({ error: 'เลือก workspace' }).regex(/^[a-f0-9]{24}$/i, 'เลือก workspace'),
  alias: z.string().trim().refine(v => v === '' || FOURALINK_ALIAS_RE.test(v), FOURALINK_TEXT.aliasRule),
  trackingDomain: z.string(),
  buttonText: z.string().trim().max(60, V.buttonTooLong).refine(v => !hasControlChar(v), V.buttonControl)
}).superRefine((v, ctx) => {
  if (mode.value === 'create' && trackingOn.value && !v.trackingDomain) ctx.addIssue({ code: 'custom', path: ['trackingDomain'], message: V.domainRequired })
})
type Schema = z.output<typeof schema>

const state = reactive({ workspaceId: '', alias: '', trackingDomain: '', buttonText: '' })
const form = useTemplateRef<Form<Schema>>('form')

watch(() => state.alias, () => {
  delete serverErrors.value.alias
})
watch(() => state.workspaceId, () => {
  delete serverErrors.value.workspaceId
})
watch(() => state.trackingDomain, () => {
  delete serverErrors.value.trackingDomain
})
watch(() => state.buttonText, () => {
  delete serverErrors.value.buttonText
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

/** the domain the plan box and the Click URL speak about */
const planDomain = computed(() => {
  if (mode.value === 'retryDomain') return boundLink.value?.trackingDomain ?? ''
  if (mode.value === 'create') return state.trackingDomain
  return ''
})
const planClickUrl = computed(() => fouralinkClickUrl(planDomain.value))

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
    state.trackingDomain = link.trackingDomain ?? ''
    state.buttonText = link.requestedButtonText ?? ''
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
    state.trackingDomain = ''
    state.buttonText = ''
    liveEnabled.value = null
    void loadDomains()
  }
}

watch(open, (isOpen) => {
  if (isOpen) reset()
  else domainsSeq++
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
    state.trackingDomain = link.trackingDomain ?? state.trackingDomain
    state.buttonText = link.requestedButtonText ?? state.buttonText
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

const stepTotal = computed<2 | 3>(() => (props.link ? fouralinkCreateStepTotal(props.link) : 2))
const currentStep = computed<FouralinkCreateStepN>(() => (props.link ? fouralinkCreateStep(props.link) : 1))
type StepState = 'todo' | 'active' | 'done' | 'failed'
const steps = computed<{ n: FouralinkCreateStepN, label: string, state: StepState }[]>(() => {
  const inProgress = phase.value === 'progress'
  const cur = currentStep.value
  const s1: StepState = inProgress && cur === 1 ? 'active' : 'done'
  let s2: StepState = 'todo'
  if (phase.value === 'done') s2 = 'done'
  else if (phase.value === 'partial') s2 = 'failed'
  else if (inProgress && cur === 2) s2 = 'active'
  else if (inProgress && cur > 2) s2 = 'done'
  const withDomain = !!props.link?.trackingDomain
  const list: { n: FouralinkCreateStepN, label: string, state: StepState }[] = [
    { n: 1, label: 'สร้าง bio link เปล่าในบัญชีกลาง', state: s1 },
    { n: 2, label: withDomain ? V.stepScriptBoth : 'วางสคริปต์ ClickButton ในช่อง Custom JS', state: s2 }
  ]
  if (stepTotal.value === 3) {
    let s3: StepState = 'todo'
    if (props.link?.firstButtonFailed && (phase.value === 'done' || phase.value === 'partial')) s3 = 'failed'
    else if (phase.value === 'done') s3 = 'done'
    else if (inProgress && cur === 3) s3 = 'active'
    const text = props.link?.requestedButtonText
    list.push({ n: 3, label: text ? `สร้างปุ่มแรก "${text}" ปลายทาง Click URL` : V.stepButton, state: s3 })
  }
  return list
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

const progressTitle = computed(() => fouralinkCreateStepText(currentStep.value, stepTotal.value))
const progressDetail = computed(() => fouralinkJobProgressText(props.link?.job))

// ── submit ───────────────────────────────────────────────────────────────────────────────────────────────────────────
/** FEAT-109: the request was refused because the domain list / template changed meanwhile → read the list again */
const DOMAIN_REASONS = new Set(['noTrackingDomain', 'voluumTemplateMissing', 'trackingDomainNotListed', 'trackingDisabled'])

function showRequestError(e: unknown) {
  const failure = fouralinkFailure(e, boundRowId.value ? 'สั่งลองใหม่ไม่สำเร็จ' : 'สร้างลิงก์ไม่สำเร็จ')
  const { status, body } = failure
  formErrorCode.value = body?.reason ?? body?.error ?? ''
  if (body?.reason && DOMAIN_REASONS.has(body.reason)) {
    formError.value = failure.message
    if (mode.value === 'create') void loadDomains()
    return
  }
  if (status === 409 && body?.reason === 'aliasTaken') {
    serverErrors.value = { alias: FOURALINK_TEXT.aliasTaken }
    formError.value = null
    return
  }
  if (status === 400 && body?.issues?.length && !body.reason) {
    const next: Record<string, string> = {}
    const other: string[] = []
    for (const issue of body.issues) {
      if (['alias', 'workspaceId', 'trackingDomain', 'buttonText'].includes(issue.path)) next[issue.path] = issue.message
      else other.push(issue.path ? `${issue.path}: ${issue.message}` : issue.message)
    }
    serverErrors.value = next
    formError.value = other.length ? other.join(' · ') : null
    return
  }
  if (status === 404 && boundRowId.value) {
    // the failed row is gone (removed elsewhere / out of scope): the next submit creates a new one
    boundRowId.value = null
    void loadDomains()
  }
  formError.value = failure.message
}

async function onSubmit(event: FormSubmitEvent<Schema>) {
  if (requesting.value || submitDisabled.value) return
  requesting.value = true
  formError.value = null
  formErrorCode.value = ''
  serverErrors.value = {}
  const alias = event.data.alias
  const buttonText = event.data.buttonText || null
  try {
    let view: FouralinkLinkView
    const rowId = boundRowId.value
    if (rowId) {
      const body: FouralinkRetryBody = { alias: alias || null }
      if (mode.value === 'retryDomain') body.buttonText = buttonText
      view = await api<FouralinkLinkView>(`/fouralink-links/${encodeURIComponent(rowId)}/retry`, { method: 'POST', body, retry: 0 })
    } else {
      const on = trackingOn.value
      const body = fouralinkCreateBody({ workspaceId: event.data.workspaceId, alias, trackingOn: on, trackingDomain: event.data.trackingDomain, buttonText })
      view = await api<FouralinkLinkView>('/fouralink-links', { method: 'POST', body, retry: 0 })
      if (on) rememberDomain(event.data.trackingDomain)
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

const submitDisabled = computed(() => {
  if (props.blockedReason || requesting.value) return true
  if (mode.value === 'create' && trackingOn.value) return domainsState.value !== 'ready' || !!unreadyReason.value
  return false
})
const doneLink = computed(() => (phase.value === 'done' || phase.value === 'partial' ? props.link : null))
const doneTitle = computed(() => {
  const l = doneLink.value
  if (l && fouralinkCreateStepTotal(l) === 3 && !l.firstButtonFailed) return 'สร้างลิงก์ วางสคริปต์ และสร้างปุ่มแรกแล้ว'
  return 'สร้างลิงก์และวางสคริปต์แล้ว'
})
const partialDescription = computed(() => {
  const link = doneLink.value
  if (!link || link.state === 'gone') return undefined
  return `${fouralinkErrorText(link.lastError?.code)} · กด "วางสคริปต์อีกครั้ง" ที่แถวของลิงก์นี้`
})

onUnmounted(() => {
  domainsSeq++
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
      <!-- FEAT-109 not ready: no domain to offer or no template saved -->
      <div
        v-if="phase === 'form' && unreadyReason"
        class="flex flex-col gap-4"
      >
        <div
          class="flex flex-col gap-2 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm"
          role="status"
          data-testid="fl-create-unready"
          :data-reason="unreadyReason"
        >
          <p class="flex items-start gap-2 font-semibold text-highlighted">
            <UIcon name="i-lucide-settings-2" class="mt-0.5 size-4 shrink-0 text-warning" />
            {{ V.unreadyTitle }}
          </p>
          <ul class="list-inside list-disc text-toned">
            <li v-if="unreadyReason !== 'noTemplate'">
              {{ V.unreadyNoDomain }}
            </li>
            <li v-if="unreadyReason !== 'noDomain'">
              {{ V.unreadyNoTemplate }}
            </li>
          </ul>
          <ULink
            v-if="isGod"
            to="/settings/tracking-domains"
            class="self-start font-medium text-primary hover:underline"
            data-testid="fl-create-unready-link"
            @click="open = false"
          >
            {{ V.unreadyGodLink }}
          </ULink>
          <p v-else class="text-muted" data-testid="fl-create-unready-admin">
            {{ V.unreadyAdmin }}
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

        <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <UButton
            label="ยกเลิก"
            color="neutral"
            variant="outline"
            class="justify-center"
            data-testid="fl-create-cancel"
            @click="open = false"
          />
          <UButton
            label="สร้างลิงก์"
            class="justify-center"
            disabled
            data-testid="fl-create-submit"
          />
        </div>
      </div>

      <!-- form -->
      <UForm
        v-else-if="phase === 'form'"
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

        <!-- FEAT-109: tracking domain -->
        <UFormField
          v-if="showTracking"
          :label="V.domainLabel"
          name="trackingDomain"
          :required="mode === 'create'"
          :error="serverErrors['trackingDomain']"
        >
          <UInput
            v-if="mode === 'retryDomain'"
            :model-value="boundLink?.trackingDomain ?? ''"
            class="w-full"
            size="lg"
            readonly
            disabled
            icon="i-lucide-lock"
            data-testid="fl-create-domain"
            data-locked="true"
          />
          <template v-else>
            <USelect
              v-model="state.trackingDomain"
              :items="domainItems"
              :placeholder="domainsState === 'loading' ? V.domainsLoading : V.domainPlaceholder"
              class="w-full"
              size="lg"
              :loading="domainsState === 'loading'"
              :disabled="requesting || domainsState !== 'ready'"
              data-testid="fl-create-domain"
              data-locked="false"
              :data-load="domainsState"
              @update:model-value="rememberDomain"
            />
            <div
              v-if="domainsState === 'error'"
              class="mt-2 flex flex-wrap items-center gap-2 text-xs text-error"
              data-testid="fl-create-domains-error"
            >
              <span class="min-w-0 break-words">{{ domainsError }}</span>
              <UButton
                label="ลองใหม่"
                icon="i-lucide-rotate-ccw"
                color="neutral"
                variant="outline"
                size="xs"
                data-testid="fl-create-domains-retry"
                @click="loadDomains"
              />
            </div>
          </template>
          <p class="mt-2 text-xs text-muted" data-testid="fl-create-domain-hint">
            {{ mode === 'retryDomain' ? `${V.domainLocked} · ` : '' }}{{ V.domainHint }}
          </p>
          <template #error="{ error: e }">
            <span v-if="e" data-testid="fl-create-domain-error">{{ e }}</span>
          </template>
        </UFormField>

        <!-- FEAT-109: first button -->
        <UFormField
          v-if="showTracking"
          name="buttonText"
          :error="serverErrors['buttonText']"
        >
          <template #label>
            {{ V.buttonLabel }} <span class="font-normal text-muted">{{ V.buttonOptional }}</span>
          </template>
          <UInput
            v-model="state.buttonText"
            class="w-full"
            size="lg"
            :placeholder="V.buttonPlaceholder"
            autocomplete="off"
            :disabled="requesting"
            data-testid="fl-create-button-text"
          />
          <p class="mt-2 text-xs text-muted" data-testid="fl-create-button-hint">
            {{ V.buttonHint }}
          </p>
          <template #error="{ error: e }">
            <span v-if="e" data-testid="fl-create-button-text-error">{{ e }}</span>
          </template>
        </UFormField>

        <div
          class="flex flex-col gap-1.5 rounded-lg border border-default bg-elevated/40 px-4 py-3 text-sm"
          :data-testid="mode === 'create' && !trackingOn ? 'fl-create-plan-legacy' : 'fl-create-plan'"
          :data-domain="planDomain"
        >
          <p class="font-semibold text-highlighted">
            {{ V.planTitle }}
          </p>
          <p class="text-toned">
            {{ V.plan1 }}
          </p>
          <p class="text-toned">
            {{ V.plan2 }}
          </p>
          <template v-if="showTracking">
            <p class="break-words text-toned">
              {{ V.plan3 }} <span class="font-mono text-highlighted">{{ planDomain || '—' }}</span>
            </p>
            <p class="text-toned">
              {{ V.plan4 }}
            </p>
            <p
              class="font-mono text-xs break-all text-primary"
              data-testid="fl-create-click-url"
              :data-url="planClickUrl ?? ''"
            >
              {{ planClickUrl ?? '—' }}
            </p>
          </template>
          <p class="text-xs text-muted">
            {{ V.planNote }}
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
        <ol
          class="flex flex-col gap-2"
          aria-label="ขั้นตอน"
          data-testid="fl-create-steps"
          :data-total="stepTotal"
        >
          <li
            v-for="s in steps"
            :key="s.n"
            class="flex items-start gap-2 text-sm"
            :aria-current="s.state === 'active' ? 'step' : undefined"
            :data-testid="`fl-create-step-${s.n}`"
            :data-state="s.state"
          >
            <UIcon :name="STEP_ICON[s.state]" class="mt-0.5 size-4 shrink-0" :class="STEP_CLASS[s.state]" />
            <span class="min-w-0 break-words" :class="s.state === 'todo' ? 'text-muted' : 'text-highlighted'">ขั้น {{ s.n }}/{{ stepTotal }} · {{ s.label }}</span>
          </li>
        </ol>

        <div
          v-if="phase === 'progress'"
          class="flex flex-col gap-1 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3"
          role="status"
          data-testid="fl-create-progress"
          :data-step="currentStep"
          :data-total="stepTotal"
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
            {{ doneTitle }}
          </p>
          <p class="text-sm break-all text-toned" data-testid="fl-create-done-url">
            {{ fouralinkDisplayUrl(doneLink) }}
          </p>
          <p
            v-if="fouralinkRowClickUrl(doneLink)"
            class="font-mono text-xs break-all text-muted"
            data-testid="fl-create-done-click-url"
          >
            Click URL: {{ fouralinkRowClickUrl(doneLink) }}
          </p>
          <p
            v-if="doneLink.firstButtonFailed"
            class="flex items-start gap-1.5 text-sm text-warning"
            data-testid="fl-create-first-button-failed"
          >
            <UIcon name="i-lucide-triangle-alert" class="mt-0.5 size-4 shrink-0" />
            {{ V.firstButtonFailed }}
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
