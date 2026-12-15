<script setup lang="ts">
/**
 * FEAT-109 — `/settings/tracking-domains` (GOD only; spec "UI behaviour → Settings → Tracking domains", AC-31, AC-32;
 * api-contract.md v1 §2, §3). Guard `god-only` (anybody else → home + "Not allowed"); the API (`@Roles('GOD')`) is the
 * authority. Test-id prefix `st-td-`.
 *
 * Section 1 — the domains: one `GET /tracking-domains?all=1` per mount / Refresh / retry / after every successful
 * write (a GOD sees hidden rows too), rows in the API order (creation). Table `st-td-table` (domain · หมายเหตุ · สถานะ
 * "แสดง" / "ซ่อน" · "ใช้อยู่ n ลิงก์" · ซ่อน / แสดง, แก้หมายเหตุ, ลบ) scrolls inside its card. Add form → `POST`
 * (client check of `DOMAIN_RE` first: the invalid-domain text, no request); hide / show and the note → `PATCH`; delete
 * asks first (`st-td-delete-confirm`) → `DELETE`. Errors (one place, `st-td-error[data-kind=load|action][data-reason]`):
 * invalid domain, 409 `duplicate`, 409 `inUse` with its count, a failed load with "ลองใหม่".
 *
 * Section 2 — "Voluum Tracking Script (แม่แบบ)": `GET /settings/voluum-tracking-script` on mount; monospace textarea
 * (`st-td-template`), `N(text).length` / 8,000 (`st-td-template-count`), `{{domain}}` count
 * (`st-td-template-placeholders`), "บันทึก" (`st-td-template-save`, disabled when unchanged — normalised compare) →
 * `PUT`; the state line (`st-td-template-status[data-state=unset|saved]`); a refusal shows its text by `reason`
 * (`st-td-template-error[data-reason]`). Over 8,000 is not blocked on the client: the API answers `templateTooLong`.
 *
 * Addition B (feature switch, contract v1.2 §10): a switch at the top (`st-td-enabled[data-enabled]`) reads
 * `GET /settings/fouralink-tracking` and writes `PUT /settings/fouralink-tracking { enabled }`, one request per toggle.
 * While off a note (`st-td-disabled-note`) says the links page still works the old way. A refused turn-on (409
 * `notReady`) shows its fixed text in `st-td-enabled-error` and the switch stays off. Both sections below work in both
 * states (a GOD prepares them while it is off).
 *
 * Addition C: the tab for this page is in the Settings tab bar only while the switch is on; this page reports every
 * confirmed read / write of the switch to `useTrackingTabSwitch().set()` so the tab bar follows without a reload. A
 * refused turn-on (409) or a failed call reports nothing. The route itself is reachable by URL in both states.
 *
 * Every request through `useApi()` (`/backend` proxy), every write with `retry: 0`.
 */
import type { ModalProps } from '@nuxt/ui'
import type {
  TrackingDomainCreateBody,
  TrackingDomainPatchBody,
  FouralinkTrackingSettingBody,
  FouralinkTrackingSettingView,
  TrackingDomainsResponse,
  TrackingDomainView,
  VoluumTrackingScriptBody,
  VoluumTrackingScriptView
} from '#shared/types/tracking-domains'

definePageMeta({ middleware: 'god-only' })

useSeoMeta({ title: 'Tracking domains' })

const T = TRACKING_DOMAINS_TEXT
const api = useApi()
const toast = useToast()
// Addition C: the Settings tab bar follows the switch through this shared state
const tabSwitch = useTrackingTabSwitch()

// ── section 1: domains ──────────────────────────────────────────────────────────────────────────────────────────────
type PageState = 'loading' | 'ready' | 'error'

const list = ref<TrackingDomainView[] | null>(null)
const pending = ref(true)
const loadError = ref<string | null>(null)
let session = 0

const domains = computed<TrackingDomainView[]>(() => list.value ?? [])
const pageState = computed<PageState>(() => {
  if (loadError.value && list.value === null) return 'error'
  if (list.value === null) return 'loading'
  return 'ready'
})

/** the one error line of section 1 */
const actionError = ref<{ message: string, reason: string } | null>(null)

