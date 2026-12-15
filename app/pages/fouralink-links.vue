<script setup lang="ts">
/**
 * FEAT-107 — 4alink Links (`/fouralink-links`, test-id prefix `fl-`; spec "UI behaviour", AC-1, 3, 6, 11, 13, 16, 19,
 * 25–28; api-contract.md v1 §2–§5).
 *
 * GOD and Admin (`mssg-pages-access`: Payment → home + "Not allowed", no request). Every request goes through `useApi()`
 * (`/backend` proxy), every POST / PUT / DELETE with `retry: 0` (a retry would queue a second job).
 *
 * **Session strip** (`FouralinkLinksSessionStrip`): `GET /fouralink-account` on mount; GOD only "ตั้งค่าบัญชีกลาง"
 * (`FouralinkLinksAccountModal` → `PUT /fouralink-account`) and "เข้าสู่ระบบใหม่" (`POST /fouralink-account/login`, each 409
 * reason as a Thai toast). While the account is `notConfigured` / `badCredentials` / `blocked`, "+ สร้างลิงก์" is
 * disabled with the reason next to it.
 *
 * **List**: `GET /fouralink-links` with `page`, `limit` (20), `search` (300 ms debounce) and `workspaceId` (the select:
 * "ทุก workspace" + `GET /workspaces`); a change of search / workspace goes back to page 1. Views live in one map by id
 * (`byId`), the table shows `rowIds` of the last list answer; a link created here is put on top of page 1 when it
 * matches the filter. The modal and the panel read the same map, so a row, its panel and the create modal never disagree.
 *
 * **Polling** (`useFouralinkPoll`): one 2 s loop of `GET /fouralink-links/:id` per known link whose job is open, one of
 * `GET /fouralink-account` while the login job is open; stopped on a terminal job, on leaving the page, or after 15 min
 * (toast + notice on the row / strip / modal / panel). A link's job end re-reads the account once (the session gate
 * may have logged in or failed). Refresh / restore / retry / remove update the row without a reload.
 * Review R4: a `failed|cancelled` job keeps its loop until the view shows the failure (≤ 90 s, then the same notice
 * with `FOURALINK_TEXT.outcomeTimeout`), so the end toasts and the modal read the outcome, not the old state.
 * Review R5: a page that becomes empty (last row removed, or the server answers an empty page > 1) moves to the last
 * page that still has rows and reloads.
 * Addition A2 (contract v1.3 §9): the list never carries `snapshot.customJs`, so opening the panel reads
 * `GET /fouralink-links/:id`; a later list answer keeps that text while the hash is unchanged (`fouralinkKeepCustomJs`).
 * "แก้ไข Custom JS" opens `FouralinkLinksCustomJsModal` (it sends the PUT); its 202 is followed like every other job.
 * FEAT-109 Addition B (feature switch, off by default): the page reads `enabled` from `GET /tracking-domains` on mount
 * (a failed call or a missing key = off) and passes it to the create modal, which re-reads it on every open and reports
 * the answer back (`trackingEnabled`). Off = FEAT-107: no domain / button name / Click URL / plan lines in the create
 * modal and none of them in the create body. The table needs no flag: its Voluum lines belong to a row's own domain.
 * FEAT-109: the create modal reads `GET /tracking-domains` itself; a create whose first button failed ends with a warning
 * toast (the job is `completed`, the row `ready`, `firstButtonFailed: true`).
 */
import type { FouralinkAccountView, FouralinkLinkView, FouralinkLinksResponse, FouralinkRowAction } from '#shared/types/fouralink'
import type { TrackingDomainsResponse } from '#shared/types/tracking-domains'
import type { WorkspacesResponse } from '#shared/types/workspaces'

useSeoMeta({ title: '4alink Links' })
definePageMeta({ middleware: 'mssg-pages-access' })

const api = useApi()
const auth = useAuth()
const toast = useToast()
const now = useNow({ interval: 30_000 })
const nowMs = computed(() => now.value.getTime())

const isGod = computed(() => (auth.admin.value?.roles ?? []).includes('GOD'))
const homeWorkspaceId = computed(() => auth.context.value?.homeWorkspaceId ?? auth.admin.value?.homeWorkspaceId ?? '')

