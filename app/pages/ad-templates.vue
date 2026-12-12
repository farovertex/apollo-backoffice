<script setup lang="ts">
/**
 * FEAT-012 — Ad templates (function 6.9; api-contract.md **v1**
 * `GET/POST/PATCH/DELETE /ad-templates`). Sibling of `/ad-group-templates` (6.8): same structure,
 * same states, own collection — the two pages are independent and share no code on purpose
 * (the Lead's brief keeps 6.8 untouched this round).
 *
 * Server-side list: exactly one `GET /backend/ad-templates?page=<n>&limit=20[&q=<q>]` per load /
 * Refresh / page change / 300 ms-debounced search / after create / edit / delete (`q` is omitted
 * while the search box is empty). Count line and pagination come from `total`, never from the
 * rendered rows.
 * `GET /backend/ad-templates/options` is issued **once per page lifetime**; the form modal receives
 * the result as a prop and never re-fetches it. Every enum is rendered with the Thai label from that
 * response — the BO hard-codes no enum label (`First authorized post` / `First in library` are
 * English page chrome, spec A8).
 * A 403 on the list (a Payment-only admin that typed the URL) renders `adt-forbidden` with the API
 * text; no redirect, the sidebar item is hidden for that admin anyway (display-only, the API is the
 * authority).
 * The table is plain markup (not `UTable`) so every `<tr>` can carry `data-id`.
 *
 * **FEAT-042** (api-contract v1 §1.2, §2.2 · spec AC-14): the column "โพสต์" shows the post the Spark code
 * points at — the cover (`row` size; the bytes are requested only while `postInfo.cover.ok`, one request per
 * template id + `checkedAt`, cached and shared with the modal; otherwise the component's placeholder box, so
 * every row has an image slot), the status chip, the reason as a tooltip on `invalid` / `failed`, and "ตรวจ"
 * on a template that was never checked. The Spark code itself is **not** a column any more (human decision
 * 2026-10-11): it is a write-only secret, the post image says what it points at. While any row is `verifying` the list is
 * re-read every 2 s for at most 2 min (`adt-page[data-polling]`), silently — the table never blinks for it.
 *
 * **FEAT-045** (api-contract v1 §3 · spec AC-9…AC-15): the UTM of a template is a snapshot that
 * `campaignOrders.adConfig.utm` / `builds.utm` / `ads.utm` keep forever, so changing it here leaves every older
 * campaign reporting under the old key. The third row action `adt-utm-sync` (between Edit and Delete, disabled
 * with a `title` while the row is unbound) opens `AdTemplatesUtmSyncModal`, which previews the affected rows with
 * `POST /ad-templates/:id/utm/sync { dryRun: true }` and writes them on confirm. After a save that changed the
 * UTM **key** (the 4 ids — `utmChanged` alone is not enough, spec AS-10) the page opens that modal by itself with
 * `prompted = true`, as soon as the form modal is closed — which since 2026-10-16 is every accepted save, so the
 * prompt normally opens right away; `pendingPrompt` stays as the fallback for a form that is still open when the
 * save is emitted. A sync never changes the row itself — the single `reload()` afterwards only keeps the page honest.
 *
 * **FEAT-050** (spec AC-18): the name cell carries the badge `adt-addon-badge` ("บัตรดิสเพลย์") for every row
 * whose `config.addOn` is not `null`. It is read from the list row the page already has — no new column, no
 * extra request, and the resolved `addOnImage` of the view is not used here (the list shows no thumbnail).
 *
 * **FEAT-054** (spec AC-15): a second badge `adt-cta-image-badge` ("ปุ่มรูปภาพ") next to `adt-addon-badge`, for
 * every row whose instant page's CTA button is an image (`config.destination.page.buttonImageId`, via
 * `utils/ad-cta-image.ts#hasButtonImage` — same "read from the row, no extra request" rule).
 *
 * **FEAT-057** (api-contract v1 §1.2, §4, §5 · spec AC-13, AC-14, AC-15, AC-17): the list now shows **every**
 * admin's templates, so the three writing row actions follow the view key `canEdit` (`createdBy` = caller, or
 * GOD): `adt-edit`, `adt-utm-sync` and `adt-delete` are **rendered only** for a row with `canEdit: true` — not
 * disabled, simply absent (A10; the `Created by` column says who owns the row). The new first action
 * `adt-duplicate` is on **every** row: it opens the same form modal in duplicate mode (`duplicateFrom`,
 * `template` still null), which POSTs a new template of the caller's own with `duplicateOf` (the API copies the
 * source's secret Spark code when the body omits it) and reloads page 1 like any create — it emits `created`,
 * so the FEAT-045 UTM-sync prompt above never fires for a duplicate. A stale page whose PATCH / DELETE /
 * UTM-sync is refused with 403 `TEMPLATE_NOT_OWNER` shows the API text where that modal already shows its
 * errors (`adt-form-error` / the delete toast / the sync modal's error) and the list is re-read afterwards.
 *
 * **FEAT-058** (api-contract v1 §1–§3 · spec AC-4..8, AC-10): a **Created by** select (`adt-filter-created-by`)
 * right after the search box filters the list by `workspaceId` (including the FEAT-042 silent poll). Default =
 * `useAuth().context.homeWorkspaceId` (fallback `all`) for an Admin; **TASK-templates-default-filter
 * (2026-10-27)**: a GOD opens on `Everyone` (`all`) instead — FEAT-058 decision A4 flipped by the human. The
 * first list request already carries the default, before
 * `GET /ad-templates/creators` (fetched once per page lifetime) has answered — items fall back to `Everyone` +
 * `<admin.username> (me)` from the session until then or on a failed `/creators` (silent, `data-creators`).
 * Changing the select resets the page to 1 and collapses into one list request, like the search box. Three
 * empty states beyond the unchanged `adt-empty` / `adt-no-match`: `adt-empty-mine` (filter = me),
 * `adt-empty-creator` (another creator), both with `adt-show-all` to fall back to `Everyone`. After a create
 * or duplicate, a filter on another creator switches to **me** before the single `reload(1)` (the new row is
 * always the caller's own); `all` / `me` keep the filter, like edit / delete / UTM-sync.
 *
 * **FEAT-090** (api-contract v1 §2.3 · spec "UI behaviour" §1, AC-14): the UTM cell carries the owner of the
 * row's UTM key underneath its summary — `adt-row-utm-owner` (`utmOwner.displayName`), rendered only when the
 * view's new key is non-null (no UTM / a key with no owner row / a deleted admin → nothing). Read-only: a key
 * is moved on the GOD page `/settings/utm-keys`, never here, and there is no new filter.
 *
 * **FEAT-104** (api-contract v1 §2.3 · spec AC-19): a destination filter `adt-filter-destination` (`ทุกปลายทาง`
 * = no param, then `options.destinationMode` → `?destination=instantPage|url`, part of `queryKey`, resets the
 * page like the others) and the column **Destination** in place of "Instant page": the badge
 * `adt-destination-badge` (Instant Page / Website URL) + the former text of the column (`adt-destination`), or
 * `ลิงก์ของ pixel` for a `url` template. The FEAT-054 image badge only reads an Instant Page row.
 */
