<script setup lang="ts">
/**
 * FEAT-110 — Voluum tracking sets (`/voluum`, test-id prefix `vl-`; spec "UI behaviour (BO)", AC-30..36;
 * api-contract.md v1 §2–§4, §7, §9).
 *
 * GOD and Admin (`mssg-pages-access`: Payment → home + "Not allowed", no request). Every request goes through `useApi()`
 * (`/backend` proxy), every POST / PUT / DELETE with `retry: 0` (a retry would queue a second job).
 *
 * **Account strip** (`VoluumAccountStrip`): `GET /voluum-account` on mount (its `trackingEnabled` also feeds the nav item,
 * `useVoluumNav().set()`); GOD only "ตั้งค่าบัญชี Voluum" / "แก้ไข" (`VoluumAccountModal` → `PUT /voluum-account`) and
 * "ตรวจ session" (`POST /voluum-account/check`, 202 → `checking`, polled until the check job ends).
 *
 * **List**: `GET /tracking-sets` with `page`, `limit` (50), `search` (300 ms debounce) and `workspaceId` (the select:
 * "ทุก workspace" + `GET /workspaces`); a change of search / workspace goes back to page 1. Views live in one map by id
 * (`byId`), the table shows `rowIds` of the last list answer; a set created here is put on top of page 1 when it
 * matches the filter — and stays there when a list answer that was requested before the create was accepted lands
 * afterwards (contract v1.4 R16; `rowIds` / `total` are the store's, T24). The panel reads the same map, so a row and
 * its panel never disagree.
 *
 * **Polling** (`useVoluumPoll`): one 2 s loop of `GET /tracking-sets/:id` per known set whose job is open, one of
 * `GET /voluum-account` while the account is `checking`; stopped on a terminal job, on leaving the page, or after 15 min.
 * A session check's loop ends when its outcome is in the view (`useVoluumAccountStore`): the toast says how the job
 * ended and, for a failed one, why — `checkError.code` when it ended without a verdict (v1.4 R13: status and `lastError`
 * stay), else the `lastError` it wrote with the status. The strip shows the status and, under `error` only, `lastError`.
 * A set's job end re-reads the account once (the job's session gate may have changed it) and toasts — **once, whichever
 * read saw the end first** (list, poll, panel detail, 409 re-read: `useVoluumSetStore`, T20).
 *
 * **Order of answers** (contract v1.3 R10, T22): one request order for the page (`voluumRequestOrder`). Every read of a
 * set or of the account takes its number when it is **sent**; an answer asked before the one already stored for that
 * row, or before the user's last accepted action on it (create / resume · check / account save), is ignored. No
 * `updatedAt` (or any other time of the view) is compared anywhere — they are stamped by different hosts.
 *
 * **Create** (`VoluumCreateModal`): usable links + name → `POST /tracking-sets`; the 202 row is followed by the poll.
 * **Panel** (`VoluumSetPanel`): opened from a row; reads `GET /tracking-sets/:id` for the history (list rows carry
 * `events: []`), "ทำต่อ" = `POST /tracking-sets/:id/resume`, "ลบแถวนี้" = `DELETE /tracking-sets/:id` (inside the panel).
 */
import type { TrackingSetView, TrackingSetsResponse, VoluumAccountView } from '#shared/types/voluum'
import type { WorkspacesResponse } from '#shared/types/workspaces'
import type { VoluumResumeRefused } from '~/composables/useVoluumPanelActions'

useSeoMeta({ title: 'Voluum' })
definePageMeta({ middleware: 'mssg-pages-access' })

const api = useApi()
const auth = useAuth()
const toast = useToast()
const voluumNav = useVoluumNav()
const T = VOLUUM_TEXT

const isGod = computed(() => (auth.admin.value?.roles ?? []).includes('GOD'))