// ── workspaces (toolbar select + create modal) ──────────────────────────────────────────────────────────────────────
const ALL = 'all'
const workspaces = ref<{ id: string, name: string, archived: boolean }[]>([])
async function loadWorkspaces() {
  try {
    const res = await api<WorkspacesResponse>('/workspaces', { retry: 0 })
    workspaces.value = (res.workspaces ?? []).map(w => ({ id: w.id, name: w.name, archived: w.status === 'archived' }))
  } catch {
    workspaces.value = []
  }
}
const workspaceFilterItems = computed(() => [
  { label: 'ทุก workspace', value: ALL },
  ...workspaces.value.map(w => ({ label: w.name, value: w.id }))
])
const createWorkspaces = computed(() => workspaces.value.filter(w => !w.archived))

// ── central account ─────────────────────────────────────────────────────────────────────────────────────────────────
const account = ref<FouralinkAccountView | null>(null)
const accountLoading = ref(false)
const accountError = ref<string | null>(null)
let accountSeq = 0

function applyAccount(view: FouralinkAccountView) {
  account.value = view
  accountError.value = null
  if (fouralinkAccountNeedsPoll(view)) poll.account.follow(FOURALINK_ACCOUNT_LOOP_ID)
}

async function loadAccount() {
  const s = ++accountSeq
  accountLoading.value = true
  try {
    const view = await api<FouralinkAccountView>('/fouralink-account', { retry: 0 })
    if (s !== accountSeq) return
    applyAccount(view)
  } catch (e) {
    if (s !== accountSeq) return
    accountError.value = fouralinkFailure(e, FOURALINK_TEXT.accountLoadFailed).message
  } finally {
    if (s === accountSeq) accountLoading.value = false
  }
}

const createBlockedReason = computed(() => fouralinkCreateBlockedReason(account.value))

const accountModalOpen = ref(false)
function onAccountSaved(view: FouralinkAccountView) {
  accountSeq++
  applyAccount(view)
  poll.account.resetTimeouts()
  poll.account.follow(FOURALINK_ACCOUNT_LOOP_ID)
  toast.add({ title: 'บันทึกบัญชีกลางแล้ว', description: 'กำลังเข้าสู่ระบบ 4alink ด้วยเบราว์เซอร์กลาง', color: 'info' })
}

const loginRequesting = ref(false)
async function requestLogin() {
  if (loginRequesting.value) return
  loginRequesting.value = true
  try {
    const view = await api<FouralinkAccountView>('/fouralink-account/login', { method: 'POST', retry: 0 })
    accountSeq++
    applyAccount(view)
    poll.account.resetTimeouts()
    poll.account.follow(FOURALINK_ACCOUNT_LOOP_ID)
    toast.add({ title: 'สั่งเข้าสู่ระบบใหม่แล้ว', description: 'เบราว์เซอร์กลางกำลังเข้าสู่ระบบ 4alink', color: 'info' })
  } catch (e) {
    const failure = fouralinkFailure(e, 'สั่งเข้าสู่ระบบใหม่ไม่สำเร็จ')
    toast.add({ title: 'เข้าสู่ระบบใหม่ไม่ได้', description: failure.message, color: 'error' })
    if (failure.status === 409) void loadAccount()
  } finally {
    loginRequesting.value = false
  }
}

function notifyAccountEnd(view: FouralinkAccountView) {
  const job = view.job
  if (!job) return
  if (job.status === 'completed' && view.status === 'connected') {
    toast.add({ title: 'เข้าสู่ระบบ 4alink แล้ว', description: view.emailMasked ?? undefined, color: 'success' })
    return
  }
  // only this job's error (R4: a `connected` account may keep an older `lastError`)
  const error = fouralinkJobError(view)
  toast.add({
    title: 'เข้าสู่ระบบ 4alink ไม่สำเร็จ',
    description: job.status === 'cancelled' && !error ? 'งานถูกยกเลิก' : fouralinkErrorText(error?.code),
    color: 'error'
  })
}

// ── links ───────────────────────────────────────────────────────────────────────────────────────────────────────────
/** every link view this page knows (the table rows, the created link, the panel's link) */
const byId = ref<Record<string, FouralinkLinkView>>({})
/** the rows of the last list answer, in its order (plus links created here on page 1) */
const rowIds = ref<string[]>([])
const rows = computed(() => rowIds.value.map(id => byId.value[id]).filter((v): v is FouralinkLinkView => !!v))
const total = ref(0)
const page = ref(1)
const search = ref('')
const searchDebounced = refDebounced(search, FOURALINK_SEARCH_DEBOUNCE_MS)
const workspaceFilter = ref<string>(ALL)
const listLoaded = ref(false)
const listPending = ref(false)
const listError = ref<string | null>(null)
let listSeq = 0

