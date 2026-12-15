<script setup lang="ts">
/**
 * FEAT-107 Addition A2 (spec "UI (panel of a link, script card)", AC-39, AC-40; contract v1.3 §9.2) — the editor of a
 * link's whole Custom JS field (`fl-customjs-modal`).
 *
 * Opened from the panel's "แก้ไข Custom JS". On open it takes, once, the text (`snapshot.customJs`) and `customJsHash` of
 * the page's latest view: the text preloads the textarea, the hash is the `baseHash` of the save (later polls of the
 * row never change either, so a newer read on the API side shows up as 409 `staleSnapshot`).
 *   - character count on the normalised text (CRLF → LF, trimmed — the rule the API validates with), limit 100,000;
 *   - while Apollo's marker is not in the text: the warning banner and "ใส่สคริปต์ ClickButton", which appends the block
 *     of `GET /fouralink-links/script` (read when the modal opens; after a newline when the text is not empty);
 *   - "บันทึก" is disabled when nothing changed (normalised), over the limit, or while the PUT is in flight; without the
 *     marker it asks once more (`fl-customjs-confirm-no-marker`);
 *   - X / Esc / backdrop / "ยกเลิก" with unsaved changes ask before discarding (`fl-customjs-confirm-discard`).
 * `PUT /fouralink-links/:id/custom-js` (one request per click, `retry: 0`). 202 → `saved` (the page follows the job like
 * the other actions: R4 rule, until the row shows the outcome) and the modal closes. Any error keeps the modal open
 * with the typed text: 409 `staleSnapshot` → the spec's sentence; other 409s / 400 / 404 through `fouralinkFailure` with
 * its generic fallback. A 409 or 404 asks the page to re-read the row (`stale`).
 *
 * FEAT-109 (spec "UI behaviour → Custom JS editor", AC-30; contract v1 §1 `C`, §4.2, §4.6):
 *   - the counter is the counted length `C` (normalised length + one per line break) against `customJsMax` of
 *     `GET /fouralink-links/script` (8,192 when the answer has none); "บันทึก" is disabled above it. A text read from
 *     4alink that is already longer opens normally and must be shortened;
 *   - for a link with a tracking domain, while the text lacks `https://<domain>/g/.js`: `fl-cjs-voluum-warning` (no
 *     insert button — a restore puts the script back once the field has no Voluum part);
 *   - 400 `customJsTooLong` → its Thai text (`fl-customjs-error[data-reason=customJsTooLong]`); the typed text stays.
 */
import type { ModalProps } from '@nuxt/ui'
import type { FouralinkCustomJsBody, FouralinkLinkView, FouralinkScriptResponse } from '#shared/types/fouralink'

const props = defineProps<{
  /** the page's latest view of the link */
  link: FouralinkLinkView | null
}>()

const emit = defineEmits<{
  /** 202: the page upserts the view and follows its job */
  saved: [view: FouralinkLinkView]
  /** 409 / 404: the row moved on — the page re-reads it (and the account on `accountNotReady`) */
  stale: [id: string, reason: string | undefined]
}>()

const open = defineModel<boolean>('open', { default: false })

const T = FOURALINK_CUSTOM_JS_TEXT
const V = FOURALINK_VOLUUM_TEXT
const api = useApi()

/** taken once when the modal opens */
const linkId = ref<string | null>(null)
const linkName = ref('')
/** FEAT-109: the link's tracking domain (`null` = a FEAT-107 row: no Voluum warning) */
const domain = ref<string | null>(null)
const original = ref('')
const baseHash = ref<string | null>(null)

const text = ref('')
const submitting = ref(false)
const error = ref<{ message: string, reason: string } | null>(null)
const confirm = ref<'noMarker' | 'discard' | null>(null)

const script = ref<FouralinkScriptResponse | null>(null)
const scriptLoading = ref(false)

watch(open, (isOpen) => {
  if (!isOpen) return
  const l = props.link
  linkId.value = l?.id ?? null
  linkName.value = l ? fouralinkDisplayUrl(l) : ''
  domain.value = l?.trackingDomain ?? null
  original.value = l?.snapshot?.customJs ?? ''
  baseHash.value = l?.snapshot?.customJsHash ?? null
  text.value = original.value
  submitting.value = false
  error.value = null
  confirm.value = null
  if (!script.value) void loadScript().catch(() => {})
}, { immediate: true })

/** a changed text withdraws a pending "save without the marker?" question */
watch(text, () => {
  if (confirm.value === 'noMarker') confirm.value = null
})