// ── workspaces (toolbar select) ─────────────────────────────────────────────────────────────────────────────────────
const ALL = 'all'
const workspaces = ref<{ id: string, name: string }[]>([])
async function loadWorkspaces() {
  try {
    const res = await api<WorkspacesResponse>('/workspaces', { retry: 0 })
    workspaces.value = (res.workspaces ?? []).map(w => ({ id: w.id, name: w.name }))
  } catch {
    workspaces.value = []
  }
}
const workspaceFilterItems = computed(() => [
  { label: T.allWorkspaces, value: ALL },
  ...workspaces.value.map(w => ({ label: w.name, value: w.id }))
])

/** R10: the page's own request order — every answer about a set or the account is ordered by it, never by a server time */
const order = voluumRequestOrder()
/** `false` once the page is left: an answer that lands afterwards starts no loop and announces nothing */
let alive = true

// ── central account ─────────────────────────────────────────────────────────────────────────────────────────────────
/** the stored view and the rules of its readers (order of answers, the end of a session check) — `useVoluumAccountStore` */
const accountStore = useVoluumAccountStore({ order })
const account = accountStore.account
const accountLoading = ref(false)
const accountError = ref<string | null>(null)
/** the last `loadAccount()` owns the loading / error state of the strip (ordering is the store's) */
let accountLoad = 0

/** what follows a newly stored account view */
function accountStored(view: VoluumAccountView) {
  accountError.value = null
  voluumNav.set(view.trackingEnabled === true)
  if (voluumAccountNeedsPoll(view)) poll.account.follow(VOLUUM_ACCOUNT_LOOP_ID)
}

/** the answer of a read that took number `seq` when it was sent; `false` = older than the stored view, ignored */
function applyAccount(view: VoluumAccountView, seq: number): boolean {
  if (!accountStore.apply(view, seq)) return false
  accountStored(view)
  return true
}

/** the answer of the GOD's own accepted action (saved, check requested): reads sent before it are stale from now on */
function applyAccountAction(view: VoluumAccountView) {
  accountStore.acted(view)
  accountStored(view)
}

async function loadAccount() {
  const s = ++accountLoad
  accountLoading.value = true
  const seq = order.sent()
  try {
    const view = await api<VoluumAccountView>('/voluum-account', { retry: 0 })
    // not `s`: an earlier load's answer is still stored unless something asked later is already shown (the order's rule)
    if (alive) applyAccount(view, seq)
  } catch (e) {
    if (s === accountLoad) accountError.value = voluumFailure(e, T.accountLoadFailed).message
  } finally {
    if (s === accountLoad) accountLoading.value = false
  }
}

const accountModalOpen = ref(false)
function onAccountSaved(view: VoluumAccountView) {
  applyAccountAction(view)
  toast.add({ title: 'บันทึกบัญชี Voluum แล้ว', description: `workspace ${view.voluumWorkspace ?? VOLUUM_DEFAULT_WORKSPACE}`, color: 'success' })
}

const checkRequesting = ref(false)
async function requestCheck() {
  if (checkRequesting.value) return
  checkRequesting.value = true
  try {
    const view = await api<VoluumAccountView>('/voluum-account/check', { method: 'POST', retry: 0 })
    if (!alive) return
    applyAccountAction(view)
    poll.account.resetTimeouts()
    poll.account.follow(VOLUUM_ACCOUNT_LOOP_ID)
  } catch (e) {
    const failure = voluumFailure(e, 'สั่งตรวจ session ไม่สำเร็จ')
    toast.add({ title: 'ตรวจ session ไม่ได้', description: failure.message, color: 'error' })
    if (failure.status === 409) void loadAccount()
  } finally {
    checkRequesting.value = false
  }
}

/**
 * The account loop ended (on the answer of request `seq`). The store decides: follow again — the loop ended on an
 * answer older than the stored view while that one still has a check running or waits for its outcome — or announce
 * the end, read from the stored view (the job says how the check ended; `checkError` — v1.4 R13 — or the `lastError`
 * written with a new status says why).
 */