import { formatTimeAgo } from '@vueuse/core'
import type { FetchError } from 'ofetch'
import type { ApiErrorBody } from '#shared/types/auth'
import type {
  AdTemplate,
  AdTemplateOptions,
  AdTemplatesResponse,
  Creator,
  CreatorsResponse,
  VerifyPostInfoResponse
} from '#shared/types/ad-templates'
import { AD_ADD_ON_LABEL } from '~/utils/ad-add-on'
import { BUTTON_IMAGE_LABEL, hasButtonImage } from '~/utils/ad-cta-image'
import { ctaSummary, ctaValuesFrom } from '~/utils/ad-cta'
import { instantPageOf } from '#shared/types/ad-templates'
import {
  DESTINATION_BADGE,
  DESTINATION_URL,
  DESTINATION_WEBSITE_URL,
  URL_DESTINATION_TEXT,
  destinationBadgeColor,
  destinationOfTemplate,
  websiteUrlOfConfig
} from '~/utils/objective'

useSeoMeta({ title: 'Ad templates' })

const LIMIT = 20
const DEBOUNCE_MS = 300
/** FEAT-042 — list poll while a lookup is running (spec §Behaviour — BO 2) */
const POST_POLL_MS = 2000
const POST_POLL_MAX_MS = 120_000

const api = useApi()
const toast = useToast()

// ── options (one request per page lifetime, reused by the modals) ────────────────────────────────────────────────────
const options = ref<AdTemplateOptions | null>(null)
const optionsError = ref<string | null>(null)

async function loadOptions() {
  try {
    // retry: 0 — exactly one request; never re-issued (Refresh reloads the list only)
    options.value = await api<AdTemplateOptions>('/ad-templates/options', { retry: 0 })
    optionsError.value = null
  } catch (e) {
    const err = e as FetchError<Partial<ApiErrorBody>>
    options.value = null
    optionsError.value = err.data?.error ?? err.message ?? 'Unexpected error'
  }
}

// ── FEAT-058 · Created by filter ─────────────────────────────────────────────────────────────────────────────────────
const auth = useAuth()
const homeWorkspaceId = computed(() => auth.context.value?.homeWorkspaceId ?? null)

const isGod = computed(() => (auth.admin.value?.roles ?? []).includes('GOD'))

/** default = `Everyone` for a GOD, own workspace for an Admin (fallback `all`); never waits for `/creators` */
const createdBy = ref<string>(isGod.value ? 'all' : (homeWorkspaceId.value ?? 'all'))

const creators = ref<Creator[]>([])
const creatorsStatus = ref<'pending' | 'ready' | 'error'>('pending')

async function loadCreators() {
  try {
    // retry: 0, once per page lifetime — Refresh never re-issues it
    const res = await api<CreatorsResponse>('/ad-templates/creators', { retry: 0 })
    creators.value = res.creators ?? []
    creatorsStatus.value = 'ready'
  } catch {
    // silent — fallback items below, no alert, no console error
    creators.value = []
    creatorsStatus.value = 'error'
  }
}

const EVERYONE_ITEM = { label: 'Everyone', value: 'all' }

/** before `/creators` resolves and when it fails: `Everyone` + `<admin.username> (me)` from the session */
function fallbackCreatedByItems(): { label: string, value: string }[] {
  const home = homeWorkspaceId.value
  if (!home) return [EVERYONE_ITEM]
  const username = auth.admin.value?.username ?? 'me'
  return [EVERYONE_ITEM, { label: `${username} (me)`, value: home }]
}

