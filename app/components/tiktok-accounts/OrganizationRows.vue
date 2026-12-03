<script setup lang="ts">
/**
 * FEAT-059 — the Business Center orgs of one TikTok account, rendered under its row on `/tiktok-accounts`
 * (spec.md "UI behaviour", AC-13..17; api-contract.md v1 §7 `OrganizationView` / §8).
 *
 * Pure presentation: the page owns `useApi()`, the per-account cache, the discover poll and every request, and
 * hands the whole state in (`pending` / `error` / `data`) exactly like `ReportBannedCampaigns` does for
 * `/reports/banned`. The component only renders and emits.
 *
 * Why a **nested** `<table>`: the account table is a Nuxt UI `UTable`, which owns its `<tbody>` and gives an
 * expanded row exactly one `<tr>` with one `<td colspan>`. The org rows are therefore real `<tr>` elements of a
 * table inside that cell — `[data-testid="ta-org-row"]` is a `<tr>` as the spec asks, it is just not a sibling
 * of `ta-row`'s `<tr>`. Below `sm` the same rows stack (`flex` on the `<tr>`, `block` on the cells) so a phone
 * shows badge + name on one line and count / synced / Sync on the next without a second DOM (a duplicated test
 * id would break Playwright's strict mode).
 *
 * Because the expansion lives inside the account table's `overflow-x-auto` wrapper, the content is pinned with
 * `sticky left-0` and a viewport-bound width on mobile (same trick as `ReportBannedCampaigns`): scrolling the
 * wide account table sideways keeps the org rows visible.
 *
 * TASK-bc-adv-create round 2 — each row gains the icon button **สร้างบัญชีโฆษณา**
 * (`ta-adv-create-<orgId>`, right of the per-org Sync) which only emits `adv-create`; the page owns the suggest
 * request, the modal and the job poll. The button is **not rendered at all** on a row with `missingSince` (there
 * is nothing to create under an org that is gone) and is disabled with `advCreateBlocked` as the tooltip while a
 * job of the account runs. The live state of the create job of **this** org is a chip under the name:
 * `ta-adv-create-pending-<orgId>` while it is followed, `ta-adv-create-failed-<orgId>` (tooltip = the job's
 * `lastLog`) until the next attempt — both come in as plain props so the component stays renderless-logic-free.
 *
 * 2026-10-20 (human request, TASK-ta-org-redesign) — **redesign of the drill-down.** The org rows used to float
 * at the left edge of the expansion cell as a bare, header-less table: three loose rows that did not read as
 * "the children of the account above". They are now one **panel** (`ta-org-panel`): a bordered, slightly raised
 * card indented under the account row with a title strip (icon · "Business Center" · the account name · org
 * count), a caption row naming the columns (Org · Advertisers · Synced · actions) and the rows underneath. Subs
 * are drawn as a tree — indented under the root with a corner connector — and the root row is the only bold one,
 * so the structure is visible before any badge is read. The caption row is a `<tr>` of `<td>`s inside `<thead>`
 * on purpose: the FEAT-003 specs read **every** `thead th` under `ta-table` to find the account table's column
 * indexes, and a nested `<th>` would appear in that list. Every `ta-org-*` test id, every `data-*` attribute, the
 * row order and every text (`root` / `sub` / `ไม่ทราบแม่`, `ยังไม่เคย`, "Syncing…", the id tail) are unchanged.
 *
 * TASK-bc-tt-link round 2 — two more things per row, both as plain props (the page owns every request):
 *   · the icon button **เพิ่มบัญชี TikTok** (`ta-tt-link-<orgId>`, right of สร้างบัญชีโฆษณา): same visibility rule
 *     as that button (nothing on a row with `missingSince`) and the same disabled rule (`ttLinkBlocked`, plus
 *     this org's own QR job while it is being followed). It only emits `tt-link`; the page reads `latest`,
 *     POSTs when needed and owns `TtLinkModal`.
 *   · the chip **บัญชี TikTok N** (`ta-tt-count-<orgId>`) under the org name: how many TikTok accounts (the ones
 *     that post clips / publish ads, collection `bc_tiktok_accounts`) the Business Center has linked under this
 *     org. Its popover lists them (name · @username · roles · relationStatus). The count comes from
 *     `ttAccounts[orgId]` — one `GET …/organizations/:orgId/tiktok-accounts` per org, made by the page when the
 *     drill-down opens; while it is in flight the chip shows a spinner, an error keeps the chip with `?`.
 *
 * TASK-bc-panel-always (2026-10-22) — the page now opens this panel for `organizationCount >= 1` instead of
 * `> 1` (a login admin of exactly one Business Center still needs the per-org Sync / create-advertiser /
 * link-QR actions below). Nothing here changed to support that: a single root org renders as a one-row tree
 * exactly like any other root, with every button reachable; only the title-strip badge switches to the
 * singular "1 org" instead of "1 orgs".
 *
 * FEAT-098 — each row of the chip's popover gains the icon button **ยกเลิกการเชื่อมโยง** (`ta-tt-unlink-<assetId>`),
 * only with `canUnlink` or while a job of that asset is open. It emits `tt-unlink` and closes the popover, whose
 * content would otherwise stay on top of the modal; the page owns the rest, this component only renders.
 *
 * BUG-125 (human decision 2026-12-03 "เติม BC ที่เช็คยอด") — on a **multi-BC** login (≥ 2 orgs without
 * `missingSince`, the API's own rule) every org row shows **its own** balance under the name (`ta-org-balance`:
 * amount + currency + when, or `ยังไม่มียอด`; `ta-org-balance-error` with the API's text of a failed read) and, for
 * GOD/Payment (`canPay`), two per-BC actions on that line:
 *   · `ta-org-balance-reload` — emits `balance`; the page posts `POST /topups/accounts/:id/balance { bcOrgId }`
 *     and follows the job (`balanceLoading` = the org ids it follows);
 *   · `ta-org-topup-pay` — the shared pay popover **locked to this BC** (account level, body `bcOrgId: <orgId>`),
 *     offered only while the login is active, has a BC and no account-level round is open (one open round per
 *     login, whatever the BC). The popover makes its own request; `topup-created` hands the round to the page.
 * A missing org keeps its last balance (read-only, no actions). A single-BC login renders **nothing** of this — the
 * panel is exactly the one it was.
 */