const hasFilter = computed(() => !!searchDebounced.value.trim() || workspaceFilter.value !== ALL)

function upsert(view: FouralinkLinkView) {
  byId.value = { ...byId.value, [view.id]: fouralinkKeepCustomJs(view, byId.value[view.id]) }
}

function dropLink(id: string) {
  poll.links.stop(id)
  const wasRow = rowIds.value.includes(id)
  if (wasRow) {
    rowIds.value = rowIds.value.filter(x => x !== id)
    total.value = Math.max(0, total.value - 1)
  }
  byId.value = withoutKey(byId.value, id)
  requesting.value = withoutKey(requesting.value, id)
  // R5: the page ran empty while others remain → the last page that still has rows (this one when it is page 1 / still exists)
  if (wasRow && !rowIds.value.length && total.value > 0) {
    const target = Math.min(page.value, lastPage(total.value))
    if (target !== page.value) page.value = target // the page watcher loads
    else void loadList()
  }
}

/** last page number for `count` rows (1 for none) */
function lastPage(count: number): number {
  return Math.max(1, Math.ceil(count / FOURALINK_LIST_LIMIT))
}

function withoutKey<T>(map: Record<string, T>, key: string): Record<string, T> {
  return Object.fromEntries(Object.entries(map).filter(([k]) => k !== key))
}

async function loadList() {
  const s = ++listSeq
  listPending.value = true
  try {
    const q = searchDebounced.value.trim()
    const res = await api<FouralinkLinksResponse>('/fouralink-links', {
      retry: 0,
      query: {
        page: page.value,
        limit: FOURALINK_LIST_LIMIT,
        search: q || undefined,
        workspaceId: workspaceFilter.value !== ALL ? workspaceFilter.value : undefined
      }
    })
    if (s !== listSeq) return
    const links = res.links ?? []
    // R5: an empty page beyond page 1 (rows removed elsewhere meanwhile) → the last existing page (the watcher loads)
    if (!links.length && page.value > 1) {
      const target = lastPage(res.total ?? 0)
      if (target < page.value) {
        total.value = res.total ?? 0
        page.value = target
        return
      }
    }
    // keep only what something on screen still refers to
    const keep = new Set<string>([...links.map(l => l.id), ...[createLinkId.value, panelId.value, customJsId.value].filter((x): x is string => !!x)])
    const next: Record<string, FouralinkLinkView> = {}
    for (const [id, v] of Object.entries(byId.value)) if (keep.has(id)) next[id] = v
    for (const l of links) next[l.id] = fouralinkKeepCustomJs(l, byId.value[l.id])
    byId.value = next
    rowIds.value = links.map(l => l.id)
    total.value = res.total ?? links.length
    listLoaded.value = true
    listError.value = null
  } catch (e) {
    if (s !== listSeq) return
    listError.value = fouralinkFailure(e, FOURALINK_TEXT.loadFailed).message
  } finally {
    if (s === listSeq) listPending.value = false
  }
}

function reloadList() {
  poll.links.resetTimeouts()
  void loadList()
}

watch([searchDebounced, workspaceFilter], () => {
  if (page.value !== 1) page.value = 1 // the page watcher loads
  else void loadList()
})
watch(page, () => void loadList())

/** a re-read of one link (after a 409: its state moved on) */
async function rereadLink(id: string) {
  try {
    upsert(await api<FouralinkLinkView>(`/fouralink-links/${encodeURIComponent(id)}`, { retry: 0 }))
  } catch (e) {
    if (fouralinkFailure(e, '').status === 404) dropLink(id)
  }
}