function creatorLabel(creator: Creator): string {
  const base = creator.username ?? creator.workspaceName ?? creator.workspaceId.slice(-4)
  return creator.me ? `${base} (me)` : base
}

const createdByItems = computed(() => {
  if (creatorsStatus.value !== 'ready') return fallbackCreatedByItems()
  return [EVERYONE_ITEM, ...creators.value.map(creator => ({ label: creatorLabel(creator), value: creator.workspaceId }))]
})

// ── list ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
const page = ref(1)
const search = ref('')
const searchDebounced = refDebounced(search, DEBOUNCE_MS)

const items = ref<AdTemplate[]>([])
const total = ref(0)
const pending = ref(true)
const loaded = ref(false)
const error = ref<string | null>(null)
const forbidden = ref<string | null>(null)
// bumped on every request so a late response from a superseded query is dropped
let session = 0

/**
 * FEAT-104 (spec AC-19) — destination filter `adt-filter-destination`: `ทุกปลายทาง` (`all`, no param) first, then
 * `options.destinationMode`; anything else sends `?destination=<mode>`.
 */
const DESTINATION_ALL = 'all'
const destinationFilter = ref<string>(DESTINATION_ALL)
const destinationFilterItems = computed(() => [
  { label: 'ทุกปลายทาง', value: DESTINATION_ALL },
  ...(options.value?.destinationMode ?? []).map(item => ({ label: item.label, value: item.value }))
])
const hasDestinationFilter = computed(() => destinationFilter.value !== DESTINATION_ALL)

/** `silent` = a FEAT-042 poll tick: the same single request, but the table is not dimmed for it */
async function load(silent = false) {
  const s = ++session
  if (!silent) pending.value = true
  error.value = null
  const q = searchDebounced.value.trim()
  try {
    // retry: 0 — exactly one request per load, ofetch must not re-issue it on 5xx
    const res = await api<AdTemplatesResponse>('/ad-templates', {
      retry: 0,
      query: {
        page: page.value,
        limit: LIMIT,
        q: q || undefined,
        workspaceId: createdBy.value !== 'all' ? createdBy.value : undefined,
        // FEAT-104 (api-contract v1 §2.3) — only when a destination is picked
        destination: destinationFilter.value !== DESTINATION_ALL ? destinationFilter.value : undefined
      }
    })
    if (s !== session) return
    items.value = res.templates ?? []
    total.value = res.total ?? items.value.length
    loaded.value = true
    forbidden.value = null
  } catch (e) {
    if (s !== session) return
    const err = e as FetchError<Partial<ApiErrorBody>>
    const message = err.data?.error ?? err.message ?? 'Unexpected error'
    // a failed poll tick must not wipe the table — the next tick, Refresh or a search tries again
    if (silent) return
    items.value = []
    total.value = 0
    if ((err.response?.status ?? err.statusCode) === 403) forbidden.value = message
    else error.value = message
  } finally {
    if (!silent && s === session) pending.value = false
  }
}

// a new search starts at page 1 — registered before the queryKey watcher so both changes collapse into one request
watch(searchDebounced, () => {
  page.value = 1
})

// FEAT-058 — same rule for the Created by filter, registered before the queryKey watcher
watch(createdBy, () => {
  page.value = 1
})

// FEAT-104 — and for the destination filter
watch(destinationFilter, () => {
  page.value = 1
})

const queryKey = computed(() =>
  `${page.value}|${searchDebounced.value.trim()}|${createdBy.value}|${destinationFilter.value}`
)
watch(queryKey, () => {
  void load()
})

// ── FEAT-042 · post info: poll while a lookup runs, verify on demand ────────────────────────────────────────────────
/** at least one row is waiting for the worker → the list is re-read silently every 2 s */
const anyVerifying = computed(() => items.value.some(template => isPostInfoVerifying(template.postInfo)))
const polling = ref(false)
let pollTimer: ReturnType<typeof setInterval> | null = null
let pollDeadline = 0
/** templates whose verify request is in flight (the row's button spins) */
const verifying = ref<string[]>([])

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
  polling.value = false
}

function startPolling() {
  if (pollTimer) return
  pollDeadline = Date.now() + POST_POLL_MAX_MS
  polling.value = true
  pollTimer = setInterval(() => {
    // after 2 min the row keeps its chip; the sweep ends the lookup and a Refresh shows the result
    if (Date.now() >= pollDeadline) {
      stopPolling()
      return
    }
    void load(true)
  }, POST_POLL_MS)
}

watch(anyVerifying, (running) => {
  if (running) startPolling()
  else stopPolling()
})

