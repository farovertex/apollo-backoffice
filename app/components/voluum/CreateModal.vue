<script setup lang="ts">
/**
 * FEAT-110 (spec "UI behaviour → + สร้างชุด Voluum", AC-32, AC-33; contract §4 `GET /tracking-sets/usable-links`,
 * `POST /tracking-sets`).
 *
 * On every open: `GET /tracking-sets/usable-links` → "ลิงก์ 4alink" (`vl-create-link`, label
 * `4alink.info/<alias> · <workspace>`; the first link that is ready is preselected). Under it the link's tracking domain
 * (`vl-create-link-domain`) and its readiness line (`vl-create-link-ready[data-state]`: ready / voluumScriptNotPlaced /
 * noClickButton, from the link's last snapshot in the API's order). "ชื่อชุด" (`vl-create-name`) follows the contract
 * rule on the client (`voluumNameError`, shown on input and on submit — before any request). The plan box
 * (`vl-create-plan`) names the Voluum workspace, the traffic source and the lander `Global - <name>`.
 *
 * "สร้างชุด" is disabled with a reason while the account is not `connected` (`vl-create-blocked`) and while the chosen
 * link is not ready (its red readiness line). One `POST` per click (`retry: 0`); a refusal stays in the modal as its
 * Thai text (`vl-create-error[data-code]`) and nothing typed is lost; a refusal about the link re-reads the link list
 * (the choice is kept while the link is still offered), one about the account / switch asks the page to re-read the
 * account. The 202 view goes to the page (new row `creating`, followed by the poll) and the modal closes.
 */
import * as z from 'zod'
import type { Form, FormSubmitEvent, ModalProps } from '@nuxt/ui'
import type { TrackingSetCreateBody, TrackingSetView, VoluumAccountView, VoluumUsableLink, VoluumUsableLinksResponse } from '#shared/types/voluum'

const props = defineProps<{
  account: VoluumAccountView | null
}>()

const emit = defineEmits<{
  created: [view: TrackingSetView]
  /** a refusal about the account or the tracking switch: the page re-reads `GET /voluum-account` */
  accountStale: []
}>()

const open = defineModel<boolean>('open', { default: false })

const api = useApi()
const T = VOLUUM_TEXT

// ── usable links ────────────────────────────────────────────────────────────────────────────────────────────────────
const links = ref<VoluumUsableLink[]>([])
const linksState = ref<'idle' | 'loading' | 'error' | 'ready'>('idle')
const linksError = ref<string | null>(null)
let linksSeq = 0

/**
 * `initial` (on open): preselect the first ready link. A re-read after a refusal keeps the choice while the link is
 * still offered and otherwise clears it — never silently switches to another link.
 */
async function loadLinks(initial = false) {
  const s = ++linksSeq
  linksState.value = 'loading'
  linksError.value = null
  try {
    const res = await api<VoluumUsableLinksResponse>('/tracking-sets/usable-links', { retry: 0 })
    if (s !== linksSeq) return
    links.value = res.links ?? []
    linksState.value = 'ready'
    if (!links.value.some(l => l.id === state.linkId)) {
      const first = initial || !state.linkId ? (links.value.find(l => voluumLinkReadiness(l) === 'ready') ?? links.value[0]) : undefined
      state.linkId = first?.id ?? ''
    }
  } catch (e) {
    if (s !== linksSeq) return
    linksState.value = 'error'
    linksError.value = voluumFailure(e, T.linksLoadFailed).message
  }
}

const linkItems = computed(() => links.value.map(l => ({ label: voluumUsableLinkLabel(l), value: l.id })))
const selected = computed(() => links.value.find(l => l.id === state.linkId) ?? null)
const readiness = computed(() => (selected.value ? voluumLinkReadiness(selected.value) : null))

// ── form ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const schema = z.object({
  linkId: z.string({ error: 'เลือกลิงก์ 4alink' }).min(1, 'เลือกลิงก์ 4alink'),
  name: z.string().superRefine((v, ctx) => {
    const message = voluumNameError(v)
    if (message) ctx.addIssue({ code: 'custom', message })
  })
})
type Schema = z.output<typeof schema>

const state = reactive({ linkId: '', name: '' })
const form = useTemplateRef<Form<Schema>>('form')
const requesting = ref(false)
const formError = ref<string | null>(null)
const formErrorCode = ref('')