// ── polling ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const poll = useFouralinkPoll({
  onLink: upsert,
  onLinkEnd: (view) => {
    notifyLinkEnd(view)
    void loadAccount()
  },
  onLinkGone: (id) => {
    const known = byId.value[id]
    dropLink(id)
    if (known) toast.add({ title: 'ไม่พบรายการนี้แล้ว', description: fouralinkDisplayUrl(known), color: 'info' })
  },
  onLinkTimeout: (id) => {
    const view = byId.value[id]
    const title = view && fouralinkLinkAwaitsOutcome(view) ? FOURALINK_TEXT.outcomeTimeout : FOURALINK_TEXT.pollTimeout
    toast.add({ title, description: view ? linkName(view) : undefined, color: 'warning' })
  },
  onAccount: applyAccount,
  onAccountEnd: notifyAccountEnd,
  onAccountTimeout: () => {
    const title = account.value && fouralinkAccountAwaitsOutcome(account.value) ? FOURALINK_TEXT.outcomeTimeout : FOURALINK_TEXT.pollTimeout
    toast.add({ title, description: 'บัญชีกลาง 4alink', color: 'warning' })
  }
})

const openLinkIds = computed(() => Object.values(byId.value).filter(fouralinkLinkNeedsPoll).map(v => v.id))
watch(openLinkIds, ids => poll.links.track(ids))

/** the link's name in a toast: its URL, or the requested alias while it has none */
function linkName(view: FouralinkLinkView): string {
  return view.state === 'failed' || !view.alias ? (view.requestedAlias || 'ลิงก์ใหม่') : fouralinkDisplayUrl(view)
}

function notifyLinkEnd(view: FouralinkLinkView) {
  const job = view.job
  if (!job) return
  // the create modal tells its own story
  if (job.type === 'fouralinkLinkCreate' && createOpen.value && createLinkId.value === view.id) return
  const name = linkName(view)
  const ok = job.status === 'completed'
  const error = fouralinkJobError(view)
  const why = job.status === 'cancelled' && !error ? 'งานถูกยกเลิก' : fouralinkErrorText(error?.code)
  if (job.type === 'fouralinkLinkCreate') {
    if (ok && view.state === 'ready' && view.firstButtonFailed) toast.add({ title: 'สร้างลิงก์และวางสคริปต์แล้ว', description: `${name} · ${FOURALINK_VOLUUM_TEXT.firstButtonFailed}`, color: 'warning' })
    else if (ok && view.state === 'ready') toast.add({ title: 'สร้างลิงก์และวางสคริปต์แล้ว', description: name, color: 'success' })
    else toast.add({ title: view.state === 'scriptPending' ? 'สร้างลิงก์แล้ว แต่ยังวางสคริปต์ไม่สำเร็จ' : 'สร้างลิงก์ไม่สำเร็จ', description: `${name}: ${why}`, color: 'error' })
  } else if (job.type === 'fouralinkScriptRestore') {
    if (ok) toast.add({ title: 'วางสคริปต์แล้ว', description: name, color: 'success' })
    else toast.add({ title: 'วางสคริปต์ไม่สำเร็จ', description: `${name}: ${why}`, color: 'error' })
  } else if (job.type === 'fouralinkCustomJsSave') {
    if (ok) toast.add({ title: FOURALINK_CUSTOM_JS_TEXT.done, description: name, color: 'success' })
    else toast.add({ title: view.state === 'gone' ? FOURALINK_TEXT.gone : FOURALINK_CUSTOM_JS_TEXT.failed, description: `${name}: ${why}`, color: error?.code === 'fouralinkCustomJsConflict' ? 'warning' : 'error' })
  } else if (job.type === 'fouralinkRead') {
    if (ok) toast.add({ title: 'อ่านค่าล่าสุดจาก 4alink แล้ว', description: name, color: 'success' })
    else toast.add({ title: view.state === 'gone' ? FOURALINK_TEXT.gone : 'อ่านค่าจาก 4alink ไม่สำเร็จ', description: `${name}: ${why}`, color: 'error' })
  }
}

// ── row actions ─────────────────────────────────────────────────────────────────────────────────────────────────────
const requesting = ref<Record<string, FouralinkRowAction>>({})

function setRequesting(id: string, action: FouralinkRowAction | null) {
  requesting.value = action ? { ...requesting.value, [id]: action } : withoutKey(requesting.value, id)
}