/** "ตรวจ" on a row that was never checked (api-contract §2.2) */
async function verifyPost(template: AdTemplate) {
  if (verifying.value.includes(template.id)) return
  verifying.value = [...verifying.value, template.id]
  try {
    // retry: 0 — exactly one POST per click
    const res = await api<VerifyPostInfoResponse>(
      `/ad-templates/${encodeURIComponent(template.id)}/post-info/verify`,
      { method: 'POST', retry: 0 }
    )
    // the row carries the summary; the full view the endpoint answers with is assignable to it
    const row = items.value.find(item => item.id === template.id)
    if (row) row.postInfo = res.postInfo ?? null
    if (isPostInfoVerifying(res.postInfo)) startPolling()
  } catch (e) {
    const err = e as FetchError<Partial<ApiErrorBody>>
    const status = err.response?.status ?? err.statusCode
    if (status === 409) {
      toast.add({
        title: 'กำลังตรวจอยู่แล้ว',
        description: err.data?.error,
        icon: 'i-lucide-loader-circle',
        color: 'info'
      })
      // a lookup is already running (or the feature is off) — one read shows which of the two it is
      await load(true)
      return
    }
    toast.add({
      title: 'สั่งตรวจโพสต์ไม่ได้',
      description: err.data?.error ?? err.message,
      icon: 'i-lucide-triangle-alert',
      color: 'error'
    })
  } finally {
    verifying.value = verifying.value.filter(id => id !== template.id)
  }
}

onMounted(() => {
  void load()
  void loadOptions()
  void loadCreators()
})

onUnmounted(() => {
  session++
  stopPolling()
})

/** one request after a mutation: either through the page watcher (page really changes) or directly */
function reload(target?: number) {
  if (target !== undefined && target !== page.value) page.value = target
  else void load()
}

const hasSearch = computed(() => searchDebounced.value.trim() !== '')
const isFilterAll = computed(() => createdBy.value === 'all')
const isFilterMine = computed(() => !isFilterAll.value && createdBy.value === homeWorkspaceId.value)
const isFilterOtherCreator = computed(() => !isFilterAll.value && !isFilterMine.value)

const baseEmpty = computed(() =>
  loaded.value && !error.value && !forbidden.value && total.value === 0 && !hasSearch.value
  && !hasDestinationFilter.value
)
const isEmpty = computed(() => baseEmpty.value && isFilterAll.value)
const isEmptyMine = computed(() => baseEmpty.value && isFilterMine.value)
const isEmptyCreator = computed(() => baseEmpty.value && isFilterOtherCreator.value)
const isNoMatch = computed(() =>
  loaded.value && !error.value && !forbidden.value && total.value === 0
  && (hasSearch.value || hasDestinationFilter.value)
)
const showTable = computed(() =>
  !error.value && !forbidden.value && !isEmpty.value && !isEmptyMine.value && !isEmptyCreator.value && !isNoMatch.value
)

function clearSearch() {
  search.value = ''
}

// ── presentation ─────────────────────────────────────────────────────────────────────────────────────────────────────
const now = useNow({ interval: 30_000 })
function timeAgo(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : formatTimeAgo(d, {}, now.value)
}

/**
 * Instant page cell: `New instant page` for the FEAT-017 `create` page, the page name for a legacy `named` page,
 * else the English chrome `First in library` (A8).
 */
function destinationCell(template: AdTemplate): string {
  // FEAT-104 — a Website URL template links to the site of the pixel chosen per advertiser at launch
  if (destinationOfTemplate(template) === DESTINATION_URL) return URL_DESTINATION_TEXT
  // FEAT-108 — a Sales Website template shows its own URL
  if (destinationOfTemplate(template) === DESTINATION_WEBSITE_URL) return websiteUrlOfConfig(template.config) ?? '—'
  const page = instantPageOf(template.config?.destination)?.page
  if (page?.selection === 'create') return 'New instant page'
  return page?.selection === 'named' ? page.name : 'First in library'
}

/** CTA cell: Thai labels of the selected call-to-action texts, from `/options` */
function ctaCell(template: AdTemplate): string {
  const values = ctaValuesFrom(template.config?.cta, options.value?.systemDefault?.cta?.values ?? [])
  return ctaSummary(values, options.value?.ctaValue)
}

/**
 * FEAT-038 — UTM cell (spec U2): `<prefix> · <campaign>` for a bound template, `—` for an unbound one and for
 * a template saved before the feature (no `utm` key at all).
 */
function utmCell(template: AdTemplate): string {
  const utm = template.config?.utm
  if (!utm?.prefix) return '—'
  return `${utm.prefix} · ${utm.campaign || '—'}`
}

/** Catalog cell: the part after `/` of `catalogVersion` (`v1`), `–` for a document this API never wrote */
function catalogCell(template: AdTemplate): string {
  const version = template.catalogVersion
  if (!version) return '–'
  return version.split('/')[1] ?? version
}

/** the row was authored against another catalog version than the one the API serves now (null included) */
function isStaleCatalog(template: AdTemplate): boolean {
  const current = options.value?.catalogVersion
  // without `/options` there is nothing to compare against — never cry wolf
  if (!current) return false
  return template.catalogVersion !== current
}

// row actions show their label only from `2xl` (1536 px); below that they are icon-only with a tooltip (FEAT-003)
const wideActions = useMediaQuery('(min-width: 1536px)')
const ACTION_LABEL_UI = { label: 'hidden 2xl:inline' }

// ── FEAT-045 · sync the template UTM into the orders it already produced ────────────────────────────────────────────
/** a row without a `prefix` (unbound, or saved before FEAT-038) has nothing to sync → the button is disabled */
function isUtmBound(template: AdTemplate): boolean {
  return Boolean(template.config?.utm?.prefix)
}