const marker = computed(() => script.value?.marker || FOURALINK_MARKER)
const hasMarker = computed(() => fouralinkHasMarker(text.value, marker.value))
const max = computed(() => script.value?.customJsMax || FOURALINK_CUSTOM_JS_WRITE_MAX)
const count = computed(() => fouralinkCustomJsCounted(text.value))
const overLimit = computed(() => count.value > max.value)
const dirty = computed(() => fouralinkCustomJsDirty(text.value, original.value))
const saveBlock = computed(() => fouralinkCustomJsSaveBlock(text.value, original.value, submitting.value, max.value))
const voluumMissing = computed(() => fouralinkMissingVoluumLoader(text.value, domain.value))

const modalContent = computed(() => ({
  'data-testid': 'fl-customjs-modal',
  'data-link-id': linkId.value ?? '',
  'data-dirty': dirty.value ? 'true' : 'false',
  'data-has-marker': hasMarker.value ? 'true' : 'false',
  'data-domain': domain.value ?? ''
}) as ModalProps['content'])

async function loadScript(): Promise<FouralinkScriptResponse> {
  if (script.value) return script.value
  scriptLoading.value = true
  try {
    script.value = await api<FouralinkScriptResponse>('/fouralink-links/script', { retry: 0 })
    return script.value
  } finally {
    scriptLoading.value = false
  }
}

async function insertScript() {
  if (hasMarker.value || scriptLoading.value) return
  try {
    const res = await loadScript()
    text.value = fouralinkAppendBlock(text.value, res.script, res.marker || FOURALINK_MARKER)
    if (error.value?.reason === 'scriptLoad') error.value = null
  } catch (e) {
    error.value = { message: `${T.scriptLoadFailed} · ${fouralinkFailure(e, FOURALINK_ERROR_FALLBACK).message}`, reason: 'scriptLoad' }
  }
}

function requestClose() {
  if (submitting.value) return
  if (dirty.value) {
    confirm.value = 'discard'
    return
  }
  open.value = false
}

function discard() {
  confirm.value = null
  open.value = false
}

function onSave() {
  if (saveBlock.value) return
  if (!hasMarker.value && confirm.value !== 'noMarker') {
    confirm.value = 'noMarker'
    return
  }
  void submit()
}

async function submit() {
  const id = linkId.value
  if (!id || submitting.value) return
  confirm.value = null
  if (!baseHash.value) {
    // the panel never offers the editor without a hash; the API would refuse it (409 customJsUnavailable)
    error.value = { message: FOURALINK_CONFLICT_TEXT.customJsUnavailable!, reason: 'customJsUnavailable' }
    return
  }
  submitting.value = true
  error.value = null
  try {
    const body: FouralinkCustomJsBody = { customJs: text.value, baseHash: baseHash.value }
    const view = await api<FouralinkLinkView>(`/fouralink-links/${encodeURIComponent(id)}/custom-js`, { method: 'PUT', body, retry: 0 })
    emit('saved', view)
    open.value = false
  } catch (e) {
    const failure = fouralinkFailure(e, T.saveFailed)
    const reason = failure.body?.reason ?? (failure.status ? String(failure.status) : 'network')
    error.value = { message: failure.message, reason }
    if (failure.status === 409 || failure.status === 404) emit('stale', id, failure.body?.reason)
  } finally {
    submitting.value = false
  }
}

const saveTitle = computed(() => {
  switch (saveBlock.value) {
    case 'unchanged':
      return 'ยังไม่มีอะไรเปลี่ยน'
    case 'overLimit':
      return T.overLimit
    default:
      return undefined
  }
})
</script>