import type {
  BcOrganization,
  BcTikTokAccount,
  BcTikTokAccountsState,
  OrganizationsState,
  TikTokAccount
} from '#shared/types/tiktok-accounts'
import type { TopupView } from '#shared/types/topups'

const props = defineProps<{
  account: TikTokAccount
  state?: OrganizationsState
  /** API error text of the last parent PATCH, keyed by `orgId` */
  parentErrors?: Record<string, string>
  /** `orgId` whose parent PATCH is in flight */
  parentBusy?: string | null
  /** why every Sync button of this account is disabled (same reason as the row action); `null` = enabled */
  syncBlocked?: string | null
  /** `orgId` whose `POST …/discover` is in flight (button spinner, no double click) */
  syncStarting?: string | null
  /** TASK-bc-adv-create — why every "สร้างบัญชีโฆษณา" button of this account is disabled; `null` = enabled */
  advCreateBlocked?: string | null
  /** `orgId` whose `GET …/bc-adv-create/suggest` is in flight (button spinner, no double click) */
  advCreateAsking?: string | null
  /** `orgId`s whose `bcAdvCreate` job is being followed → chip `ta-adv-create-pending-<orgId>` */
  advCreatePending?: readonly string[]
  /** `orgId` → failure text of its last attempt → chip `ta-adv-create-failed-<orgId>` */
  advCreateFailed?: Record<string, string>
  /** TASK-bc-tt-link — why every "เพิ่มบัญชี TikTok" button of this account is disabled; `null` = enabled */
  ttLinkBlocked?: string | null
  /** `orgId` whose `GET …/bc-tt-link/latest` (+ the POST of a first QR) is in flight (button spinner) */
  ttLinkAsking?: string | null
  /** `orgId`s whose `bcTtLink` job is being followed → chip `ta-tt-link-pending-<orgId>` */
  ttLinkPending?: readonly string[]
  /** `orgId` → linked TikTok accounts of that org (count chip + popover list); missing key = not loaded yet */
  ttAccounts?: Record<string, BcTikTokAccountsState>
  /** FEAT-098 — `<orgId>:<assetId>` of every unlink job the page is following → pending row */
  ttUnlinkPending?: readonly string[]
  /** BUG-125 — GOD/Payment: the per-BC balance read and top-up of a multi-BC login */
  canPay?: boolean
  /** BUG-125 — why no balance read of this login may start (disabled account / no BC yet); `null` = it may */
  balanceBlocked?: string | null
  /** BUG-125 — org ids whose balance read the page is following (button spinner) */
  balanceLoading?: readonly string[]
}>()

const emit = defineEmits<{
  'retry': []
  'sync': [org: BcOrganization]
  'advertisers': [org: BcOrganization]
  /** the copy button of `ta-org-name` — the page owns the clipboard toast (same as `ta-bc-org-copy`) */
  'copy': [org: BcOrganization]
  'set-parent': [payload: { org: BcOrganization, parentOrgId: string | null }]
  /** TASK-bc-adv-create — the page answers with one suggest request and opens `AdvCreateModal` */
  'adv-create': [org: BcOrganization]
  /** TASK-bc-tt-link — the page reads `…/bc-tt-link/latest`, POSTs if needed and opens `TtLinkModal` */
  'tt-link': [org: BcOrganization]
  /** TASK-bc-tt-link — the chip's popover was opened on an org whose count request failed: read it again */
  'tt-accounts-retry': [org: BcOrganization]
  /** FEAT-098 — the page opens `TtUnlinkModal` for this account of this org */
  'tt-unlink': [payload: { org: BcOrganization, tt: BcTikTokAccount }]
  /** BUG-125 — read the balance of this BC (`POST /topups/accounts/:id/balance { bcOrgId }`, owned by the page) */
  'balance': [org: BcOrganization]
  /** BUG-125 — the per-BC pay popover created an account-level round (the page patches the account row) */
  'topup-created': [topup: TopupView]
}>()