function notifyAccountEnd(seq: number) {
  const r = accountStore.pollEnded(seq)
  if (r.follow) {
    poll.account.follow(VOLUUM_ACCOUNT_LOOP_ID)
    return
  }
  if (r.end) toast.add({ title: r.end.title, description: r.end.description, color: r.end.ok ? 'success' : 'error' })
}

// ── sets ────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** every reader stores through here; `onSetEnded` fires once per open period, whichever read saw the end (T20) */
const store = useVoluumSetStore({ order, onEnd: view => onSetEnded(view) })
const byId = store.byId
/** the table and its count: the last list answer ± what the person did since it was requested (R16; `useVoluumSetStore`) */
const rowIds = store.rowIds
const rows = computed(() => rowIds.value.map(id => byId.value[id]).filter((v): v is TrackingSetView => !!v))
const total = store.total
const page = ref(1)
const search = ref('')
const searchDebounced = refDebounced(search, VOLUUM_SEARCH_DEBOUNCE_MS)
const workspaceFilter = ref<string>(ALL)
const listLoaded = ref(false)
const listPending = ref(false)
const listError = ref<string | null>(null)
let listSeq = 0

const hasFilter = computed(() => !!searchDebounced.value.trim() || workspaceFilter.value !== ALL)

/** one answer of a read that took number `seq` when it was sent; `false` = older than the stored view, ignored */
function upsert(view: TrackingSetView, seq: number): boolean {
  return store.upsert(view, seq)
}

function withoutKey<T>(map: Record<string, T>, key: string): Record<string, T> {
  return Object.fromEntries(Object.entries(map).filter(([k]) => k !== key))
}

function lastPage(count: number): number {
  return Math.max(1, Math.ceil(count / VOLUUM_LIST_LIMIT))
}

function dropSet(id: string) {
  poll.sets.stop(id)
  const wasRow = store.drop(id) // out of the map and of the table (`total` one less)
  resuming.value = withoutKey(resuming.value, id)
  if (wasRow && !rowIds.value.length && total.value > 0) {
    const target = Math.min(page.value, lastPage(total.value))
    if (target !== page.value) page.value = target
    else void loadList()
  }
}

async function loadList() {
  const s = ++listSeq
  listPending.value = true
  const seq = order.sent()
  try {
    const q = searchDebounced.value.trim()
    const res = await api<TrackingSetsResponse>('/tracking-sets', {
      retry: 0,
      query: {
        page: page.value,
        limit: VOLUUM_LIST_LIMIT,
        search: q || undefined,
        workspaceId: workspaceFilter.value !== ALL ? workspaceFilter.value : undefined
      }
    })
    if (s !== listSeq) return
    const sets = res.sets ?? []
    if (!sets.length && page.value > 1) {
      const target = lastPage(res.total ?? 0)
      if (target < page.value) {
        total.value = res.total ?? 0
        page.value = target
        return
      }
    }
    // sets with an open job stay in the map (off this page too) so their loop and end go on. The table (`rowIds`,
    // `total`) = this answer, without a row removed here (deleted / 404) after it was requested and with a set
    // created here after it was requested still on top (R16)
    store.replaceWith(sets, seq, panelId.value ? [panelId.value] : [], res.total ?? sets.length)
    listLoaded.value = true
    listError.value = null
  } catch (e) {
    if (s !== listSeq) return
    listError.value = voluumFailure(e, T.loadFailed).message
  } finally {
    if (s === listSeq) listPending.value = false
  }
}

function reloadList() {
  poll.sets.resetTimeouts()
  void loadList()
}

watch([searchDebounced, workspaceFilter], () => {
  if (page.value !== 1) page.value = 1 // the page watcher loads
  else void loadList()
})
watch(page, () => void loadList())

async function rereadSet(id: string) {
  const seq = order.sent()
  try {
    upsert(await api<TrackingSetView>(`/tracking-sets/${encodeURIComponent(id)}`, { retry: 0 }), seq)
  } catch (e) {
    if (voluumFailure(e, '').status === 404) dropSet(id)
  }
}