<template>
  <UModal
    v-model:open="open"
    :title="T.modalTitle"
    :description="linkName"
    :close="false"
    :dismissible="false"
    :ui="{ content: 'sm:max-w-3xl', wrapper: 'min-w-0 flex-1', title: 'wrap-anywhere', description: 'wrap-anywhere', footer: 'flex-col items-stretch gap-3' }"
    :content="modalContent"
    @close:prevent="requestClose"
  >
    <template #actions>
      <UButton
        icon="i-lucide-x"
        color="neutral"
        variant="ghost"
        aria-label="ปิด"
        :disabled="submitting"
        data-testid="fl-customjs-close"
        @click="requestClose"
      />
    </template>

    <template #body>
      <div class="flex min-w-0 flex-col gap-3">
        <p class="text-xs text-muted">
          {{ T.modalNote }}
        </p>

        <UAlert
          v-if="!hasMarker"
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="T.markerMissing"
          data-testid="fl-customjs-marker-warning"
        >
          <template #actions>
            <UButton
              :label="T.insertScript"
              icon="i-lucide-plus"
              color="warning"
              variant="solid"
              size="xs"
              :loading="scriptLoading"
              :disabled="submitting"
              data-testid="fl-customjs-insert"
              @click="insertScript"
            />
          </template>
        </UAlert>

        <UAlert
          v-if="voluumMissing"
          color="warning"
          variant="subtle"
          icon="i-lucide-radar"
          :title="`${V.editorWarning} ${domain} ${V.editorWarningTail}`"
          :ui="{ title: 'wrap-anywhere' }"
          data-testid="fl-cjs-voluum-warning"
          :data-domain="domain ?? ''"
        />

        <textarea
          v-model="text"
          class="block h-[42dvh] min-h-40 w-full min-w-0 resize-y rounded-md border border-default bg-default p-3 font-mono text-xs leading-5 text-highlighted focus:outline-2 focus:outline-primary"
          wrap="off"
          spellcheck="false"
          autocomplete="off"
          autocapitalize="off"
          aria-label="Custom JS"
          :readonly="submitting"
          data-testid="fl-customjs-textarea"
        />

        <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span
            class="tabular-nums"
            :class="overLimit ? 'font-semibold text-error' : 'text-muted'"
            data-testid="fl-customjs-count"
            :data-count="count"
            :data-max="max"
            :data-over="overLimit ? 'true' : 'false'"
          >{{ fouralinkNumber(count) }} / {{ fouralinkNumber(max) }} {{ T.countUnit }}</span>
          <span v-if="overLimit" class="text-error" data-testid="fl-customjs-over-limit">{{ T.overLimit }}</span>
        </div>

        <UAlert
          v-if="error"
          color="error"
          variant="subtle"
          icon="i-lucide-circle-x"
          :title="error.message"
          :description="error.reason === 'staleSnapshot' || error.reason === 'customJsTooLong' ? T.keptText : undefined"
          role="alert"
          data-testid="fl-customjs-error"
          :data-reason="error.reason"
        />
      </div>
    </template>

    <template #footer>
      <div
        v-if="confirm === 'noMarker'"
        class="flex flex-col gap-2 rounded-md border border-warning/40 bg-warning/10 p-3"
        role="alertdialog"
        data-testid="fl-customjs-confirm-no-marker"
      >
        <p class="text-sm font-semibold text-highlighted">
          {{ T.confirmNoMarker }}
        </p>
        <p class="text-xs text-muted">
          {{ T.confirmNoMarkerHint }}
        </p>
        <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <UButton
            :label="T.confirmNoMarkerNo"
            color="neutral"
            variant="outline"
            class="justify-center"
            data-testid="fl-customjs-confirm-no-marker-cancel"
            @click="confirm = null"
          />
          <UButton
            :label="T.confirmNoMarkerYes"
            color="warning"
            class="justify-center"
            :loading="submitting"
            data-testid="fl-customjs-confirm-no-marker-save"
            @click="submit"
          />
        </div>
      </div>

      <div
        v-else-if="confirm === 'discard'"
        class="flex flex-col gap-2 rounded-md border border-error/40 bg-error/10 p-3"
        role="alertdialog"
        data-testid="fl-customjs-confirm-discard"
      >
        <p class="text-sm font-semibold text-highlighted">
          {{ T.confirmDiscard }}
        </p>
        <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <UButton
            :label="T.confirmDiscardNo"
            color="neutral"
            variant="outline"
            class="justify-center"
            data-testid="fl-customjs-confirm-discard-cancel"
            @click="confirm = null"
          />
          <UButton
            :label="T.confirmDiscardYes"
            color="error"
            class="justify-center"
            data-testid="fl-customjs-confirm-discard-yes"
            @click="discard"
          />
        </div>
      </div>

      <div v-else class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <UButton
          :label="T.cancel"
          color="neutral"
          variant="outline"
          class="justify-center"
          :disabled="submitting"
          data-testid="fl-customjs-cancel"
          @click="requestClose"
        />
        <UButton
          :label="T.save"
          icon="i-lucide-save"
          class="justify-center"
          :loading="submitting"
          :disabled="!!saveBlock"
          :title="saveTitle"
          data-testid="fl-customjs-save"
          :data-block="saveBlock ?? ''"
          @click="onSave"
        />
      </div>
    </template>
  </UModal>
</template>