/** the relative "synced" text follows the clock like the Advertisers column of the account row */
const now = useNow({ interval: 30_000 })
const nowMs = computed(() => now.value.getTime())

/**
 * BUG-126 — the skeleton is for a panel that has nothing to show yet. A re-read (`loadOrgs(id, true)`: the end of a
 * per-BC balance read, Refresh, a finished Sync) keeps the previous rows on screen (`data` is carried over by the page
 * while `pending`), so the rows — and the pay popover open inside one of them — are not unmounted for the length of the
 * request; swapping the table for the skeleton is what used to close `ta-org-topup-pay` and drop the typed amount.
 */
const loading = computed(() => !props.state || (props.state.pending && !props.state.data))
const error = computed(() => props.state?.error ?? null)
/** order as delivered by the API (root · subs · unknown parent · missing) — never re-sorted here */
const orgs = computed<BcOrganization[]>(() => props.state?.data ?? [])
const roots = computed(() => orgs.value.filter(org => org.isRoot))

/** the panel title names the account the way the rest of the page does (label first, email as the fallback) */
const accountName = computed(() => props.account.label ?? props.account.loginEmail)

/**
 * TASK-bc-panel-always — the panel now opens for a single-org account too (the chevron rule widened to
 * `organizationCount >= 1`), so the title-strip badge needs the singular form instead of "1 orgs".
 */
const orgsCountLabel = computed(() => `${orgs.value.length} ${orgs.value.length === 1 ? 'org' : 'orgs'}`)

/** sentinel of the "clear the parent" item — `PATCH { parentOrgId: null }` (an empty string is not a valid id) */
const NO_PARENT_VALUE = '__none__'
const NO_PARENT_LABEL = '— ไม่ตั้ง —'
/**
 * The select is an action menu, not a field: it is **always** bound to this empty value (no item carries it, so
 * the placeholder stays) and the page re-reads the orgs after the PATCH. Leaving it uncontrolled would keep the
 * last choice inside the component and silently swallow a second attempt with the same parent — exactly the
 * retry a 409 asks for.
 */
const UNSET = ''

/** `root` · `sub` (`parentOrgId` set) · `ไม่ทราบแม่` (neither) — spec "UI behaviour" */
function orgKind(org: BcOrganization): string {
  if (org.isRoot) return 'root'
  return org.parentOrgId ? 'sub' : 'ไม่ทราบแม่'
}

function kindColor(org: BcOrganization): 'primary' | 'neutral' | 'warning' {
  if (org.isRoot) return 'primary'
  return org.parentOrgId ? 'neutral' : 'warning'
}

/** a parent a human picked is marked so nobody wonders why the rule did not produce it */
function kindTitle(org: BcOrganization): string | undefined {
  return org.parentSource === 'human' ? 'ตั้งเอง' : undefined
}

function orgName(org: BcOrganization): string {
  return org.name || REPORT_DASH
}

/** a sub (or an org whose parent is still unknown) is drawn one level under the root */
function isChild(org: BcOrganization): boolean {
  return !org.isRoot
}

/** the select only exists while nobody could decide the parent (the rule writes `auto`, a human `human`) */
function needsParent(org: BcOrganization): boolean {
  return !org.isRoot && org.parentOrgId === null && org.parentSource === null
}

function parentItems(): { label: string, value: string }[] {
  return [
    ...roots.value.map(root => ({ label: root.name || `…${root.orgId.slice(-4)}`, value: root.orgId })),
    { label: NO_PARENT_LABEL, value: NO_PARENT_VALUE }
  ]
}

function onParentChange(org: BcOrganization, value: string) {
  emit('set-parent', { org, parentOrgId: value === NO_PARENT_VALUE ? null : value })
}

/**
 * "Syncing…" while a discover job of this account covers the org: either it was started for exactly this org
 * (`runningJob.bcOrgId === orgId`) or it is a whole-login run (`bcOrgId === null`), which fetches every org.
 */
function isSyncing(org: BcOrganization): boolean {
  const job = props.account.runningJob
  if (!job || job.type !== 'discover') return false
  return job.bcOrgId === null || job.bcOrgId === org.orgId
}

function syncedText(org: BcOrganization): string {
  return org.lastDiscoverAt ? timeAgoTh(org.lastDiscoverAt, nowMs.value) : 'ยังไม่เคย'
}