const normalizedName = computed(() => voluumNormalizeName(state.name))
const planName = computed(() => normalizedName.value || T.nameLabel)
const voluumWorkspace = computed(() => props.account?.voluumWorkspace || VOLUUM_DEFAULT_WORKSPACE)
const blockedReason = computed(() => voluumCreateBlockedReason(props.account))

const modalContent = computed(() => ({
  'data-testid': 'vl-create-modal',
  'data-links': linksState.value,
  'data-blocked': blockedReason.value ? 'true' : 'false'
}) as ModalProps['content'])

const submitDisabled = computed(() => {
  if (requesting.value || !!blockedReason.value) return true
  if (linksState.value !== 'ready' || !links.value.length) return true
  return !!selected.value && readiness.value !== 'ready'
})

watch(open, (isOpen) => {
  if (isOpen) {
    state.linkId = ''
    state.name = ''
    requesting.value = false
    formError.value = null
    formErrorCode.value = ''
    form.value?.clear()
    links.value = []
    void loadLinks(true)
  } else {
    linksSeq++
  }
})

/** refusals that mean the link list changed under the modal */
const LINK_REASONS = new Set(['linkNotReady', 'noTrackingDomain', 'voluumScriptNotPlaced', 'noClickButton', 'linkHasSet'])
/** refusals about the account or the tracking switch */
const ACCOUNT_REASONS = new Set(['trackingDisabled', 'accountNotReady', 'profileMissing'])

function showRequestError(e: unknown) {
  const failure = voluumFailure(e, 'สร้างชุดไม่สำเร็จ')
  formErrorCode.value = failure.code
  if (failure.status === 400) {
    formErrorCode.value = failure.body?.reason ?? 'validation'
    formError.value = `ชื่อชุดไม่ผ่านกฎของระบบ — ${voluumNameError(state.name) ?? VOLUUM_NAME_TEXT.chars}`
    return
  }
  formError.value = failure.message
  const reason = failure.body?.reason ?? ''
  if (failure.status === 404 || LINK_REASONS.has(reason)) void loadLinks()
  if (ACCOUNT_REASONS.has(reason)) emit('accountStale')
}

async function onSubmit(event: FormSubmitEvent<Schema>) {
  if (requesting.value || submitDisabled.value) return
  requesting.value = true
  formError.value = null
  formErrorCode.value = ''
  const body: TrackingSetCreateBody = { linkId: event.data.linkId, name: voluumNormalizeName(event.data.name) }
  try {
    const view = await api<TrackingSetView>('/tracking-sets', { method: 'POST', body, retry: 0 })
    emit('created', view)
    open.value = false
  } catch (e) {
    showRequestError(e)
  } finally {
    requesting.value = false
  }
}

onUnmounted(() => {
  linksSeq++
})
</script>