// ── polling ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const poll = useVoluumPoll({
  sent: order.sent,
  onSet: upsert,
  // the loop's own end; the store fires `onSetEnded` unless a read before it did. A loop ended by an answer asked
  // before something newer of that set (a resume accepted meanwhile) while the stored view is open is followed again.
  onSetEnd: (view) => {
    if (store.pollEnded(view)) poll.sets.follow(view.id)
  },
  onSetGone: (id) => {
    const known = byId.value[id]
    dropSet(id)
    if (known) toast.add({ title: 'ไม่พบชุดนี้แล้ว', description: known.name, color: 'info' })
  },
  onSetTimeout: (id) => {
    const view = byId.value[id]
    toast.add({ title: view && voluumSetAwaitsOutcome(view) ? T.outcomeTimeout : T.pollTimeout, description: view?.name, color: 'warning' })
  },
  onAccount: applyAccount,
  onAccountEnd: (_view, seq) => notifyAccountEnd(seq),
  accountOutcomeWait: accountStore.outcomeWait,
  onAccountTimeout: () => {
    toast.add({ title: T.pollTimeout, description: 'บัญชี Voluum', color: 'warning' })
  }
})

watch(store.openIds, ids => poll.sets.track(ids))

/** a set left the open state (job over, outcome written): toast + one account re-read — once, whichever read saw it */
function onSetEnded(view: TrackingSetView) {
  if (!alive) return
  notifySetEnd(view)
  void loadAccount()
}

function notifySetEnd(view: TrackingSetView) {
  if (view.state === 'landerReady') {
    toast.add({ title: 'สร้าง traffic source และ lander แล้ว', description: view.name, color: 'success' })
    return
  }
  if (view.state === 'failed') {
    const why = voluumErrorText(view.lastError, { profileName: voluumProfileName(account.value), voluumWorkspace: view.voluumWorkspace })
    toast.add({ title: 'สร้างชุด Voluum ไม่สำเร็จ', description: `${view.name}: ${why}`, color: 'error' })
  }
}

// ── create ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const createOpen = ref(false)

function onCreated(view: TrackingSetView) {
  // does the new set belong to what the table shows now? (page 1 of an unsearched list of its workspace — the same
  // values the last list request was sent with)
  const inTable = page.value === 1 && !searchDebounced.value.trim() && (workspaceFilter.value === ALL || workspaceFilter.value === view.workspaceId)
  // the user's accepted action: a new row, its job open; on top of the table when it belongs there, and kept there
  // when a list answer requested before this moment lands afterwards (R16)
  store.created(view, inTable)
  poll.sets.resetTimeouts()
  toast.add({ title: 'สั่งสร้างชุดแล้ว', description: `${view.name} · Apollo กำลังสร้างใน Voluum`, color: 'info' })
  if (inTable) listLoaded.value = true
}

// ── resume ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const resuming = ref<Record<string, boolean>>({})
/**
 * BUG-153 — the last refused resume (a new object each time). The toast is gone after a few seconds; the open panel of
 * that set keeps the text until its reason is gone (`useVoluumPanelActions`). `row` is the view the person acted on.
 */
const resumeRefused = shallowRef<VoluumResumeRefused | null>(null)