function syncHint(template: AdTemplate): string {
  return isUtmBound(template) ? 'Sync UTM' : 'Bind a UTM to this template first'
}

/** the 4 UTM ids that the reports join on, or `null` for an unbound template (api-contract §3.4) */
function utmKeyOf(template: AdTemplate | null): string[] | null {
  const utm = template?.config?.utm
  if (!utm?.prefix) return null
  return [utm.prefix, utm.sourceId, utm.mediumId, utm.campaignId]
}

/** two keys are the same set; a `null` on either side counts as different (so `unbound → bound` prompts) */
function sameUtmKey(a: string[] | null, b: string[] | null): boolean {
  if (!a || !b) return false
  return a.length === b.length && a.every((value, i) => value === b[i])
}

// ── modals ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const formOpen = ref(false)
const formTarget = ref<AdTemplate | null>(null)
/** FEAT-057 — the row a Duplicate click starts from; `formTarget` stays null (the modal creates) */
const duplicateTarget = ref<AdTemplate | null>(null)
const deleteOpen = ref(false)
const deleteTarget = ref<AdTemplate | null>(null)
const syncOpen = ref(false)
const syncTarget = ref<AdTemplate | null>(null)
const syncPrompted = ref(false)
/** the modal's write request is in flight → that row's button is disabled (api-contract §3.1) */
const syncPosting = ref(false)
/** fallback: a save changed the UTM while the form modal was somehow still open — prompt once it closes */
const pendingPrompt = ref<AdTemplate | null>(null)

function openCreate() {
  pendingPrompt.value = null
  formTarget.value = null
  duplicateTarget.value = null
  formOpen.value = true
}

function openEdit(template: AdTemplate) {
  pendingPrompt.value = null
  formTarget.value = template
  duplicateTarget.value = null
  formOpen.value = true
}

/**
 * FEAT-057 — the same modal in duplicate mode: create, pre-filled from this row, `duplicateOf` in the POST.
 * It emits `created`, never `updated`, so the FEAT-045 "sync the UTM into older orders" prompt can never fire
 * for a duplicate — a brand-new template has no older orders (spec "UI behaviour", 6.9 only).
 */
function openDuplicate(template: AdTemplate) {
  pendingPrompt.value = null
  formTarget.value = null
  duplicateTarget.value = template
  formOpen.value = true
}

function askDelete(template: AdTemplate) {
  pendingPrompt.value = null
  deleteTarget.value = template
  deleteOpen.value = true
}

function openUtmSync(template: AdTemplate) {
  if (!isUtmBound(template)) return
  pendingPrompt.value = null
  syncTarget.value = template
  syncPrompted.value = false
  syncOpen.value = true
}

/** the after-save prompt (api-contract §3.4): same modal, `data-prompted="true"` + the extra first line */
function promptUtmSync(template: AdTemplate) {
  pendingPrompt.value = null
  syncTarget.value = template
  syncPrompted.value = true
  syncOpen.value = true
}

watch(formOpen, (open) => {
  const pending = pendingPrompt.value
  if (!open && pending) promptUtmSync(pending)
})

function onSynced() {
  // nothing visible in the row changes; the single read keeps the page in sync with the API
  reload()
}

function onCreated() {
  // FEAT-058 — a filter on another creator would hide the new row (always the caller's own): switch to
  // `me` and let the createdBy/queryKey watchers collapse the page reset into the single list request;
  // calling reload(1) as well here would double the request (watcher + direct call both firing).
  if (isFilterOtherCreator.value) {
    createdBy.value = homeWorkspaceId.value ?? 'all'
    return
  }
  // the list is sorted by -updatedAt — the new row is on page 1
  reload(1)
}

function onUpdated(updated: AdTemplate) {
  // `formTarget` is the row as it was when Edit was clicked
  const after = utmKeyOf(updated)
  const utmChanged = after !== null && !sameUtmKey(utmKeyOf(formTarget.value), after)
  reload()
  if (!utmChanged) return
  // the save closes the form before it emits, so this normally prompts at once (fallback: wait for the close)
  if (formOpen.value) pendingPrompt.value = updated
  else promptUtmSync(updated)
}

function onDeleted() {
  // last row of a page → step back one page, otherwise reload the current one (one request either way)
  reload(items.value.length === 1 && page.value > 1 ? page.value - 1 : undefined)
}
</script>