async function load() {
  const s = ++session
  pending.value = true
  loadError.value = null
  try {
    const res = await api<TrackingDomainsResponse>('/tracking-domains', { query: { all: '1' }, retry: 0 })
    if (s !== session) return
    list.value = res.domains ?? []
  } catch (e) {
    if (s !== session) return
    loadError.value = trackingDomainFailure(e, T.loadFailed).message
  } finally {
    if (s === session) pending.value = false
  }
}

function setActionError(e: unknown, fallback: string): TrackingDomainFailure {
  const f = trackingDomainFailure(e, fallback)
  actionError.value = { message: f.message, reason: f.reason }
  if (f.status === 404) void load()
  return f
}

function replaceRow(row: TrackingDomainView) {
  list.value = domains.value.map(d => (d.id === row.id ? row : d))
}

// add
const addDomain = ref('')
const addNote = ref('')
const adding = ref(false)

async function submitAdd() {
  if (adding.value) return
  actionError.value = null
  const domain = normalizeTrackingDomain(addDomain.value)
  const note = addNote.value.trim()
  if (!isValidTrackingDomain(domain)) {
    actionError.value = { message: T.invalidDomain, reason: 'invalidDomain' }
    return
  }
  if (note.length > TRACKING_DOMAIN_NOTE_MAX) {
    actionError.value = { message: T.noteTooLong, reason: 'noteTooLong' }
    return
  }
  adding.value = true
  try {
    const body: TrackingDomainCreateBody = { domain }
    if (note) body.note = note
    const row = await api<TrackingDomainView>('/tracking-domains', { method: 'POST', body, retry: 0 })
    list.value = [...domains.value.filter(d => d.id !== row.id), row]
    addDomain.value = ''
    addNote.value = ''
    toast.add({ title: T.added, description: row.domain, icon: 'i-lucide-check', color: 'success' })
    void load()
  } catch (e) {
    setActionError(e, T.addFailed)
  } finally {
    adding.value = false
  }
}

watch([addDomain, addNote], () => {
  if (actionError.value && ['invalidDomain', 'duplicate', 'noteTooLong'].includes(actionError.value.reason)) actionError.value = null
})

// hide / show
const busy = ref<Record<string, 'hide' | 'show' | 'note' | 'delete'>>({})
function setBusy(id: string, what: 'hide' | 'show' | 'note' | 'delete' | null) {
  const rest = Object.fromEntries(Object.entries(busy.value).filter(([k]) => k !== id))
  busy.value = what ? { ...rest, [id]: what } : rest
}

async function patchRow(row: TrackingDomainView, body: TrackingDomainPatchBody, what: 'hide' | 'show' | 'note'): Promise<boolean> {
  setBusy(row.id, what)
  try {
    const res = await api<TrackingDomainView>(`/tracking-domains/${encodeURIComponent(row.id)}`, { method: 'PATCH', body, retry: 0 })
    replaceRow(res)
    void load()
    return true
  } catch (e) {
    setActionError(e, T.updateFailed)
    return false
  } finally {
    setBusy(row.id, null)
  }
}

async function toggleHidden(row: TrackingDomainView) {
  if (busy.value[row.id]) return
  actionError.value = null
  const hidden = !row.hidden
  if (await patchRow(row, { hidden }, hidden ? 'hide' : 'show')) {
    toast.add({ title: hidden ? T.hiddenDone : T.shownDone, description: row.domain, icon: 'i-lucide-check', color: 'success' })
  }
}

// note
const noteOpen = ref(false)
const noteRow = ref<TrackingDomainView | null>(null)
const noteText = ref('')
const noteError = ref<string | null>(null)
const noteSaving = ref(false)
const noteModalContent = computed(() => ({ 'data-testid': 'st-td-note-modal', 'data-id': noteRow.value?.id ?? '' }) as ModalProps['content'])

function openNote(row: TrackingDomainView) {
  noteRow.value = row
  noteText.value = row.note ?? ''
  noteError.value = null
  noteOpen.value = true
}

async function saveNote() {
  const row = noteRow.value
  if (!row || noteSaving.value) return
  const note = noteText.value.trim()
  if (note.length > TRACKING_DOMAIN_NOTE_MAX) {
    noteError.value = T.noteTooLong
    return
  }
  noteSaving.value = true
  noteError.value = null
  actionError.value = null
  setBusy(row.id, 'note')
  try {
    const res = await api<TrackingDomainView>(`/tracking-domains/${encodeURIComponent(row.id)}`, { method: 'PATCH', body: { note }, retry: 0 })
    replaceRow(res)
    noteOpen.value = false
    toast.add({ title: T.noteSaved, description: res.domain, icon: 'i-lucide-check', color: 'success' })
    void load()
  } catch (e) {
    const f = trackingDomainFailure(e, T.updateFailed)
    noteError.value = f.message
    if (f.status === 404) {
      noteOpen.value = false
      actionError.value = { message: f.message, reason: f.reason }
      void load()
    }
  } finally {
    noteSaving.value = false
    setBusy(row.id, null)
  }
}