async function resume(row: TrackingSetView) {
  if (resuming.value[row.id]) return
  resuming.value = { ...resuming.value, [row.id]: true }
  try {
    const view = await api<TrackingSetView>(`/tracking-sets/${encodeURIComponent(row.id)}/resume`, { method: 'POST', retry: 0 })
    poll.sets.resetTimeouts()
    // the user's accepted action: stored whatever times it carries, and every read of this set sent before now
    // (it may still show the previous job's end) is ignored from here on
    store.acted(view)
    toast.add({ title: 'สั่งทำต่อแล้ว', description: view.name, color: 'info' })
  } catch (e) {
    const failure = voluumFailure(e, 'สั่งทำต่อไม่สำเร็จ')
    toast.add({ title: T.resumeRefused, description: failure.message, color: 'error' })
    resumeRefused.value = { id: row.id, failure, basis: row }
    if (failure.status === 404) dropSet(row.id)
    else if (failure.status === 409) {
      void rereadSet(row.id)
      const reason = failure.body?.reason ?? ''
      if (reason === 'accountNotReady' || reason === 'trackingDisabled' || reason === 'profileMissing') void loadAccount()
    }
  } finally {
    resuming.value = withoutKey(resuming.value, row.id)
  }
}

// ── panel ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const panelOpen = ref(false)
const panelId = ref<string | null>(null)
const panelSet = computed(() => (panelId.value ? byId.value[panelId.value] ?? null : null))
const panelDetailState = ref<'loading' | 'error' | null>(null)
let panelDetailSeq = 0

function openPanel(id: string) {
  panelId.value = id
  panelOpen.value = true
  void loadPanelDetail(id)
}

async function loadPanelDetail(id: string, again = false) {
  const s = ++panelDetailSeq
  panelDetailState.value = 'loading'
  const seq = order.sent()
  try {
    const view = await api<TrackingSetView>(`/tracking-sets/${encodeURIComponent(id)}`, { retry: 0 })
    if (s !== panelDetailSeq) return
    // an answer older than the stored view is ignored; its history would be older too — read once more when the
    // stored view has none (list rows carry `events: []`)
    const stored = byId.value[id]
    if (!upsert(view, seq) && !again && stored && !stored.events?.length) return loadPanelDetail(id, true)
    panelDetailState.value = null
  } catch (e) {
    if (s !== panelDetailSeq) return
    if (voluumFailure(e, '').status === 404) {
      panelDetailState.value = null
      dropSet(id)
      return
    }
    panelDetailState.value = 'error'
  }
}

function onRemoved(id: string) {
  if (panelId.value === id) panelOpen.value = false
  dropSet(id)
}

// ── page state ──────────────────────────────────────────────────────────────────────────────────────────────────────
const pageState = computed<'loading' | 'error' | 'empty' | 'noMatch' | 'ready'>(() => {
  if (!listLoaded.value) return listError.value ? 'error' : 'loading'
  if (rows.value.length) return 'ready'
  if (total.value > 0 && listPending.value) return 'loading'
  return hasFilter.value ? 'noMatch' : 'empty'
})

function clearFilters() {
  search.value = ''
  workspaceFilter.value = ALL
}

onMounted(() => {
  void loadAccount()
  void loadWorkspaces()
  void loadList()
})

onUnmounted(() => {
  alive = false
  listSeq++
  accountLoad++
  panelDetailSeq++
})
</script>

