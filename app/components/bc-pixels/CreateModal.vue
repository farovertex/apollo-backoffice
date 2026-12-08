<script setup lang="ts">
/**
 * FEAT-102 (spec "UI behaviour → Create modal", AC-22; api-contract.md v1 §3.1–§3.2, §7.4 `bpx-create-*`).
 * Opens with one `GET /bc-pixels/options` (the selectable sites). Choosing a site re-reads
 * `GET /bc-pixels/options?siteId=` → the logins of that site's workspace with their BC orgs, the suggested name,
 * the site's current pixel and `canCreate` / `reason`. The login select lists only those logins; the BC select
 * follows the login (one entry → chosen automatically). The name is prefilled with the suggestion and validated
 * inline (empty / > `nameMax`). A site with a current pixel needs the `replace` checkbox before submit is enabled.
 * Submit → exactly one `POST /bc-pixels` (`retry: 0`) with `{ siteId, tiktokAccountId, bcOrgId, name, replace }`
 * → 202 → the modal closes and emits `created`; the page follows the create job. 409 → the API's `error` verbatim:
 * `nameTaken` under the name field, anything else in `bpx-create-error`; the modal stays open.
 *
 * FEAT-106 (v1.14 §D.2, AC-4..12) — "ดึงข้อมูล mssg ใหม่" (`bpx-create-mssg-sync[data-state]`), next to the site select
 * once the list has loaded. Target = the chosen site's `mssgAccountId`; no site chosen → the one account of the list
 * when every site belongs to it, else disabled with `bpx-create-mssg-sync-hint`. One press = one
 * `POST /mssg-accounts/:id/sync` (`retry: 0`), then `useMssgPoll` follows `GET /mssg-accounts/:id` every 2 s while
 * THAT job is open (one loop, never two reads in flight, stopped on close / unmount / deadline). Meanwhile the button
 * reads "กำลังดึงข้อมูล mssg…" and submit is disabled; the site select stays usable. `completed` → one
 * `GET /bc-pixels/options`, then (site still listed) one `?siteId=` that keeps the site, login, BC, a typed name and
 * `replace` when they still exist (`loadOptions(id, keep)`; a normal site change still clears the form); a site no
 * longer listed is unselected. `failed` / `cancelled` / deadline / 409 / 404 → `bpx-create-mssg-sync-error`, nothing
 * reloaded. Opening the modal, choosing a site and reopening never call `/mssg-accounts/*`.
 */
import * as z from 'zod'
import type { FormSubmitEvent, ModalProps } from '@nuxt/ui'
import type {
  PixelCreateAccepted,
  PixelCreateBody,
  PixelOptionAccount,
  PixelOptionSite,
  PixelOptionsSiteResponse,
  PixelOptionsSitesResponse
} from '#shared/types/bc-pixels'
import type { MssgAccountView } from '#shared/types/mssg-accounts'

const emit = defineEmits<{
  created: [accepted: PixelCreateAccepted]
}>()

const open = defineModel<boolean>('open', { default: false })
// UModal's root is renderless: the testid goes onto the rendered DialogContent through `content`
const modalContent = { 'data-testid': 'bpx-create-modal' } as ModalProps['content']

const api = useApi()
const toast = useToast()

// ── sites (GET options) ──────────────────────────────────────────────────────────────────────────────────────────────
const sites = ref<PixelOptionSite[]>([])
const sitesPending = ref(false)
const sitesError = ref<string | null>(null)
/** the list has been read once in this opening (the refresh button shows from then on) */
const sitesLoaded = ref(false)
let sitesSeq = 0

async function loadSites() {
  const s = ++sitesSeq
  sitesPending.value = true
  sitesError.value = null
  try {
    const res = await api<PixelOptionsSitesResponse>('/bc-pixels/options', { retry: 0 })
    if (s !== sitesSeq) return
    sites.value = res.sites ?? []
    sitesLoaded.value = true
  } catch (e) {
    if (s !== sitesSeq) return
    sitesError.value = bcPixelFailure(e, 'โหลดรายการเว็บไม่สำเร็จ').message
  } finally {
    if (s === sitesSeq) sitesPending.value = false
  }
}