<template>
  <UDashboardPanel id="ad-templates">
    <template #header>
      <UDashboardNavbar title="Ad templates">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>

        <template #right>
          <!-- two labelled buttons clip the H1 (`truncate`) at 390 px → icon-only below `sm`, aria-label keeps the name -->
          <UButton
            label="Refresh"
            aria-label="Refresh"
            icon="i-lucide-refresh-cw"
            color="neutral"
            variant="outline"
            :loading="pending"
            :ui="{ label: 'hidden sm:inline' }"
            data-testid="adt-refresh"
            @click="reload()"
          />
          <!-- a Payment-only admin that typed the URL gets 403 on the list: no Create at all (spec "AC-8") -->
          <UButton
            v-if="!forbidden"
            label="Create template"
            aria-label="Create template"
            icon="i-lucide-plus"
            color="primary"
            :disabled="!options"
            :ui="{ label: 'hidden sm:inline' }"
            data-testid="adt-create"
            @click="openCreate"
          />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div
        data-testid="adt-page"
        :data-pending="pending ? 'true' : 'false'"
        :data-polling="polling ? 'true' : 'false'"
        class="flex flex-1 flex-col gap-4"
      >
        <div v-if="!forbidden" class="flex flex-wrap items-center gap-1.5">
          <UInput
            v-model="search"
            class="w-full sm:max-w-sm"
            icon="i-lucide-search"
            placeholder="Search name or description"
            data-testid="adt-search"
          />
          <span :data-creators="creatorsStatus" data-testid="adt-filter-created-by-state">
            <USelect
              :model-value="createdBy"
              :items="createdByItems"
              :ui="{ trailingIcon: 'group-data-[state=open]:rotate-180 transition-transform duration-200' }"
              class="w-full sm:w-auto sm:min-w-48"
              aria-label="Created by"
              data-testid="adt-filter-created-by"
              @update:model-value="(v: string) => createdBy = v"
            />
          </span>
          <USelect
            v-model="destinationFilter"
            :items="destinationFilterItems"
            :ui="{ trailingIcon: 'group-data-[state=open]:rotate-180 transition-transform duration-200' }"
            class="w-full sm:w-auto sm:min-w-44"
            aria-label="Destination"
            data-testid="adt-filter-destination"
          />
        </div>

        <UAlert
          v-if="forbidden"
          color="error"
          variant="subtle"
          icon="i-lucide-shield-alert"
          title="You cannot access ad templates"
          :description="forbidden"
          data-testid="adt-forbidden"
        />

        <UAlert
          v-else-if="optionsError"
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          title="Could not load the template options"
          :description="optionsError"
          data-testid="adt-options-error"
        />

        <UAlert
          v-if="error && !forbidden"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          title="Could not load ad templates"
          :description="error"
          data-testid="adt-error"
        >
          <template #actions>
            <UButton
              label="Retry"
              icon="i-lucide-refresh-cw"
              color="error"
              variant="solid"
              size="xs"
              :loading="pending"
              data-testid="adt-retry"
              @click="load()"
            />
          </template>
        </UAlert>

        <UEmpty
          v-else-if="isEmpty"
          icon="i-lucide-clapperboard"
          title="No ad templates yet"
          description="Create one from the TikTok defaults"
          data-testid="adt-empty"
        >
          <template #actions>
            <UButton
              label="Create template"
              icon="i-lucide-plus"
              color="primary"
              :disabled="!options"
              data-testid="adt-empty-create"
              @click="openCreate"
            />
          </template>
        </UEmpty>

        <UEmpty
          v-else-if="isEmptyMine"
          icon="i-lucide-clapperboard"
          title="You have no templates yet"
          description="Create one, or look at everyone's templates"
          data-testid="adt-empty-mine"
        >
          <template #actions>
            <UButton
              label="Create template"
              icon="i-lucide-plus"
              color="primary"
              :disabled="!options"
              data-testid="adt-empty-create"
              @click="openCreate"
            />
            <UButton
              label="Show everyone's templates"
              icon="i-lucide-users"
              color="neutral"
              variant="outline"
              data-testid="adt-show-all"
              @click="createdBy = 'all'"
            />
          </template>
        </UEmpty>

        <UEmpty
          v-else-if="isEmptyCreator"
          icon="i-lucide-search-x"
          title="No templates from this creator"
          data-testid="adt-empty-creator"
        >
          <template #actions>
            <UButton
              label="Show everyone's templates"
              icon="i-lucide-users"
              color="neutral"
              variant="outline"
              data-testid="adt-show-all"
              @click="createdBy = 'all'"
            />
          </template>
        </UEmpty>

        <UEmpty
          v-else-if="isNoMatch"
          icon="i-lucide-search-x"
          :title="hasSearch ? 'No templates match your search' : 'No templates with this destination'"
          data-testid="adt-no-match"
        >
          <template #actions>
            <UButton
              v-if="hasDestinationFilter"
              label="All destinations"
              icon="i-lucide-x"
              color="neutral"
              variant="outline"
              data-testid="adt-clear-destination"
              @click="destinationFilter = DESTINATION_ALL"
            />
            <UButton
              v-if="hasSearch"
              label="Clear search"
              icon="i-lucide-x"
              color="neutral"
              variant="outline"
              data-testid="adt-clear-search"
              @click="clearSearch"
            />
          </template>
        </UEmpty>

        <div v-if="showTable" class="overflow-x-auto" data-testid="adt-table">
          <table class="w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr class="bg-elevated/50">
                <th class="rounded-l-lg border-y border-l border-default px-3 py-2 text-left font-semibold whitespace-nowrap text-highlighted">
                  Name
                </th>
                <!-- FEAT-042 — the post the Spark code points at (cover or placeholder + chip); the code is not shown -->
                <th class="border-y border-default px-3 py-2 text-left font-semibold whitespace-nowrap text-highlighted">
                  โพสต์
                </th>
                <!-- FEAT-104 — "Destination" replaces "Instant page": badge + the former text, or the pixel-link text -->
                <th class="border-y border-default px-3 py-2 text-left font-semibold whitespace-nowrap text-highlighted">
                  Destination
                </th>
                <th class="border-y border-default px-3 py-2 text-left font-semibold whitespace-nowrap text-highlighted">
                  CTA
                </th>
                <th class="border-y border-default px-3 py-2 text-left font-semibold whitespace-nowrap text-highlighted">
                  UTM
                </th>
                <th class="border-y border-default px-2 py-2 text-left font-semibold whitespace-nowrap text-highlighted">
                  Catalog
                </th>
                <th class="border-y border-default px-3 py-2 text-left font-semibold whitespace-nowrap text-highlighted">
                  Workspace
                </th>
                <th class="border-y border-default px-3 py-2 text-left font-semibold whitespace-nowrap text-highlighted">
                  Created by
                </th>
                <th class="border-y border-default px-3 py-2 text-left font-semibold whitespace-nowrap text-highlighted">
                  Updated
                </th>
                <th class="rounded-r-lg border-y border-r border-default px-3 py-2 text-right font-semibold whitespace-nowrap text-highlighted">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody :class="pending ? 'opacity-60' : ''">
              <tr v-if="pending && items.length === 0" data-testid="adt-loading">
                <td class="border-b border-default px-3 py-6 text-center text-muted" colspan="10">
                  Loading templates…
                </td>
              </tr>
              <!-- `data-slot="tr"` mirrors UTable's rows so a row locator works the same on every table of the BO -->
              <tr
                v-for="template in items"
                :key="template.id"
                :data-id="template.id"
                data-slot="tr"
                data-testid="adt-row"
              >
                <td class="border-b border-default px-3 py-2">
                  <div class="flex flex-col">
                    <span class="font-medium text-highlighted" data-testid="adt-name">{{ template.name }}</span>
                    <span
                      v-if="template.description"
                      class="line-clamp-1 text-xs text-muted"
                      :title="template.description"
                      data-testid="adt-description"
                    >{{ template.description }}</span>
                    <!-- FEAT-050 — which templates carry a display card; read from the row, no extra request -->
                    <UBadge
                      v-if="template.config?.addOn"
                      color="neutral"
                      variant="subtle"
                      size="sm"
                      class="mt-1 w-fit whitespace-nowrap"
                      data-testid="adt-addon-badge"
                    >
                      {{ AD_ADD_ON_LABEL }}
                    </UBadge>
                    <!-- FEAT-054 — which templates use an image as the instant page's CTA button -->
                    <UBadge
                      v-if="hasButtonImage(instantPageOf(template.config?.destination)?.page)"
                      color="neutral"
                      variant="subtle"
                      size="sm"
                      class="mt-1 w-fit whitespace-nowrap"
                      data-testid="adt-cta-image-badge"
                    >
                      {{ BUTTON_IMAGE_LABEL }}
                    </UBadge>
                  </div>
                </td>
                <!-- FEAT-042 — cover (placeholder box when none is stored) + chip; reason as a tooltip; "ตรวจ" when unchecked -->
                <td class="border-b border-default px-3 py-2">
                  <div class="flex items-center gap-2">
                    <AdTemplatesPostCover
                      :template-id="template.id"
                      :checked-at="postInfoCheckedAt(template.postInfo)"
                      :ok="hasPostCover(template.postInfo)"
                      size="row"
                      testid="adt-post-thumb"
                    />
                    <UTooltip
                      v-if="postInfoReason(template.postInfo)"
                      :text="postInfoReason(template.postInfo) ?? ''"
                    >
                      <AdTemplatesPostStatus :post-info="template.postInfo" />
                    </UTooltip>
                    <AdTemplatesPostStatus v-else :post-info="template.postInfo" />
                    <UButton
                      v-if="!template.postInfo"
                      label="ตรวจ"
                      icon="i-lucide-search-check"
                      color="neutral"
                      variant="outline"
                      size="xs"
                      class="whitespace-nowrap"
                      :loading="verifying.includes(template.id)"
                      data-testid="adt-post-verify"
                      @click="verifyPost(template)"
                    />
                  </div>
                </td>
                <td class="border-b border-default px-3 py-2">
                  <div class="flex flex-col items-start gap-1" :data-destination="destinationOfTemplate(template)">
                    <UBadge
                      :color="destinationBadgeColor(destinationOfTemplate(template))"
                      variant="subtle"
                      size="sm"
                      class="whitespace-nowrap"
                      data-testid="adt-destination-badge"
                    >
                      {{ DESTINATION_BADGE[destinationOfTemplate(template)] }}
                    </UBadge>
                    <span
                      class="line-clamp-2 max-w-48"
                      :class="destinationOfTemplate(template) === DESTINATION_WEBSITE_URL ? 'break-all' : undefined"
                      :title="destinationCell(template)"
                      data-testid="adt-destination"
                    >{{ destinationCell(template) }}</span>
                  </div>
                </td>
                <td class="border-b border-default px-3 py-2">
                  <span class="line-clamp-2 max-w-56" :title="ctaCell(template)" data-testid="adt-cta">{{ ctaCell(template) }}</span>
                </td>
                <td class="border-b border-default px-3 py-2">
                  <div class="flex max-w-40 flex-col items-start gap-1">
                    <span class="line-clamp-2" :title="utmCell(template)" data-testid="adt-utm">{{ utmCell(template) }}</span>
                    <!-- FEAT-090 — who owns this UTM key (read-only; moved on Settings → UTM keys) -->
                    <UBadge
                      v-if="template.utmOwner"
                      :label="template.utmOwner.displayName"
                      color="neutral"
                      variant="subtle"
                      size="sm"
                      icon="i-lucide-user"
                      class="max-w-full"
                      :title="`เจ้าของ UTM: ${template.utmOwner.displayName}`"
                      :data-owner-id="template.utmOwner.id"
                      data-testid="adt-row-utm-owner"
                    />
                  </div>
                </td>
                <td class="border-b border-default px-2 py-2">
                  <!-- stacked: the badge under the version keeps the column inside the 1440 table width -->
                  <div class="flex flex-col items-start gap-1">
                    <span class="whitespace-nowrap" data-testid="adt-catalog">{{ catalogCell(template) }}</span>
                    <UBadge
                      v-if="isStaleCatalog(template)"
                      color="warning"
                      variant="subtle"
                      size="sm"
                      icon="i-lucide-triangle-alert"
                      class="whitespace-nowrap"
                      data-testid="adt-catalog-stale"
                    >
                      Older catalog
                    </UBadge>
                  </div>
                </td>
                <td class="border-b border-default px-3 py-2">
                  <UBadge
                    color="neutral"
                    variant="outline"
                    class="whitespace-nowrap"
                    data-testid="adt-workspace"
                  >
                    {{ template.workspace?.name ?? '—' }}
                  </UBadge>
                </td>
                <td class="border-b border-default px-3 py-2">
                  <span class="whitespace-nowrap" data-testid="adt-created-by">{{ template.createdBy?.username ?? '—' }}</span>
                </td>
                <td class="border-b border-default px-3 py-2">
                  <span class="whitespace-nowrap" :title="template.updatedAt" data-testid="adt-updated">{{ timeAgo(template.updatedAt) }}</span>
                </td>
                <td class="border-b border-default px-3 py-2">
                  <div class="flex items-center justify-end gap-1 whitespace-nowrap">
                    <!-- FEAT-057 — every row can be copied into a template of the caller's own -->
                    <UTooltip text="Duplicate" :disabled="wideActions">
                      <UButton
                        label="Duplicate"
                        icon="i-lucide-copy"
                        color="neutral"
                        variant="outline"
                        size="xs"
                        :ui="ACTION_LABEL_UI"
                        :disabled="!options"
                        aria-label="Duplicate"
                        data-testid="adt-duplicate"
                        @click="openDuplicate(template)"
                      />
                    </UTooltip>
                    <!-- FEAT-057 — only the creator (and GOD) may write: no disabled ghosts for anybody else (A10) -->
                    <UTooltip v-if="template.canEdit" text="Edit" :disabled="wideActions">
                      <UButton
                        label="Edit"
                        icon="i-lucide-pencil"
                        color="neutral"
                        variant="outline"
                        size="xs"
                        :ui="ACTION_LABEL_UI"
                        :disabled="!options"
                        aria-label="Edit"
                        data-testid="adt-edit"
                        @click="openEdit(template)"
                      />
                    </UTooltip>
                    <!-- FEAT-045 — push this template's UTM into the orders / builds / ads it already produced -->
                    <UTooltip
                      v-if="template.canEdit"
                      :text="syncHint(template)"
                      :disabled="wideActions && isUtmBound(template)"
                    >
                      <UButton
                        label="Sync UTM"
                        icon="i-lucide-refresh-cw"
                        color="neutral"
                        variant="outline"
                        size="xs"
                        :ui="ACTION_LABEL_UI"
                        :disabled="!isUtmBound(template) || (syncPosting && syncTarget?.id === template.id)"
                        :data-bound="isUtmBound(template) ? 'true' : 'false'"
                        :title="syncHint(template)"
                        aria-label="Sync UTM"
                        data-testid="adt-utm-sync"
                        @click="openUtmSync(template)"
                      />
                    </UTooltip>
                    <UTooltip v-if="template.canEdit" text="Delete" :disabled="wideActions">
                      <UButton
                        label="Delete"
                        icon="i-lucide-trash-2"
                        color="error"
                        variant="subtle"
                        size="xs"
                        :ui="ACTION_LABEL_UI"
                        aria-label="Delete"
                        data-testid="adt-delete"
                        @click="askDelete(template)"
                      />
                    </UTooltip>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div
          v-if="!error && !forbidden"
          class="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-default pt-4 text-sm text-muted"
        >
          <span data-testid="adt-count">{{ total }} templates</span>

          <UPagination
            v-if="total > LIMIT"
            :page="page"
            :items-per-page="LIMIT"
            :total="total"
            data-testid="adt-pagination"
            @update:page="(p: number) => page = p"
          />
        </div>
      </div>

      <AdTemplatesFormModal
        v-if="options"
        v-model:open="formOpen"
        :template="formTarget"
        :duplicate-from="duplicateTarget"
        :options="options"
        @created="onCreated"
        @updated="onUpdated"
      />
      <AdTemplatesDeleteModal
        v-model:open="deleteOpen"
        :template="deleteTarget"
        @deleted="onDeleted"
      />
      <AdTemplatesUtmSyncModal
        v-model:open="syncOpen"
        v-model:posting="syncPosting"
        :template="syncTarget"
        :prompted="syncPrompted"
        @synced="onSynced"
      />
    </template>
  </UDashboardPanel>
</template>