function missingTitle(org: BcOrganization): string {
  return `ไม่เห็นใน BC ตั้งแต่ ${formatDateTime(org.missingSince)}`
}

/**
 * TASK-bc-adv-create — a missing org has no button at all (nothing can be created under it any more); every
 * other row shows it, disabled while `advCreateBlocked` or while this org's own job is still being followed.
 */
function canOfferAdvCreate(org: BcOrganization): boolean {
  return !org.missingSince
}

function isAdvCreatePending(org: BcOrganization): boolean {
  return props.advCreatePending?.includes(org.orgId) ?? false
}

function advCreateFailedText(org: BcOrganization): string | null {
  return props.advCreateFailed?.[org.orgId] ?? null
}

/** tooltip / disabled reason of one row's button: this org's own job first, then the account-level reason */
function advCreateReason(org: BcOrganization): string | null {
  if (isAdvCreatePending(org)) return 'กำลังสร้างบัญชีโฆษณาอยู่'
  return props.advCreateBlocked ?? null
}

/**
 * TASK-bc-tt-link — the QR button follows the create button exactly: no button at all on a missing org, and
 * disabled while this org's own QR job is followed or while the account-level reason is set.
 */
function isTtLinkPending(org: BcOrganization): boolean {
  return props.ttLinkPending?.includes(org.orgId) ?? false
}

function ttLinkReason(org: BcOrganization): string | null {
  if (isTtLinkPending(org)) return 'กำลังออก QR เพิ่มบัญชี TikTok อยู่'
  return props.ttLinkBlocked ?? null
}

/** TASK-bc-tt-link — state of this org's `GET …/tiktok-accounts`; `undefined` = the page has not asked yet */
function ttState(org: BcOrganization): BcTikTokAccountsState | undefined {
  return props.ttAccounts?.[org.orgId]
}

/** chip label: the count once it is known, `?` after an error, `…` while the first request is in flight */
function ttCountLabel(org: BcOrganization): string {
  const state = ttState(org)
  if (state?.data) return String(state.data.length)
  if (state?.error) return '?'
  return '…'
}

/** FEAT-098 — which org's popover is open; controlled so that pressing unlink can close it */
const ttPopoverOrgId = ref<string | null>(null)

function isTtUnlinkPending(org: BcOrganization, tt: BcTikTokAccount): boolean {
  return props.ttUnlinkPending?.includes(`${org.orgId}:${tt.assetId}`) ?? false
}

function ttUnlinkTooltip(org: BcOrganization, tt: BcTikTokAccount): string {
  if (isTtUnlinkPending(org, tt)) return 'กำลังยกเลิกการเชื่อมโยง…'
  return props.ttLinkBlocked ?? 'ยกเลิกการเชื่อมโยง'
}

function onTtUnlink(org: BcOrganization, tt: BcTikTokAccount) {
  ttPopoverOrgId.value = null
  emit('tt-unlink', { org, tt })
}

// ── BUG-125 · balance per Business Center (multi-BC login only) ─────────────────────────────────────────────────────
/** live BCs of this login (the API's count); `>= 2` = multi-BC → per-BC balance + actions */
const liveCount = computed(() => bcLiveOrgs(orgs.value).length)
const multiBc = computed(() => liveCount.value >= 2)

function isBalanceLoading(org: BcOrganization): boolean {
  return props.balanceLoading?.includes(org.orgId) ?? false
}

/** a new account-level round may start: one open round per login (any BC), an active login with a BC */
const canOfferTopup = computed(() => !!props.canPay && props.account.isActive && !!props.account.bcOrgId && !props.account.topup?.active)

/** cell chrome shared by the caption row and the data rows (one place, so the two can never drift apart) */
const CELL = 'block sm:table-cell sm:px-3'
</script>