async function postJob(row: FouralinkLinkView, action: 'refresh' | 'restore') {
  if (requesting.value[row.id]) return
  setRequesting(row.id, action)
  const path = action === 'refresh' ? 'refresh' : 'script'
  try {
    const view = await api<FouralinkLinkView>(`/fouralink-links/${encodeURIComponent(row.id)}/${path}`, { method: 'POST', retry: 0 })
    poll.links.resetTimeouts()
    upsert(view)
  } catch (e) {
    const failure = fouralinkFailure(e, action === 'refresh' ? 'สั่งรีเฟรชไม่สำเร็จ' : 'สั่งวางสคริปต์ไม่สำเร็จ')
    toast.add({ title: action === 'refresh' ? 'รีเฟรชไม่ได้' : 'วางสคริปต์ไม่ได้', description: failure.message, color: 'error' })
    if (failure.status === 404) dropLink(row.id)
    else if (failure.status === 409) {
      void rereadLink(row.id)
      if (failure.body?.reason === 'accountNotReady') void loadAccount()
    }
  } finally {
    setRequesting(row.id, null)
  }
}

// ── create / retry modal ────────────────────────────────────────────────────────────────────────────────────────────
const createOpen = ref(false)
const createLinkId = ref<string | null>(null)
const createRetryMode = ref(false)
const createLink = computed(() => (createLinkId.value ? byId.value[createLinkId.value] ?? null : null))
const createDefaultWorkspaceId = computed(() => (workspaceFilter.value !== ALL ? workspaceFilter.value : homeWorkspaceId.value))

function openCreate() {
  if (createBlockedReason.value) return
  createLinkId.value = null
  createRetryMode.value = false
  createOpen.value = true
}

function openRetry(row: FouralinkLinkView) {
  createLinkId.value = row.id
  createRetryMode.value = true
  createOpen.value = true
}

function onCreateRequested(view: FouralinkLinkView) {
  createLinkId.value = view.id
  upsert(view)
  poll.links.resetTimeouts()
  if (rowIds.value.includes(view.id)) return
  // a new row: on top of page 1 when it matches what the list shows (the list is sorted by createdAt descending)
  const matches = page.value === 1 && !searchDebounced.value.trim() && (workspaceFilter.value === ALL || workspaceFilter.value === view.workspaceId)
  if (matches) {
    rowIds.value = [view.id, ...rowIds.value]
    total.value += 1
    listLoaded.value = true
  }
}

// ── remove ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const removeOpen = ref(false)
const removeId = ref<string | null>(null)
const removeLink = computed(() => (removeId.value ? byId.value[removeId.value] ?? null : null))
function openRemove(row: FouralinkLinkView) {
  removeId.value = row.id
  removeOpen.value = true
}
function onRemoved(id: string) {
  if (panelId.value === id) panelOpen.value = false
  dropLink(id)
}

// ── panel ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const panelOpen = ref(false)
const panelId = ref<string | null>(null)
const panelLink = computed(() => (panelId.value ? byId.value[panelId.value] ?? null : null))
/** A2: the panel's read of the detail (the list has no Custom JS text) */
const panelDetailState = ref<'loading' | 'error' | null>(null)
let panelDetailSeq = 0
function openPanel(id: string) {
  panelId.value = id
  panelOpen.value = true
  void loadPanelDetail(id)
}
async function loadPanelDetail(id: string) {
  const s = ++panelDetailSeq
  panelDetailState.value = 'loading'
  try {
    const view = await api<FouralinkLinkView>(`/fouralink-links/${encodeURIComponent(id)}`, { retry: 0 })
    if (s !== panelDetailSeq) return
    upsert(view)
    panelDetailState.value = null
  } catch (e) {
    if (s !== panelDetailSeq) return
    if (fouralinkFailure(e, '').status === 404) {
      panelDetailState.value = null
      dropLink(id)
      return
    }
    panelDetailState.value = 'error'
  }
}

// ── Custom JS editor (A2) ───────────────────────────────────────────────────────────────────────────────────────────
const customJsOpen = ref(false)
const customJsId = ref<string | null>(null)
const customJsLink = computed(() => (customJsId.value ? byId.value[customJsId.value] ?? null : null))
function openCustomJs(row: FouralinkLinkView) {
  if (!fouralinkCanEditCustomJs(row, account.value, !!requesting.value[row.id])) return
  customJsId.value = row.id
  customJsOpen.value = true
}
function onCustomJsSaved(view: FouralinkLinkView) {
  upsert(view)
  poll.links.resetTimeouts()
  toast.add({ title: FOURALINK_CUSTOM_JS_TEXT.requested, description: linkName(view), color: 'info' })
}
function onCustomJsStale(id: string, reason: string | undefined) {
  void rereadLink(id)
  if (reason === 'accountNotReady') void loadAccount()
}