<template>
  <UModal
    v-model:open="open"
    :title="T.createTitle"
    :dismissible="!requesting"
    :close="!requesting"
    :ui="{ content: 'max-w-lg', title: 'wrap-anywhere' }"
    :content="modalContent"
  >
    <template #body>
      <UForm
        ref="form"
        :schema="schema"
        :state="state"
        :validate-on="['input']"
        class="flex flex-col gap-4"
        data-testid="vl-create-form"
        @submit="onSubmit"
      >
        <!-- ลิงก์ 4alink -->
        <UFormField :label="T.linkLabel" name="linkId" required>
          <USelect
            v-model="state.linkId"
            :items="linkItems"
            :placeholder="linksState === 'loading' ? T.linksLoading : T.linkPlaceholder"
            class="w-full"
            size="lg"
            :loading="linksState === 'loading'"
            :disabled="requesting || linksState !== 'ready' || !links.length"
            :ui="{ base: 'min-w-0', value: 'truncate' }"
            data-testid="vl-create-link"
            :data-load="linksState"
            :data-count="links.length"
          />
          <div
            v-if="linksState === 'error'"
            class="mt-2 flex flex-wrap items-center gap-2 text-xs text-error"
            data-testid="vl-create-links-error"
          >
            <span class="min-w-0 break-words">{{ linksError }}</span>
            <UButton
              :label="T.retry"
              icon="i-lucide-rotate-ccw"
              color="neutral"
              variant="outline"
              size="xs"
              data-testid="vl-create-links-retry"
              @click="loadLinks()"
            />
          </div>
          <p
            v-else-if="linksState === 'ready' && !links.length"
            class="mt-2 text-sm text-muted"
            data-testid="vl-create-no-links"
          >
            {{ T.noUsableLinks }}
          </p>
          <template v-if="selected">
            <p class="mt-2 text-sm break-words text-muted" data-testid="vl-create-link-domain" :data-domain="selected.trackingDomain">
              {{ T.domainLine }} <span class="font-semibold text-highlighted">{{ selected.trackingDomain }}</span>
            </p>
            <p
              class="mt-1 flex items-start gap-1.5 text-sm break-words"
              :class="readiness === 'ready' ? 'text-success' : 'text-error'"
              data-testid="vl-create-link-ready"
              :data-state="readiness ?? ''"
            >
              <UIcon
                :name="readiness === 'ready' ? 'i-lucide-circle-check' : 'i-lucide-circle-x'"
                class="mt-0.5 size-4 shrink-0"
              />
              <span class="min-w-0">{{ readiness ? voluumReadinessText(readiness) : '' }}</span>
            </p>
          </template>
        </UFormField>

        <!-- ชื่อชุด -->
        <!-- eager: the rule is shown while typing, not only after the first blur -->
        <UFormField
          :label="T.nameLabel"
          name="name"
          required
          eager-validation
        >
          <UInput
            v-model="state.name"
            class="w-full"
            size="lg"
            autocomplete="off"
            spellcheck="false"
            placeholder="เช่น Winter 03"
            :maxlength="VOLUUM_NAME_MAX + 20"
            :disabled="requesting"
            data-testid="vl-create-name"
          />
          <!-- not `help`: UFormField drops `help` whenever an `#error` slot exists -->
          <p class="mt-2 text-xs text-muted" data-testid="vl-create-name-hint">
            {{ T.nameHint }}
          </p>
          <template #error="{ error: e }">
            <span v-if="e" data-testid="vl-create-name-error">{{ e }}</span>
          </template>
        </UFormField>

        <!-- plan -->
        <div
          class="flex flex-col gap-2.5 rounded-lg border border-default bg-elevated/40 px-4 py-3 text-sm"
          data-testid="vl-create-plan"
          :data-workspace="voluumWorkspace"
          :data-name="normalizedName"
        >
          <p class="font-semibold break-words text-highlighted">
            Apollo จะสร้างใน Voluum (workspace {{ voluumWorkspace }})
          </p>
          <div class="flex items-start gap-2.5" data-testid="vl-create-plan-ts">
            <span class="flex size-5.5 shrink-0 items-center justify-center rounded-full bg-accented text-xs font-semibold text-toned" aria-hidden="true">1</span>
            <p class="min-w-0 break-words text-toned">
              <span class="font-semibold text-highlighted">Traffic source · {{ planName }}</span>
              — {{ T.planTsDetail }}
            </p>
          </div>
          <div class="flex items-start gap-2.5" data-testid="vl-create-plan-lander">
            <span class="flex size-5.5 shrink-0 items-center justify-center rounded-full bg-accented text-xs font-semibold text-toned" aria-hidden="true">2</span>
            <p class="min-w-0 break-words text-toned">
              <span class="font-semibold text-highlighted">Lander · {{ voluumLanderName(planName) }}</span>
              — {{ selected ? voluumLinkDisplay(selected) : '—' }} · {{ T.planLanderDetail }}
            </p>
          </div>
          <p class="text-xs text-muted">
            {{ T.planNote }}
          </p>
        </div>

        <UAlert
          v-if="formError"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="formError"
          role="alert"
          data-testid="vl-create-error"
          :data-code="formErrorCode"
        />
        <p
          v-if="blockedReason"
          class="text-sm text-warning"
          data-testid="vl-create-blocked"
          :data-status="account?.status ?? ''"
        >
          {{ blockedReason }}
        </p>

        <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <UButton
            :label="T.cancel"
            color="neutral"
            variant="outline"
            class="justify-center"
            :disabled="requesting"
            data-testid="vl-create-cancel"
            @click="open = false"
          />
          <UButton
            type="submit"
            :label="T.submit"
            class="justify-center"
            :loading="requesting"
            :disabled="submitDisabled"
            data-testid="vl-create-submit"
          />
        </div>
      </UForm>
    </template>
  </UModal>
</template>