const noteDirty = computed(() => noteText.value.trim() !== (noteRow.value?.note ?? '').trim())

// delete
const deleteOpen = ref(false)
const deleteRow = ref<TrackingDomainView | null>(null)
const deleting = ref(false)
const deleteModalContent = computed(() => ({ 'data-testid': 'st-td-delete-modal', 'data-id': deleteRow.value?.id ?? '' }) as ModalProps['content'])

function askDelete(row: TrackingDomainView) {
  deleteRow.value = row
  deleteOpen.value = true
}

async function confirmDelete() {
  const row = deleteRow.value
  if (!row || deleting.value) return
  deleting.value = true
  actionError.value = null
  setBusy(row.id, 'delete')
  try {
    await api(`/tracking-domains/${encodeURIComponent(row.id)}`, { method: 'DELETE', retry: 0 })
    list.value = domains.value.filter(d => d.id !== row.id)
    toast.add({ title: T.deleted, description: row.domain, icon: 'i-lucide-check', color: 'success' })
    void load()
  } catch (e) {
    // the count in the table may be older than the API's
    if (setActionError(e, T.deleteFailed).reason === 'inUse') void load()
  } finally {
    deleting.value = false
    deleteOpen.value = false
    setBusy(row.id, null)
  }
}

/** the single error element of section 1 (a failed load wins; it has the retry) */
const shownError = computed<{ kind: 'load' | 'action', message: string, reason: string } | null>(() => {
  if (loadError.value) return { kind: 'load', message: loadError.value, reason: 'load' }
  if (actionError.value) return { kind: 'action', ...actionError.value }
  return null
})

// ── section 2: template ─────────────────────────────────────────────────────────────────────────────────────────────
const template = ref<VoluumTrackingScriptView | null>(null)
const templateState = ref<'loading' | 'ready' | 'error'>('loading')
const templateLoadError = ref<string | null>(null)
const templateText = ref('')
const templateSaving = ref(false)
const templateError = ref<{ message: string, reason: string } | null>(null)
let templateSession = 0

async function loadTemplate() {
  const s = ++templateSession
  templateState.value = 'loading'
  templateLoadError.value = null
  try {
    const res = await api<VoluumTrackingScriptView>('/settings/voluum-tracking-script', { retry: 0 })
    if (s !== templateSession) return
    template.value = res
    templateText.value = res.template ?? ''
    templateState.value = 'ready'
  } catch (e) {
    if (s !== templateSession) return
    templateLoadError.value = trackingDomainFailure(e, T.templateLoadFailed).message
    templateState.value = 'error'
  }
}

const templateChars = computed(() => voluumTemplateChars(templateText.value))
const templatePlaceholders = computed(() => voluumTemplatePlaceholders(templateText.value))
const templateOver = computed(() => templateChars.value > VOLUUM_TEMPLATE_MAX)
const templateDirty = computed(() => normalizeVoluumTemplate(templateText.value) !== normalizeVoluumTemplate(template.value?.template ?? ''))
const templateSaveDisabled = computed(() => !templateDirty.value || templateSaving.value || templateState.value !== 'ready')
const templateStatus = computed<{ state: 'unset' | 'saved', text: string }>(() => {
  const t = template.value
  if (!t || t.template === null) return { state: 'unset', text: T.templateUnset }
  const parts = ['บันทึกล่าสุด']
  if (t.updatedBy?.name) parts.push(`โดย ${t.updatedBy.name}`)
  if (t.updatedAt) parts.push(`เมื่อ ${fouralinkDateTime(t.updatedAt)}`)
  return { state: 'saved', text: `${parts.join(' ')} · ${fouralinkNumber(t.chars)} ตัวอักษร · {{domain}} ${t.placeholders} จุด` }
})

watch(templateText, () => {
  if (templateError.value) templateError.value = null
})