// ── page state ──────────────────────────────────────────────────────────────────────────────────────────────────────
const pageState = computed<'loading' | 'error' | 'empty' | 'noMatch' | 'ready'>(() => {
  if (!listLoaded.value) return listError.value ? 'error' : 'loading'
  if (rows.value.length) return 'ready'
  // R5: the page ran empty and the next page is on its way — not "no links"
  if (total.value > 0 && listPending.value) return 'loading'
  return hasFilter.value ? 'noMatch' : 'empty'
})

function clearFilters() {
  search.value = ''
  workspaceFilter.value = ALL
}

// ── Addition B: the feature switch ──────────────────────────────────────────────────────────────────────────────────
const trackingEnabled = ref(false)
let trackingSeq = 0

async function loadTrackingEnabled() {
  const s = ++trackingSeq
  try {
    const res = await api<TrackingDomainsResponse>('/tracking-domains', { retry: 0 })
    if (s === trackingSeq) trackingEnabled.value = trackingEnabledOf(res)
  } catch {
    // the page behaves as off (spec: "if that call fails the page behaves as off")
    if (s === trackingSeq) trackingEnabled.value = false
  }
}

function onTrackingEnabled(value: boolean) {
  trackingSeq++
  trackingEnabled.value = value
}

onMounted(() => {
  void loadTrackingEnabled()
  void loadAccount()
  void loadWorkspaces()
  void loadList()
})

onUnmounted(() => {
  listSeq++
  trackingSeq++
  accountSeq++
  panelDetailSeq++
})
</script>