<template>
  <UDashboardPanel id="voluum">
    <template #header>
      <UDashboardNavbar title="Voluum">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div
        data-testid="vl-page"
        :data-state="pageState"
        :data-polling="poll.sets.polling.value.length"
        :data-account-status="account?.status ?? ''"
        class="flex min-w-0 flex-1 flex-col gap-4"
      >
        <!-- header -->
        <div class="flex flex-wrap items-center gap-3">
          <p class="min-w-0 flex-1 basis-64 text-sm text-muted" data-testid="vl-subtitle">
            {{ T.subtitle }}
          </p>
          <UButton
            :label="T.createOpen"
            data-testid="vl-create-open"
            @click="createOpen = true"
          />
        </div>

        <VoluumAccountStrip
          :account="account"
          :loading="accountLoading"
          :error="accountError"
          :is-god="isGod"
          :requesting-check="checkRequesting"
          :poll-timed-out="poll.account.hasTimedOut(VOLUUM_ACCOUNT_LOOP_ID)"
          @setup="accountModalOpen = true"
          @edit="accountModalOpen = true"
          @check="requestCheck"
          @retry="loadAccount"
        />

        <!-- toolbar -->
        <div class="flex flex-wrap items-center gap-3">
          <UInput
            v-model="search"
            type="search"
            icon="i-lucide-search"
            :placeholder="T.searchPlaceholder"
            :aria-label="T.searchPlaceholder"
            class="w-full sm:max-w-xs"
            data-testid="vl-search"
          />
          <USelect
            v-model="workspaceFilter"
            :items="workspaceFilterItems"
            icon="i-lucide-building-2"
            aria-label="Workspace"
            class="w-full sm:w-56"
            data-testid="vl-workspace-filter"
          />
          <span class="text-sm text-muted" data-testid="vl-count">{{ total }} ชุด</span>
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
          :title="T.loadFailed"
          :description="[listError !== T.loadFailed ? listError : '', listLoaded ? 'รายการด้านล่างเป็นของการโหลดครั้งก่อน' : ''].filter(Boolean).join(' · ') || undefined"
          data-testid="vl-error"
          :data-stale="listLoaded ? 'true' : 'false'"
        >
          <template #actions>
            <UButton
              :label="T.retry"
              icon="i-lucide-refresh-cw"
              color="error"
              variant="solid"
              size="xs"
              :loading="listPending"
              data-testid="vl-retry-load"
              @click="reloadList()"
            />
          </template>
        </UAlert>

        <div v-if="pageState === 'loading'" class="flex flex-col gap-2" data-testid="vl-loading">
          <USkeleton v-for="n in 4" :key="n" class="h-14 w-full" />
        </div>

        <UEmpty
          v-else-if="pageState === 'empty'"
          icon="i-lucide-radar"
          :title="T.empty"
          data-testid="vl-empty"
        >
          <template #actions>
            <UButton
              :label="T.createOpen"
              variant="soft"
              data-testid="vl-empty-create"
              @click="createOpen = true"
            />
          </template>
        </UEmpty>

        <UEmpty
          v-else-if="pageState === 'noMatch'"
          icon="i-lucide-search-x"
          :title="T.noMatch"
          data-testid="vl-no-match"
        >
          <template #actions>
            <UButton
              label="ล้างตัวกรอง"
              icon="i-lucide-x"
              color="neutral"
              variant="outline"
              data-testid="vl-no-match-clear"
              @click="clearFilters"
            />
          </template>
        </UEmpty>

        <template v-else-if="pageState === 'ready'">
          <VoluumTable
            :rows="rows"
            :requesting="resuming"
            :timed-out="poll.sets.timedOut.value"
            :pending="listPending"
            :profile-name="voluumProfileName(account)"
            @open="openPanel"
            @resume="resume"
          />
          <div v-if="total > VOLUUM_LIST_LIMIT" class="flex justify-end">
            <UPagination
              :page="page"
              :items-per-page="VOLUUM_LIST_LIMIT"
              :total="total"
              data-testid="vl-pagination"
              @update:page="(p: number) => page = p"
            />
          </div>
        </template>
      </div>

      <VoluumCreateModal
        v-model:open="createOpen"
        :account="account"
        @created="onCreated"
        @account-stale="loadAccount"
      />
      <VoluumAccountModal
        v-if="isGod"
        v-model:open="accountModalOpen"
        :account="account"
        @saved="onAccountSaved"
        @stale="loadAccount"
      />
      <VoluumSetPanel
        v-model:open="panelOpen"
        :set="panelSet"
        :account="account"
        :resuming="!!(panelId && resuming[panelId])"
        :resume-refused="resumeRefused"
        :poll-timed-out="!!panelId && poll.sets.hasTimedOut(panelId)"
        :detail-state="panelDetailState"
        @resume="resume"
        @removed="onRemoved"
        @stale="rereadSet"
        @reload-detail="loadPanelDetail"
      />
    </template>
  </UDashboardPanel>
</template>