async function saveTemplate() {
  if (templateSaveDisabled.value) return
  templateSaving.value = true
  templateError.value = null
  try {
    const body: VoluumTrackingScriptBody = { template: templateText.value }
    const res = await api<VoluumTrackingScriptView>('/settings/voluum-tracking-script', { method: 'PUT', body, retry: 0 })
    template.value = res
    templateText.value = res.template ?? templateText.value
    toast.add({ title: T.templateSaved, icon: 'i-lucide-check', color: 'success' })
  } catch (e) {
    const f = trackingDomainFailure(e, T.templateSaveFailed)
    // the typed text stays; the error clears on the next keystroke
    templateError.value = { message: f.message, reason: f.reason }
  } finally {
    templateSaving.value = false
  }
}

// ── Addition B: the feature switch ──────────────────────────────────────────────────────────────────────────────────
const switchState = ref<'loading' | 'ready' | 'error'>('loading')
const switchOn = ref(false)
const switchSaving = ref(false)
const switchError = ref<{ message: string, reason: string } | null>(null)
let switchSession = 0

async function loadSwitch() {
  const s = ++switchSession
  switchState.value = 'loading'
  try {
    const res = await api<FouralinkTrackingSettingView>('/settings/fouralink-tracking', { retry: 0 })
    if (s !== switchSession) return
    switchOn.value = res.enabled === true
    switchState.value = 'ready'
    tabSwitch.set(switchOn.value)
  } catch {
    if (s !== switchSession) return
    switchState.value = 'error'
  }
}

async function onSwitch(value: boolean | 'indeterminate') {
  if (switchSaving.value || switchState.value !== 'ready') return
  const enabled = value === true
  if (enabled === switchOn.value) return
  switchSaving.value = true
  switchError.value = null
  try {
    const body: FouralinkTrackingSettingBody = { enabled }
    const res = await api<FouralinkTrackingSettingView>('/settings/fouralink-tracking', { method: 'PUT', body, retry: 0 })
    switchOn.value = res.enabled === true
    tabSwitch.set(switchOn.value)
    toast.add({ title: switchOn.value ? T.enabledOnDone : T.enabledOffDone, icon: 'i-lucide-check', color: 'success' })
  } catch (e) {
    // a refused turn-on leaves the switch where it was (off)
    const f = trackingDomainFailure(e, T.enabledSaveFailed)
    switchError.value = { message: f.message, reason: f.reason }
  } finally {
    switchSaving.value = false
  }
}

onMounted(() => {
  void loadSwitch()
  void load()
  void loadTemplate()
})
onUnmounted(() => {
  session++
  templateSession++
  switchSession++
})

const TH = 'px-3 py-2 font-medium whitespace-nowrap'
</script>