<template>
  <!--
    The account table scrolls sideways inside its own `overflow-x-auto` wrapper and can be wider than the panel,
    so an expansion that simply filled the cell would push its right-hand controls (the per-org Sync) out of
    sight. `sticky left-0` + a content-sized width keeps the panel at the left edge of the **visible** area at
    every scroll position, and the mobile cap forces the rows to wrap instead of widening the page.
  -->
  <div class="sticky left-0 w-fit min-w-72 max-w-[calc(100vw-4rem)] py-2 sm:min-w-[40rem] sm:ps-8">
    <div
      class="overflow-hidden rounded-lg border border-default bg-elevated/40"
      data-testid="ta-org-panel"
      :data-id="account.id"
    >
      <!-- title strip: what this panel is and whose orgs these are -->
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-default bg-elevated/60 px-3 py-1.5 text-xs">
        <UIcon name="i-lucide-network" class="size-4 shrink-0 text-primary" />
        <span class="font-medium text-highlighted">Business Center</span>
        <span class="text-muted">·</span>
        <!-- TASK-bc-tt-fullname — the owning TikTok account's full name, wrapped instead of truncated -->
        <span class="min-w-0 break-words text-muted" data-testid="ta-org-panel-account">{{ accountName }}</span>
        <UBadge
          v-if="!loading && !error"
          color="neutral"
          variant="subtle"
          size="sm"
          class="ms-auto tabular-nums"
        >
          {{ orgsCountLabel }}
        </UBadge>
      </div>

      <div
        v-if="loading"
        class="flex flex-col gap-2 p-3"
        data-testid="ta-org-loading"
        :data-id="account.id"
      >
        <USkeleton class="h-6 w-full" />
        <USkeleton class="h-6 w-full" />
      </div>

      <UAlert
        v-else-if="error"
        color="error"
        variant="soft"
        icon="i-lucide-triangle-alert"
        title="โหลด Business Center orgs ไม่สำเร็จ"
        :description="error"
        class="rounded-none"
        data-testid="ta-org-error"
        :data-id="account.id"
      >
        <template #actions>
          <UButton
            label="Retry"
            icon="i-lucide-refresh-cw"
            color="error"
            size="xs"
            data-testid="ta-org-retry"
            :data-id="account.id"
            @click="emit('retry')"
          />
        </template>
      </UAlert>

      <p
        v-else-if="orgs.length === 0"
        class="px-3 py-3 text-sm text-muted"
        data-testid="ta-org-empty"
        :data-id="account.id"
      >
        ยังไม่เคย Sync
      </p>

      <table
        v-else
        class="block w-full border-separate border-spacing-0 text-sm sm:table"
        data-testid="ta-orgs"
        :data-id="account.id"
      >
        <!-- column captions — `<td>`s on purpose, see the file header (`thead th` is how the specs index the account table) -->
        <thead class="hidden sm:table-header-group">
          <tr class="text-xs text-muted">
            <td :class="CELL" class="border-b border-default py-1.5 font-medium">
              Org
            </td>
            <td :class="CELL" class="border-b border-default py-1.5 font-medium">
              Advertisers
            </td>
            <td :class="CELL" class="border-b border-default py-1.5 font-medium">
              Synced
            </td>
            <td :class="CELL" class="border-b border-default py-1.5" />
          </tr>
        </thead>
        <tbody class="block sm:table-row-group">
          <tr
            v-for="org in orgs"
            :key="org.orgId"
            class="group flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-default px-3 py-2 transition-colors last:border-b-0 hover:bg-elevated/60 sm:table-row sm:border-b-0 sm:px-0 sm:py-0 [&:last-child>td]:border-b-0"
            :class="org.missingSince ? 'opacity-60' : ''"
            :title="org.missingSince ? missingTitle(org) : undefined"
            data-testid="ta-org-row"
            :data-org-id="org.orgId"
            :data-missing="org.missingSince ? '1' : '0'"
            :data-root="org.isRoot ? '1' : '0'"
          >
            <!-- tree: connector + badge + name + copy (+ the unknown-parent chooser); children are indented one level -->
            <td :class="CELL" class="basis-full py-1 sm:border-b sm:border-default sm:py-2">
              <div class="flex min-w-0 items-start gap-2">
                <!-- the indent lives on the content, not on the cell padding (`sm:px-3` of the cell would win over `pl-*`) -->
                <UIcon
                  v-if="isChild(org)"
                  name="i-lucide-corner-down-right"
                  class="ms-1 mt-1 size-3.5 shrink-0 text-dimmed"
                  aria-hidden="true"
                />
                <UIcon
                  v-else
                  name="i-lucide-landmark"
                  class="mt-1 size-3.5 shrink-0 text-primary"
                  aria-hidden="true"
                />
                <div class="flex min-w-0 flex-col gap-0.5">
                  <div class="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span class="inline-flex min-w-0 items-center gap-0.5">
                      <span
                        class="min-w-0 truncate"
                        :class="org.isRoot ? 'font-medium text-highlighted' : 'text-highlighted'"
                        :title="org.orgId"
                        data-testid="ta-org-name"
                      >
                        {{ orgName(org) }} <span class="font-mono text-xs text-muted">…{{ org.orgId.slice(-4) }}</span>
                      </span>
                      <UButton
                        icon="i-lucide-copy"
                        color="neutral"
                        variant="ghost"
                        size="xs"
                        class="opacity-60 group-hover:opacity-100"
                        aria-label="Copy BC org id"
                        data-testid="ta-org-copy"
                        :data-org-id="org.orgId"
                        @click="emit('copy', org)"
                      />
                    </span>
                    <UBadge
                      :color="kindColor(org)"
                      variant="subtle"
                      size="sm"
                      class="whitespace-nowrap"
                      :title="kindTitle(org)"
                      data-testid="ta-org-kind"
                      :data-kind="org.isRoot ? 'root' : org.parentOrgId ? 'sub' : 'unknown'"
                      :data-parent-source="org.parentSource ?? ''"
                    >
                      {{ orgKind(org) }}
                    </UBadge>
                    <UBadge
                      v-if="org.missingSince"
                      color="neutral"
                      variant="outline"
                      size="sm"
                      icon="i-lucide-eye-off"
                      class="whitespace-nowrap"
                      :title="missingTitle(org)"
                      data-testid="ta-org-missing"
                    >
                      หาย
                    </UBadge>
                  </div>

                  <!-- BUG-125 — this BC's own wallet (multi-BC login only): balance · when · error · read · top up -->
                  <div
                    v-if="multiBc"
                    class="flex flex-wrap items-center gap-1 text-xs"
                    data-testid="ta-org-balance"
                    :data-org-id="org.orgId"
                    :data-amount="org.balanceAmount ?? ''"
                    :data-currency="bcOrgCurrency(org) ?? ''"
                    :data-at="org.balanceAt ?? ''"
                  >
                    <UIcon name="i-lucide-wallet" class="size-3.5 shrink-0 text-muted" aria-hidden="true" />
                    <span
                      class="tabular-nums whitespace-nowrap"
                      :class="org.balanceAmount ? 'font-medium text-highlighted' : 'text-muted'"
                    >{{ bcOrgBalanceText(org) || BC_NO_BALANCE_TEXT }}</span>
                    <span v-if="org.balanceAt" class="whitespace-nowrap text-muted" :title="org.balanceAt">· {{ timeAgoTh(org.balanceAt, nowMs) }}</span>
                    <UTooltip v-if="org.balanceError" :text="org.balanceError">
                      <UBadge
                        color="error"
                        variant="subtle"
                        size="sm"
                        icon="i-lucide-triangle-alert"
                        class="max-w-48 truncate whitespace-nowrap"
                        :title="org.balanceError"
                        data-testid="ta-org-balance-error"
                        :data-org-id="org.orgId"
                      >
                        {{ org.balanceError }}
                      </UBadge>
                    </UTooltip>
                    <template v-if="canPay && !org.missingSince">
                      <UTooltip :text="balanceBlocked ?? 'อ่านยอดของ BC นี้'">
                        <span class="inline-flex">
                          <UButton
                            icon="i-lucide-rotate-cw"
                            color="neutral"
                            variant="ghost"
                            size="xs"
                            :disabled="!!balanceBlocked || isBalanceLoading(org)"
                            :loading="isBalanceLoading(org)"
                            :aria-label="`อ่านยอดของ ${bcOrgLabel(org.name, org.orgId)}`"
                            data-testid="ta-org-balance-reload"
                            :data-org-id="org.orgId"
                            @click="emit('balance', org)"
                          />
                        </span>
                      </UTooltip>
                      <TopupsPayPopover
                        v-if="canOfferTopup"
                        :tiktok-account-id="account.id"
                        :advertiser-id="null"
                        trigger-testid="ta-org-topup-pay"
                        prefix="ta-topup"
                        :organization-count="liveCount"
                        :bc-org-id="org.orgId"
                        :balance-currency="bcOrgCurrency(org)"
                        :account-name="accountName"
                        @created="emit('topup-created', $event)"
                      />
                    </template>
                  </div>

                  <!--
                    TASK-bc-tt-link — how many TikTok accounts (clip posting / ad publishing) the BC has linked
                    under this org; the popover lists them. The chip is a button so it is reachable by keyboard,
                    and it is hidden on a missing org (nothing is read for those rows).
                  -->
                  <UPopover
                    v-if="!org.missingSince"
                    :open="ttPopoverOrgId === org.orgId"
                    :content="{ align: 'start' }"
                    @update:open="(isOpen: boolean) => ttPopoverOrgId = isOpen ? org.orgId : null"
                  >
                    <UButton
                      :label="`บัญชี TikTok ${ttCountLabel(org)}`"
                      icon="i-lucide-at-sign"
                      color="neutral"
                      variant="subtle"
                      size="xs"
                      class="w-fit tabular-nums"
                      :loading="ttState(org)?.pending && !ttState(org)?.data"
                      :data-testid="`ta-tt-count-${org.orgId}`"
                      :data-org-id="org.orgId"
                      :data-count="ttState(org)?.data ? ttState(org)?.data?.length : ''"
                      @click="ttState(org)?.error ? emit('tt-accounts-retry', org) : undefined"
                    />
                    <template #content>
                      <!-- TASK-bc-tt-fullname — names are shown in full (wrap, never truncate): the popover is wide enough for
                           most names and long ones break onto a second line -->
                      <div class="max-h-80 w-96 max-w-[calc(100vw-2rem)] overflow-y-auto p-2 text-sm">
                        <p
                          v-if="ttState(org)?.error"
                          class="px-1 py-2 text-xs text-error"
                          :data-testid="`ta-tt-count-error-${org.orgId}`"
                        >
                          {{ ttState(org)?.error }}
                        </p>
                        <p
                          v-else-if="!ttState(org)?.data"
                          class="px-1 py-2 text-xs text-muted"
                        >
                          กำลังโหลด…
                        </p>
                        <p
                          v-else-if="ttState(org)?.data?.length === 0"
                          class="px-1 py-2 text-xs text-muted"
                          :data-testid="`ta-tt-count-empty-${org.orgId}`"
                        >
                          ยังไม่มีบัญชี TikTok ใต้ org นี้ — กด "เพิ่มบัญชี TikTok" เพื่อออก QR
                        </p>
                        <ul v-else class="flex flex-col gap-1" :data-testid="`ta-tt-count-list-${org.orgId}`">
                          <li
                            v-for="tt in ttState(org)?.data ?? []"
                            :key="tt.id"
                            class="flex items-center gap-2 rounded-md px-1 py-1"
                            data-testid="ta-tt-count-row"
                            :data-asset-id="tt.assetId"
                          >
                            <UAvatar
                              :src="tt.avatar ?? undefined"
                              :alt="bcTtAccountName(tt)"
                              size="2xs"
                              class="shrink-0"
                            />
                            <span class="flex min-w-0 flex-1 flex-col">
                              <span class="break-words text-highlighted" data-testid="ta-tt-count-name">{{ bcTtAccountName(tt) }}</span>
                              <span class="text-xs break-words text-muted" :title="bcTtRolesTitle(tt.roles)">
                                {{ bcTtAccountHandle(tt) }} · {{ bcTtRolesText(tt.roles) }}
                                <template v-if="bcTtRelationText(tt.relationStatus)">
                                  · {{ bcTtRelationText(tt.relationStatus) }}
                                </template>
                              </span>
                              <span
                                v-if="isTtUnlinkPending(org, tt)"
                                class="text-xs break-words text-muted"
                                :data-testid="`ta-tt-unlink-pending-${tt.assetId}`"
                              >
                                กำลังยกเลิกการเชื่อมโยง…
                              </span>
                              <span
                                v-else-if="!tt.canUnlink && tt.ownerName"
                                class="text-xs break-words text-muted"
                                :data-testid="`ta-tt-unlink-shared-${tt.assetId}`"
                              >
                                แชร์มาจาก BC อื่น: {{ tt.ownerName }}
                              </span>
                            </span>
                            <UTooltip v-if="tt.canUnlink || isTtUnlinkPending(org, tt)" :text="ttUnlinkTooltip(org, tt)">
                              <span class="inline-flex shrink-0">
                                <UButton
                                  icon="i-lucide-unlink"
                                  :color="isTtUnlinkPending(org, tt) ? 'neutral' : 'error'"
                                  variant="outline"
                                  size="xs"
                                  :disabled="isTtUnlinkPending(org, tt) || !!ttLinkBlocked"
                                  :loading="isTtUnlinkPending(org, tt)"
                                  aria-label="ยกเลิกการเชื่อมโยง"
                                  :data-testid="`ta-tt-unlink-${tt.assetId}`"
                                  :data-asset-id="tt.assetId"
                                  @click="onTtUnlink(org, tt)"
                                />
                              </span>
                            </UTooltip>
                          </li>
                        </ul>
                      </div>
                    </template>
                  </UPopover>

                  <!-- TASK-bc-tt-link — live state of this org's QR job, under its name -->
                  <div
                    v-if="isTtLinkPending(org)"
                    class="flex items-center gap-1 whitespace-nowrap text-xs text-muted"
                    :data-testid="`ta-tt-link-pending-${org.orgId}`"
                    :data-org-id="org.orgId"
                  >
                    <UIcon name="i-lucide-loader-circle" class="size-3.5 shrink-0 animate-spin text-primary" />
                    กำลังออก QR เพิ่มบัญชี TikTok…
                  </div>

                  <!-- TASK-bc-adv-create — live state of this org's create job, under its name -->
                  <div
                    v-if="isAdvCreatePending(org)"
                    class="flex items-center gap-1 whitespace-nowrap text-xs text-muted"
                    :data-testid="`ta-adv-create-pending-${org.orgId}`"
                    :data-org-id="org.orgId"
                  >
                    <UIcon name="i-lucide-loader-circle" class="size-3.5 shrink-0 animate-spin text-primary" />
                    กำลังสร้างบัญชีโฆษณา…
                  </div>
                  <UTooltip v-else-if="advCreateFailedText(org)" :text="advCreateFailedText(org) ?? ''">
                    <UBadge
                      color="error"
                      variant="subtle"
                      size="sm"
                      icon="i-lucide-triangle-alert"
                      class="max-w-48 truncate whitespace-nowrap"
                      :title="advCreateFailedText(org) ?? undefined"
                      :data-testid="`ta-adv-create-failed-${org.orgId}`"
                      :data-org-id="org.orgId"
                    >
                      สร้างบัญชีโฆษณาไม่สำเร็จ
                    </UBadge>
                  </UTooltip>

                  <div v-if="needsParent(org)" class="mt-0.5 flex flex-wrap items-center gap-1.5">
                    <USelect
                      :items="parentItems()"
                      :model-value="UNSET"
                      :loading="parentBusy === org.orgId"
                      :disabled="parentBusy === org.orgId"
                      placeholder="เลือก org แม่"
                      size="xs"
                      class="min-w-40"
                      aria-label="org แม่"
                      data-testid="ta-org-parent-select"
                      :data-org-id="org.orgId"
                      @update:model-value="(value: string) => onParentChange(org, value)"
                    />
                    <span
                      v-if="parentErrors?.[org.orgId]"
                      class="text-xs text-error"
                      data-testid="ta-org-parent-error"
                      :data-org-id="org.orgId"
                    >
                      {{ parentErrors[org.orgId] }}
                    </span>
                  </div>
                </div>
              </div>
            </td>

            <!-- advertisers of this org -->
            <td :class="CELL" class="py-1 whitespace-nowrap sm:border-b sm:border-default sm:py-2">
              <UButton
                :label="String(org.advertiserCount)"
                icon="i-lucide-building-2"
                color="neutral"
                variant="ghost"
                size="xs"
                class="font-medium tabular-nums"
                :aria-label="`${org.advertiserCount} advertisers — open the list`"
                data-testid="ta-org-adv-count"
                :data-org-id="org.orgId"
                :data-count="org.advertiserCount"
                @click="emit('advertisers', org)"
              />
            </td>

            <!-- last sync of this org + its error -->
            <td :class="CELL" class="py-1 sm:border-b sm:border-default sm:py-2">
              <span class="flex flex-wrap items-center gap-1">
                <span
                  class="whitespace-nowrap text-xs text-muted"
                  :title="org.lastDiscoverAt ?? undefined"
                  data-testid="ta-org-synced"
                  :data-at="org.lastDiscoverAt ?? ''"
                >
                  {{ syncedText(org) }}
                </span>
                <UTooltip v-if="org.lastDiscoverError" :text="discoverErrorText(org.lastDiscoverError)">
                  <UBadge
                    color="error"
                    variant="subtle"
                    size="sm"
                    icon="i-lucide-triangle-alert"
                    class="whitespace-nowrap"
                    :title="discoverErrorText(org.lastDiscoverError)"
                    data-testid="ta-org-error-chip"
                    :data-error="org.lastDiscoverError"
                  >
                    {{ discoverErrorShort(org.lastDiscoverError) }}
                  </UBadge>
                </UTooltip>
              </span>
            </td>

            <!-- Sync this org only · create an advertiser under this org -->
            <td :class="CELL" class="ms-auto py-1 text-right whitespace-nowrap sm:ms-0 sm:border-b sm:border-default sm:py-2">
              <span class="inline-flex items-center gap-1">
                <UTooltip :text="syncBlocked ?? 'Sync advertisers ของ org นี้'">
                  <span class="inline-flex">
                    <UButton
                      :label="isSyncing(org) ? 'Syncing…' : 'Sync'"
                      icon="i-lucide-refresh-cw"
                      color="neutral"
                      variant="outline"
                      size="xs"
                      :disabled="!!syncBlocked"
                      :loading="syncStarting === org.orgId"
                      data-testid="ta-org-sync"
                      :data-org-id="org.orgId"
                      @click="emit('sync', org)"
                    />
                  </span>
                </UTooltip>
                <!-- icon-only: a label here would widen every org row (the account table already scrolls) -->
                <UTooltip v-if="canOfferAdvCreate(org)" :text="advCreateReason(org) ?? 'สร้างบัญชีโฆษณา'">
                  <span class="inline-flex">
                    <UButton
                      icon="i-lucide-plus"
                      color="neutral"
                      variant="outline"
                      size="xs"
                      :disabled="!!advCreateReason(org)"
                      :loading="advCreateAsking === org.orgId"
                      aria-label="สร้างบัญชีโฆษณา"
                      :data-testid="`ta-adv-create-${org.orgId}`"
                      :data-org-id="org.orgId"
                      @click="emit('adv-create', org)"
                    />
                  </span>
                </UTooltip>
                <!-- TASK-bc-tt-link — icon-only for the same reason as the create button above -->
                <UTooltip v-if="!org.missingSince" :text="ttLinkReason(org) ?? 'เพิ่มบัญชี TikTok (ออก QR ให้สแกน)'">
                  <span class="inline-flex">
                    <UButton
                      icon="i-lucide-qr-code"
                      color="neutral"
                      variant="outline"
                      size="xs"
                      :disabled="!!ttLinkReason(org)"
                      :loading="ttLinkAsking === org.orgId"
                      aria-label="เพิ่มบัญชี TikTok"
                      :data-testid="`ta-tt-link-${org.orgId}`"
                      :data-org-id="org.orgId"
                      @click="emit('tt-link', org)"
                    />
                  </span>
                </UTooltip>
              </span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