<template>
  <UDashboardPanel id="fouralink-links">
    <template #header>
      <UDashboardNavbar title="4alink Links">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div
        data-testid="fl-page"
        :data-state="pageState"
        :data-polling="poll.links.polling.value.length"
        :data-account-status="account?.status ?? ''"
        class="flex min-w-0 flex-1 flex-col gap-4"
      >
        <!-- header -->
        <div class="flex flex-wrap items-center gap-3">
          <p class="min-w-0 flex-1 basis-64 text-sm text-muted" data-testid="fl-subtitle">
            {{ FOURALINK_TEXT.subtitle }}
          </p>
          <div class="flex flex-wrap items-center justify-end gap-2">
            <span
              v-if="createBlockedReason"
              class="text-xs text-warning"
              data-testid="fl-create-reason"
            >{{ createBlockedReason }}</span>
            <UButton
              label="+ สร้างลิงก์"
              :disabled="!!createBlockedReason || (accountLoading && !account)"
              :title="createBlockedReason ?? undefined"
              data-testid="fl-create"
              @click="openCreate"
            />
          </div>
        </div>

        <FouralinkLinksSessionStrip
          :account="account"
          :loading="accountLoading"
          :error="accountError"
          :is-god="isGod"
          :requesting-login="loginRequesting"
          :poll-timed-out="poll.account.hasTimedOut(FOURALINK_ACCOUNT_LOOP_ID)"
          @configure="accountModalOpen = true"
          @login="requestLogin"
          @retry="loadAccount"
        />

        <!-- toolbar -->
        <div class="flex flex-wrap items-center gap-3">
          <UInput
            v-model="search"
            type="search"
            icon="i-lucide-search"
            placeholder="ค้นหาชื่อลิงก์"
            aria-label="ค้นหาชื่อลิงก์"
            class="w-full sm:max-w-xs"
            data-testid="fl-search"
          />
          <USelect
            v-model="workspaceFilter"
            :items="workspaceFilterItems"
            icon="i-lucide-building-2"
            aria-label="Workspace"
            class="w-full sm:w-56"
            data-testid="fl-workspace"
          />
          <span class="text-sm text-muted" data-testid="fl-count">{{ total }} ลิงก์</span>
          <UIcon
            v-if="listPending && listLoaded"
            name="i-lucide-loader-circle"
            class="size-4 animate-spin text-muted"
            aria-hidden="true"
          />
        </div>

        <!-- states -->
        <UAlert
          v-if="listError"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="FOURALINK_TEXT.loadFailed"
          :description="[listError !== FOURALINK_TEXT.loadFailed ? listError : '', listLoaded ? 'รายการด้านล่างเป็นของการโหลดครั้งก่อน' : ''].filter(Boolean).join(' · ') || undefined"
          data-testid="fl-error"
          :data-stale="listLoaded ? 'true' : 'false'"
        >
          <template #actions>
            <UButton
              label="ลองใหม่"
              icon="i-lucide-refresh-cw"
              color="error"
              variant="solid"
              size="xs"
              :loading="listPending"
              data-testid="fl-error-retry"
              @click="reloadList()"
            />
          </template>
        </UAlert>

        <div v-if="pageState === 'loading'" class="flex flex-col gap-2" data-testid="fl-loading">
          <USkeleton v-for="n in 4" :key="n" class="h-14 w-full" />
        </div>

        <UEmpty
          v-else-if="pageState === 'empty'"
          icon="i-lucide-link"
          :title="FOURALINK_TEXT.empty"
          data-testid="fl-empty"
        >
          <template #actions>
            <UButton
              label="+ สร้างลิงก์"
              variant="soft"
              :disabled="!!createBlockedReason"
              data-testid="fl-empty-create"
              @click="openCreate"
            />
          </template>
        </UEmpty>

        <UEmpty
          v-else-if="pageState === 'noMatch'"
          icon="i-lucide-search-x"
          :title="FOURALINK_TEXT.noMatch"
          data-testid="fl-no-match"
        >
          <template #actions>
            <UButton
              label="ล้างตัวกรอง"
              icon="i-lucide-x"
              color="neutral"
              variant="outline"
              data-testid="fl-no-match-clear"
              @click="clearFilters"
            />
          </template>
        </UEmpty>

        <template v-else-if="pageState === 'ready'">
          <FouralinkLinksTable
            :rows="rows"
            :now-ms="nowMs"
            :requesting="requesting"
            :timed-out="poll.links.timedOut.value"
            :pending="listPending"
            @open="openPanel"
            @refresh="postJob($event, 'refresh')"
            @restore="postJob($event, 'restore')"
            @retry="openRetry"
            @remove="openRemove"
          />
          <div v-if="total > FOURALINK_LIST_LIMIT" class="flex justify-end">
            <UPagination
              :page="page"
              :items-per-page="FOURALINK_LIST_LIMIT"
              :total="total"
              data-testid="fl-pagination"
              @update:page="(p: number) => page = p"
            />
          </div>
        </template>

        <p class="text-xs text-muted" data-testid="fl-footer-note">
          {{ FOURALINK_TEXT.footer }}
        </p>
      </div>

      <FouralinkLinksCreateModal
        v-model:open="createOpen"
        :workspaces="createWorkspaces"
        :default-workspace-id="createDefaultWorkspaceId"
        :link="createLink"
        :retry-mode="createRetryMode"
        :blocked-reason="createBlockedReason"
        :poll-timed-out="!!createLinkId && poll.links.hasTimedOut(createLinkId)"
        :tracking-enabled="trackingEnabled"
        @requested="onCreateRequested"
        @tracking-enabled="onTrackingEnabled"
      />
      <FouralinkLinksAccountModal
        v-if="isGod"
        v-model:open="accountModalOpen"
        :account="account"
        @saved="onAccountSaved"
      />
      <FouralinkLinksRemoveModal
        v-model:open="removeOpen"
        :link="removeLink"
        @removed="onRemoved"
        @stale="rereadLink"
      />
      <FouralinkLinksLinkPanel
        v-model:open="panelOpen"
        :link="panelLink"
        :now-ms="nowMs"
        :requesting="panelId ? (requesting[panelId] ?? null) : null"
        :poll-timed-out="!!panelId && poll.links.hasTimedOut(panelId)"
        :account="account"
        :detail-state="panelDetailState"
        @refresh="postJob($event, 'refresh')"
        @restore="postJob($event, 'restore')"
        @edit-custom-js="openCustomJs"
        @reload-detail="loadPanelDetail"
      />
      <FouralinkLinksCustomJsModal
        v-model:open="customJsOpen"
        :link="customJsLink"
        @saved="onCustomJsSaved"
        @stale="onCustomJsStale"
      />
    </template>
  </UDashboardPanel>
</template>