<template>
  <div
    class="flex flex-col gap-6"
    data-testid="st-td-page"
    :data-state="pageState"
    :data-count="domains.length"
    :data-template-state="templateState === 'ready' ? templateStatus.state : templateState"
  >
    <!-- Addition B: feature switch (off by default) -->
    <section class="flex flex-col gap-3" data-testid="st-td-switch-section" :data-state="switchState">
      <UPageCard variant="subtle" :ui="{ container: 'min-w-0', wrapper: 'min-w-0' }">
        <USwitch
          :model-value="switchOn"
          :label="T.enabledLabel"
          :loading="switchSaving || switchState === 'loading'"
          :disabled="switchSaving || switchState !== 'ready'"
          :ui="{ label: 'break-words font-medium text-highlighted' }"
          data-testid="st-td-enabled"
          :data-enabled="switchOn ? 'true' : 'false'"
          @update:model-value="onSwitch"
        />
        <p v-if="switchState === 'ready' && !switchOn" class="text-sm text-muted" data-testid="st-td-disabled-note">
          {{ T.enabledOffNote }}
        </p>
        <UAlert
          v-if="switchError"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="switchError.message"
          role="alert"
          data-testid="st-td-enabled-error"
          :data-reason="switchError.reason"
        />
        <UAlert
          v-if="switchState === 'error'"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="T.enabledLoadFailed"
          role="alert"
          data-testid="st-td-enabled-load-error"
        >
          <template #actions>
            <UButton
              :label="T.retry"
              icon="i-lucide-refresh-cw"
              color="error"
              variant="solid"
              size="xs"
              data-testid="st-td-enabled-retry"
              @click="loadSwitch()"
            />
          </template>
        </UAlert>
      </UPageCard>
    </section>

    <!-- section 1: domains -->
    <section class="flex flex-col gap-4">
      <UPageCard
        :title="T.title"
        :description="T.description"
        variant="naked"
        orientation="horizontal"
      >
        <UButton
          :label="T.refresh"
          icon="i-lucide-refresh-cw"
          color="neutral"
          variant="outline"
          class="w-fit lg:ms-auto"
          :loading="pending"
          data-testid="st-td-refresh"
          @click="load()"
        />
      </UPageCard>

      <UPageCard variant="subtle" :ui="{ container: 'min-w-0', wrapper: 'min-w-0' }">
        <form class="flex flex-col gap-3 sm:flex-row sm:items-end" data-testid="st-td-add" @submit.prevent="submitAdd">
          <UFormField :label="T.addDomain" required class="min-w-0 flex-1">
            <UInput
              v-model="addDomain"
              :placeholder="T.addDomainPlaceholder"
              class="w-full"
              autocomplete="off"
              spellcheck="false"
              autocapitalize="off"
              :disabled="adding"
              data-testid="st-td-add-domain"
            />
          </UFormField>
          <UFormField :label="T.addNote" class="min-w-0 flex-1">
            <UInput
              v-model="addNote"
              :placeholder="T.addNotePlaceholder"
              class="w-full"
              autocomplete="off"
              :disabled="adding"
              data-testid="st-td-add-note"
            />
          </UFormField>
          <UButton
            type="submit"
            :label="T.addSubmit"
            icon="i-lucide-plus"
            class="justify-center sm:w-auto"
            :loading="adding"
            :disabled="!addDomain.trim()"
            data-testid="st-td-add-submit"
          />
        </form>
      </UPageCard>

      <UAlert
        v-if="shownError"
        color="error"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :title="shownError.kind === 'load' ? T.loadFailed : shownError.message"
        role="alert"
        data-testid="st-td-error"
        :data-kind="shownError.kind"
        :data-reason="shownError.reason"
        :close="shownError.kind === 'action'"
        @update:open="actionError = null"
      >
        <template v-if="shownError.kind === 'load' && shownError.message !== T.loadFailed" #description>
          <span class="break-words">{{ shownError.message }}</span>
        </template>
        <template v-if="shownError.kind === 'load'" #actions>
          <UButton
            :label="T.retry"
            icon="i-lucide-refresh-cw"
            color="error"
            variant="solid"
            size="xs"
            :loading="pending"
            data-testid="st-td-retry"
            @click="load()"
          />
        </template>
      </UAlert>

      <div v-if="pageState === 'loading'" class="flex flex-col gap-2" data-testid="st-td-loading">
        <USkeleton class="h-10 w-full" />
        <USkeleton class="h-24 w-full" />
      </div>

      <UPageCard v-else-if="pageState === 'ready' && domains.length === 0" variant="subtle">
        <p class="text-sm text-muted" data-testid="st-td-empty">
          {{ T.empty }}
        </p>
      </UPageCard>

      <UPageCard
        v-else-if="pageState === 'ready'"
        variant="subtle"
        :ui="{ container: 'min-w-0 p-0 sm:p-0', wrapper: 'min-w-0' }"
      >
        <!-- the table is the only wide thing here: it scrolls inside its card, the page never scrolls sideways -->
        <div class="max-w-full overflow-x-auto">
          <table class="w-full min-w-[46rem] text-left text-sm" data-testid="st-td-table">
            <thead class="bg-elevated/50 text-xs text-muted">
              <tr>
                <th :class="TH">
                  {{ T.colDomain }}
                </th>
                <th :class="TH">
                  {{ T.colNote }}
                </th>
                <th :class="TH">
                  {{ T.colStatus }}
                </th>
                <th :class="TH">
                  {{ T.colLinks }}
                </th>
                <th class="px-3 py-2">
                  <span class="sr-only">การทำงาน</span>
                </th>
              </tr>
            </thead>
            <tbody :class="pending ? 'opacity-60' : ''">
              <tr
                v-for="row in domains"
                :key="row.id"
                class="border-t border-default align-top"
                data-testid="st-td-row"
                :data-id="row.id"
                :data-domain="row.domain"
                :data-hidden="row.hidden ? 'true' : 'false'"
              >
                <td class="px-3 py-2 font-mono whitespace-nowrap text-highlighted" data-testid="st-td-domain">
                  {{ row.domain }}
                </td>
                <td class="max-w-64 px-3 py-2 break-words" :class="row.note ? 'text-default' : 'text-muted'" data-testid="st-td-note">
                  {{ row.note || '—' }}
                </td>
                <td class="px-3 py-2">
                  <UBadge
                    :label="row.hidden ? T.hidden : T.shown"
                    :color="row.hidden ? 'neutral' : 'success'"
                    variant="subtle"
                    class="whitespace-nowrap"
                    data-testid="st-td-status"
                    :data-hidden="row.hidden ? 'true' : 'false'"
                  />
                </td>
                <td
                  class="px-3 py-2 whitespace-nowrap tabular-nums"
                  :class="row.linksCount ? 'text-default' : 'text-muted'"
                  data-testid="st-td-links-count"
                  :data-count="row.linksCount"
                >
                  {{ trackingDomainLinksText(row.linksCount) }}
                </td>
                <td class="px-3 py-1.5 text-right whitespace-nowrap">
                  <UButton
                    v-if="row.hidden"
                    :label="T.show"
                    icon="i-lucide-eye"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    :loading="busy[row.id] === 'show'"
                    :disabled="!!busy[row.id]"
                    data-testid="st-td-show"
                    @click="toggleHidden(row)"
                  />
                  <UButton
                    v-else
                    :label="T.hide"
                    icon="i-lucide-eye-off"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    :loading="busy[row.id] === 'hide'"
                    :disabled="!!busy[row.id]"
                    data-testid="st-td-hide"
                    @click="toggleHidden(row)"
                  />
                  <UButton
                    :label="T.noteEdit"
                    icon="i-lucide-pencil"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    :disabled="!!busy[row.id]"
                    data-testid="st-td-note-edit"
                    @click="openNote(row)"
                  />
                  <UButton
                    :label="T.delete"
                    icon="i-lucide-trash-2"
                    color="error"
                    variant="ghost"
                    size="xs"
                    :loading="busy[row.id] === 'delete'"
                    :disabled="!!busy[row.id]"
                    data-testid="st-td-delete"
                    @click="askDelete(row)"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UPageCard>
    </section>

    <!-- section 2: template -->
    <section class="flex flex-col gap-3" data-testid="st-td-template-section">
      <UPageCard
        :title="T.templateTitle"
        :description="T.templateHelp"
        variant="naked"
        :ui="{ description: 'wrap-anywhere' }"
      />

      <div v-if="templateState === 'loading'" class="flex flex-col gap-2" data-testid="st-td-template-loading">
        <USkeleton class="h-6 w-2/3" />
        <USkeleton class="h-48 w-full" />
      </div>

      <UAlert
        v-else-if="templateState === 'error'"
        color="error"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :title="T.templateLoadFailed"
        :description="templateLoadError && templateLoadError !== T.templateLoadFailed ? templateLoadError : undefined"
        role="alert"
        data-testid="st-td-template-error"
        data-kind="load"
        data-reason="load"
      >
        <template #actions>
          <UButton
            :label="T.retry"
            icon="i-lucide-refresh-cw"
            color="error"
            variant="solid"
            size="xs"
            data-testid="st-td-template-retry"
            @click="loadTemplate()"
          />
        </template>
      </UAlert>

      <UPageCard v-else variant="subtle" :ui="{ container: 'min-w-0', wrapper: 'min-w-0' }">
        <div class="flex min-w-0 flex-col gap-3">
          <p
            class="flex items-start gap-1.5 text-sm"
            :class="templateStatus.state === 'unset' ? 'font-medium text-warning' : 'text-muted'"
            data-testid="st-td-template-status"
            :data-state="templateStatus.state"
          >
            <UIcon
              :name="templateStatus.state === 'unset' ? 'i-lucide-triangle-alert' : 'i-lucide-circle-check'"
              class="mt-0.5 size-4 shrink-0"
            />
            <span class="min-w-0 break-words">{{ templateStatus.text }}</span>
          </p>

          <textarea
            v-model="templateText"
            class="block h-72 w-full min-w-0 resize-y rounded-md border border-default bg-default p-3 font-mono text-xs leading-5 text-highlighted focus:outline-2 focus:outline-primary"
            wrap="off"
            spellcheck="false"
            autocomplete="off"
            autocapitalize="off"
            :aria-label="T.templateTitle"
            :readonly="templateSaving"
            placeholder="<meta http-equiv=&quot;delegate-ch&quot; content=&quot;… https://{{domain}} …&quot;>"
            data-testid="st-td-template"
          />

          <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums">
            <span
              :class="templateOver ? 'font-semibold text-error' : 'text-muted'"
              data-testid="st-td-template-count"
              :data-count="templateChars"
              :data-over="templateOver ? 'true' : 'false'"
            >{{ fouralinkNumber(templateChars) }} / {{ fouralinkNumber(VOLUUM_TEMPLATE_MAX) }} ตัวอักษร</span>
            <span
              :class="templatePlaceholders ? 'text-muted' : 'font-semibold text-warning'"
              data-testid="st-td-template-placeholders"
              :data-count="templatePlaceholders"
            >พบ {{ VOLUUM_PLACEHOLDER }} {{ templatePlaceholders }} จุด</span>
          </div>

          <UAlert
            v-if="templateError"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-x"
            :title="templateError.message"
            role="alert"
            data-testid="st-td-template-error"
            data-kind="save"
            :data-reason="templateError.reason"
          />

          <div class="flex justify-end">
            <UButton
              :label="T.templateSave"
              icon="i-lucide-save"
              class="justify-center"
              :loading="templateSaving"
              :disabled="templateSaveDisabled"
              :title="!templateDirty ? T.templateUnchanged : undefined"
              data-testid="st-td-template-save"
              @click="saveTemplate"
            />
          </div>
        </div>
      </UPageCard>
    </section>

    <!-- note modal -->
    <UModal
      v-model:open="noteOpen"
      :title="T.noteModalTitle"
      :description="noteRow?.domain"
      :dismissible="!noteSaving"
      :ui="{ content: 'max-w-md', description: 'wrap-anywhere' }"
      :content="noteModalContent"
    >
      <template #body>
        <form class="flex flex-col gap-4" @submit.prevent="saveNote">
          <UFormField :label="T.colNote" :error="noteError ?? undefined">
            <UInput
              v-model="noteText"
              class="w-full"
              autocomplete="off"
              :disabled="noteSaving"
              data-testid="st-td-note-input"
            />
            <template #error="{ error: e }">
              <span v-if="e" data-testid="st-td-note-error">{{ e }}</span>
            </template>
          </UFormField>
          <p class="text-xs text-muted tabular-nums">
            {{ noteText.trim().length }} / {{ TRACKING_DOMAIN_NOTE_MAX }}
          </p>
          <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <UButton
              :label="T.cancel"
              color="neutral"
              variant="outline"
              class="justify-center"
              :disabled="noteSaving"
              data-testid="st-td-note-cancel"
              @click="noteOpen = false"
            />
            <UButton
              type="submit"
              :label="T.noteSave"
              class="justify-center"
              :loading="noteSaving"
              :disabled="!noteDirty"
              data-testid="st-td-note-save"
            />
          </div>
        </form>
      </template>
    </UModal>

    <!-- delete modal -->
    <UModal
      v-model:open="deleteOpen"
      :title="T.deleteTitle"
      :description="T.deleteDescription"
      :dismissible="!deleting"
      :ui="{ content: 'max-w-md', description: 'wrap-anywhere' }"
      :content="deleteModalContent"
    >
      <template #body>
        <div class="flex flex-col gap-4">
          <dl v-if="deleteRow" class="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
            <dt class="text-muted">
              {{ T.colDomain }}
            </dt>
            <dd class="font-mono break-all text-highlighted">
              {{ deleteRow.domain }}
            </dd>
            <dt class="text-muted">
              {{ T.colLinks }}
            </dt>
            <dd class="text-highlighted">
              {{ trackingDomainLinksText(deleteRow.linksCount) }}
            </dd>
          </dl>
          <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <UButton
              :label="T.cancel"
              color="neutral"
              variant="outline"
              class="justify-center"
              :disabled="deleting"
              data-testid="st-td-delete-cancel"
              @click="deleteOpen = false"
            />
            <UButton
              :label="T.deleteConfirm"
              icon="i-lucide-trash-2"
              color="error"
              class="justify-center"
              :loading="deleting"
              data-testid="st-td-delete-confirm"
              @click="confirmDelete"
            />
          </div>
        </div>
      </template>
    </UModal>
  </div>
</template>