function siteHost(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

const siteItems = computed(() => sites.value.map(site => ({
  id: site.id,
  label: site.name || siteHost(site.url),
  description: [siteHost(site.url), site.accountLabel].filter(Boolean).join(' · '),
  hasPixel: !!site.currentPixel
})))

// ── chosen site → options?siteId= ────────────────────────────────────────────────────────────────────────────────────
const siteId = ref<string | undefined>(undefined)
const options = ref<PixelOptionsSiteResponse | null>(null)
const optionsPending = ref(false)
const optionsError = ref<string | null>(null)
let optionsSeq = 0

const accountId = ref<string | undefined>(undefined)
const orgId = ref<string | undefined>(undefined)
const replace = ref(false)
const state = reactive<{ name: string }>({ name: '' })
/** set on a 409 `nameTaken` until the name changes */
const serverNameError = ref<string | null>(null)
const submitting = ref(false)
const submitError = ref<string | null>(null)

/** what the post-sync reload keeps of the form (v1.14 §D.2) */
interface KeptForm {
  accountId: string | undefined
  orgId: string | undefined
  name: string
  /** the name differs from the suggestion it was prefilled with → the user's own */
  nameTyped: boolean
  replace: boolean
}

function keepForm(): KeptForm {
  return {
    accountId: accountId.value,
    orgId: orgId.value,
    name: state.name,
    nameTyped: !!options.value && state.name !== (options.value.suggestedName ?? ''),
    replace: replace.value
  }
}

/** the kept login / BC when they still exist in the new options (else the usual auto-pick), the typed name, `replace` */
function applyKept(res: PixelOptionsSiteResponse, kept: KeptForm) {
  state.name = kept.nameTyped ? kept.name : (res.suggestedName ?? '')
  replace.value = !!res.currentPixel && kept.replace
  const usable = res.accounts.filter(accountUsable)
  const acc = usable.find(a => a.id === kept.accountId) ?? (usable.length === 1 ? usable[0] : undefined)
  const orgs = acc?.orgs ?? []
  // a changed login re-runs the `accountId` watcher below, which picks the same way (single org or none)
  accountId.value = acc?.id
  orgId.value = acc && acc.id === kept.accountId && orgs.some(o => o.orgId === kept.orgId)
    ? kept.orgId
    : orgs.length === 1 ? orgs[0]!.orgId : undefined
}

/**
 * `kept` absent = a site change: the form starts over. `kept` given = the reload after an mssg refresh of the same
 * site: the old options stay until the answer (the fields show the skeleton meanwhile) and the form is carried over.
 */
async function loadOptions(id: string, kept?: KeptForm) {
  const s = ++optionsSeq
  optionsPending.value = true
  optionsError.value = null
  serverNameError.value = null
  submitError.value = null
  if (!kept) {
    options.value = null
    accountId.value = undefined
    orgId.value = undefined
    replace.value = false
  }
  try {
    const res = await api<PixelOptionsSiteResponse>('/bc-pixels/options', { retry: 0, query: { siteId: id } })
    if (s !== optionsSeq) return
    options.value = res
    if (kept) {
      applyKept(res, kept)
      return
    }
    state.name = res.suggestedName ?? ''
    // one login → chosen for the user (its BC follows below)
    const usable = res.accounts.filter(accountUsable)
    if (usable.length === 1) accountId.value = usable[0]!.id
  } catch (e) {
    if (s !== optionsSeq) return
    optionsError.value = bcPixelFailure(e, 'โหลดข้อมูลเว็บไม่สำเร็จ').message
  } finally {
    if (s === optionsSeq) optionsPending.value = false
  }
}

watch(siteId, (id) => {
  if (id) void loadOptions(id)
  else {
    optionsSeq++
    options.value = null
    optionsPending.value = false
    optionsError.value = null
  }
})

function accountUsable(a: PixelOptionAccount): boolean {
  return a.isActive && a.hasProfile && a.orgs.length > 0
}

const accounts = computed<PixelOptionAccount[]>(() => options.value?.accounts ?? [])
const accountItems = computed(() => accounts.value.map(a => ({
  id: a.id,
  label: a.label,
  description: !a.isActive ? 'account ถูกปิดใช้งาน' : !a.hasProfile ? 'ยังไม่มีโปรไฟล์ที่พร้อมใช้' : `${a.orgs.length} Business Center`,
  disabled: !accountUsable(a)
})))
const account = computed(() => accounts.value.find(a => a.id === accountId.value) ?? null)

const orgItems = computed(() => (account.value?.orgs ?? []).map(o => ({
  id: o.orgId,
  label: bcPixelOrgText(o),
  description: `${o.advertiserCount} บัญชีโฆษณา`
})))

// the BC follows the login: reset on change, auto-pick a single org
watch(accountId, () => {
  const orgs = account.value?.orgs ?? []
  orgId.value = orgs.length === 1 ? orgs[0]!.orgId : undefined
})

const nameMax = computed(() => options.value?.nameMax ?? BC_PIXEL_NAME_MAX)
watch(() => state.name, () => {
  serverNameError.value = null
})
/** live inline error (UForm only surfaces schema issues after a submit) */
const nameError = computed<string | undefined>(() => {
  if (serverNameError.value) return serverNameError.value
  if (!options.value) return undefined
  return pixelNameError(state.name, nameMax.value)
})

const schema = computed(() => z.object({
  name: z.string()
    .transform(normalizePixelName)
    .pipe(z.string().min(1, BC_PIXEL_TEXT.nameEmpty).max(nameMax.value, `ชื่อ pixel ยาวได้ไม่เกิน ${nameMax.value} ตัวอักษร`))
}))
type Schema = { name: string }

const currentPixel = computed(() => options.value?.currentPixel ?? null)
/** `canCreate: false` → the reason sentence (a current pixel never sets it; the modal offers `replace`) */
const blockedText = computed<string | null>(() => {
  const o = options.value
  if (!o || o.canCreate) return null
  return bcPixelConflictText(o.reason)
})

const canSubmit = computed(() =>
  !!options.value
  && !blockedText.value
  && !!siteId.value
  && !!accountId.value
  && !!orgId.value
  && !nameError.value
  && (!currentPixel.value || replace.value)
  && !optionsPending.value
  && !syncing.value
  && !submitting.value
)

// ── v1.14 §D.2 "ดึงข้อมูล mssg ใหม่" ────────────────────────────────────────────────────────────────────────────────
/** bumped on every open and close: an answer of an earlier opening is dropped */
let openGen = 0
/** the `mssgSync` job this press started (the poll follows the account until THIS job ends) */
const syncJobId = ref<string | null>(null)
const syncPosting = ref(false)
const syncReloading = ref(false)
const syncError = ref<string | null>(null)

const syncPoll = useMssgPoll({
  read: id => api<MssgAccountView>(`/mssg-accounts/${encodeURIComponent(id)}`, { retry: 0 }),
  onUpdate: () => {},
  // the account's `job` is its latest one: a newer job there means ours already ended
  needsPoll: view => !!syncJobId.value && view.job?.id === syncJobId.value && mssgJobIsOpen(view.job),
  onEnd: (view) => {
    void onSyncEnd(view)
  },
  onGone: () => endSync(BC_PIXEL_MSSG_SYNC_TEXT.notFound),
  onTimeout: () => endSync(bcPixelMssgSyncFailedText(MSSG_POLL_TIMEOUT_TEXT))
})

/** POST in flight, job followed, or the options re-read after it */
const syncing = computed(() => syncPosting.value || syncPoll.polling.value.length > 0 || syncReloading.value)

/** the chosen site's mssg account; no site chosen → the single account of the list, if there is exactly one */
const syncTarget = computed<string | null>(() => {
  if (siteId.value) {
    return sites.value.find(x => x.id === siteId.value)?.mssgAccountId
      ?? options.value?.site.mssgAccountId
      ?? null
  }
  const ids = new Set(sites.value.map(x => x.mssgAccountId).filter(Boolean))
  return ids.size === 1 ? [...ids][0]! : null
})
const showSyncHint = computed(() => sitesLoaded.value && sites.value.length > 0 && !syncTarget.value && !syncing.value)

function endSync(error: string | null) {
  syncJobId.value = null
  syncError.value = error
}

function stopSync() {
  openGen++
  syncPoll.stopAll()
  syncJobId.value = null
  syncPosting.value = false
  syncReloading.value = false
}

async function startSync() {
  const id = syncTarget.value
  if (!id || syncing.value || submitting.value) return
  const gen = openGen
  syncError.value = null
  syncPosting.value = true
  try {
    // retry: 0 — exactly one POST per press (a retry would queue a second sync job)
    const view = await api<MssgAccountView>(`/mssg-accounts/${encodeURIComponent(id)}/sync`, { method: 'POST', retry: 0 })
    if (gen !== openGen) return
    syncJobId.value = view.job?.id ?? null
    if (view.job && mssgJobIsOpen(view.job)) syncPoll.follow(id)
    else await onSyncEnd(view)
  } catch (e) {
    if (gen !== openGen) return
    // 409 → the mssg conflict text of `reason` (jobInProgress / notConnected / profileMissing); no poll
    const f = mssgFailure(e, BC_PIXEL_MSSG_SYNC_TEXT.failed)
    endSync(f.status === 404 ? BC_PIXEL_MSSG_SYNC_TEXT.notFound : f.message)
  } finally {
    if (gen === openGen) syncPosting.value = false
  }
}

async function onSyncEnd(view: MssgAccountView) {
  const ours = syncJobId.value
  syncJobId.value = null
  const status = view.job && ours && view.job.id === ours ? view.job.status : null
  if (status === 'failed' || status === 'cancelled') {
    endSync(bcPixelMssgSyncFailedText(view.lastError?.code ? mssgErrorText(view.lastError.code) : null))
    return
  }
  // completed — or a newer job of the account already replaced ours in the view: re-read either way (toast only for ours)
  await reloadAfterSync(status === 'completed')
}

/** one `GET /bc-pixels/options`, then (site chosen and still listed) one `?siteId=` that keeps the form */
async function reloadAfterSync(announce: boolean) {
  const gen = openGen
  syncReloading.value = true
  try {
    await loadSites()
    if (gen !== openGen || sitesError.value) return
    const id = siteId.value
    if (id) {
      if (sites.value.some(x => x.id === id)) await loadOptions(id, keepForm())
      else siteId.value = undefined // the watcher clears the options
    }
    if (gen !== openGen) return
    if (announce && !optionsError.value) toast.add({ title: BC_PIXEL_MSSG_SYNC_TEXT.done, color: 'success' })
  } finally {
    if (gen === openGen) syncReloading.value = false
  }
}

function reset() {
  sitesSeq++
  optionsSeq++
  stopSync()
  syncError.value = null
  sitesLoaded.value = false
  siteId.value = undefined
  options.value = null
  optionsError.value = null
  accountId.value = undefined
  orgId.value = undefined
  replace.value = false
  state.name = ''
  serverNameError.value = null
  submitError.value = null
  submitting.value = false
}

watch(open, (isOpen) => {
  if (isOpen) {
    reset()
    void loadSites()
  } else {
    // closing stops the follow-up; reopening never starts a sync (AC-11)
    stopSync()
  }
}, { immediate: true })

async function onSubmit(event: FormSubmitEvent<Schema>) {
  if (!canSubmit.value || !siteId.value || !accountId.value || !orgId.value) return
  submitting.value = true
  submitError.value = null
  const body: PixelCreateBody = {
    siteId: siteId.value,
    tiktokAccountId: accountId.value,
    bcOrgId: orgId.value,
    name: event.data.name,
    replace: !!currentPixel.value && replace.value
  }
  try {
    // retry: 0 — exactly one POST per click (a retry would queue a second create job)
    const res = await api<PixelCreateAccepted>('/bc-pixels', { method: 'POST', retry: 0, body })
    open.value = false
    emit('created', res)
  } catch (e) {
    const f = bcPixelFailure(e, BC_PIXEL_TOAST.createFailed)
    if (f.reason === 'nameTaken') serverNameError.value = f.message
    else submitError.value = f.message
    toast.add({ title: BC_PIXEL_TOAST.createFailed, description: f.message, color: 'error' })
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="สร้าง pixel"
    description="สร้าง pixel ใน Business Center ของบัญชี TikTok สำหรับเว็บ mssg หนึ่งเว็บ"
    :dismissible="!submitting"
    :ui="{ content: 'max-w-lg' }"
    :content="modalContent"
  >
    <template #body>
      <UForm
        :schema="schema"
        :state="state"
        :validate-on="['input']"
        class="space-y-4"
        @submit="onSubmit"
      >
        <UAlert
          v-if="sitesError"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="sitesError"
          data-testid="bpx-create-error"
        >
          <template #actions>
            <UButton
              label="ลองใหม่"
              color="error"
              variant="solid"
              size="xs"
              @click="loadSites()"
            />
          </template>
        </UAlert>

        <UFormField label="เว็บ" name="siteId" required>
          <div class="flex flex-wrap items-center gap-2">
            <USelectMenu
              v-model="siteId"
              :items="siteItems"
              value-key="id"
              :search-input="{ placeholder: 'ค้นหาเว็บ' }"
              :loading="sitesPending"
              :disabled="sitesPending || submitting"
              :placeholder="sitesPending ? 'กำลังโหลด…' : 'เลือกเว็บ'"
              icon="i-lucide-globe"
              class="min-w-0 grow basis-60"
              data-testid="bpx-create-site"
            >
              <template #item-trailing="{ item }">
                <UBadge
                  v-if="item.hasPixel"
                  color="warning"
                  variant="subtle"
                  size="sm"
                  class="whitespace-nowrap"
                >
                  {{ BC_PIXEL_TEXT.hasPixel }}
                </UBadge>
              </template>
            </USelectMenu>
            <UButton
              v-if="sitesLoaded"
              :label="syncing ? BC_PIXEL_MSSG_SYNC_TEXT.syncing : BC_PIXEL_MSSG_SYNC_TEXT.button"
              icon="i-lucide-refresh-cw"
              color="neutral"
              variant="outline"
              :loading="syncing"
              :disabled="!syncTarget || syncing || submitting"
              :data-state="syncing ? 'syncing' : 'idle'"
              class="shrink-0"
              data-testid="bpx-create-mssg-sync"
              @click="startSync"
            />
          </div>
          <p
            v-if="showSyncHint"
            class="mt-1.5 text-xs text-muted"
            data-testid="bpx-create-mssg-sync-hint"
          >
            {{ BC_PIXEL_MSSG_SYNC_TEXT.hint }}
          </p>
          <p
            v-if="syncError"
            class="mt-1.5 flex items-start gap-1.5 text-xs text-error"
            role="alert"
            data-testid="bpx-create-mssg-sync-error"
          >
            <UIcon name="i-lucide-circle-x" class="mt-0.5 size-3.5 shrink-0" />
            <span class="min-w-0 break-words">{{ syncError }}</span>
          </p>
        </UFormField>

        <div v-if="optionsPending" class="space-y-2">
          <USkeleton class="h-8 w-full" />
          <USkeleton class="h-8 w-full" />
        </div>

        <UAlert
          v-else-if="optionsError"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="optionsError"
          data-testid="bpx-create-error"
        >
          <template #actions>
            <UButton
              label="ลองใหม่"
              color="error"
              variant="solid"
              size="xs"
              @click="siteId && loadOptions(siteId)"
            />
          </template>
        </UAlert>

        <template v-else-if="options">
          <UAlert
            v-if="blockedText"
            color="warning"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            title="สร้างไม่ได้ตอนนี้"
            :description="blockedText"
            role="alert"
            data-testid="bpx-create-blocked"
            :data-reason="options.reason ?? ''"
          />

          <div
            v-if="currentPixel"
            class="space-y-2 rounded-md border border-warning/40 bg-warning/5 p-3 text-sm"
          >
            <p class="text-highlighted">
              {{ BC_PIXEL_TEXT.hasPixel }}: <span class="font-medium">{{ currentPixel.name }}</span>
              <span class="font-mono text-muted"> (…{{ currentPixel.pixelCodeLast4 }})</span>
            </p>
            <UCheckbox
              v-model="replace"
              :label="BC_PIXEL_TEXT.replace"
              :disabled="submitting"
              data-testid="bpx-create-replace"
            />
          </div>

          <UFormField label="บัญชี TikTok (login)" name="tiktokAccountId" required>
            <USelectMenu
              v-model="accountId"
              :items="accountItems"
              value-key="id"
              :search-input="false"
              :disabled="submitting || !!blockedText || accountItems.length === 0"
              placeholder="เลือกบัญชี"
              icon="i-lucide-user-round"
              class="w-full"
              data-testid="bpx-create-account"
            />
          </UFormField>

          <UFormField label="Business Center" name="bcOrgId" required>
            <USelectMenu
              v-model="orgId"
              :items="orgItems"
              value-key="id"
              :search-input="false"
              :disabled="submitting || !!blockedText || !accountId"
              :placeholder="accountId ? 'เลือก Business Center' : 'เลือกบัญชีก่อน'"
              icon="i-lucide-building-2"
              class="w-full"
              data-testid="bpx-create-org"
            />
          </UFormField>

          <UFormField
            label="ชื่อ pixel"
            name="name"
            required
            :error="nameError"
          >
            <UInput
              v-model="state.name"
              autocomplete="off"
              placeholder="ชื่อ pixel"
              class="w-full"
              :maxlength="nameMax + 20"
              :disabled="submitting || !!blockedText"
              data-testid="bpx-create-name"
            />
            <template #error="{ error }">
              <span data-testid="bpx-create-name-error">{{ error }}</span>
            </template>
          </UFormField>
        </template>

        <p
          class="flex items-start gap-1.5 text-xs text-warning"
          data-testid="bpx-create-warning"
        >
          <UIcon name="i-lucide-triangle-alert" class="mt-0.5 size-3.5 shrink-0" />
          <span>{{ BC_PIXEL_TEXT.createWarning }}</span>
        </p>

        <UAlert
          v-if="submitError"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="submitError"
          role="alert"
          data-testid="bpx-create-error"
        />

        <div class="flex flex-wrap justify-end gap-2">
          <UButton
            label="ยกเลิก"
            color="neutral"
            variant="subtle"
            :disabled="submitting"
            data-testid="bpx-create-cancel"
            @click="open = false"
          />
          <UButton
            label="สร้าง pixel"
            icon="i-lucide-plus"
            color="primary"
            variant="solid"
            type="submit"
            :disabled="!canSubmit"
            :loading="submitting"
            data-testid="bpx-create-submit"
          />
        </div>
      </UForm>
    </template>
  </UModal>
</template>
