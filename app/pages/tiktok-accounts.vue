<script setup lang="ts">
/**
 * FEAT-003 — TikTok accounts (functions 3.1 create, 3.3 list, delete from 3.2; api-contract.md v1).
 * One `GET /backend/tiktok-accounts` per load / Refresh / after create / after delete via `useApi()`; search is
 * client-side (label / loginEmail / profile name / profile id — the name still matches although it is not
 * rendered, see below), rows sorted by createdAt desc, no pagination.
 * The passwords used to be columns with a per-row reveal toggle and a Copy button; they are gone since
 * 2026-10-11 (see below) and the table renders no secret at all any more. Delete confirms in a modal
 * (FEAT-081: no checkbox any more — the delete always soft-deletes the account, cancels its pending jobs and
 * deletes its browser profile in AdsPower; a 409 `jobsRunning` turns that modal into a warning listing the jobs,
 * and the page then follows the profile deletion itself, see "FEAT-081" below).
 * FEAT-004: Login → `POST /backend/tiktok-accounts/:id/login` (202 / 409 → `TiktokAccountsLoginModal`, other →
 * toast). BUG-028: the button is **always enabled** — every click POSTs again and the API queues a new login job
 * whatever the account state; the job decides on its own whether it is already logged in (the page guards nothing,
 * a running job only changes the tooltip). The badge maps `needsHuman` to "Needs OTP" and a
 * `lastLoginError` chip (`ta-login-error`) sits next to it while `loggedOut`. Modal close / success → one refresh,
 * and (BUG-010) the discover poll below is started for every row whose refreshed snapshot carries a running
 * `discover` job — the API auto-enqueues one after a successful login (`trigger: 'afterLogin'`), which the page
 * never started itself and therefore used to leave at "Syncing…" until a manual Refresh.
 * FEAT-005 (discover advertisers, api-contract.md v1 §5/§7): columns "BC org" (`ta-bc-org` + copy) and "Advertisers"
 * (`ta-adv-count` opens `TiktokAccountsAdvertisersSlideover`, `ta-adv-synced` / `ta-adv-syncing` / `ta-adv-error`
 * chip) after Session status; row action Sync (`ta-sync`) → `POST /backend/tiktok-accounts/:id/discover` (202 / 409 →
 * poll `GET /backend/tiktok-accounts/:id` every 2 s, one loop per account id, until `runningJob === null` → refresh +
 * toast; other errors → toast, no poll). The latest polled account is merged into its row so "Syncing…" shows live.
 * FEAT-023 (batch upload + first login, api-contract.md v1 §3/§5): navbar button "Batch upload" (`ta-batch-upload`)
 * opens `TiktokAccountsBatchModal` (parses the CSV in the browser, one `POST /backend/tiktok-accounts/batch`,
 * refresh on `imported`). The Password column became **Email password** (`ta-email-password`) + **TikTok password**
 * (`ta-password`), each with its own reveal set, and a **First login** column (`ta-first-login`) shows
 * `email_fail 2/3` / "Pending" / `—` (2026-10-16: no column and no `—` any more — see below). The flag's field
 * name is never printed as a label.
 * Account-level (Business Center) top-up: column **Balance** (`ta-balance`, the BC's shared cash balance read from
 * `query_payment_summary`) with **Reload balance** (`ta-balance-reload` → `POST /backend/topups/accounts/:id/balance`
 * 202 `{ jobId }`, then the same 2 s account poll until that job is no longer the running one), and column **Top up**
 * (`ta-topup`: the round badge + `TopupsRowActions` with `advertiserId: null` → `POST /backend/topups/accounts`).
 * Rounds stay live through `useTopupsLive` (account-level events only) and are paid in `TopupsPayModal`.
 * FEAT-029 (api-contract.md v1 §4/§5/§7): the Advertisers cell shows the **Launching ads** badge (`ta-launching`)
 * of an account that has at least one launching advertiser, and the toolbar has the **Launching only** switch
 * (`ta-filter-launching`) — on → the list is re-read as `GET /backend/tiktok-accounts?launchingAds=1`, off →
 * without the param (one request per toggle, server-side filter per AS-12, not persisted). Search still composes
 * client-side on top, the per-account poll is untouched. An empty filtered list renders `ta-empty-launching`.
 * FEAT-034 (api-contract.md v1 §4, spec "UI behaviour" AC-17) — the Balance cell gains a second, read-only line
 * `ta-autotopup-last` (`data-at` = `account.autoTopup.lastTriggeredAt` ISO or `''`): "เติมอัตโนมัติล่าสุด <time>"
 * or "ยังไม่เคยเติมอัตโนมัติ". The auto top-up decision moved to the account (was per advertiser); `ta-balance`,
 * `ta-balance-reload` and `ta-balance-error` are unchanged.
 * FEAT-036 (api-contract.md v1 §4/§7) — column **Recovery email** (`ta-recovery-email`) right after Email
 * password: masked by default (`maskRecoveryEmail`, `app/utils/recovery-email.ts`), its own reveal set
 * (`revealedRecovery`, never shared with the password columns), toggle `ta-recovery-email-toggle` + copy
 * `ta-recovery-email-copy`, `—` when null. `lastLoginError` may now be `mailboxIdentityCheck`
 * (`login-errors.ts`), rendered by the existing `ta-login-error` chip with no code change here.
 * 2026-10-11 (human request) — the **Email password**, **Recovery email** and **TikTok password** columns are
 * removed from the table (no `ta-email-password` / `ta-recovery-email*` / `ta-password` cells any more); the
 * values are still part of the row data and editable through the add/edit modals. The FEAT-023/036 notes above
 * describe history.
 * 2026-10-12 (human request) — row action **Edit** (`ta-edit`, first in the Actions cell) opens
 * `TiktokAccountsEditModal` with the row; only login email, email password, recovery email and TikTok password
 * are editable (`PATCH /backend/tiktok-accounts/:id`, changed keys only). `updated` → one refresh.
 * FEAT-051 (AC-35, api-contract §7) — the account's saved cards (`TiktokAccountsCardsModal`: set-default and
 * delete) are opened by `ta-cards-open`, **GOD / Payment only** — every payment-card route answers 403 for an
 * Admin (AS-4), so the BO does not even offer it. That used to be its own column **บัตร** (`ta-cards`); since
 * 2026-10-16 it is an item of the row's "⋯" menu (see below) and the `ta-cards` cell no longer exists. The Top
 * up cell passes the account's `balanceCurrency` and name down to `TopupsRowActions`, which is what decides
 * whether the card channel of the pay popover is offered or disabled with a reason (AC-32).
 * FEAT-078 (spec "UI behaviour", AC-15) — the item is now **จัดการบัตร** (same testid `ta-cards-open`, same icon)
 * and is offered to **GOD and Admin** (`canManageCards`): every `payment-cards` route is GOD/Admin of the account's
 * workspace now, a Payment-only admin gets 403 and therefore no item. The modal shows the TikTok-side cards (sync /
 * set primary / remove through a `cardManage` job) next to our own. `canPay` keeps its other uses (Balance reload,
 * top-up). The "GOD/Payment only" notes about `ta-cards-open` below are history.
 * FEAT-053 (AC-19/AC-20, api-contract §2/§3) — the account's auto top-up channel: which channel the system uses
 * when it opens an auto top-up round for this account. It was a column **ช่องทาง auto** (`ta-auto-channel`) with
 * the two-value switch `ta-auto-channel-qr` / `ta-auto-channel-card`; since 2026-10-16 the column is gone, the
 * table only *shows* the value and the switch lives in the Edit modal (`ta-edit-auto-channel*`).
 * FEAT-075 (api-contract §2/§3, spec "UI behaviour", AC-16) — the whole auto top-up **rule** is per account now
 * (`autoTopupConfig`: switch, channel, card, `minBalance`/`amount` in the account's currency), so the
 * GOD/Payment-only chip `ta-auto-channel` is replaced by `ta-auto-config` for **every role** (`data-enabled` /
 * `data-channel` / `data-card`, text `Auto: ปิด` · `Auto: QR 500/2,000 THB` · `Auto: บัตร ****1234 500/2,000 USD`,
 * title "ตั้งค่าได้ที่ปุ่ม Edit"), appended to the `ta-autotopup-last` line of the **Balance** cell. It stays
 * read-only here: the Edit modal's section "เติมเงินอัตโนมัติ" is where it is set, in that modal's one diff PATCH
 * (the API's gate is GOD or an Admin of the account's workspace — a Payment-only admin gets 403 there). The page
 * still issues no extra request for it: the block rides on the list body.
 * 2026-10-16 (human request) — **declutter**: the table went from 13 to 10 columns. Three columns that rendered
 * the same controls on every row are gone and their content moved:
 *   · **ช่องทาง auto** (2 buttons per row) → a read-only `UBadge` appended to the `ta-autotopup-last` line of the
 *     **Balance** cell (`ta-auto-channel` then, `ta-auto-config` since FEAT-075); changing it is now a field of
 *     the Edit modal and is saved by that modal's single diff PATCH (atomic, no separate request), so
 *     `setAutoChannel()` / `autoChannelBusy` and `ta-auto-channel-qr` / `ta-auto-channel-card` are gone here.
 *   · **บัตร** (1 button per row) and **Delete** → items of a new "⋯" `UDropdownMenu` (`ta-more`) at the end of
 *     the **Actions** cell: `ta-cards-open` (GOD/Payment only) and `ta-delete`. A Nuxt UI menu item object is
 *     not bound to the DOM, so both ids are stamped onto the rendered item element from the `item-label` slot
 *     (`stampMenuItem`), and the menu itself is teleported out of the `<tr>`.
 *   · **First login** (`—` on almost every row) → appended to the **Session status** cell, same badges, same
 *     `ta-first-login` / `data-pending` / `data-fail` attributes and the same tooltips — but the column's `—`
 *     placeholder is **dropped**: a row with neither a fail nor a pending flag renders no element at all, so
 *     `ta-first-login` simply does not exist in that row's cell (it was pure noise next to the status badge).
 * 2026-10-16 (human request) — **Login email** and **Browser profile** merged into one column **Account**
 * (`id: 'account'`), in the Login email's old place right after Label, so the table is down to 9 columns. The
 * cell (`ta-account`) is two lines: the login email on top (`ta-account-email`, `text-highlighted` — the
 * foreground colour, not the muted one a `<td>` inherits, so the address reads as the row's identity; it stays
 * unbolded, Label is the only bold column) and the AdsPower **provider profile id** below (`ta-account-profile-id`, `font-mono
 * text-xs text-muted`, `title` = the full id, and `data-profile-id` = the id or `''` so a spec can read it
 * without parsing text). The browser-profile **name** (`faro-01`) is not displayed anywhere any more — the
 * Label column already carries the human-readable name — but the client-side search still matches it, so a row
 * can match for a reason that is not visible in the result. The id line is `—` in both null cases:
 * `browserProfile === null` (orphan account, bound to nothing) and `providerProfileId === null` (FEAT-024: the
 * profile row is only reserved while the create job runs, or the create failed); `data-profile-id` is `''` for
 * both. No copy button — this pass removes per-row buttons, it does not add them. Specs used to address these
 * two cells by column index; they address `ta-account*` now.
 * `ta-edit`, `ta-sync`, `ta-login`, `ta-balance*`, `ta-topup*`, `ta-adv-*` and `ta-bc-org*` are untouched.
 * FEAT-059 (api-contract.md v1 §5/§7/§8, spec "UI behaviour", AC-13..17) — one login may be admin of several
 * Business Center orgs. An account with `organizationCount >= 1` gets a chevron **inside** the existing BC org
 * cell (`ta-org-expand`; a new column would move every `ta-*` cell index the specs rely on); expanding renders
 * `TiktokAccountsOrganizationRows` in `UTable`'s `#expanded` row with one `<tr data-testid="ta-org-row">` per
 * org. `GET /tiktok-accounts/:id/organizations` runs **once per account per page lifetime** (`orgsById` is the
 * memo), and again when a discover job of that account ends (the existing poll's `onDone`) or when Refresh is
 * pressed while the row is open — collapse/expand alone never re-requests. The per-org Sync posts `{ bcOrgId }`
 * to the **same** discover endpoint; the account-level Sync still sends no body at all. TASK-bc-panel-always
 * (2026-10-22, decided by the human: a single-BC login still needs the per-org Sync/create-advertiser/link-QR
 * actions) widened the chevron rule from `> 1` to `>= 1`; only the cell *text* keeps `organizationCount > 1`
 * (`<bcOrgName> · N orgs`) so a single-org row's cell width is unchanged — it shows `shortId(org)` and still
 * expands into a one-root-node tree. An account with 0 orgs renders exactly as before the feature (no chevron).
 * TASK-bc-sub-create round 2 (brief `.ai/features/_queue/bc-sub-create-ui.prompt.md`) — row action
 * **สร้าง Sub BC** (`ta-sub-create-<accountId>`, icon-only, right after Sync): one `GET …/bc-sub-create/suggest`
 * per click → `TiktokAccountsSubCreateModal` (`ta-sub-create-modal`) with the prefilled name and the currency →
 * `POST …/bc-sub-create` 202 `{ jobId }`. The job is then followed by its **own** 2 s loop on
 * `GET …/bc-sub-create/latest` (`startSubCreatePoll`, keyed by account id): `startPoll` above cannot be reused
 * as it is — it polls `GET /tiktok-accounts/:id` and hands a `TikTokAccount` to `done`/`onDone`, while this one
 * reads another URL and another shape — so it is the same pattern (one loop per account, no overlapping
 * request, cleared in `onUnmounted`) written for `BcSubCreateJobView`. While it runs the BC org cell shows
 * `ta-sub-create-pending-<id>`; `completed` toasts and calls `refreshAndFollowDiscovers()` (the API chains a
 * discover job, whose existing poll re-reads the org drill-down memo when it ends), `failed`/`cancelled` toasts
 * and leaves `ta-sub-create-failed-<id>` (tooltip = the job's `lastLog`) until the next attempt. The BC org cell
 * renders **exactly** its FEAT-059 DOM whenever there is no chip to show.
 * TASK-bc-adv-create round 2 (brief `.ai/features/_queue/bc-adv-create-ui.prompt.md`) — the same flow one level
 * down: the **per-org** button `ta-adv-create-<orgId>` of `TiktokAccountsOrganizationRows` (right of the per-org
 * Sync, no button on a missing org) emits `adv-create`, the page answers with one
 * `GET …/organizations/<orgId>/bc-adv-create/suggest` → `TiktokAccountsAdvCreateModal` (`ta-adv-create-modal`,
 * name only — the timezone is fixed) → `POST …/organizations/<orgId>/bc-adv-create` 202 `{ jobId, name, orgId }`.
 * The job gets its own 2 s loop on that org's `…/bc-adv-create/latest` (`startAdvCreatePoll`), keyed
 * `<accountId>:<orgId>` because one login may create under several orgs at once; while it runs the **org row**
 * shows `ta-adv-create-pending-<orgId>`, `completed` toasts and calls `refreshAndFollowDiscovers()` (the API
 * chains a per-org discover, whose poll re-reads the drill-down when it ends), `failed`/`cancelled` toasts and
 * leaves `ta-adv-create-failed-<orgId>` (tooltip = `lastLog`) until the next attempt. An account with 0 or 1 org
 * has no drill-down and therefore no button this round.
 * TASK-bc-tt-link round 2 (brief `.ai/features/_queue/bc-tt-link-ui.prompt.md`) — the per-org button
 * **เพิ่มบัญชี TikTok** (`ta-tt-link-<orgId>`, right of สร้างบัญชีโฆษณา, none on a missing org) adds a **TikTok
 * account that posts clips** to the Business Center by inviting an existing one with a QR. Two beats: the click
 * reads `GET …/organizations/<orgId>/bc-tt-link/latest` once and POSTs `…/bc-tt-link` (202 `{ jobId, orgId }`,
 * 409 → toast only) **only** when that org has no QR to show, then `TiktokAccountsTtLinkModal`
 * (`ta-tt-link-modal`) owns the rest: it polls `latest` every 2 s, shows the QR, and **สแกนแล้ว ตรวจสอบ** posts
 * the FEAT-059 per-org discover and waits for `latest.linked` to fill — the system never links an account by
 * itself. While a QR job of an org is unfinished the row shows `ta-tt-link-pending-<orgId>` and both per-org
 * create buttons are disabled (one job per login). Each org row also carries the chip
 * `ta-tt-count-<orgId>` ("บัญชี TikTok N" + a popover listing them) from one
 * `GET …/organizations/<orgId>/tiktok-accounts` per org, read when the drill-down opens and re-read on Refresh,
 * after a discover and after a proven scan.
 * FEAT-098 — each account of that popover gains `ta-tt-unlink-<assetId>`, which opens `TiktokAccountsTtUnlinkModal`
 * (`ta-tt-unlink-modal`). The page owns the 2 s poll of `…/unlink/latest`, per account + org + asset, because the job
 * outlives the modal; a row with `openUnlinkJobId` re-attaches it after a reload.
 * 2026-10-20 (human request, TASK-ta-org-redesign) — two things, both to make the table narrower and the
 * drill-down readable:
 *   · **Label** merged into **Account** (8 columns now). The cell is label (bold, `ta-label`, absent when the
 *     account has none — no `—` any more), then the login email (`ta-account-email`: small and toned under a
 *     label, full-size and highlighted when it *is* the row's name) and the provider profile id
 *     (`ta-account-profile-id`, unchanged). `ta-row` (+ `data-id` / `data-launching`, mirrored onto the `<tr>`)
 *     is the wrapper of the whole merged cell, so the row locators of every spec still resolve; `ta-account`
 *     still wraps the email + id lines. There is no "Label" header any more — the FEAT-003/005 specs that
 *     index it by header text need the harness update listed in the task's handoff.
 *   · The Business Center drill-down of `TiktokAccountsOrganizationRows` is a titled panel with a tree instead
 *     of a bare floating table — see that component's header. Nothing changed on this side: same props, same
 *     events, same `expandedOrgs` model.
 * FEAT-063 (api-contract.md v1, spec "UI behaviour") — a favorite star (`TiktokAccountsFavoriteStar`, `ta-fav`)
 * after the row's name line (after `ta-label` when there is one, else after `ta-account-email`), per **admin**
 * (`account.favorite`). Click = optimistic `PUT`/`DELETE /tiktok-accounts/:id/favorite`; the result is kept in
 * `favoriteById` (override map, cleared on every fresh dataset) so the 2 s discover/balance poll's possibly-stale
 * `favorite` can never flip the star back right after a successful toggle. `rows` stable-sorts `filtered` with
 * favorites first (`ta-row[data-favorite]`), so a search or the "Launching only" switch still shows its favorites
 * on top; the API's own `createdAt desc` order is untouched inside each group.
 * FEAT-070 (2026-10-27, api-contract.md v1 §6, spec "UI behaviour" AC-9..AC-16) — two columns right after Account
 * (10 now): **Workspace** (`ta-workspace[data-workspace-id]`, `workspaceName` truncated with `title`, `—` +
 * `title="Workspace not found"` when null) and **Proxy** (`TiktokAccountsProxyCell`, `ta-proxy`: proxy name, last
 * check ✓/✗ or `never checked`, icon-only **Check** `ta-proxy-check` + **Change** `ta-proxy-edit`). Check = one
 * `POST /backend/proxies/<proxyRef.id>/check` per click (row-scoped `loading`, concurrent rows allowed); the 200 is
 * kept in `proxyCheckById` (by proxy id, the newer `at` wins over the row's `proxyLastCheck`) so the line flips
 * at once with no list refetch; any error → toast `Could not check <label>`. Change opens the shared
 * `BrowserProfilesProxyModal` (prop widened to `ProxyModalProfile`, `bp-proxy-*` unchanged) with the account's
 * `browserProfile`; its 202 marks the profile id in `proxyChanging` (optimistic "Updating proxy…" badge) and one
 * 2 s `refresh()` loop (`proxyPoll`) runs while any row is updating — ours or one that arrived `proxyUpdating:
 * true` from the API — and stops when none is. Our own ids get one outcome toast when the API flag clears
 * (`Proxy updated · …` / `Proxy change failed · <provisionError>`); rows we did not ask for get none (the
 * `/browser-profiles` rule). A modal 409 asks for one background `refresh()`. The other columns, ids and polls
 * are untouched.
 * FEAT-076 (spec "UI behaviour", AC-18 / AC-19, api-contract §5 / §7) — prefixes:
 *   · column **Prefix** (`ta-prefix[data-prefix-id][data-prefix-code]`, right after Workspace): the code + the muted
 *     name, `—` (and empty attrs) for an account without one, badge `ta-prefix-archived` (`เก็บถาวร`) when archived.
 *   · filter `ta-filter-prefix` next to the launching switch: `ทุก prefix` (no key) · `ไม่มี prefix`
 *     (`?prefixId=none`) · one item per row of **one** `GET /backend/prefixes?status=all` per page load
 *     (`code — name`) → `?prefixId=<id>`, in the same request as `launchingAds=1`; the client-side search stays.
 *   · **GOD only**: a leading checkbox column (`ta-select[data-id]`, `ta-select-all` in the header over the visible
 *     rows), toolbar button `ta-bulk-prefix` (`ผูก prefix (N)`, disabled at 0) → `TiktokAccountsBulkPrefixModal` →
 *     `POST /backend/tiktok-accounts/prefix-bulk` → selection cleared + one `refresh()`. A fresh dataset keeps only
 *     the selected ids that are still in it. Admin / Payment get neither the column nor the button.
 * FEAT-081 (spec "UI behaviour (BO)", AC-15…AC-19, api-contract §1/§3/§6) — the delete cascades: the modal has no
 * "Also delete the browser profile" checkbox any more (one `DELETE /backend/tiktok-accounts/<id>`, no query; 409
 * `jobsRunning` → warning state with the jobs it would cancel → `?force=1`), and after the 204 **this page**
 * follows the profile deletion: one 2 s loop per deleted `browserProfile.id` on
 * `GET /backend/browser-profiles/<id>` (2.7 + `deleting`), cap 120 s, ids exposed as
 * `ta-page[data-delete-polling]`, one toast per outcome (deleted · failed + `provisionError` · did not happen ·
 * taking longer) with an "Open browser profiles" action for the three that are not a success.
 * TASK-ta-workspace-filter (2026-11-01, human request) — toolbar filter **Workspace** (`ta-filter-workspace`,
 * `data-value` = `all` | workspace id) right after the prefix filter: `ทุก workspace` + one item per workspace of
 * one `GET /backend/workspaces` per page load (plus any workspace id seen in the rows that the list lacks). It is
 * **client-side** (the list endpoint has no workspace param; every row carries `workspaceId`), composes with the
 * search and sits on top of the server-side launching / prefix filters, so switching it issues no request. No
 * match → `ta-empty-workspace` with a reset button (`ta-filter-workspace-off`); the GOD select-all checkbox and
 * the Balance total already read the visible rows, so both follow the filter. Not persisted.
 */
import type { VNode } from 'vue'
import type { Row } from '@tanstack/table-core'
import type { DropdownMenuItem, TableColumn } from '@nuxt/ui'
import { formatTimeAgo } from '@vueuse/core'
import type { UseTimeAgoMessages } from '@vueuse/core'
import type { FetchError } from 'ofetch'
import type { ApiErrorBody } from '#shared/types/auth'
import type { DiscoverJobResponse } from '#shared/types/advertisers'
import type {
  AccountBalanceBody,
  AccountsResponse,
  BcAdvCreateAccepted,
  BcAdvCreateLatestResponse,
  BcAdvSuggest,
  BcOrganization,
  BcSubCreateJobResponse,
  BcSubCreateLatestResponse,
  BcSubCreateSuggest,
  BcTikTokAccount,
  BcTikTokAccountsResponse,
  BcTikTokAccountsState,
  BcTtLinkAccepted,
  BcTtLinkConflictBody,
  BcTtLinkLatestResponse,
  BcTtUnlinkAccepted,
  BcTtUnlinkFollow,
  BcTtUnlinkLatestResponse,
  CancelJobConflict,
  CancelJobResponse,
  DiscoverOrgBody,
  JobType,
  RunningJob,
  LoginConflictBody,
  LoginJobResponse,
  OrganizationsResponse,
  OrganizationsState,
  PatchOrganizationBody,
  SessionStatus,
  TikTokAccount
} from '#shared/types/tiktok-accounts'
import { FAILURE_SCREENSHOT_TYPE_LABEL } from '#shared/types/tiktok-accounts'
import type {
  BcAutogenActiveResponse,
  BcAutogenConflictBody,
  BcAutogenLatestResponse,
  BcAutogenRunResponse,
  BcAutogenRunStatus,
  BcAutogenRunSummary,
  BcAutogenRunView,
  BcAutogenSuggest
} from '#shared/types/bc-autogen'
import type { AccountBalanceResponse, TopupView } from '#shared/types/topups'
import type { ProfileDeleteState, ProxyModalProfile } from '#shared/types/browser-profiles'
import type { CheckProxyResponse, ProxyLastCheck } from '#shared/types/proxies'
import type { TopupViewer } from '~/utils/topup'
import type { PrefixView, PrefixesResponse } from '#shared/types/prefixes'
import type { WorkspaceView, WorkspacesResponse } from '#shared/types/workspaces'

useSeoMeta({ title: 'TikTok accounts' })

const UButton = resolveComponent('UButton')
const UBadge = resolveComponent('UBadge')
const UTooltip = resolveComponent('UTooltip')
const UIcon = resolveComponent('UIcon')
const UDropdownMenu = resolveComponent('UDropdownMenu')
const TopupsStatusBadge = resolveComponent('TopupsStatusBadge')
const TopupsRowActions = resolveComponent('TopupsRowActions')
const TiktokAccountsFavoriteStar = resolveComponent('TiktokAccountsFavoriteStar')
const TiktokAccountsProxyCell = resolveComponent('TiktokAccountsProxyCell')
const UCheckbox = resolveComponent('UCheckbox')
const MoneyCell = resolveComponent('MoneyCell')

const POLL_MS = 2000

const api = useApi()
const toast = useToast()

// FEAT-029 — "Launching only": the filter is a server param (AS-12), so flipping the switch re-reads the list
// exactly once; it is never persisted (every load starts with every account).
const launchingOnly = ref(false)

// FEAT-076 — prefix filter (server param): `all` = no key, `none` = `?prefixId=none`, otherwise the prefix id
const PREFIX_FILTER_ALL = 'all'
const PREFIX_FILTER_NONE = 'none'
const prefixFilter = ref<string>(PREFIX_FILTER_ALL)

function listQuery(): Record<string, string | number> | undefined {
  const query: Record<string, string | number> = {}
  // no key at all while the switch is off — the request must stay the FEAT-003 one
  if (launchingOnly.value) query.launchingAds = 1
  if (prefixFilter.value !== PREFIX_FILTER_ALL) query.prefixId = prefixFilter.value
  return Object.keys(query).length ? query : undefined
}

// `server: false`: one visible XHR per load (stubbable by QA with page.route), never blocks SSR.
const { data, status, error, refresh } = useLazyAsyncData(
  'tiktok-accounts',
  // retry: 0 — one request per load, ofetch must not re-issue it on 5xx
  () => api<AccountsResponse>('/tiktok-accounts', {
    retry: 0,
    query: listQuery()
  }),
  { server: false, watch: [launchingOnly, prefixFilter] }
)

// FEAT-076 — the filter's items: one `GET /prefixes?status=all` per page load (a failure leaves the two fixed items)
const filterPrefixes = ref<PrefixView[]>([])
async function loadFilterPrefixes() {
  try {
    const res = await api<PrefixesResponse>('/prefixes', { query: { status: 'all' }, retry: 0 })
    filterPrefixes.value = res.prefixes ?? []
  } catch {
    filterPrefixes.value = []
  }
}
onMounted(() => {
  void loadFilterPrefixes()
})
const prefixFilterItems = computed(() => [
  { id: PREFIX_FILTER_ALL, label: 'ทุก prefix' },
  { id: PREFIX_FILTER_NONE, label: 'ไม่มี prefix' },
  ...filterPrefixes.value.map(p => ({ id: p.id, label: prefixLabel(p) }))
])

// TASK-ta-workspace-filter (2026-11-01) — workspace filter, **client-side**: the list endpoint has no workspace
// param and every row already carries `workspaceId` + `workspaceName` (FEAT-070), so picking a workspace filters
// the rows on screen without a request. Items: one `GET /workspaces` per page load (`listMine`: GOD = every
// workspace, others = the ones they can access) plus any `workspaceId` that occurs in the rows but is missing from
// that list (a workspace row that no longer exists, or the request failed), so a row is never unreachable.
const WORKSPACE_FILTER_ALL = 'all'
const workspaceFilter = ref<string>(WORKSPACE_FILTER_ALL)
const filterWorkspaces = ref<WorkspaceView[]>([])
async function loadFilterWorkspaces() {
  try {
    const res = await api<WorkspacesResponse>('/workspaces', { retry: 0 })
    filterWorkspaces.value = res.workspaces ?? []
  } catch {
    filterWorkspaces.value = []
  }
}
onMounted(() => {
  void loadFilterWorkspaces()
})

// FEAT-095 (spec "Deep links", AC-20) — a notification can open `/tiktok-accounts?accountId=<id>`: scroll to and
// flash the row, dropping the workspace/prefix filter once if it is what hides the row.
const route = useRoute()
const deepLink = useRowDeepLink()
onMounted(() => {
  const accountId = typeof route.query.accountId === 'string' ? route.query.accountId : ''
  if (!accountId) return
  void deepLink({
    rowTestId: 'ta-row',
    id: accountId,
    clearKeys: ['accountId'],
    prepare: async () => {
      const found = await waitForRow('ta-row', accountId, 2000)
      if (!found && (workspaceFilter.value !== WORKSPACE_FILTER_ALL || prefixFilter.value !== PREFIX_FILTER_ALL)) {
        workspaceFilter.value = WORKSPACE_FILTER_ALL
        prefixFilter.value = PREFIX_FILTER_ALL
      }
    }
  })
})
const workspaceFilterItems = computed(() => {
  const items = new Map<string, string>()
  for (const ws of filterWorkspaces.value) items.set(ws.id, ws.name)
  for (const a of data.value?.accounts ?? []) {
    if (!items.has(a.workspaceId)) items.set(a.workspaceId, a.workspaceName ?? a.workspaceId)
  }
  return [
    { id: WORKSPACE_FILTER_ALL, label: 'ทุก workspace' },
    ...[...items].map(([id, label]) => ({ id, label }))
  ]
})

// `idle` = SSR HTML / before the client fetch starts (server: false) — show it as loading, never as "no data"
const pending = computed(() => status.value === 'idle' || status.value === 'pending')
const accounts = computed<TikTokAccount[]>(() =>
  [...(data.value?.accounts ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
)

// ── search (client-side) ─────────────────────────────────────────────────────────────────────────────────────────────
const search = ref('')
const searchDebounced = refDebounced(search, 250)

/** TASK-ta-workspace-filter — the rows of the selected workspace (every row while the filter is `all`) */
const inWorkspace = computed<TikTokAccount[]>(() => {
  const ws = workspaceFilter.value
  if (ws === WORKSPACE_FILTER_ALL) return accounts.value
  return accounts.value.filter(a => a.workspaceId === ws)
})

const filtered = computed<TikTokAccount[]>(() => {
  const needle = searchDebounced.value.trim().toLowerCase()
  if (!needle) return inWorkspace.value
  // 2026-10-16: the browser-profile **name** is no longer rendered anywhere in the table, but it is still
  // searchable on purpose (people know their profiles as `faro-01`). A row can therefore match for a reason the
  // eye cannot see in the result — intended, do not "fix" by dropping the name here.
  return inWorkspace.value.filter(a =>
    (a.label ?? '').toLowerCase().includes(needle)
    || a.loginEmail.toLowerCase().includes(needle)
    || (a.browserProfile?.name ?? '').toLowerCase().includes(needle)
    || (a.browserProfile?.providerProfileId ?? '').toLowerCase().includes(needle)
  )
})

// (2026-10-11) the per-row password / recovery-email reveal sets went away with their columns — the secrets are
// no longer rendered in the table at all.
// a fresh dataset (refresh / after create / after delete / after an import) drops the per-row poll snapshots
// FEAT-063 — and the favorite override (AC-5): the next render reads the server's own value again.
watch(data, () => {
  polledById.value = new Map()
  topupById.value = new Map()
  favoriteById.value = new Map()
  // FEAT-076 — keep only the selected ids that are still in the fresh dataset
  if (selectedIds.value.size) {
    const present = new Set((data.value?.accounts ?? []).map(a => a.id))
    selectedIds.value = new Set([...selectedIds.value].filter(id => present.has(id)))
  }
})

// ── relative time ────────────────────────────────────────────────────────────────────────────────────────────────────
// `useNow` re-renders the Created / Advertisers columns every 30 s (same output as `useTimeAgo`, usable inside cell render fns)
const now = useNow({ interval: 30_000 })
function timeAgo(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : formatTimeAgo(d, {}, now.value)
}
// compact variant for the Advertisers column ("Synced 5 min ago") so the table still fits at 1440 px with the sidebar
const SHORT_AGO: UseTimeAgoMessages = {
  justNow: 'just now',
  past: n => n.match(/\d/) ? `${n} ago` : n,
  future: n => n.match(/\d/) ? `in ${n}` : n,
  invalid: '—',
  second: n => `${n} s`,
  minute: n => `${n} min`,
  hour: n => `${n} h`,
  day: (n, past) => n === 1 ? (past ? 'yesterday' : 'tomorrow') : `${n} d`,
  week: (n, past) => n === 1 ? (past ? 'last week' : 'next week') : `${n} w`,
  month: (n, past) => n === 1 ? (past ? 'last month' : 'next month') : `${n} mo`,
  year: (n, past) => n === 1 ? (past ? 'last year' : 'next year') : `${n} y`
}
function shortAgo(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : formatTimeAgo(d, { messages: SHORT_AGO }, now.value)
}
// row action buttons show their label only from `2xl` (1536 px); below that they are icon-only with a tooltip
const wideActions = useMediaQuery('(min-width: 1536px)')
const ACTION_LABEL_UI = { label: 'hidden 2xl:inline' }

// ── clipboard ────────────────────────────────────────────────────────────────────────────────────────────────────────
async function copyText(text: string, title: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.add({ title, description: text, color: 'success' })
  } catch {
    toast.add({ title: 'Could not copy', description: 'Clipboard access was denied by the browser.', color: 'error' })
  }
}

/** `7616636543968673809` → `7616…3809` (full id stays in `title`) */
function shortId(id: string): string {
  return id.length > 10 ? `${id.slice(0, 4)}…${id.slice(-4)}` : id
}

// ── session status badge ─────────────────────────────────────────────────────────────────────────────────────────────
const SESSION_BADGE: Record<SessionStatus, { label: string, color: 'neutral' | 'success' | 'warning' | 'error', variant: 'subtle' | 'outline' }> = {
  unknown: { label: 'Unknown', color: 'neutral', variant: 'subtle' },
  loggedIn: { label: 'Logged in', color: 'success', variant: 'subtle' },
  loggedOut: { label: 'Logged out', color: 'warning', variant: 'subtle' },
  needsHuman: { label: 'Needs OTP', color: 'error', variant: 'subtle' },
  disabled: { label: 'Disabled', color: 'neutral', variant: 'outline' }
}
function sessionBadge(s: SessionStatus) {
  return SESSION_BADGE[s] ?? { label: s, color: 'neutral', variant: 'subtle' }
}

/**
 * FEAT-023 "Auto first login" — `email_fail 2/3` or "Pending". The flag's field name is never printed as a
 * label. 2026-10-16: this used to be the **First login** column; it is rendered inside the Session status cell
 * now (byte-identical badges, so `ta-first-login` + `data-pending` + `data-fail` keep working row-scoped).
 * A row with nothing to say renders **nothing at all** — the column's `—` placeholder made sense in a column of
 * its own, next to the session badge it is exactly the noise this task removes, so `ta-first-login` does not
 * exist in the cell of a clean row.
 */
function firstLoginNode(a: TikTokAccount): VNode | null {
  const fail = a.firstLoginFail
  if (fail) {
    // spec.md "UI behaviour": the badge reads `email_fail 2/3`; the tooltip explains the code
    const count = firstLoginTryCount(fail, a.firstLoginTries)
    const text = firstLoginFailText(fail)
    return h(UTooltip, { text }, () => h(UBadge, {
      'color': 'error',
      'variant': 'subtle',
      'size': 'sm',
      'icon': 'i-lucide-triangle-alert',
      'class': 'whitespace-nowrap font-mono',
      'title': text,
      'data-testid': 'ta-first-login',
      'data-pending': a.pendingFirstLogin ? 'true' : 'false',
      'data-fail': fail
    }, () => count ? `${fail} ${count}` : fail))
  }
  if (a.pendingFirstLogin) {
    return h(UTooltip, { text: AUTO_FIRST_LOGIN_HELP }, () => h(UBadge, {
      'color': 'info',
      'variant': 'subtle',
      'size': 'sm',
      'icon': 'i-lucide-clock',
      'class': 'whitespace-nowrap',
      'title': AUTO_FIRST_LOGIN_HELP,
      'data-testid': 'ta-first-login',
      'data-pending': 'true'
    }, () => 'Pending'))
  }
  return null
}

// ── launching ads (FEAT-029) ─────────────────────────────────────────────────────────────────────────────────────────
/**
 * UTable renders the `<tr>` itself and only lets a column add classes to it, so the row-level flag lives on
 * `ta-row` (the Label cell wrapper, one per row) and is mirrored onto the enclosing `<tr>` from the cell's own
 * vnode — that keeps both `[data-testid="ta-row"][data-launching]` and `tr[data-launching]` usable as selectors.
 */
function markRowLaunching(launching: boolean) {
  return (vnode: VNode) => {
    const el = vnode.el as HTMLElement | null
    el?.closest('tr')?.setAttribute('data-launching', launching ? 'true' : 'false')
  }
}

function launchingTitle(since: string | null | undefined): string {
  return since ? `since ${formatDateTime(since)}` : 'since —'
}

// ── actions ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const addOpen = ref(false)
const batchOpen = ref(false)
const deleteOpen = ref(false)
const deleteTarget = ref<TikTokAccount | null>(null)
// 2026-10-12 — Edit modal (login email / email password / recovery email / TikTok password only)
const editOpen = ref(false)
const editTarget = ref<TikTokAccount | null>(null)

function askEdit(account: TikTokAccount) {
  editTarget.value = account
  editOpen.value = true
}

// ── login (FEAT-004) ─────────────────────────────────────────────────────────────────────────────────────────────────
const loginOpen = ref(false)
const loginTarget = ref<TikTokAccount | null>(null)
// account id whose POST …/login is in flight (button spinner + no double click)
const loginStarting = ref<string | null>(null)
// FEAT-071 — login job id of the 202 / 409 that opened the modal (the modal matches its failure screenshot on it)
const loginJobId = ref<string | null>(null)

function openLoginModal(account: TikTokAccount, jobId: string | null = null) {
  loginTarget.value = account
  loginJobId.value = jobId
  loginOpen.value = true
}

async function onLogin(account: TikTokAccount) {
  // BUG-028: no state guard here — only one POST at a time per click
  if (loginStarting.value) return
  loginStarting.value = account.id
  try {
    // retry: 0 — exactly one POST per click (ofetch would otherwise re-issue it on 5xx)
    const started = await api<LoginJobResponse>(`/tiktok-accounts/${encodeURIComponent(account.id)}/login`, { method: 'POST', retry: 0 })
    openLoginModal(account, started?.jobId ?? null)
  } catch (e) {
    const err = e as FetchError<Partial<LoginConflictBody>>
    if (err.statusCode === 409 && err.data?.reason === 'duplicate') {
      // FEAT-085 — an open login normally comes back as 202 `reused` (followed above); a `duplicate` 409 is followed too
      openLoginModal(account, err.data?.jobType === 'discover' ? null : (err.data?.jobId ?? null))
    } else if (err.statusCode === 409) {
      // FEAT-085 — the only other 409s are gates (`inactive` / `accountDeleted` / `profileProvisioning`)
      toast.add({
        title: 'Could not start the login',
        description: err.data?.error ?? 'Unexpected error',
        color: 'warning'
      })
      void refresh()
    } else {
      toast.add({
        title: 'Could not start the login',
        description: err.data?.error ?? err.message ?? 'Unexpected error',
        color: 'error'
      })
    }
  } finally {
    loginStarting.value = null
  }
}

function askDelete(account: TikTokAccount) {
  deleteTarget.value = account
  deleteOpen.value = true
}

/** a "⋯" menu item plus the `data-testid` QA clicks (item objects are not bound to the DOM) */
type RowAction = DropdownMenuItem & { label: string, testid: string }

/**
 * 2026-10-16 — the row's overflow menu: the cards item and **Delete**. Both used to be a button per row.
 * FEAT-078 — the cards item is **จัดการบัตร**, GOD + Admin only (`canManageCards`; a Payment-only admin would get
 * 403 from every payment-card route, so the item is not even offered).
 */
function moreActions(account: TikTokAccount): RowAction[] {
  const items: RowAction[] = []
  if (canManageCards.value) {
    items.push({
      label: 'จัดการบัตร',
      icon: 'i-lucide-credit-card',
      testid: 'ta-cards-open',
      onSelect: () => openCards(account)
    })
  }
  items.push({
    label: 'Delete',
    icon: 'i-lucide-trash-2',
    color: 'error',
    testid: 'ta-delete',
    onSelect: () => askDelete(account)
  })
  return items
}

/**
 * Nuxt UI 4 forwards only `class` / `ui` from an item object to the DOM, so a `data-testid` written on the item
 * would land nowhere. The `item-label` slot stamps it onto the rendered menu item element itself
 * (`[data-slot="item"]`, the element that owns the click and the disabled state) — and onto the label span if
 * that ancestor ever disappears, so the id can never vanish from the DOM.
 */
function stampMenuItem(testid: string) {
  return (vnode: VNode) => {
    const el = vnode.el as HTMLElement | null
    const target = el?.closest('[data-slot="item"]') ?? el
    target?.setAttribute('data-testid', testid)
  }
}

// ── discover / sync advertisers (FEAT-005) ───────────────────────────────────────────────────────────────────────────
// latest `GET /tiktok-accounts/:id` snapshot per polled account, merged into its row (so "Syncing…" is live without
// re-fetching the whole list every 2 s); cleared whenever the list itself is refreshed
const polledById = shallowRef(new Map<string, TikTokAccount>())
// account-level rounds pushed by the top-up stream / a mutation, newer than the row's own `topup`
const topupById = shallowRef(new Map<string, TopupView>())
// FEAT-063 — set by a successful (or reverted) `FavoriteStar` toggle, cleared on every fresh dataset (watch(data)
// above) so the per-row 2 s poll (which can carry a stale `favorite`) never wins over a toggle the admin just made.
const favoriteById = shallowRef(new Map<string, boolean>())
function effectiveFavorite(a: TikTokAccount): boolean {
  return favoriteById.value.get(a.id) ?? a.favorite
}
function onFavoriteChange(id: string, favorite: boolean) {
  favoriteById.value = new Map(favoriteById.value).set(id, favorite)
}
const rows = computed<TikTokAccount[]>(() => {
  const merged = filtered.value.map((a) => {
    const row = polledById.value.get(a.id) ?? a
    const topup = topupById.value.get(a.id)
    return topup ? { ...row, topup } : row
  })
  // FEAT-063 (AC-6) — favorites first, stable: a plain `sort` on a boolean key keeps the relative order of every
  // two rows with the same favorite-ness (the API's `createdAt desc`), so a list with no favorites is untouched.
  // FEAT-084 (AC-16) — the Balance header sorts by the THB value in both money modes (`balanceThb.amount`, the raw
  // amount of a THB row; unknown → last), inside the favorites-first grouping.
  const dir = balanceSort.value
  return [...merged].sort((x, y) => {
    const fav = Number(effectiveFavorite(y)) - Number(effectiveFavorite(x))
    if (fav !== 0 || dir === 'none') return fav
    const xv = accountBalanceThb(x)
    const yv = accountBalanceThb(y)
    if (xv === null || yv === null) return xv === null ? (yv === null ? 0 : 1) : -1
    return dir === 'asc' ? xv - yv : yv - xv
  })
})

// ── FEAT-084 — money mode (THB | สกุลของบัญชี), Balance sort and the THB footer ───────────────────────────────────
const { mode: moneyMode, setMode: setMoneyMode } = useMoneyMode('tiktok-accounts')
const balanceSort = ref<'none' | 'desc' | 'asc'>('none')
function toggleBalanceSort() {
  balanceSort.value = balanceSort.value === 'none' ? 'desc' : balanceSort.value === 'desc' ? 'asc' : 'none'
}

function balanceNumber(a: TikTokAccount): number | null {
  const raw = (a.balanceAmount ?? '').trim()
  if (!raw) return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

/** THB value of one account's balance (`balanceThb.amount`, or the raw amount of a THB account); `null` = unknown */
function accountBalanceThb(a: TikTokAccount): number | null {
  return thbSortValue(balanceNumber(a), a.balanceCurrency, a.balanceThb?.amount ?? null)
}

/**
 * `ta-balance-total` (spec A11) — summed here from the rows already on screen: THB rows as is, foreign rows via
 * their `balanceThb.amount` (latest rate → `≈`), unknown currency / no rate → `+n ?`. No FX in the BO.
 */
const balanceTotal = computed(() => {
  let thb = 0
  let converted = false
  let estimated = false
  let any = false
  const byCurrency: Record<string, number> = {}
  const unconverted: Record<string, number> = {}
  for (const a of rows.value) {
    const n = balanceNumber(a)
    if (n === null) continue
    any = true
    if (a.balanceCurrency) byCurrency[a.balanceCurrency] = (byCurrency[a.balanceCurrency] ?? 0) + n
    const v = accountBalanceThb(a)
    if (v === null) {
      const key = a.balanceCurrency ?? '?'
      unconverted[key] = (unconverted[key] ?? 0) + n
      continue
    }
    thb += v
    if (a.balanceCurrency !== 'THB') {
      converted = true
      if (a.balanceThb?.estimated) estimated = true
    }
  }
  return {
    any,
    thb,
    approx: converted || estimated,
    byCurrency,
    unconverted: Object.keys(unconverted).length > 0 ? unconverted : null
  }
})

const balanceConverted = computed(() => rows.value.some(a => !!a.balanceThb))
const balanceLatest = computed(() => latestThbBlock(rows.value.map(a => a.balanceThb)))

// FEAT-076 — header checkbox over the rows currently visible (search + filters applied)
const selectAllState = computed<boolean | 'indeterminate'>(() => {
  const visible = rows.value
  if (!visible.length) return false
  const n = visible.filter(a => selectedIds.value.has(a.id)).length
  if (n === 0) return false
  return n === visible.length ? true : 'indeterminate'
})
function toggleSelectAll(on: boolean) {
  const next = new Set(selectedIds.value)
  for (const a of rows.value) {
    if (on) next.add(a.id)
    else next.delete(a.id)
  }
  selectedIds.value = next
}

// account id whose POST …/discover is in flight (button spinner + no double click)
const syncStarting = ref<string | null>(null)
// one poll loop per (kind, account id) — a balance reload must not cancel a sync that is being followed;
// `done` decides on each snapshot whether the job it follows has finished
type PollKind = 'discover' | 'balance' | 'queue'
interface AccountPoll {
  accountId: string
  timer: ReturnType<typeof setInterval>
  done: (next: TikTokAccount) => boolean
  onDone: (next: TikTokAccount) => void
}
const polls = new Map<string, AccountPoll>()
const pollInFlight = new Set<string>()

function stopPoll(key: string) {
  const p = polls.get(key)
  if (p) clearInterval(p.timer)
  polls.delete(key)
  pollInFlight.delete(key)
}

async function pollAccount(key: string) {
  const p = polls.get(key)
  if (!p || pollInFlight.has(key)) return
  const id = p.accountId
  pollInFlight.add(key)
  try {
    // retry: 0 — one request per tick, ofetch must not re-issue it on 5xx
    const next = await api<TikTokAccount>(`/tiktok-accounts/${encodeURIComponent(id)}`, { retry: 0 })
    if (polls.get(key) !== p) return // stopped meanwhile (unmount / replaced)
    polledById.value = new Map(polledById.value).set(id, next)
    if (p.done(next)) {
      stopPoll(key)
      await refresh()
      p.onDone(next)
    }
  } catch (e) {
    const err = e as FetchError<Partial<ApiErrorBody>>
    // the account is gone → nothing left to follow; any other error is transient, the next tick retries
    if (err.statusCode === 404) {
      stopPoll(key)
      await refresh()
    }
  } finally {
    pollInFlight.delete(key)
  }
}

/**
 * `tag` (BUG-125) makes several loops of the same kind on one account possible — the per-BC balance reads of a
 * multi-BC login (`balance:<id>:<orgId>`) must not swallow each other or the account-level read (`balance:<id>`).
 */
function startPoll(kind: PollKind, id: string, done: AccountPoll['done'], onDone: AccountPoll['onDone'], tag = '') {
  const key = tag ? `${kind}:${id}:${tag}` : `${kind}:${id}`
  if (polls.has(key)) return
  polls.set(key, {
    accountId: id,
    timer: setInterval(() => {
      void pollAccount(key)
    }, POLL_MS),
    done,
    onDone
  })
  void pollAccount(key)
}

function startDiscoverPoll(id: string) {
  startPoll('discover', id, next => next.runningJob === null, (next) => {
    const label = next.label ?? next.loginEmail
    // FEAT-059 — the job wrote `advertiserCount` / `lastDiscoverAt` / `lastDiscoverError` per org: re-read the
    // drill-down of this account (only when it was opened at least once, i.e. it has a cache entry)
    // TASK-bc-tt-link — a discover also syncs `bc_tiktok_accounts`, so the per-org counts are re-read too
    if (orgsById.value[id]) void loadOrgs(id, true)
    if (next.lastDiscoverError) {
      toast.add({ title: 'Advertiser sync failed', description: `${label}: ${discoverErrorText(next.lastDiscoverError)}`, color: 'error' })
    } else {
      toast.add({ title: `Advertisers synced (${next.advertiserCount})`, description: label, color: 'success' })
    }
  })
}

/**
 * BUG-010 — `startDiscoverPoll` used to be reachable from `onSync()` only, so a discover the page did **not**
 * start itself (the API auto-enqueues one on a login success, `trigger: 'afterLogin'`) was never followed: the
 * login modal's single `refresh()` usually lands while that discover still runs, and the row stayed frozen at
 * "Syncing…" with advertiser count 0, no BC org and Sync disabled until a human pressed Refresh.
 * The login modal's `success` / `close` now refresh **and then** follow every row whose fresh snapshot carries a
 * running discover job, so the row converges on its own. Nothing about the poll itself changes: `startPoll` is
 * keyed `discover:<id>` and returns early when that loop already runs (no duplicate poll, e.g. when the user
 * pressed Sync first), each tick is the existing single `GET /tiktok-accounts/:id`, the finished poll does the
 * one `refresh()` + toast it always did, and `onUnmounted` still clears it.
 */
/**
 * FEAT-085 — a row whose `runningJob` is `pending` / `waiting` is followed (one `GET /tiktok-accounts/:id` per
 * 2 s, the same loop as a sync) until the dispatcher released it and a worker claimed it (`active`) or it is gone,
 * so "รอคิว ลำดับที่ n" counts down and turns into the running badge without a manual Refresh.
 */
function isQueued(job: RunningJob | null | undefined): boolean {
  return job?.status === 'pending' || job?.status === 'waiting'
}
function startQueuePoll(id: string) {
  startPoll('queue', id, next => !isQueued(next.runningJob), (next) => {
    if (next.runningJob?.type === 'discover') startDiscoverPoll(next.id)
  })
}
watch(data, () => {
  for (const account of data.value?.accounts ?? []) {
    if (isQueued(account.runningJob)) startQueuePoll(account.id)
  }
})

/** one `GET /tiktok-accounts/:id` merged into the row (after a cancel / a duplicate), then follow it if still queued */
async function rereadAccount(id: string) {
  try {
    // retry: 0 — one request per action
    const next = await api<TikTokAccount>(`/tiktok-accounts/${encodeURIComponent(id)}`, { retry: 0 })
    polledById.value = new Map(polledById.value).set(id, next)
    if (isQueued(next.runningJob)) startQueuePoll(id)
  } catch {
    await refresh()
  }
}

// ── FEAT-085 — cancel a pending job from the badge ───────────────────────────────────────────────────────────────────
const cancelJobOpen = ref(false)
const cancelJobTarget = ref<{ account: TikTokAccount, job: RunningJob } | null>(null)
const cancelJobPosting = ref(false)
const cancelJobModalContent = { 'data-testid': 'ta-job-cancel-modal' } as Record<string, string>

function askCancelJob(account: TikTokAccount, job: RunningJob) {
  cancelJobTarget.value = { account, job }
  cancelJobOpen.value = true
}

async function runCancelJob() {
  const target = cancelJobTarget.value
  if (!target || cancelJobPosting.value) return
  cancelJobPosting.value = true
  try {
    // retry: 0 — exactly one POST per click
    await api<CancelJobResponse>(`/jobs/${encodeURIComponent(target.job.id)}/cancel`, { method: 'POST', retry: 0 })
    toast.add({ title: 'ยกเลิกแล้ว', description: target.account.label ?? target.account.loginEmail, color: 'success' })
  } catch (e) {
    const err = e as FetchError<Partial<CancelJobConflict>>
    toast.add({
      title: 'ยกเลิกไม่ได้',
      description: err.data?.error ?? err.message ?? 'Unexpected error',
      color: err.statusCode === 409 ? 'warning' : 'error'
    })
  } finally {
    cancelJobPosting.value = false
    cancelJobOpen.value = false
    await rereadAccount(target.account.id)
  }
}

async function refreshAndFollowDiscovers() {
  await refresh()
  for (const account of data.value?.accounts ?? []) {
    if (account.runningJob?.type === 'discover') startDiscoverPoll(account.id)
  }
}

onUnmounted(() => {
  for (const id of [...polls.keys()]) stopPoll(id)
  for (const id of [...profilePolls.keys()]) stopProfilePoll(id)
})

// ── FEAT-081 — cascade profile deletion after an account delete ──────────────────────────────────────────────────────
/**
 * The account delete answers 204 as soon as the `provider/delete` job is queued, so the page tells the human what
 * really happened to the browser profile: one 2 s loop per deleted profile id on `GET /backend/browser-profiles/:id`
 * (the 2.7 view, FEAT-081 added `deleting` to it), capped at 120 s. Why this URL and not the account one: the
 * account is soft-deleted, so `GET /tiktok-accounts/:id` is 404 from the first tick on.
 * Outcomes (each stops its own loop and toasts once): **404** = the row is gone → deleted · **`deleting: false`**
 * = the job is over → `runState 'error'` is a real failure (`provisionError`), anything else means the node could
 * not take the lock (`profileLocked`) and the row is untouched → "did not happen" · **cap** = nothing converged.
 * The three non-success toasts carry "Open browser profiles" → `/browser-profiles?q=<name>`, where 2.12's Delete
 * retries. A 5xx / network error of a tick is ignored (the next tick retries) — only the cap ends such a loop.
 * The ids being polled are exposed as `ta-page[data-delete-polling]` (space separated) for QA.
 */
const PROFILE_DELETE_POLL_CAP_MS = 120_000
interface ProfileDeletePoll {
  /** name at delete time — the toast must be able to name a row that no longer exists */
  name: string
  timer: ReturnType<typeof setInterval>
  startedAt: number
  capMs: number
}
const profilePolls = new Map<string, ProfileDeletePoll>()
const profilePollInFlight = new Set<string>()
const profilePollIds = ref<string[]>([])
/** `ta-page[data-delete-polling]` — profile ids whose deletion is being followed, `''` when none */
const deletePolling = computed(() => profilePollIds.value.join(' '))

/**
 * Test-only escape hatch so QA can prove the 120 s cap without a 2 minute test: `window.__FEAT081_POLL_CAP_MS`
 * (a positive number) is read **once**, when a poll starts. Nothing in the app ever sets it.
 */
function profileDeleteCapMs(): number {
  if (import.meta.client) {
    const override = (window as unknown as { __FEAT081_POLL_CAP_MS?: unknown }).__FEAT081_POLL_CAP_MS
    if (typeof override === 'number' && override > 0) return override
  }
  return PROFILE_DELETE_POLL_CAP_MS
}

function stopProfilePoll(id: string) {
  const p = profilePolls.get(id)
  if (p) clearInterval(p.timer)
  profilePolls.delete(id)
  profilePollInFlight.delete(id)
  if (profilePollIds.value.includes(id)) profilePollIds.value = profilePollIds.value.filter(x => x !== id)
}

/** the action every non-success outcome carries: the row (or its error) is handled on `/browser-profiles` */
function openProfilesAction(name: string) {
  return [{
    label: 'Open browser profiles',
    color: 'neutral' as const,
    variant: 'outline' as const,
    onClick: () => {
      void navigateTo(`/browser-profiles?q=${encodeURIComponent(name)}`)
    }
  }]
}

async function pollProfileDeletion(id: string) {
  const p = profilePolls.get(id)
  if (!p || profilePollInFlight.has(id)) return
  if (Date.now() - p.startedAt >= p.capMs) {
    stopProfilePoll(id)
    toast.add({
      title: 'Profile deletion is taking longer than expected',
      description: p.name,
      color: 'warning',
      actions: openProfilesAction(p.name)
    })
    return
  }
  profilePollInFlight.add(id)
  try {
    // retry: 0 — one request per tick, ofetch must not re-issue it on 5xx
    const next = await api<ProfileDeleteState>(`/browser-profiles/${encodeURIComponent(id)}`, { retry: 0 })
    if (profilePolls.get(id) !== p) return // stopped meanwhile (unmount / outcome)
    const name = next.name || p.name
    p.name = name
    if (next.deleting) return // the job is still waiting/running
    stopProfilePoll(id)
    if (next.runState === 'error') {
      toast.add({
        title: 'Profile delete failed',
        description: `${name} · ${next.provisionError ?? 'the node reported an error'}`,
        color: 'error',
        actions: openProfilesAction(name)
      })
    } else {
      toast.add({
        title: 'Profile delete did not happen',
        description: `${name} · still in use, retry from Browser profiles`,
        color: 'warning',
        actions: openProfilesAction(name)
      })
    }
  } catch (e) {
    const err = e as FetchError<Partial<ApiErrorBody>>
    const status = err.response?.status ?? err.statusCode
    if (profilePolls.get(id) !== p) return
    if (status === 404) {
      stopProfilePoll(id)
      toast.add({ title: 'Profile deleted', description: p.name, color: 'success' })
      return
    }
    // transient (5xx / network): the next tick retries, only the cap gives up
  } finally {
    profilePollInFlight.delete(id)
  }
}

function startProfileDeletePoll(id: string, name: string) {
  if (profilePolls.has(id)) return
  profilePolls.set(id, {
    name,
    startedAt: Date.now(),
    capMs: profileDeleteCapMs(),
    timer: setInterval(() => {
      void pollProfileDeletion(id)
    }, POLL_MS)
  })
  profilePollIds.value = [...profilePollIds.value, id]
  void pollProfileDeletion(id)
}

/** the delete modal's 204: re-read the list (the row is gone) and follow the profile the cascade is deleting */
function onAccountDeleted(account: TikTokAccount) {
  void refresh()
  const profile = account.browserProfile
  if (profile) startProfileDeletePoll(profile.id, profile.name)
}

// ── balance + account-level top-up ───────────────────────────────────────────────────────────────────────────────────
const auth = useAuth()
const viewer = computed<TopupViewer>(() => ({
  id: auth.admin.value?.id ?? null,
  roles: auth.admin.value?.roles ?? []
}))
const canPay = computed(() => canPayTopups(viewer.value))
/** FEAT-078 — every `payment-cards` route is GOD or Admin (of the account's workspace); Payment-only → 403 */
const canManageCards = computed(() => viewer.value.roles.includes('GOD') || viewer.value.roles.includes('Admin'))

// ── FEAT-076 — GOD multi-select + bulk prefix ───────────────────────────────────────────────────────────────────────
const isGod = computed(() => viewer.value.roles.includes('GOD'))
const selectedIds = ref(new Set<string>())
const bulkPrefixOpen = ref(false)
const selectedList = computed(() => [...selectedIds.value])

function toggleSelected(id: string, on: boolean) {
  const next = new Set(selectedIds.value)
  if (on) next.add(id)
  else next.delete(id)
  selectedIds.value = next
}

function onBulkPrefixDone() {
  selectedIds.value = new Set()
  void refresh()
}

// account ids whose balance job is queued or running (spinner on the reload button)
const balanceLoading = ref(new Set<string>())
function setBalanceLoading(id: string, on: boolean) {
  const next = new Set(balanceLoading.value)
  if (on) next.add(id)
  else next.delete(id)
  balanceLoading.value = next
}

function balanceBlockedReason(account: TikTokAccount): string | null {
  if (!account.isActive) return 'Account is disabled'
  if (!account.bcOrgId) return 'BC unknown — run Sync first'
  return null
}

async function onReloadBalance(account: TikTokAccount) {
  if (balanceLoading.value.has(account.id) || balanceBlockedReason(account)) return
  const label = account.label ?? account.loginEmail
  setBalanceLoading(account.id, true)
  try {
    // retry: 0 — exactly one POST per click; an open balance job is reused by the API (`reused: true`)
    const res = await api<AccountBalanceResponse>(`/topups/accounts/${encodeURIComponent(account.id)}/balance`, { method: 'POST', retry: 0 })
    toast.add({ title: res.reused ? 'Balance reload already queued' : 'Reloading balance…', description: label, color: 'info' })
    const before = account.balanceAt
    // the view's `runningJob` is only the newest running job: ours is over once it was seen and is gone again
    // (a reused job may sit behind a newer one, so "not seen yet" alone means nothing until no job runs at all)
    let seen = false
    startPoll(
      'balance',
      account.id,
      (next) => {
        if (next.runningJob?.id === res.jobId) seen = true
        if (next.balanceAt !== null && next.balanceAt !== before) return true
        return next.runningJob === null || (seen && next.runningJob.id !== res.jobId)
      },
      (next) => {
        setBalanceLoading(account.id, false)
        // BUG-125 — the read landed on one BC's org row too: an open org panel shows the per-BC balances
        if (isMultiBcAccount(next) && orgsById.value[account.id]) void loadOrgs(account.id, true)
        if (next.balanceAt !== before && next.balanceAmount) {
          toast.add({ title: `Balance ${balanceText(next.balanceAmount, next.balanceCurrency)}`, description: label, color: 'success' })
        } else if (next.balanceError) {
          toast.add({ title: 'Could not read the balance', description: `${label}: ${next.balanceError}`, color: 'error' })
        }
      }
    )
  } catch (e) {
    setBalanceLoading(account.id, false)
    const err = e as FetchError<Partial<ApiErrorBody>>
    // FEAT-085 — a 409 is a gate (`inactive` / `noBcOrg`), never "busy": an open balance job comes back as 202 `reused`
    toast.add({
      title: 'Could not reload the balance',
      description: err.data?.error ?? err.message ?? 'Unexpected error',
      color: err.statusCode === 409 ? 'warning' : 'error'
    })
  }
}

// ── BUG-125 · balance of one Business Center of a multi-BC login (org panel `ta-org-balance-reload`) ───────────────
/** `<accountId>:<orgId>` of every per-BC balance read being followed */
const orgBalanceLoading = ref(new Set<string>())
function setOrgBalanceLoading(key: string, on: boolean) {
  const next = new Set(orgBalanceLoading.value)
  if (on) next.add(key)
  else next.delete(key)
  orgBalanceLoading.value = next
}
/** org ids of this account whose balance read is followed (prop of `OrganizationRows`) */
function orgBalanceLoadingFor(accountId: string): string[] {
  const prefix = `${accountId}:`
  return [...orgBalanceLoading.value].filter(k => k.startsWith(prefix)).map(k => k.slice(prefix.length))
}

/** after the job: re-read the org panel and say what this BC's read gave (the API's own error text) */
async function afterOrgBalance(account: TikTokAccount, org: BcOrganization, key: string) {
  setOrgBalanceLoading(key, false)
  await loadOrgs(account.id, true)
  const fresh = orgsById.value[account.id]?.data?.find(o => o.orgId === org.orgId)
  const label = `${account.label ?? account.loginEmail} · ${bcOrgLabel(org.name, org.orgId)}`
  if (fresh?.balanceError && fresh.balanceAt === org.balanceAt) {
    toast.add({ title: 'Could not read the balance', description: `${label}: ${fresh.balanceError}`, color: 'error' })
  } else if (fresh?.balanceAmount && fresh.balanceAt !== org.balanceAt) {
    toast.add({ title: `Balance ${bcOrgBalanceText(fresh)}`, description: label, color: 'success' })
  }
}

/**
 * `POST /topups/accounts/:id/balance { bcOrgId }` — reads **this BC's** wallet (the API writes it to the org row and,
 * on success, to the account row with `balanceOrgId`). Followed like the account-level read, on its own poll key.
 */
async function onReloadOrgBalance(account: TikTokAccount, org: BcOrganization) {
  const key = `${account.id}:${org.orgId}`
  if (orgBalanceLoading.value.has(key) || balanceBlockedReason(account)) return
  setOrgBalanceLoading(key, true)
  try {
    const body: AccountBalanceBody = { bcOrgId: org.orgId }
    // retry: 0 — exactly one POST per click; an open job of the same BC is reused by the API (`reused: true`)
    const res = await api<AccountBalanceResponse>(`/topups/accounts/${encodeURIComponent(account.id)}/balance`, { method: 'POST', retry: 0, body })
    toast.add({
      title: res.reused ? 'Balance reload already queued' : 'Reloading balance…',
      description: `${account.label ?? account.loginEmail} · ${bcOrgLabel(org.name, org.orgId)}`,
      color: 'info'
    })
    let seen = false
    startPoll(
      'balance',
      account.id,
      (next) => {
        if (next.runningJob?.id === res.jobId) seen = true
        return next.runningJob === null || (seen && next.runningJob.id !== res.jobId)
      },
      () => {
        void afterOrgBalance(account, org, key)
      },
      org.orgId
    )
  } catch (e) {
    setOrgBalanceLoading(key, false)
    const err = e as FetchError<Partial<ApiErrorBody>>
    // 404 `ไม่พบ org` / 409 `bcOrgMissing` / `inactive` / `noBcOrg` — the API's own text
    toast.add({
      title: 'Could not reload the balance',
      description: err.data?.error ?? err.message ?? 'Unexpected error',
      color: err.statusCode === 409 ? 'warning' : 'error'
    })
  }
}

/** an SSE `topup` event (or the answer of a mutation) replaces the account-level round of its account */
function patchTopup(topup: TopupView) {
  if (topup.level !== 'account') return
  topupById.value = new Map(topupById.value).set(topup.tiktokAccountId, topup)
  // a paid round also moved the account's balance — re-read the list once so the Balance column follows
  if (topup.status === 'paid') {
    void refresh()
    // BUG-125 — and the balance of the round's BC: an open org panel of that login re-reads its rows
    if (orgsById.value[topup.tiktokAccountId]?.data && bcLiveOrgs(orgsById.value[topup.tiktokAccountId]?.data).length >= 2) {
      void loadOrgs(topup.tiktokAccountId, true)
    }
  }
}

const { start: startLive, stop: stopLive } = useTopupsLive({ onTopup: patchTopup })
const {
  current: payingTopup,
  qrImage,
  modalOpen,
  busyId,
  staleId,
  open: claimTopup,
  cancel: cancelTopup,
  confirm: confirmTopup,
  recheck: recheckTopup,
  release: releaseTopup,
  closeModal,
  notify
} = useTopupPay(patchTopup)
const modalBusy = computed(() => !!payingTopup.value && busyId.value === payingTopup.value.id)

onMounted(startLive)
onUnmounted(stopLive)

/** "Ready to pay" / re-open my own round: claim first, the modal opens only on 200 */
async function onOpenTopup(topup: TopupView) {
  const claimed = await claimTopup(topup)
  if (claimed || !staleId.value) return
  // 409 "QR หมดอายุแล้ว" / "ไม่ได้อยู่ในสถานะพร้อมจ่าย" — what the row shows is stale
  staleId.value = null
  await refresh()
}

async function onConfirmTopup(topup: TopupView) {
  if (await confirmTopup(topup)) closeModal()
}

async function onCancelTopup(topup: TopupView) {
  if (await cancelTopup(topup)) closeModal()
}

function onLeaseExpired() {
  closeModal()
  notify('หมดเวลาจอง', 'รอบนี้ถูกคืนให้คนอื่นจ่ายต่อแล้ว')
}

/**
 * What the row says while a job of that account runs. `runningJob.type` is the API's raw `JobType` (every
 * type can appear since the BO itself starts a `bcSubCreate`), so the three the row has an opinion about are
 * named — `login` / `discover` with exactly the wording they always had — and everything else (build, kpi,
 * top-up, provider, budget, …) gets one honest generic sentence instead of being called a login.
 */
const RUNNING_JOB_REASON: Partial<Record<JobType, string>> = {
  discover: 'Sync in progress',
  login: 'Login in progress',
  bcSubCreate: 'กำลังสร้าง Sub BC',
  bcTtUnlink: 'กำลังยกเลิกการเชื่อมโยงบัญชี'
}
function runningJobReason(type: JobType): string {
  return RUNNING_JOB_REASON[type] ?? 'Job in progress'
}

/**
 * TASK-sync-queue-wait — tooltip of the `ta-job-running` badge next to Sync/Login while `runningJob` exists.
 * FEAT-085: every click queues behind whatever already runs (the dispatcher releases jobs per profile), so an
 * active job says new clicks will wait; a queued job names its type and why it waits.
 */
function runningJobQueueHint(job: RunningJob): string {
  const reason = runningJobReason(job.type)
  if (job.status === 'pending') {
    const why = waitingForText(job.waitingFor)
    return why ? `${reason} · ${why}` : reason
  }
  if (job.status === 'waiting') return `${reason} · ${JOB_WAITING_LABEL}`
  return `${reason} · new jobs will queue behind it`
}

/** FEAT-085 — the badge's own text: "รอคิว ลำดับที่ n" / "กำลังจะเริ่ม" / the running reason */
function runningJobBadgeText(job: RunningJob): string {
  if (job.status === 'pending') return queueLabel(job.queuePosition)
  if (job.status === 'waiting') return JOB_WAITING_LABEL
  return runningJobReason(job.type)
}

/**
 * TASK-sync-queue-wait — Sync no longer greys out while a job runs (the API queues a click behind it instead of
 * answering 409); `runningJob` is purely informational, shown as the `ta-job-running` badge. FEAT-085: the only
 * reason left is a disabled account (no human task exists any more, so `needsHuman` no longer blocks).
 */
function syncBlockedReason(account: TikTokAccount): string | null {
  if (!account.isActive) return 'Account is disabled'
  return null
}

/**
 * FEAT-059 — `bcOrgId` null (the account action and the slideover's empty state) posts **no body at all**, byte
 * for byte the FEAT-005 request; an org row posts `{ bcOrgId }` (contract §5/§8, AC-14). Everything after the
 * POST — toasts, 409 handling, the poll — is shared on purpose: one job per login whatever its scope.
 */
async function onSync(account: TikTokAccount, bcOrgId: string | null = null) {
  if (syncStarting.value || orgSyncStarting.value || syncBlockedReason(account)) return
  const label = account.label ?? account.loginEmail
  if (bcOrgId) orgSyncStarting.value = bcOrgId
  else syncStarting.value = account.id
  try {
    // retry: 0 — exactly one POST per click (ofetch would otherwise re-issue it on 5xx)
    const res = await api<DiscoverJobResponse>(
      `/tiktok-accounts/${encodeURIComponent(account.id)}/discover`,
      bcOrgId
        ? { method: 'POST', retry: 0, body: { bcOrgId } satisfies DiscoverOrgBody }
        : { method: 'POST', retry: 0 }
    )
    // TASK-sync-queue-wait: the API dedupes into the same `jobId` when one is already `waiting` for this
    // account — that is not a new job the click just started, so no second "Syncing…" toast for it (the
    // `ta-job-running` badge already said so); `startDiscoverPoll` is itself a no-op if the loop already runs.
    if (account.runningJob?.id !== res.jobId) {
      toast.add({ title: 'Syncing advertisers…', description: label, color: 'info' })
    }
    startDiscoverPoll(account.id)
  } catch (e) {
    const err = e as FetchError<Partial<LoginConflictBody>>
    if (err.statusCode === 409 && err.data?.reason === 'duplicate') {
      // FEAT-085 — an open discover of the same scope normally comes back as 202 `reused`; follow it either way
      startDiscoverPoll(account.id)
    } else if (err.statusCode === 409) {
      // FEAT-085 — only gates are left (`inactive` / `accountDeleted` / `profileProvisioning`)
      toast.add({ title: 'Could not start the sync', description: err.data?.error ?? label, color: 'warning' })
      void refresh()
    } else {
      toast.add({
        title: 'Could not start the sync',
        description: err.data?.error ?? err.message ?? 'Unexpected error',
        color: 'error'
      })
    }
  } finally {
    syncStarting.value = null
    orgSyncStarting.value = null
  }
}

// ── FEAT-059 · Business Center org drill-down ────────────────────────────────────────────────────────────────────────
/**
 * `expandedOrgs` is `UTable`'s own `expanded` model (keyed by account id thanks to `get-row-id`), so the
 * expansion `<tr>` is rendered by the table itself instead of a second table next to it; `orgsById` is both the
 * cache and the memo — a key exists ⇒ the account was opened at least once ⇒ a finished discover re-reads it.
 */
const expandedOrgs = ref<Record<string, boolean>>({})
const orgsById = ref<Record<string, OrganizationsState>>({})
/** API error text of the last parent PATCH, keyed by `orgId` (shown inline in `ta-org-parent-error`) */
const orgParentErrors = ref<Record<string, string>>({})
const orgParentBusy = ref<string | null>(null)
/** `orgId` whose per-org `POST …/discover` is in flight */
const orgSyncStarting = ref<string | null>(null)

const expandedOrgIds = computed(() => Object.keys(expandedOrgs.value).filter(id => expandedOrgs.value[id]))

function setOrgsState(id: string, state: OrganizationsState) {
  orgsById.value = { ...orgsById.value, [id]: state }
}

/**
 * one `GET …/organizations` per call; the previous rows stay visible while it is in flight.
 * TASK-bc-tt-link — every successful read also fills the per-org "บัญชี TikTok N" chips: one
 * `GET …/organizations/:orgId/tiktok-accounts` per org, memoised unless `force` (Refresh / a finished discover /
 * a proven scan re-read them, a plain collapse+expand does not).
 */
async function loadOrgs(id: string, force = false) {
  setOrgsState(id, { pending: true, error: null, data: orgsById.value[id]?.data ?? null })
  try {
    // retry: 0 — one request, ofetch must not re-issue it on 5xx (the error row offers Retry)
    const res = await api<OrganizationsResponse>(`/tiktok-accounts/${encodeURIComponent(id)}/organizations`, { retry: 0 })
    setOrgsState(id, { pending: false, error: null, data: res.organizations })
    loadTtAccountsForOrgs(id, res.organizations, force)
  } catch (e) {
    const err = e as FetchError<Partial<ApiErrorBody>>
    setOrgsState(id, { pending: false, error: err.data?.error ?? err.message ?? 'Unexpected error', data: null })
  }
}

/** open/close one account; the request happens **once per account** — `orgsById` is the memo */
function toggleOrgs(id: string) {
  const open = !expandedOrgs.value[id]
  expandedOrgs.value = { ...expandedOrgs.value, [id]: open }
  if (open && !orgsById.value[id]) void loadOrgs(id)
}

/** Refresh re-reads the orgs of every row that is open right now (AC-13), counts included */
function reloadOpenOrgs() {
  for (const id of expandedOrgIds.value) void loadOrgs(id, true)
}

async function onRefresh() {
  await refresh()
  reloadOpenOrgs()
}

/**
 * The human picks the parent of an org the rule could not decide: one PATCH, then the orgs of that account are
 * re-read (the badge becomes **sub** and the select disappears). 404/409 keep the row as it is and print the
 * API's own text inline.
 */
async function onSetOrgParent(accountId: string, payload: { org: BcOrganization, parentOrgId: string | null }) {
  if (orgParentBusy.value) return
  const { org, parentOrgId } = payload
  orgParentBusy.value = org.orgId
  // drop the previous inline error of this org (a new attempt starts clean)
  orgParentErrors.value = Object.fromEntries(
    Object.entries(orgParentErrors.value).filter(([orgId]) => orgId !== org.orgId)
  )
  try {
    // retry: 0 — exactly one PATCH per choice
    await api<BcOrganization>(
      `/tiktok-accounts/${encodeURIComponent(accountId)}/organizations/${encodeURIComponent(org.orgId)}`,
      { method: 'PATCH', retry: 0, body: { parentOrgId } satisfies PatchOrganizationBody }
    )
    await loadOrgs(accountId)
  } catch (e) {
    const err = e as FetchError<Partial<ApiErrorBody>>
    orgParentErrors.value = {
      ...orgParentErrors.value,
      [org.orgId]: err.data?.error ?? err.message ?? 'Unexpected error'
    }
  } finally {
    orgParentBusy.value = null
  }
}

// ── TASK-bc-sub-create — create a sub Business Center ────────────────────────────────────────────────────────────────
const subCreateOpen = ref(false)
const subCreateTarget = ref<TikTokAccount | null>(null)
/** answer of the one `GET …/bc-sub-create/suggest` made for the open modal (the modal itself requests nothing) */
const subCreateSuggest = ref<BcSubCreateSuggest | null>(null)
/** account id whose suggest request is in flight (button spinner + no double click) */
const subCreateAsking = ref<string | null>(null)
/** account ids whose `bcSubCreate` job is being followed → chip `ta-sub-create-pending-<id>` */
const subCreatePending = ref(new Set<string>())
/** account id → text of the last failed attempt → chip `ta-sub-create-failed-<id>`; dropped on the next attempt */
const subCreateFailed = ref(new Map<string, string>())

function setSubCreatePending(id: string, on: boolean) {
  const next = new Set(subCreatePending.value)
  if (on) next.add(id)
  else next.delete(id)
  subCreatePending.value = next
}

function setSubCreateFailed(id: string, text: string | null) {
  const next = new Map(subCreateFailed.value)
  if (text) next.set(id, text)
  else next.delete(id)
  subCreateFailed.value = next
}

/**
 * Why the row action is disabled (the tooltip text), `null` = enabled: a sub-create this page is already
 * following (the same target → the API would answer `duplicate`), no `bcOrgId`, or a disabled account.
 * FEAT-085: another job of the account never disables it any more — the new job simply queues behind it.
 */
function subCreateBlockedReason(account: TikTokAccount): string | null {
  // FEAT-097 (A15) — a followed auto-gen run of this account blocks its manual sub-create button client-side
  const autogen = autogenActiveReason(account)
  if (autogen) return autogen
  if (subCreatePending.value.has(account.id)) return 'กำลังสร้าง Sub BC อยู่'
  if (!account.bcOrgId) return 'Sync first'
  if (!account.isActive) return 'Account is disabled'
  return null
}

/** click → one suggest request → the modal opens on 200 only (any error is a toast and no modal) */
async function onAskSubCreate(account: TikTokAccount) {
  if (subCreateAsking.value || subCreateBlockedReason(account)) return
  subCreateAsking.value = account.id
  try {
    // retry: 0 — one GET per click, ofetch must not re-issue it on 5xx
    const suggest = await api<BcSubCreateSuggest>(
      `/tiktok-accounts/${encodeURIComponent(account.id)}/bc-sub-create/suggest`,
      { retry: 0 }
    )
    subCreateTarget.value = account
    subCreateSuggest.value = suggest
    subCreateOpen.value = true
  } catch (e) {
    const err = e as FetchError<Partial<ApiErrorBody>>
    toast.add({
      title: 'เปิดฟอร์มสร้าง Sub BC ไม่ได้',
      description: err.data?.error ?? err.message ?? 'Unexpected error',
      color: 'error'
    })
  } finally {
    subCreateAsking.value = null
  }
}

/**
 * Same pattern as `startPoll` (one loop per account id, 2 s, never two requests in flight, cleared on unmount)
 * on `GET …/bc-sub-create/latest` — see the file header for why it is not the same function.
 */
const subCreatePolls = new Map<string, ReturnType<typeof setInterval>>()
const subCreateInFlight = new Set<string>()

function stopSubCreatePoll(id: string) {
  const timer = subCreatePolls.get(id)
  if (timer) clearInterval(timer)
  subCreatePolls.delete(id)
  subCreateInFlight.delete(id)
}

async function pollSubCreate(id: string, jobId: string, label: string) {
  if (!subCreatePolls.has(id) || subCreateInFlight.has(id)) return
  subCreateInFlight.add(id)
  try {
    // retry: 0 — one request per tick
    const res = await api<BcSubCreateLatestResponse>(
      `/tiktok-accounts/${encodeURIComponent(id)}/bc-sub-create/latest`,
      { retry: 0 }
    )
    if (!subCreatePolls.has(id)) return // stopped meanwhile (unmount / terminal in another tick)
    const job = res.job
    if (!job) return // nothing to follow yet — the next tick looks again
    if (job.id !== jobId) {
      // a newer job of this account is the latest one: that attempt owns the row now
      stopSubCreatePoll(id)
      setSubCreatePending(id, false)
      return
    }
    if (job.status === 'pending' || job.status === 'waiting' || job.status === 'active') return
    stopSubCreatePoll(id)
    setSubCreatePending(id, false)
    if (job.status === 'completed') {
      const orgId = job.result?.orgId ?? null
      toast.add({
        title: `สร้าง ${job.name} แล้ว${orgId ? ` (org …${orgId.slice(-4)})` : ''} — กำลัง Sync`,
        description: label,
        color: 'success'
      })
      // the API chained a discover job for the whole login: refresh and let the existing discover poll follow
      // it (its `onDone` re-reads the org drill-down memo, so the new sub appears there on its own)
      await refreshAndFollowDiscovers()
      if (orgsById.value[id]) void loadOrgs(id)
    } else {
      const detail = [job.error, job.lastLog].filter(Boolean).join(' — ') || 'ไม่ทราบสาเหตุ'
      setSubCreateFailed(id, detail)
      toast.add({ title: 'สร้าง Sub BC ไม่สำเร็จ', description: `${label}: ${detail}`, color: 'error' })
      await refresh()
    }
  } catch (e) {
    const err = e as FetchError<Partial<ApiErrorBody>>
    // the account (or the route) is gone → nothing left to follow; any other error is transient
    if (err.statusCode === 404) {
      stopSubCreatePoll(id)
      setSubCreatePending(id, false)
    }
  } finally {
    subCreateInFlight.delete(id)
  }
}

function startSubCreatePoll(account: TikTokAccount, job: BcSubCreateJobResponse) {
  const id = account.id
  setSubCreateFailed(id, null) // a new attempt starts clean
  setSubCreatePending(id, true)
  if (subCreatePolls.has(id)) return
  const label = account.label ?? account.loginEmail
  subCreatePolls.set(id, setInterval(() => {
    void pollSubCreate(id, job.jobId, label)
  }, POLL_MS))
  void pollSubCreate(id, job.jobId, label)
}

/** 202 of the modal's POST: the modal closed itself, the row takes over */
function onSubCreated(job: BcSubCreateJobResponse) {
  const account = subCreateTarget.value
  if (!account) return
  toast.add({ title: 'เริ่มสร้าง Sub BC แล้ว', description: job.name, color: 'info' })
  startSubCreatePoll(account, job)
}

onUnmounted(() => {
  for (const id of [...subCreatePolls.keys()]) stopSubCreatePoll(id)
})

/** pending / failed chip of the BC org cell; `null` → that cell keeps its FEAT-059 DOM byte for byte */
function subCreateChip(a: TikTokAccount): VNode | null {
  // FEAT-097 — while an auto-gen run of this account is followed/shown, its chip takes the same slot
  const autogenRun = autogenRuns.value.get(a.id)
  if (autogenRun) return autogenChip(a, autogenRun)
  if (subCreatePending.value.has(a.id)) {
    return h('span', {
      'class': 'flex items-center gap-1 whitespace-nowrap text-xs text-muted',
      'data-testid': `ta-sub-create-pending-${a.id}`,
      'data-id': a.id
    }, [
      h(UIcon, { name: 'i-lucide-loader-circle', class: 'size-3.5 shrink-0 animate-spin text-primary' }),
      'กำลังสร้าง Sub BC…'
    ])
  }
  const failed = subCreateFailed.value.get(a.id)
  if (!failed) return null
  return h(UTooltip, { text: failed }, () => h(UBadge, {
    'color': 'error',
    'variant': 'subtle',
    'size': 'sm',
    'icon': 'i-lucide-triangle-alert',
    'class': 'max-w-48 truncate whitespace-nowrap',
    'title': failed,
    'data-testid': `ta-sub-create-failed-${a.id}`,
    'data-id': a.id
  }, () => 'สร้าง Sub BC ไม่สำเร็จ'))
}

// ── FEAT-097 — auto-gen Sub BC + advertisers (api-contract.md v1 §2/§5/§6) ──────────────────────────────────────────
/**
 * One chain of child jobs per account (`sub` → `discover` → `adv × N` → `discoverOrg`, one row per sub BC). The
 * page owns every request: the row action's one `GET …/bc-autogen/suggest`, the create POST (in the modal), the
 * 2 s `GET …/bc-autogen/latest` poll while a run is `running|stopping`, the panel's stop/resume/retry POSTs and
 * one `GET /bc-autogen/active` after the account list (mount + every list reload) to re-attach after a reload.
 * The chip in the BC org cell and the `AutogenPanel` are pure renderers — they read `autogenRuns`, which the poll
 * keeps fresh, and emit actions back here (the `OrganizationRows` pattern). While a run of an account is
 * `running|stopping` the account's manual sub-create / adv-create / tt-link buttons are blocked client-side (A15).
 */
const autogenOpen = ref(false)
const autogenTarget = ref<TikTokAccount | null>(null)
/** answer of the one `GET …/bc-autogen/suggest` made for the open modal (the modal itself requests nothing) */
const autogenSuggest = ref<BcAutogenSuggest | null>(null)
/** account id whose suggest request is in flight (button spinner + no double click) */
const autogenAsking = ref<string | null>(null)
/** accountId → the latest known run (chip + panel read this); the poll / actions keep it fresh */
const autogenRuns = ref(new Map<string, BcAutogenRunView>())
/** accountId → the status the poll last saw, so a transition toast fires exactly once */
const autogenPrevStatus = new Map<string, BcAutogenRunStatus>()
/** panel */
const autogenPanelOpen = ref(false)
const autogenPanelAccountId = ref<string | null>(null)
const autogenPanelLoading = ref(false)
const autogenPanelError = ref<string | null>(null)
const autogenActionBusy = ref(false)

function setAutogenRun(id: string, run: BcAutogenRunView | null) {
  const next = new Map(autogenRuns.value)
  if (run) next.set(id, run)
  else next.delete(id)
  autogenRuns.value = next
}

function autogenRunFor(id: string): BcAutogenRunView | null {
  return autogenRuns.value.get(id) ?? null
}

/** "กำลังสร้างอัตโนมัติอยู่" while a run of this account is `running|stopping`, else `null` (A15 blocking) */
function autogenActiveReason(account: TikTokAccount): string | null {
  const run = autogenRuns.value.get(account.id)
  if (run && (run.status === 'running' || run.status === 'stopping')) return 'กำลังสร้างอัตโนมัติอยู่'
  return null
}

/** why the row action `ta-autogen-<id>` is disabled, `null` = enabled (spec AC-13) */
function autogenRowBlockedReason(account: TikTokAccount): string | null {
  const active = autogenActiveReason(account)
  if (active) return active
  if (!account.bcOrgId) return 'Sync first'
  if (!account.isActive) return 'Account is disabled'
  return null
}

/** click → one suggest request → the modal opens on 200 only (any error is a toast and no modal) */
async function onAskAutogen(account: TikTokAccount) {
  if (autogenAsking.value || autogenRowBlockedReason(account)) return
  autogenAsking.value = account.id
  try {
    // retry: 0 — one GET per click, ofetch must not re-issue it on 5xx
    const suggest = await api<BcAutogenSuggest>(
      `/tiktok-accounts/${encodeURIComponent(account.id)}/bc-autogen/suggest`,
      { retry: 0 }
    )
    autogenTarget.value = account
    autogenSuggest.value = suggest
    autogenOpen.value = true
  } catch (e) {
    const err = e as FetchError<Partial<ApiErrorBody>>
    toast.add({
      title: 'เปิดฟอร์มสร้างอัตโนมัติไม่ได้',
      description: err.data?.error ?? err.message ?? 'Unexpected error',
      color: 'error'
    })
  } finally {
    autogenAsking.value = null
  }
}

// ── following a run (2 s poll of `latest`, one loop per account, the sub-create pattern) ─────────────────────────────
const autogenPolls = new Map<string, ReturnType<typeof setInterval>>()
const autogenInFlight = new Set<string>()

function stopAutogenPoll(id: string) {
  const timer = autogenPolls.get(id)
  if (timer) clearInterval(timer)
  autogenPolls.delete(id)
  autogenInFlight.delete(id)
}

function autogenSummaryText(run: Pick<BcAutogenRunView, 'rows' | 'counts'>): string {
  const adv = run.rows.reduce((sum, r) => sum + (r.adv ? r.adv.count : 0), 0)
  return `รวม ${run.rows.length} Sub BC · ${adv} บัญชีโฆษณา · ${run.counts.total} งาน`
}

function onAutogenCompleted(id: string, run: BcAutogenRunView) {
  const { done, failed, skipped, total } = run.counts
  const warn = failed + skipped > 0
  toast.add({
    title: `สร้างอัตโนมัติเสร็จแล้ว · ${done}/${total}`,
    description: warn ? `ล้ม ${failed} · ข้าม ${skipped}` : undefined,
    color: warn ? 'warning' : 'success'
  })
  // the chain created discover jobs for the whole login and per org: refresh and let the discover poll follow them
  void refreshAndFollowDiscovers()
  if (orgsById.value[id]) void loadOrgs(id, true)
}

function onAutogenStopped(run: BcAutogenRunView) {
  toast.add({
    title: 'หยุดงานสร้างอัตโนมัติแล้ว',
    description: bcAutogenStopText(run.stopReason) || undefined,
    color: 'warning'
  })
}

async function pollAutogen(id: string) {
  if (!autogenPolls.has(id) || autogenInFlight.has(id)) return
  autogenInFlight.add(id)
  try {
    // retry: 0 — one request per tick
    const res = await api<BcAutogenLatestResponse>(
      `/tiktok-accounts/${encodeURIComponent(id)}/bc-autogen/latest`,
      { retry: 0 }
    )
    if (!autogenPolls.has(id)) return // stopped meanwhile
    const run = res.run
    if (!run) {
      // never ran / cleared
      stopAutogenPoll(id)
      setAutogenRun(id, null)
      return
    }
    setAutogenRun(id, run)
    const prev = autogenPrevStatus.get(id)
    if (run.status === 'running' || run.status === 'stopping') {
      autogenPrevStatus.set(id, run.status)
      return // keep polling
    }
    // terminal — stop the loop and toast the transition once
    stopAutogenPoll(id)
    autogenPrevStatus.set(id, run.status)
    if (run.status === 'completed' && prev !== 'completed') onAutogenCompleted(id, run)
    else if (run.status === 'stopped' && prev !== 'stopped') onAutogenStopped(run)
  } catch (e) {
    const err = e as FetchError<Partial<ApiErrorBody>>
    // the account (or the run) is gone → nothing left to follow; clear the chip (spec: a `latest` 404 stops it)
    if (err.statusCode === 404) {
      stopAutogenPoll(id)
      setAutogenRun(id, null)
      if (autogenPanelAccountId.value === id) autogenPanelError.value = err.data?.error ?? 'ไม่พบงานสร้างอัตโนมัติ'
    }
  } finally {
    autogenInFlight.delete(id)
  }
}

/** start / keep the 2 s loop for one account; idempotent (never two loops, like `startSubCreatePoll`) */
function startAutogenPoll(id: string, _runId?: string) {
  if (autogenPolls.has(id)) return
  autogenPolls.set(id, setInterval(() => void pollAutogen(id), POLL_MS))
  void pollAutogen(id)
}

/** one-shot `latest` read (no loop) — re-attaching a `stopped` run, or re-reading after a 409 */
async function fetchAutogenLatest(id: string) {
  try {
    const res = await api<BcAutogenLatestResponse>(
      `/tiktok-accounts/${encodeURIComponent(id)}/bc-autogen/latest`,
      { retry: 0 }
    )
    if (res.run) {
      setAutogenRun(id, res.run)
      autogenPrevStatus.set(id, res.run.status)
      // a run that is still open must keep being followed
      if (res.run.status === 'running' || res.run.status === 'stopping') startAutogenPoll(id, res.run.id)
    } else {
      setAutogenRun(id, null)
    }
    autogenPanelError.value = null
  } catch (e) {
    const err = e as FetchError<Partial<ApiErrorBody>>
    if (autogenPanelAccountId.value === id) autogenPanelError.value = err.data?.error ?? err.message ?? 'โหลดไม่สำเร็จ'
  } finally {
    autogenPanelLoading.value = false
  }
}

/** 202 of the modal's POST: the modal closed itself, the row takes over and follows the run */
function onAutogenCreated(run: BcAutogenRunView) {
  const id = run.accountId
  setAutogenRun(id, run)
  autogenPrevStatus.set(id, run.status)
  toast.add({ title: 'เริ่มสร้างอัตโนมัติแล้ว', description: autogenSummaryText(run), color: 'info' })
  if (run.status === 'running' || run.status === 'stopping') startAutogenPoll(id, run.id)
}

/** the modal's "เปิดดู" link on the superseded warning: open the stopped run's panel instead of starting a new one */
function onAutogenOpenRun(run: BcAutogenRunSummary) {
  autogenOpen.value = false
  void fetchAutogenLatest(run.accountId)
  openAutogenPanel(run.accountId)
}

// ── panel ────────────────────────────────────────────────────────────────────────────────────────────────────────
const autogenPanelRun = computed<BcAutogenRunView | null>(() =>
  autogenPanelAccountId.value ? autogenRunFor(autogenPanelAccountId.value) : null
)
const autogenPanelAccount = computed<TikTokAccount | null>(() => {
  const id = autogenPanelAccountId.value
  if (!id) return null
  return rows.value.find(a => a.id === id) ?? polledById.value.get(id) ?? null
})
const autogenPanelLabel = computed<string | null>(() => {
  const a = autogenPanelAccount.value
  return a ? (a.label ?? a.loginEmail) : null
})

function openAutogenPanel(id: string) {
  autogenPanelAccountId.value = id
  autogenPanelError.value = null
  autogenPanelOpen.value = true
  if (!autogenRunFor(id)) {
    autogenPanelLoading.value = true
    void fetchAutogenLatest(id)
  } else {
    autogenPanelLoading.value = false
  }
}

function onAutogenPanelReload() {
  const id = autogenPanelAccountId.value
  if (!id) return
  autogenPanelLoading.value = true
  autogenPanelError.value = null
  void fetchAutogenLatest(id)
}

async function autogenAction(path: 'stop' | 'resume' | 'retry', body?: Record<string, unknown>) {
  const id = autogenPanelAccountId.value
  const run = id ? autogenRunFor(id) : null
  if (!id || !run || autogenActionBusy.value) return
  autogenActionBusy.value = true
  try {
    // retry: 0 — exactly one POST per click
    const res = await api<BcAutogenRunResponse>(
      `/tiktok-accounts/${encodeURIComponent(id)}/bc-autogen/${encodeURIComponent(run.id)}/${path}`,
      { method: 'POST', retry: 0, body: body ?? {} }
    )
    setAutogenRun(id, res.run)
    autogenPrevStatus.set(id, res.run.status)
    if (res.run.status === 'running' || res.run.status === 'stopping') startAutogenPoll(id, res.run.id)
  } catch (e) {
    const err = e as FetchError<Partial<BcAutogenConflictBody & ApiErrorBody>>
    toast.add({
      title: err.data?.error ?? err.message ?? 'ทำคำสั่งไม่สำเร็จ',
      color: err.statusCode === 409 ? 'warning' : 'error'
    })
    // the run moved under us — re-read the real state
    await fetchAutogenLatest(id)
  } finally {
    autogenActionBusy.value = false
  }
}

function onAutogenStop() {
  void autogenAction('stop')
}
function onAutogenResume() {
  void autogenAction('resume')
}
function onAutogenRetry() {
  void autogenAction('retry', {})
}
function onAutogenRetryRow(rowIdx: number) {
  void autogenAction('retry', { rowIdx })
}

// ── re-attach: one `GET /bc-autogen/active` after the account list (mount + every list reload) ───────────────────────
const autogenReattachInFlight = ref(false)
async function reattachAutogen() {
  if (autogenReattachInFlight.value) return
  const onPage = new Set((data.value?.accounts ?? []).map(a => a.id))
  if (!onPage.size) return
  autogenReattachInFlight.value = true
  try {
    // retry: 0 — one request per list load
    const res = await api<BcAutogenActiveResponse>('/bc-autogen/active', { retry: 0 })
    for (const summary of res.runs) {
      if (!onPage.has(summary.accountId)) continue // ignore runs of accounts not on the page
      if (summary.status === 'running' || summary.status === 'stopping') {
        startAutogenPoll(summary.accountId, summary.id) // idempotent; its first tick loads the full RunView
      } else if (summary.status === 'stopped' && !autogenPolls.has(summary.accountId) && !autogenRunFor(summary.accountId)) {
        void fetchAutogenLatest(summary.accountId) // show the chip, no loop
      }
    }
  } catch {
    // transient — the next list load tries again
  } finally {
    autogenReattachInFlight.value = false
  }
}
// `data` changes exactly when the list (re)loads (mount + every `refresh()`); per-row polls merge into
// `polledById`, not `data`, so this fires once per list load — the re-attach the spec asks for (AC-17).
watch(data, () => {
  void reattachAutogen()
})

onUnmounted(() => {
  for (const id of [...autogenPolls.keys()]) stopAutogenPoll(id)
})

/** chip of the BC org cell while a run is followed (rendered instead of the sub-create chips); a button → panel */
function autogenChip(a: TikTokAccount, run: BcAutogenRunView): VNode {
  const c = run.counts
  const donePlus = c.done + c.failed + c.skipped
  const running = run.status === 'running' || run.status === 'stopping'
  let text: string
  let num: number
  if (running) {
    text = `สร้างอัตโนมัติ ${donePlus}/${c.total} · ${stepText(run)}`
    if (run.status === 'stopping') text += ' · กำลังหยุด'
    num = donePlus
  } else if (run.status === 'stopped') {
    text = `หยุดแล้ว ${c.done}/${c.total}`
    num = c.done
  } else {
    text = `เสร็จ ${c.done}/${c.total}`
    if (c.failed > 0) text += ` · ล้ม ${c.failed}`
    if (c.skipped > 0) text += ` · ข้าม ${c.skipped}`
    num = c.done
  }
  const color = running ? 'text-primary' : run.status === 'stopped' ? 'text-warning' : 'text-success'
  const icon = running
    ? h(UIcon, { name: 'i-lucide-loader-circle', class: 'size-3.5 shrink-0 animate-spin text-primary' })
    : h(UIcon, {
        name: run.status === 'completed' ? 'i-lucide-check-circle-2' : 'i-lucide-pause-circle',
        class: `size-3.5 shrink-0 ${color}`
      })
  return h('button', {
    'type': 'button',
    'class': `flex max-w-56 items-center gap-1 truncate whitespace-nowrap text-xs ${color} hover:underline`,
    'title': text,
    'data-testid': `ta-autogen-chip-${a.id}`,
    'data-id': a.id,
    'data-status': run.status,
    'data-done': num,
    'data-total': c.total,
    'data-run-id': run.id,
    'onClick': () => openAutogenPanel(a.id)
  }, [icon, h('span', { class: 'truncate' }, text)])
}

// ── TASK-bc-adv-create — create an advertiser under one Business Center org ──────────────────────────────────────────
/**
 * Same three-step shape as the sub-BC block above (suggest → POST → poll `latest`), but everything is keyed by
 * **account + org**: one login can create advertisers under several of its orgs, and the pending / failed chip
 * belongs to the org row of the drill-down, not to the account row. `advKey()` builds that key; the component
 * receives the plain per-account projections (`advCreatePendingOrgs` / `advCreateFailedFor`).
 */
const advCreateOpen = ref(false)
const advCreateTarget = ref<TikTokAccount | null>(null)
/** answer of the one `GET …/bc-adv-create/suggest` made for the open modal (the modal requests nothing itself) */
const advCreateSuggest = ref<BcAdvSuggest | null>(null)
/** `orgId` whose suggest request is in flight (button spinner + no double click) */
const advCreateAsking = ref<string | null>(null)
/** `<accountId>:<orgId>` of every `bcAdvCreate` job being followed → chip `ta-adv-create-pending-<orgId>` */
const advCreatePending = ref(new Set<string>())
/** `<accountId>:<orgId>` → text of the last failed attempt; dropped when the next attempt starts */
const advCreateFailed = ref(new Map<string, string>())

function advKey(accountId: string, orgId: string): string {
  return `${accountId}:${orgId}`
}

function setAdvCreatePending(key: string, on: boolean) {
  const next = new Set(advCreatePending.value)
  if (on) next.add(key)
  else next.delete(key)
  advCreatePending.value = next
}

function setAdvCreateFailed(key: string, text: string | null) {
  const next = new Map(advCreateFailed.value)
  if (text) next.set(key, text)
  else next.delete(key)
  advCreateFailed.value = next
}

/** org ids of this account whose create job is being followed (prop of `OrganizationRows`) */
function advCreatePendingOrgs(accountId: string): string[] {
  const prefix = `${accountId}:`
  return [...advCreatePending.value].filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length))
}

/** org id → failure text, for this account only (prop of `OrganizationRows`) */
function advCreateFailedFor(accountId: string): Record<string, string> {
  const prefix = `${accountId}:`
  const out: Record<string, string> = {}
  for (const [key, text] of advCreateFailed.value) {
    if (key.startsWith(prefix)) out[key.slice(prefix.length)] = text
  }
  return out
}

/**
 * Why every "สร้างบัญชีโฆษณา" button of this account is disabled (the tooltip text), `null` = enabled. The
 * per-org part (this org's own job still followed, or a missing org, which has no button at all) is decided
 * inside `OrganizationRows`. FEAT-085: a job of the account (another org's create / QR job, a sub-create, a
 * sync, a login, …) no longer disables it — the API queues the new job behind it; only a disabled account does.
 */
function advCreateBlockedReason(account: TikTokAccount): string | null {
  // FEAT-097 (A15) — a followed auto-gen run blocks this account's adv-create (and tt-link, which delegates here)
  const autogen = autogenActiveReason(account)
  if (autogen) return autogen
  if (!account.isActive) return 'Account is disabled'
  return null
}

/** click on an org's button → one suggest request → the modal opens on 200 only (any error is a toast) */
async function onAskAdvCreate(account: TikTokAccount, org: BcOrganization) {
  if (advCreateAsking.value || advCreateBlockedReason(account)) return
  advCreateAsking.value = org.orgId
  try {
    // retry: 0 — one GET per click, ofetch must not re-issue it on 5xx
    const suggest = await api<BcAdvSuggest>(
      `/tiktok-accounts/${encodeURIComponent(account.id)}/organizations/${encodeURIComponent(org.orgId)}/bc-adv-create/suggest`,
      { retry: 0 }
    )
    advCreateTarget.value = account
    advCreateSuggest.value = suggest
    advCreateOpen.value = true
  } catch (e) {
    const err = e as FetchError<Partial<ApiErrorBody>>
    toast.add({
      // 404 is the contract's answer for an org that is not (or no longer) part of this account
      title: err.statusCode === 404 ? 'ไม่พบ org' : 'เปิดฟอร์มสร้างบัญชีโฆษณาไม่ได้',
      description: err.data?.error ?? err.message ?? 'Unexpected error',
      color: 'error'
    })
  } finally {
    advCreateAsking.value = null
  }
}

/** one loop per `<accountId>:<orgId>`, 2 s, never two requests in flight, cleared on unmount */
const advCreatePolls = new Map<string, ReturnType<typeof setInterval>>()
const advCreateInFlight = new Set<string>()

function stopAdvCreatePoll(key: string) {
  const timer = advCreatePolls.get(key)
  if (timer) clearInterval(timer)
  advCreatePolls.delete(key)
  advCreateInFlight.delete(key)
}

async function pollAdvCreate(accountId: string, orgId: string, jobId: string, label: string) {
  const key = advKey(accountId, orgId)
  if (!advCreatePolls.has(key) || advCreateInFlight.has(key)) return
  advCreateInFlight.add(key)
  try {
    // retry: 0 — one request per tick
    const res = await api<BcAdvCreateLatestResponse>(
      `/tiktok-accounts/${encodeURIComponent(accountId)}/organizations/${encodeURIComponent(orgId)}/bc-adv-create/latest`,
      { retry: 0 }
    )
    if (!advCreatePolls.has(key)) return // stopped meanwhile (unmount / terminal in another tick)
    const job = res.job
    if (!job) return // nothing to follow yet — the next tick looks again
    if (job.id !== jobId) {
      // a newer job of this org is the latest one: that attempt owns the row now
      stopAdvCreatePoll(key)
      setAdvCreatePending(key, false)
      return
    }
    if (job.status === 'pending' || job.status === 'waiting' || job.status === 'active') return
    stopAdvCreatePoll(key)
    setAdvCreatePending(key, false)
    if (job.status === 'completed') {
      const advertiserId = job.result?.advertiserId ?? null
      toast.add({
        title: `สร้าง ${job.name} แล้ว${advertiserId ? ` (…${advertiserId.slice(-4)})` : ''} — กำลัง Sync`,
        description: label,
        color: 'success'
      })
      // the API chained a per-org discover: refresh and let the existing discover poll follow it (its `onDone`
      // re-reads the drill-down memo, so the new advertiser shows up in this org's count on its own)
      await refreshAndFollowDiscovers()
      if (orgsById.value[accountId]) void loadOrgs(accountId)
    } else {
      const detail = [job.error, job.lastLog].filter(Boolean).join(' — ') || 'ไม่ทราบสาเหตุ'
      setAdvCreateFailed(key, detail)
      toast.add({ title: 'สร้างบัญชีโฆษณาไม่สำเร็จ', description: `${label}: ${detail}`, color: 'error' })
      await refresh()
    }
  } catch (e) {
    const err = e as FetchError<Partial<ApiErrorBody>>
    // the account / org (or the route) is gone → nothing left to follow; any other error is transient
    if (err.statusCode === 404) {
      stopAdvCreatePoll(key)
      setAdvCreatePending(key, false)
    }
  } finally {
    advCreateInFlight.delete(key)
  }
}

function startAdvCreatePoll(account: TikTokAccount, job: BcAdvCreateAccepted) {
  const key = advKey(account.id, job.orgId)
  setAdvCreateFailed(key, null) // a new attempt starts clean
  setAdvCreatePending(key, true)
  if (advCreatePolls.has(key)) return
  const label = account.label ?? account.loginEmail
  advCreatePolls.set(key, setInterval(() => {
    void pollAdvCreate(account.id, job.orgId, job.jobId, label)
  }, POLL_MS))
  void pollAdvCreate(account.id, job.orgId, job.jobId, label)
}

/** 202 of the modal's POST: the modal closed itself, the org row takes over */
function onAdvCreated(job: BcAdvCreateAccepted) {
  const account = advCreateTarget.value
  if (!account) return
  toast.add({ title: 'เริ่มสร้างบัญชีโฆษณาแล้ว', description: job.name, color: 'info' })
  startAdvCreatePoll(account, job)
}

onUnmounted(() => {
  for (const key of [...advCreatePolls.keys()]) stopAdvCreatePoll(key)
})

// ── TASK-bc-tt-link — add a TikTok account to one Business Center org (QR) ───────────────────────────────────────────
/**
 * Two beats (brief "การทำงานสองจังหวะ", decided with the human): the per-org button `ta-tt-link-<orgId>` orders an
 * invitation **QR** and the modal closes nothing — the QR lives ~6 months, so there is nothing to wait for; then a
 * human scans it and **สแกนแล้ว ตรวจสอบ** proves it through the FEAT-059 per-org discover.
 * Unlike the two create flows above, the page does **not** own the poll: `TiktokAccountsTtLinkModal` is the whole
 * flow and keeps itself alive, so this block only
 *   1. answers the button with the **one** `GET …/bc-tt-link/latest` of the click, and POSTs a new QR only when
 *      that org has none to show (an existing job — even one still `waiting` — reopens as it is, brief step 4),
 *   2. remembers which orgs have an unfinished QR job (`ttLinkPending`, the row chip + the disabled reason) and
 *   3. re-reads the org rows and the linked-account counts once a scan is proven.
 * The linked-account counts of the drill-down live here too (`ttAccountsByKey`): one
 * `GET …/organizations/:orgId/tiktok-accounts` per org, made when the drill-down opens and re-made when a
 * discover of that account ends or a scan was just proven — never on a plain collapse/expand.
 */
const ttLinkOpen = ref(false)
const ttLinkAccount = ref<TikTokAccount | null>(null)
const ttLinkOrg = ref<BcOrganization | null>(null)
/** the `latest` answer the click read, handed to the modal so it renders without a request of its own */
const ttLinkInitial = ref<BcTtLinkLatestResponse | null>(null)
/** `orgId` whose click (GET latest [+ POST]) is in flight (button spinner + no double click) */
const ttLinkAsking = ref<string | null>(null)
/** `<accountId>:<orgId>` of every org whose QR job has not finished yet → chip `ta-tt-link-pending-<orgId>` */
const ttLinkPending = ref(new Set<string>())

function setTtLinkPending(key: string, on: boolean) {
  const next = new Set(ttLinkPending.value)
  if (on) next.add(key)
  else next.delete(key)
  ttLinkPending.value = next
}

/** org ids of this account whose QR job is still open (prop of `OrganizationRows`) */
function ttLinkPendingOrgs(accountId: string): string[] {
  const prefix = `${accountId}:`
  return [...ttLinkPending.value].filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length))
}

/**
 * Why every "เพิ่มบัญชี TikTok" button of this account is disabled — the same rule as สร้างบัญชีโฆษณา
 * (`advCreateBlockedReason` already names a running QR job of this login, see there), plus nothing of its own:
 * the per-org part (this org's own job, a missing org) is decided inside `OrganizationRows`.
 */
function ttLinkBlockedReason(account: TikTokAccount): string | null {
  return advCreateBlockedReason(account)
}

/**
 * One click = one `GET …/bc-tt-link/latest`. A job that can still produce (or already shows) a QR is reopened as
 * it is; only an org with no job, a terminal one without a QR (`failed` / `cancelled` / no image) gets the POST.
 * 409 → toast with the API's own Thai text and **no** modal (brief step 2); 404/5xx the same.
 */
async function onAskTtLink(account: TikTokAccount, org: BcOrganization) {
  if (ttLinkAsking.value || ttLinkBlockedReason(account)) return
  const base = `/tiktok-accounts/${encodeURIComponent(account.id)}/organizations/${encodeURIComponent(org.orgId)}/bc-tt-link`
  ttLinkAsking.value = org.orgId
  try {
    // retry: 0 — one GET per click, ofetch must not re-issue it on 5xx
    let latest = await api<BcTtLinkLatestResponse>(`${base}/latest`, { retry: 0 })
    const job = latest.job
    // FEAT-098 AC-26 — after an unlink the next scan starts clean: a stale QR counts as no QR at all
    const reusable = !latest.qrStale && !!job && (job.status === 'pending' || job.status === 'waiting' || job.status === 'active' || !!job.result?.qrImage)
    if (!reusable) {
      // retry: 0 — exactly one POST per click (ofetch would otherwise queue a second job on 5xx)
      const res = await api<BcTtLinkAccepted>(base, { method: 'POST', retry: 0 })
      toast.add({ title: 'กำลังออก QR เพิ่มบัญชี TikTok', description: org.name || `…${org.orgId.slice(-4)}`, color: 'info' })
      // `res.orgId` is the id as the API normalised it — the same one its `latest` answers will carry
      setTtLinkPending(advKey(account.id, res.orgId), true)
      // the new job has no state yet: the modal starts at "กำลังเปิด Business Center…" and polls from there
      latest = { job: null, linked: [], unlinking: [], qrStale: false }
      void refresh()
    } else if (job && (job.status === 'pending' || job.status === 'waiting' || job.status === 'active')) {
      setTtLinkPending(advKey(account.id, org.orgId), true)
    }
    ttLinkAccount.value = account
    ttLinkOrg.value = org
    ttLinkInitial.value = latest
    ttLinkOpen.value = true
  } catch (e) {
    const err = e as FetchError<Partial<BcTtLinkConflictBody & ApiErrorBody>>
    const reason = err.data?.reason
    toast.add({
      // 404 is the contract's answer for an org that is not (or no longer) part of this account
      title: err.statusCode === 404 ? 'ไม่พบ org' : 'เพิ่มบัญชี TikTok ไม่ได้ตอนนี้',
      description: err.data?.error ?? (reason ? bcTtLinkReasonText(reason) : null) ?? err.message ?? 'Unexpected error',
      color: 'error'
    })
  } finally {
    ttLinkAsking.value = null
  }
}

/** the modal ordered another QR ("ออก QR ใหม่" / "ลองใหม่") — it stays open, the row shows the pending chip */
function onTtLinkRequested(job: BcTtLinkAccepted) {
  const account = ttLinkAccount.value
  if (!account) return
  toast.add({ title: 'กำลังออก QR เพิ่มบัญชี TikTok', description: ttLinkOrg.value?.name ?? undefined, color: 'info' })
  setTtLinkPending(advKey(account.id, job.orgId), true)
  void refresh()
}

/** the followed QR job reached a terminal status: drop the chip and re-read the row (its `runningJob` is gone) */
function onTtLinkSettled() {
  const account = ttLinkAccount.value
  const org = ttLinkOrg.value
  if (!account || !org) return
  setTtLinkPending(advKey(account.id, org.orgId), false)
  void refresh()
}

/** a scan is proven: the new rows are in `bc_tiktok_accounts` → re-read this org's count and the org rows */
function onTtLinked(accounts: BcTikTokAccount[]) {
  const account = ttLinkAccount.value
  const org = ttLinkOrg.value
  if (!account || !org) return
  setTtLinkPending(advKey(account.id, org.orgId), false)
  const first = accounts[0]
  toast.add({
    title: `เชื่อมโยงบัญชี TikTok สำเร็จ (${accounts.length})`,
    description: first ? bcTtAccountName(first) : undefined,
    color: 'success'
  })
  void loadTtAccounts(account.id, org.orgId, true)
  if (orgsById.value[account.id]) void loadOrgs(account.id)
}

/**
 * Linked TikTok accounts per org, keyed `<accountId>:<orgId>` like the create jobs above. `force` is what
 * separates "the drill-down was opened" (memo: one request per org per page lifetime) from "something changed"
 * (Refresh, a finished discover, a proven scan).
 */
const ttAccountsByKey = ref<Record<string, BcTikTokAccountsState>>({})

function setTtAccountsState(key: string, state: BcTikTokAccountsState) {
  ttAccountsByKey.value = { ...ttAccountsByKey.value, [key]: state }
}

async function loadTtAccounts(accountId: string, orgId: string, force = false) {
  const key = advKey(accountId, orgId)
  const cached = ttAccountsByKey.value[key]
  if (cached && !force) return
  setTtAccountsState(key, { pending: true, error: null, data: cached?.data ?? null })
  try {
    // retry: 0 — one request per org; the chip's popover shows the error and clicking it asks again
    const res = await api<BcTikTokAccountsResponse>(
      `/tiktok-accounts/${encodeURIComponent(accountId)}/organizations/${encodeURIComponent(orgId)}/tiktok-accounts`,
      { retry: 0 }
    )
    setTtAccountsState(key, { pending: false, error: null, data: res.accounts })
    // FEAT-098 (spec UI §6) — the list is what tells a fresh page about a job it did not start
    for (const tt of res.accounts) {
      if (tt.openUnlinkJobId) followTtUnlink(accountId, orgId, tt.assetId, tt.openUnlinkJobId, bcTtAccountName(tt))
    }
  } catch (e) {
    const err = e as FetchError<Partial<ApiErrorBody>>
    setTtAccountsState(key, { pending: false, error: err.data?.error ?? err.message ?? 'Unexpected error', data: cached?.data ?? null })
  }
}

/** counts of every org of one account that can have them (a missing org renders no chip) */
function loadTtAccountsForOrgs(accountId: string, orgs: readonly BcOrganization[], force = false) {
  for (const org of orgs) {
    if (!org.missingSince) void loadTtAccounts(accountId, org.orgId, force)
  }
}

/** `orgId` → state, for this account only (prop of `OrganizationRows`) */
function ttAccountsFor(accountId: string): Record<string, BcTikTokAccountsState> {
  const prefix = `${accountId}:`
  const out: Record<string, BcTikTokAccountsState> = {}
  for (const [key, state] of Object.entries(ttAccountsByKey.value)) {
    if (key.startsWith(prefix)) out[key.slice(prefix.length)] = state
  }
  return out
}

/**
 * FEAT-098 — this org's accounts, for the "already linked" list of `TtLinkModal`: the list route, because `linked` of
 * `bc-tt-link/latest` only holds what appeared after that QR was issued.
 */
const ttLinkExisting = computed<BcTikTokAccount[]>(() => {
  const account = ttLinkAccount.value
  const org = ttLinkOrg.value
  return account && org ? ttAccountsByKey.value[advKey(account.id, org.orgId)]?.data ?? [] : []
})

function onTtLinkNothingFound() {
  const account = ttLinkAccount.value
  const org = ttLinkOrg.value
  if (account && org) void loadTtAccounts(account.id, org.orgId, true)
}

// ── FEAT-098 — unlink a TikTok account from one Business Center org ──────────────────────────────────────────────────
/**
 * The page owns the poll, since the job goes on after `TtUnlinkModal` closes. One loop per account + org + asset, so
 * several unlinks can run at once: every 2 s, never two requests of one loop at a time, stopped on a terminal status
 * and on unmount. `ttUnlinks` keeps the last state after a job ended, because the modal shows the outcome from it.
 * It is dropped when the button is pressed again.
 */
const ttUnlinkOpen = ref(false)
const ttUnlinkAccount = ref<TikTokAccount | null>(null)
const ttUnlinkOrg = ref<BcOrganization | null>(null)
const ttUnlinkTt = ref<BcTikTokAccount | null>(null)
const ttUnlinks = ref<Record<string, BcTtUnlinkFollow>>({})

interface TtUnlinkLoop {
  timer: ReturnType<typeof setInterval>
  inFlight: boolean
}
const ttUnlinkLoops = new Map<string, TtUnlinkLoop>()
/** jobs seen ending: a list read that started before the end still names one as open, and must not re-attach it */
const ttUnlinkEndedJobs = new Set<string>()

function ttUnlinkKey(accountId: string, orgId: string, assetId: string): string {
  return `${advKey(accountId, orgId)}:${assetId}`
}

function setTtUnlink(key: string, state: BcTtUnlinkFollow | null) {
  ttUnlinks.value = state
    ? { ...ttUnlinks.value, [key]: state }
    : Object.fromEntries(Object.entries(ttUnlinks.value).filter(([k]) => k !== key))
}

function stopTtUnlinkLoop(key: string) {
  const loop = ttUnlinkLoops.get(key)
  if (loop) clearInterval(loop.timer)
  ttUnlinkLoops.delete(key)
}

async function pollTtUnlink(key: string, accountId: string, orgId: string, assetId: string, name: string) {
  const loop = ttUnlinkLoops.get(key)
  if (!loop || loop.inFlight) return
  loop.inFlight = true
  try {
    // retry: 0 — one request per tick
    const res = await api<BcTtUnlinkLatestResponse>(
      `/tiktok-accounts/${encodeURIComponent(accountId)}/organizations/${encodeURIComponent(orgId)}/tiktok-accounts/${encodeURIComponent(assetId)}/unlink/latest`,
      { retry: 0 }
    )
    if (ttUnlinkLoops.get(key) !== loop) return // stopped meanwhile
    const job = res.job
    // nothing yet, or an answer about an attempt that already ended: the next tick looks again
    if (!job || ttUnlinkEndedJobs.has(job.id)) return
    // a different id is a newer job of this asset (another admin's retry): that one is the state of the row now
    setTtUnlink(key, { jobId: job.id, job, error: null })
    if (bcTtUnlinkIsOpen(job)) return
    stopTtUnlinkLoop(key)
    ttUnlinkEndedJobs.add(job.id)
    if (bcTtUnlinkSucceeded(job)) {
      toast.add({ title: 'ยกเลิกการเชื่อมโยงแล้ว', description: name, color: 'success' })
      void loadTtAccounts(accountId, orgId, true)
      // the API queued a Sync of this org: nothing else follows it, and without this the row keeps its old badge and counts
      if (job.result?.resyncJobId) startDiscoverPoll(accountId)
    } else {
      toast.add({ title: bcTtUnlinkFailureTitle(job), description: `${name}: ${bcTtUnlinkFailureText(job)}`, color: 'error' })
    }
    void refresh() // `runningJob` of the account row
  } catch (e) {
    const err = e as FetchError<Partial<ApiErrorBody>>
    // the account / org is gone → nothing left to follow; any other error is transient
    if (err.statusCode === 404 && ttUnlinkLoops.get(key) === loop) {
      stopTtUnlinkLoop(key)
      const jobId = ttUnlinks.value[key]?.jobId
      if (jobId) {
        ttUnlinkEndedJobs.add(jobId)
        setTtUnlink(key, { jobId, job: ttUnlinks.value[key]?.job ?? null, error: err.data?.error ?? 'ไม่พบ org' })
      }
    }
  } finally {
    loop.inFlight = false
  }
}

function followTtUnlink(accountId: string, orgId: string, assetId: string, jobId: string, name: string) {
  if (ttUnlinkEndedJobs.has(jobId)) return
  const key = ttUnlinkKey(accountId, orgId, assetId)
  const current = ttUnlinks.value[key]
  setTtUnlink(key, { jobId, job: current?.jobId === jobId ? current.job : null, error: null })
  if (ttUnlinkLoops.has(key)) return
  ttUnlinkLoops.set(key, {
    timer: setInterval(() => {
      void pollTtUnlink(key, accountId, orgId, assetId, name)
    }, POLL_MS),
    inFlight: false
  })
  void pollTtUnlink(key, accountId, orgId, assetId, name)
}

onUnmounted(() => {
  for (const key of [...ttUnlinkLoops.keys()]) stopTtUnlinkLoop(key)
})

// Re-attach for a collapsed row: `openUnlinkJobId` only comes from the list route, which is read when the drill-down
// opens, so an unlink job named by the account row reads the same memoised requests now. `runningJob` names only the
// newest job, so an unlink queued behind a newer job of the account still waits for the row to be opened.
watch(data, () => {
  for (const account of data.value?.accounts ?? []) {
    if (account.runningJob?.type === 'bcTtUnlink' && !orgsById.value[account.id]) void loadOrgs(account.id)
  }
})

/** `<orgId>:<assetId>` of this account's unlinks that have not ended (prop of `OrganizationRows`) */
function ttUnlinkPendingFor(accountId: string): string[] {
  const prefix = `${accountId}:`
  return Object.entries(ttUnlinks.value)
    .filter(([key, follow]) => key.startsWith(prefix) && bcTtUnlinkFollowIsOpen(follow))
    .map(([key]) => key.slice(prefix.length))
}

const ttUnlinkFollow = computed<BcTtUnlinkFollow | null>(() => {
  const account = ttUnlinkAccount.value
  const org = ttUnlinkOrg.value
  const tt = ttUnlinkTt.value
  return account && org && tt ? ttUnlinks.value[ttUnlinkKey(account.id, org.orgId, tt.assetId)] ?? null : null
})

function onAskTtUnlink(account: TikTokAccount, org: BcOrganization, tt: BcTikTokAccount) {
  const key = ttUnlinkKey(account.id, org.orgId, tt.assetId)
  if (ttLinkBlockedReason(account) || ttUnlinkLoops.has(key)) return
  setTtUnlink(key, null) // the outcome of an earlier attempt is not this one's
  ttUnlinkAccount.value = account
  ttUnlinkOrg.value = org
  ttUnlinkTt.value = tt
  ttUnlinkOpen.value = true
}

/** 202 or 409 `duplicate` of the modal's POST: either way there is a job to follow */
function onTtUnlinkOrdered(jobId: string) {
  const account = ttUnlinkAccount.value
  const org = ttUnlinkOrg.value
  const tt = ttUnlinkTt.value
  if (!account || !org || !tt) return
  // the API just said this job is open, so the outcome of an earlier attempt no longer applies
  ttUnlinkEndedJobs.delete(jobId)
  setTtUnlink(ttUnlinkKey(account.id, org.orgId, tt.assetId), null)
  followTtUnlink(account.id, org.orgId, tt.assetId, jobId, bcTtAccountName(tt))
  void refresh()
}

// ── advertisers slideover (FEAT-005) ─────────────────────────────────────────────────────────────────────────────────
// FEAT-051 / FEAT-078 — "จัดการบัตร" of one account (GOD/Admin only — `canManageCards`)
const cardsOpen = ref(false)
const cardsTarget = ref<TikTokAccount | null>(null)

function openCards(account: TikTokAccount) {
  cardsTarget.value = account
  cardsOpen.value = true
}

// FEAT-071 — failure screenshot modal (one instance, opened from the Session status cell)
const failShotOpen = ref(false)
const failShotTarget = ref<TikTokAccount | null>(null)

function openFailShot(account: TikTokAccount) {
  failShotTarget.value = account
  failShotOpen.value = true
}

// 2026-10-16 — FEAT-053's `setAutoChannel()` / `autoChannelBusy` left this page with the column: the channel is
// now one of the fields of the Edit modal and is written by that modal's single diff PATCH.

const advOpen = ref(false)
const advTargetId = ref<string | null>(null)
// FEAT-059 — set only when the slideover was opened from one org row (`ta-org-adv-count`)
const advOrgId = ref<string | null>(null)
const advOrgName = ref<string | null>(null)
// resolved from the live rows so the slideover sees the polled `runningJob` / `advertiserCount`
const advTarget = computed<TikTokAccount | null>(() => {
  const id = advTargetId.value
  if (!id) return null
  return polledById.value.get(id) ?? accounts.value.find(a => a.id === id) ?? null
})

/**
 * FEAT-059 — `org` null (the account-level count button) lists every org of the login exactly as before;
 * from an org row the slideover gets `bcOrgId` + the org name, which adds `bcOrgId=<orgId>` to its request and
 * ` · <org name>` to its title (AC-16).
 */
function openAdvertisers(account: TikTokAccount, org: BcOrganization | null = null) {
  advTargetId.value = account.id
  advOrgId.value = org?.orgId ?? null
  advOrgName.value = org ? (org.name || `…${org.orgId.slice(-4)}`) : null
  advOpen.value = true
}

// ── proxy column: check + change (FEAT-070) ─────────────────────────────────────────────────────────────────────────
/**
 * Fresh `POST /proxies/:id/check` results by **proxy id** (two accounts may show the same proxy row). Never cleared
 * by a refresh: the effective last check is whichever of this and the row's own `proxyLastCheck` is newer, so a
 * re-read that already carries the result agrees, and one that raced ahead of the check cannot flip it back.
 */
const proxyCheckById = shallowRef(new Map<string, ProxyLastCheck>())
/** account ids whose check is in flight (row-scoped `loading`; other rows stay clickable) */
const proxyChecking = ref(new Set<string>())

function effectiveLastCheck(a: TikTokAccount): ProxyLastCheck | null {
  const bp = a.browserProfile
  const own = bp?.proxyLastCheck ?? null
  const ref = bp?.proxyRef
  if (!ref) return null
  const fresh = proxyCheckById.value.get(ref.id)
  if (!fresh) return own
  if (!own) return fresh
  return fresh.at.localeCompare(own.at) >= 0 ? fresh : own
}

function setProxyChecking(id: string, on: boolean) {
  const next = new Set(proxyChecking.value)
  if (on) next.add(id)
  else next.delete(id)
  proxyChecking.value = next
}

/** `checkOne` of `/proxies`: one POST, the 200 merged into the row (no refetch), any error → toast */
async function onProxyCheck(account: TikTokAccount) {
  const ref = account.browserProfile?.proxyRef
  if (!ref || proxyChecking.value.has(account.id)) return
  setProxyChecking(account.id, true)
  try {
    // retry: 0 — exactly one check per click (the endpoint answers 200 either way, ok/error is in the body)
    const res = await api<CheckProxyResponse>(`/proxies/${encodeURIComponent(ref.id)}/check`, { method: 'POST', retry: 0 })
    proxyCheckById.value = new Map(proxyCheckById.value).set(ref.id, { at: res.checkedAt, ok: res.ok, ip: res.ip, error: res.error })
  } catch (e) {
    const err = e as FetchError<Partial<ApiErrorBody>>
    toast.add({
      title: `Could not check ${ref.label}`,
      description: err.data?.error ?? err.message ?? 'Unexpected error',
      color: 'error'
    })
  } finally {
    setProxyChecking(account.id, false)
  }
}

/**
 * Profile ids we asked to re-point (202) and have not yet seen come back with `proxyUpdating: false` — the
 * optimistic half of `isProxyUpdating` and the set that decides who gets an outcome toast.
 */
const proxyChanging = ref<string[]>([])
/**
 * Ids of `proxyChanging` whose post-202 re-read has landed: only those are judged by `settleProxyRows`, so a list
 * read that was already in flight when the POST answered (still `proxyUpdating: false`) cannot end the watch early.
 */
const proxyArmed = new Set<string>()

function isProxyUpdating(a: TikTokAccount): boolean {
  const bp = a.browserProfile
  return !!bp && (bp.proxyUpdating || proxyChanging.value.includes(bp.id))
}

const proxyTarget = ref<ProxyModalProfile | null>(null)
const proxyModalOpen = ref(false)

function askProxy(account: TikTokAccount) {
  const bp = account.browserProfile
  if (!bp) return
  proxyTarget.value = { id: bp.id, name: bp.name, providerProfileId: bp.providerProfileId, proxyRef: bp.proxyRef, proxy: bp.proxy }
  proxyModalOpen.value = true
}

/** the modal got its 202 (it closed itself and toasted) — mark the row, re-read once, then the poll follows it */
async function onProxyRequested(profileId: string) {
  if (!proxyChanging.value.includes(profileId)) proxyChanging.value = [...proxyChanging.value, profileId]
  proxyArmed.delete(profileId)
  await refresh()
  proxyArmed.add(profileId)
  settleProxyRows()
}

/** what the row's proxy is now, as the success toast says it */
function proxyNow(a: TikTokAccount): string {
  const bp = a.browserProfile
  return bp?.proxyRef?.label ?? formatProxySnapshot(bp?.proxy ?? null) ?? 'No proxy'
}

/** a watched row came back with `proxyUpdating: false` → one toast with the outcome, and the id is dropped */
function settleProxyRows() {
  if (!proxyChanging.value.length) return
  const list = data.value?.accounts ?? []
  const keep: string[] = []
  for (const id of proxyChanging.value) {
    if (!proxyArmed.has(id)) {
      keep.push(id)
      continue
    }
    const a = list.find(r => r.browserProfile?.id === id)
    // row gone / filtered out / profile gone: nothing left to report
    if (!a?.browserProfile) {
      proxyArmed.delete(id)
      continue
    }
    if (a.browserProfile.proxyUpdating) {
      keep.push(id)
      continue
    }
    proxyArmed.delete(id)
    const label = a.label ?? a.loginEmail
    // the `setProxy` job never touches `runState` — `provisionError` is the only signal it failed
    if (a.browserProfile.provisionError) {
      toast.add({ title: `Proxy change failed · ${a.browserProfile.provisionError}`, description: label, color: 'error' })
    } else {
      toast.add({ title: `Proxy updated · ${proxyNow(a)}`, description: label, color: 'success' })
    }
  }
  if (keep.length !== proxyChanging.value.length) proxyChanging.value = keep
}
watch(data, settleProxyRows)

/**
 * One 2 s `refresh()` loop (same pattern as `subCreatePolls`: one timer, never two reads in flight, cleared on
 * unmount) while **any** row is updating — one we asked for, or one that arrived `proxyUpdating: true` from the
 * API (another admin / tab: polled the same way, no toast). The list read is the only request; it stops as soon
 * as no row is updating.
 */
const proxyPollNeeded = computed(() =>
  proxyChanging.value.length > 0 || (data.value?.accounts ?? []).some(a => a.browserProfile?.proxyUpdating === true)
)
let proxyPoll: ReturnType<typeof setInterval> | null = null

function stopProxyPoll() {
  if (proxyPoll) clearInterval(proxyPoll)
  proxyPoll = null
}

watch(proxyPollNeeded, (needed) => {
  if (!needed) {
    stopProxyPoll()
    return
  }
  if (proxyPoll) return
  proxyPoll = setInterval(() => {
    // a read is already running (ours, a Refresh or another poll family) — never cancel it with a second one
    if (status.value === 'pending') return
    void refresh()
  }, POLL_MS)
}, { immediate: true })

onUnmounted(stopProxyPoll)

// ── table ────────────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * The list is a computed because some cells read `canPay` / `canManageCards`: the Balance cell's reload button
 * must not exist for an Admin (FEAT-051 AC-35) and the "⋯" menu's cards item not for a Payment-only viewer (FEAT-078). Eight columns since
 * the 2026-10-16 declutter, the Login email + Browser profile merge and the 2026-10-20 Label merge; ten since
 * FEAT-070 (Workspace + Proxy right after Account).
 */
const selectColumn: TableColumn<TikTokAccount> = {
  id: 'select',
  header: () => h(UCheckbox, {
    'modelValue': selectAllState.value,
    'aria-label': 'Select all accounts',
    'data-testid': 'ta-select-all',
    'data-state': String(selectAllState.value),
    'onUpdate:modelValue': (v: boolean | 'indeterminate') => toggleSelectAll(v === true)
  }),
  cell: ({ row }) => {
    const id = row.original.id
    const checked = selectedIds.value.has(id)
    return h(UCheckbox, {
      'modelValue': checked,
      'aria-label': `Select ${row.original.label ?? row.original.loginEmail}`,
      'data-testid': 'ta-select',
      'data-id': id,
      'data-checked': checked ? 'true' : 'false',
      'onUpdate:modelValue': (v: boolean | 'indeterminate') => toggleSelected(id, v === true)
    })
  }
}

const columns = computed<TableColumn<TikTokAccount>[]>(() => [
  // FEAT-076 — GOD only: the leading checkbox column of the bulk prefix action
  ...(isGod.value ? [selectColumn] : []),
  // 2026-10-11 (human request): the "Email password", "Recovery email" and "TikTok password" columns are no
  // longer rendered in the table — the values stay in the row data and in the edit/add modals.
  // 2026-10-16 (human request): "Login email" + "Browser profile" merged into one two-line "Account" cell.
  // 2026-10-20 (human request, TASK-ta-org-redesign): "Label" merged into that cell too — see the file header.
  {
    id: 'account',
    header: 'Account',
    cell: ({ row }) => {
      const a = row.original
      const launching = a.launchingAds === true
      // `providerProfileId` is null in two cases, both rendered as `—` with `data-profile-id=""`: no profile at
      // all (orphan account) and FEAT-024 (the profile row is only reserved while the create job runs, or the
      // create failed). The profile *name* is deliberately not rendered — the label carries the human-readable
      // name.
      const pid = a.browserProfile?.providerProfileId ?? null
      // FEAT-063 — the override wins until the next full list fetch (watch(data) above), so the 2 s poll's
      // possibly-stale `favorite` never flips the star back right after a successful toggle (AC-5).
      const favorite = effectiveFavorite(a)
      const star = h(TiktokAccountsFavoriteStar, {
        'accountId': a.id,
        'favorite': favorite,
        'testid': 'ta-fav',
        'onUpdate:favorite': (v: boolean) => onFavoriteChange(a.id, v)
      })
      return h('div', {
        'class': 'flex min-w-0 flex-col',
        'data-testid': 'ta-row',
        'data-id': a.id,
        'data-launching': launching ? 'true' : 'false',
        'data-favorite': favorite ? 'true' : 'false',
        'onVnodeMounted': markRowLaunching(launching),
        'onVnodeUpdated': markRowLaunching(launching)
      }, [
        // the label is the row's name when there is one; without a label the email takes that place (no `—`) —
        // FEAT-063: the star sits on whichever line is the name line, after it, on the same line (AS-8).
        a.label
          ? h('div', { class: 'flex min-w-0 items-center gap-1' }, [
              h('span', { 'class': 'truncate font-medium text-highlighted', 'title': a.label, 'data-testid': 'ta-label' }, a.label),
              star
            ])
          : null,
        h('div', { 'class': 'flex min-w-0 flex-col', 'data-testid': 'ta-account' }, [
          a.label
            ? h('span', {
                'class': 'whitespace-nowrap text-xs text-toned',
                'data-testid': 'ta-account-email'
              }, a.loginEmail)
            : h('div', { class: 'flex min-w-0 items-center gap-1' }, [
                h('span', { 'class': 'truncate text-highlighted', 'data-testid': 'ta-account-email' }, a.loginEmail),
                star
              ]),
          h('span', {
            'class': 'font-mono text-xs text-muted',
            'data-testid': 'ta-account-profile-id',
            'data-profile-id': pid ?? '',
            'title': pid ?? undefined
          }, pid ?? '—')
        ])
      ])
    }
  },
  // FEAT-070 — the account's workspace, by name (one `$in` on the API side)
  {
    id: 'workspace',
    header: 'Workspace',
    cell: ({ row }) => {
      const a = row.original
      const name = a.workspaceName
      return h('span', {
        'class': ['block max-w-32 truncate', name ? '' : 'text-muted'],
        'title': name ?? 'Workspace not found',
        'data-testid': 'ta-workspace',
        'data-workspace-id': a.workspaceId
      }, name ?? '—')
    }
  },
  // FEAT-076 — the account's prefix (routing only): code + muted name, archived badge
  {
    id: 'prefix',
    header: 'Prefix',
    cell: ({ row }) => {
      const p = row.original.prefix ?? null
      if (!p) {
        return h('span', {
          'class': 'text-muted',
          'data-testid': 'ta-prefix',
          'data-prefix-id': '',
          'data-prefix-code': ''
        }, '—')
      }
      return h('div', {
        'class': 'flex min-w-0 max-w-40 flex-col',
        'data-testid': 'ta-prefix',
        'data-prefix-id': p.id,
        'data-prefix-code': p.code,
        'data-prefix-status': p.status
      }, [
        h('div', { class: 'flex min-w-0 items-center gap-1' }, [
          h('span', { class: 'truncate font-mono text-xs text-highlighted', title: p.code }, p.code),
          p.status === 'archived'
            ? h(UBadge, {
                'label': PREFIX_STATUS_LABEL.archived,
                'color': 'neutral',
                'variant': 'subtle',
                'size': 'sm',
                'class': 'shrink-0 whitespace-nowrap',
                'data-testid': 'ta-prefix-archived'
              })
            : null
        ]),
        p.name ? h('span', { class: 'truncate text-xs text-muted', title: p.name }, p.name) : null
      ])
    }
  },
  // FEAT-070 — the proxy of the account's browser profile + Check / Change (see the file header)
  {
    id: 'proxy',
    header: 'Proxy',
    cell: ({ row }) => {
      const a = row.original
      const last = effectiveLastCheck(a)
      return h(TiktokAccountsProxyCell, {
        profileId: a.browserProfileId,
        profile: a.browserProfile,
        lastCheck: last,
        checkedAgo: last ? shortAgo(last.at) : null,
        updating: isProxyUpdating(a),
        checking: proxyChecking.value.has(a.id),
        onCheck: () => onProxyCheck(a),
        onEdit: () => askProxy(a)
      })
    }
  },
  {
    accessorKey: 'sessionStatus',
    header: 'Session status',
    cell: ({ row }) => {
      const a = row.original
      const b = sessionBadge(a.sessionStatus)
      const err = a.lastLoginError
      const children = [h(UBadge, { color: b.color, variant: b.variant, class: 'whitespace-nowrap' }, () => b.label)]
      if (a.sessionStatus === 'loggedOut' && err) {
        children.push(h(UBadge, {
          'color': 'neutral',
          'variant': 'outline',
          'size': 'sm',
          'icon': 'i-lucide-triangle-alert',
          'class': 'whitespace-nowrap',
          'title': loginErrorText(err),
          'data-testid': 'ta-login-error',
          'data-error': err
        }, () => loginErrorShort(err)))
      }
      // 2026-10-16 — the former **First login** column (FEAT-023); same badges, same ids, same tooltips, next
      // to the status badge now. Nothing to say → nothing is appended (no `—`, no `ta-first-login`).
      const firstLogin = firstLoginNode(a)
      if (firstLogin) children.push(firstLogin)
      // FEAT-071 — failure screenshot of the newest failed login / sync / top-up job (summary rides on the list)
      const fail = a.failureScreenshot
      if (fail) {
        children.push(h(UButton, {
          'icon': 'i-lucide-image',
          'size': 'xs',
          'variant': 'ghost',
          'color': 'neutral',
          'class': 'shrink-0',
          'aria-label': `ภาพหน้าจอตอน job ล้มของ ${a.label ?? a.loginEmail}`,
          'title': `ภาพหน้าจอตอน job ล้ม · ${FAILURE_SCREENSHOT_TYPE_LABEL[fail.jobType] ?? fail.jobType} · ${failureShotErrorText(fail.jobType, fail.error)} · ${formatDateTime(fail.at)}`,
          'data-testid': 'ta-fail-shot',
          'data-job-id': fail.jobId,
          'data-job-type': fail.jobType,
          'onClick': () => openFailShot(a)
        }))
      }
      return h('div', { class: 'flex flex-wrap items-center gap-1' }, children)
    }
  },
  {
    accessorKey: 'bcOrgId',
    header: 'BC org',
    cell: ({ row }) => {
      const a = row.original
      const org = a.bcOrgId
      // TASK-bc-panel-always (2026-10-22) — the drill-down is reachable for every account that has at least one
      // org to sync: `canExpand` (count >= 1) drives the chevron/expand; `multi` (count > 1) still drives only
      // the cell *text* (`· N orgs`) and `data-orgs`, so a single-org cell keeps its pre-FEAT-059 width. Only
      // `organizationCount === 0` (never synced / all orgs missing) renders with no chevron at all.
      const count = a.organizationCount
      const canExpand = count >= 1
      const multi = count > 1
      const expanded = expandedOrgs.value[a.id] === true
      const chevron = canExpand
        ? h(UButton, {
            'icon': expanded ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right',
            'color': 'neutral',
            'variant': 'ghost',
            'size': 'xs',
            'class': 'shrink-0',
            'aria-expanded': expanded,
            'aria-label': `Business Center orgs ของ ${a.bcOrgName ?? a.label ?? a.loginEmail}`,
            'data-testid': 'ta-org-expand',
            'data-id': a.id,
            'onClick': () => toggleOrgs(a.id)
          })
        : null
      // TASK-bc-sub-create — the create job's live state belongs to the Business Center column; no chip ⇒ the
      // cell is byte-identical to FEAT-059 (`withChip` returns the untouched node)
      const chip = subCreateChip(a)
      const withChip = (node: VNode) => chip
        ? h('div', { class: 'flex flex-col items-start gap-0.5' }, [node, chip])
        : node
      if (!org) {
        const dash = h('span', { 'class': 'text-muted', 'data-testid': 'ta-bc-org' }, '—')
        // no root org id but at least one org row: keep the drill-down reachable instead of hiding the orgs
        return withChip(canExpand ? h('div', { class: 'flex items-center gap-0.5 whitespace-nowrap' }, [chevron, dash]) : dash)
      }
      // > 1 org: the name says which Business Center the balance belongs to, the count that there are subs
      const label = multi ? `${a.bcOrgName || shortId(org)} · ${count} orgs` : shortId(org)
      return withChip(h('div', { class: 'flex items-center gap-0.5 whitespace-nowrap' }, [
        chevron,
        h('span', {
          // a Business Center name can be long: it is truncated visually (the full text stays in the DOM for
          // QA and the `title` keeps the org id) so the column does not widen the whole table
          'class': multi ? 'inline-block max-w-48 truncate align-middle text-highlighted' : 'font-mono text-xs text-highlighted',
          'title': org,
          'data-testid': 'ta-bc-org',
          'data-org': org,
          // only on a multi-org row: a single-org cell keeps the exact DOM it had before FEAT-059
          'data-orgs': multi ? count : undefined
        }, label),
        h(UButton, {
          'icon': 'i-lucide-copy',
          'color': 'neutral',
          'variant': 'ghost',
          'size': 'xs',
          'aria-label': 'Copy BC org id',
          'data-testid': 'ta-bc-org-copy',
          'onClick': () => copyText(org, 'BC org id copied')
        })
      ]))
    }
  },
  {
    accessorKey: 'advertiserCount',
    header: 'Advertisers',
    cell: ({ row }) => {
      const a = row.original
      const syncing = a.runningJob?.type === 'discover'
      const children = [
        h(UButton, {
          'label': String(a.advertiserCount),
          'icon': 'i-lucide-building-2',
          'color': 'neutral',
          'variant': 'ghost',
          'size': 'xs',
          'class': 'font-medium tabular-nums',
          'aria-label': `${a.advertiserCount} advertisers — open the list`,
          'data-testid': 'ta-adv-count',
          'data-count': a.advertiserCount,
          'onClick': () => openAdvertisers(a)
        })
      ]
      // FEAT-029 — at least one advertiser of this account is launching ads right now
      if (a.launchingAds) {
        children.push(h(UBadge, {
          'color': 'success',
          'variant': 'subtle',
          'size': 'sm',
          'icon': 'i-lucide-rocket',
          'class': 'whitespace-nowrap',
          'title': launchingTitle(a.launchingSince),
          'data-testid': 'ta-launching',
          'data-since': a.launchingSince ?? ''
        }, () => 'Launching ads'))
      }
      if (syncing) {
        // FEAT-085 — a discover still in the profile's queue says so instead of spinning
        const queuedSync = a.runningJob?.status === 'pending'
        children.push(h('span', { 'class': 'flex items-center gap-1 whitespace-nowrap text-xs text-muted', 'data-testid': 'ta-adv-syncing', 'data-status': a.runningJob?.status ?? '' }, [
          queuedSync
            ? h(UIcon, { name: 'i-lucide-clock', class: 'size-3.5 shrink-0 text-warning' })
            : h(UIcon, { name: 'i-lucide-loader-circle', class: 'size-3.5 shrink-0 animate-spin text-primary' }),
          queuedSync ? 'Sync รอคิว' : 'Syncing…'
        ]))
      } else {
        children.push(h('span', {
          'class': 'whitespace-nowrap text-xs text-muted',
          'title': a.lastDiscoverAt ?? undefined,
          'data-testid': 'ta-adv-synced'
        }, a.lastDiscoverAt ? `Synced ${shortAgo(a.lastDiscoverAt)}` : 'Never synced'))
        if (a.lastDiscoverError && !a.runningJob) {
          const code = a.lastDiscoverError
          children.push(h(UTooltip, { text: discoverErrorText(code) }, () => h(UBadge, {
            'color': 'error',
            'variant': 'subtle',
            'size': 'sm',
            'icon': 'i-lucide-triangle-alert',
            'class': 'whitespace-nowrap',
            'title': discoverErrorText(code),
            'data-testid': 'ta-adv-error',
            'data-error': code
          }, () => discoverErrorShort(code))))
        }
      }
      return h('div', { class: 'flex flex-col items-start gap-0.5' }, children)
    }
  },
  {
    id: 'balance',
    // FEAT-084 — sortable by the THB value in both modes ("เรียงด้วยค่า THB")
    header: () => h(UButton, {
      'label': 'Balance',
      'color': 'neutral',
      'variant': 'ghost',
      'size': 'xs',
      'class': '-mx-2 font-semibold',
      'trailingIcon': balanceSort.value === 'none'
        ? 'i-lucide-arrow-up-down'
        : balanceSort.value === 'desc' ? 'i-lucide-arrow-down-wide-narrow' : 'i-lucide-arrow-up-narrow-wide',
      'title': SORT_BY_THB_HINT,
      'aria-label': `Balance — ${SORT_BY_THB_HINT}`,
      'aria-sort': balanceSort.value === 'none' ? 'none' : balanceSort.value === 'desc' ? 'descending' : 'ascending',
      'data-testid': 'ta-balance-sort',
      'data-sort': balanceSort.value,
      'onClick': toggleBalanceSort
    }),
    cell: ({ row }) => {
      const a = row.original
      // 2026-10-16 — the amount and the currency are two elements now: grouped digits (`6,091.06`) + a coloured
      // badge, because "6091.06 THB" in one flat string made a USD row impossible to spot while scanning. The
      // `ta-balance` span still carries the raw `data-amount` and still renders the muted dash on its own.
      const text = balanceAmountText(a.balanceAmount)
      const blocked = balanceBlockedReason(a)
      const loading = balanceLoading.value.has(a.id)
      // FEAT-084 — `ta-balance` is a `MoneyCell` now: `thb` mode `฿ 23,647` / `700.00 USD`, `account` mode the other
      // way round, THB rows `6,091.06 THB` in both; the currency badge follows the line with the raw amount.
      const amountLine = h('div', { class: 'flex items-center gap-1 whitespace-nowrap' }, [
        text
          ? h(MoneyCell, {
              'class': 'font-medium text-highlighted',
              'align': 'start',
              'data-testid': 'ta-balance',
              'data-amount': a.balanceAmount ?? '',
              'native': { amount: balanceNumber(a), currency: a.balanceCurrency },
              'thb': a.balanceThb?.amount ?? null,
              'estimated': a.balanceThb?.estimated ?? false,
              'rate': a.balanceThb?.rate ?? null,
              'day': a.balanceThb?.day ?? null,
              'mode': moneyMode.value,
              'currencyColor': a.balanceCurrency ? balanceCurrencyColor(a.balanceCurrency) : null,
              'currencyTestid': 'ta-balance-currency'
            })
          : h('span', {
              'class': 'text-muted',
              'data-testid': 'ta-balance',
              'data-amount': a.balanceAmount ?? ''
            }, '—'),
        canPay.value
          // BUG-125 — on a multi-BC login this button (no body) reads the root BC; every BC has its own in the org panel
          ? h(UTooltip, { text: blocked ?? (isMultiBcAccount(a) ? `Reload balance (${bcOrgLabel(a.bcOrgName, a.bcOrgId)})` : 'Reload balance') }, () => h('span', { class: 'inline-flex' }, [
              h(UButton, {
                'icon': 'i-lucide-rotate-cw',
                'color': 'neutral',
                'variant': 'ghost',
                'size': 'xs',
                'disabled': !!blocked,
                'loading': loading,
                'aria-label': 'Reload balance',
                'data-testid': 'ta-balance-reload',
                'onClick': () => onReloadBalance(a)
              })
            ]))
          : null
      ])
      const children = [amountLine]
      // BUG-125 — a multi-BC login's account-level number always names its BC (`balanceOrgId`); no such line on a
      // single-BC row (its cell stays exactly as before)
      // BUG-133 — … unless that number is another BC's wallet (e.g. a sub BC that went missing since): then say whose
      if ((isMultiBcAccount(a) || balanceOrgIsForeign(a)) && (a.balanceAmount || a.balanceError)) {
        children.push(h('span', {
          'class': ['max-w-48 truncate whitespace-nowrap text-xs', a.balanceOrgId ? 'text-muted' : 'text-warning'],
          'title': a.balanceOrgId ?? BALANCE_ORG_UNKNOWN_TEXT,
          'data-testid': 'ta-balance-org',
          'data-org-id': a.balanceOrgId ?? ''
        }, balanceOrgText(a, orgsById.value[a.id]?.data)))
      }
      if (loading) {
        children.push(h('span', { class: 'text-xs text-muted' }, 'Reading…'))
      } else if (a.balanceAt) {
        children.push(h('span', { class: 'whitespace-nowrap text-xs text-muted', title: a.balanceAt }, shortAgo(a.balanceAt)))
      }
      if (a.balanceError && !loading) {
        const err = a.balanceError
        children.push(h(UTooltip, { text: err }, () => h(UBadge, {
          'color': 'error',
          'variant': 'subtle',
          'size': 'sm',
          'icon': 'i-lucide-triangle-alert',
          'class': 'max-w-40 truncate whitespace-nowrap',
          'title': err,
          'data-testid': 'ta-balance-error'
        }, () => err)))
      }
      // FEAT-034 — read-only: when the system last opened an auto top-up round for this account
      const autoAt = a.autoTopup?.lastTriggeredAt ?? null
      children.push(h('span', {
        'class': 'whitespace-nowrap text-xs text-muted',
        'data-testid': 'ta-autotopup-last',
        'data-at': autoAt ?? ''
      }, autoAt ? `เติมอัตโนมัติล่าสุด ${formatDateTime(autoAt)}` : 'ยังไม่เคยเติมอัตโนมัติ'))
      // FEAT-075 — the account's own auto top-up rule, read-only and for **every** role (the GOD/Payment-only
      // `ta-auto-channel` chip is gone): switch, channel, card and the two numbers in the account's currency.
      // Configuring it is a field of the Edit modal, saved by that modal's single diff PATCH.
      const auto = accountAutoTopupConfig(a)
      children.push(h(UBadge, {
        'color': auto.enabled ? 'primary' : 'neutral',
        'variant': 'subtle',
        'size': 'sm',
        'icon': !auto.enabled
          ? 'i-lucide-power-off'
          : auto.channel === 'card' ? 'i-lucide-credit-card' : 'i-lucide-qr-code',
        // the card form of the text is long: let it wrap inside the cell instead of widening the column
        'class': 'max-w-44 text-left whitespace-normal',
        'title': 'ตั้งค่าได้ที่ปุ่ม Edit',
        'data-testid': 'ta-auto-config',
        'data-enabled': auto.enabled ? 'true' : 'false',
        'data-channel': auto.channel,
        'data-card': auto.card?.last4 ?? ''
      }, () => accountAutoTopupLabel(a)))
      return h('div', { class: 'flex flex-col items-start gap-0.5' }, children)
    }
  },
  {
    id: 'topup',
    header: 'Top up',
    cell: ({ row }) => {
      const a = row.original
      const topup = a.topup ?? null
      const children = []
      if (topup) children.push(h(TopupsStatusBadge, { topup, testid: 'ta-topup-badge' }))
      // no BC yet → the API answers 400 "กด Sync ก่อน"; say it on the row instead of offering the button
      if (!a.bcOrgId) {
        if (canPay.value && !topup) children.push(h('span', { class: 'whitespace-nowrap text-xs text-muted' }, 'Sync first'))
      } else if (a.isActive) {
        children.push(h(TopupsRowActions, {
          topup,
          tiktokAccountId: a.id,
          advertiserId: null,
          viewer: viewer.value,
          prefix: 'ta-topup',
          busy: !!topup && busyId.value === topup.id,
          // FEAT-051 — the account's own currency and name decide the card option and fill the confirm dialog
          balanceCurrency: a.balanceCurrency,
          // BUG-125 — a multi-BC login names the login here; the BC that receives the money is its own line
          accountName: isMultiBcAccount(a) ? (a.label || a.loginEmail) : (a.bcOrgName || a.label || a.loginEmail),
          // BUG-125 — a multi-BC login picks the BC in the popover (a retry is locked to the failed round's BC)
          organizationCount: a.organizationCount,
          onCreated: patchTopup,
          onOpen: onOpenTopup,
          onRecheck: recheckTopup,
          onRelease: releaseTopup,
          onChanged: patchTopup
        }))
      }
      if (!children.length) return h('span', { 'class': 'text-muted', 'data-testid': 'ta-topup' }, '—')
      return h('div', { 'class': 'flex flex-wrap items-center gap-1', 'data-testid': 'ta-topup', 'data-status': topup?.status ?? '' }, children)
    }
  },
  // 2026-10-16 — the FEAT-051 **บัตร** column and the FEAT-053 **ช่องทาง auto** column are gone: the cards
  // button is an item of the row's "⋯" menu and the channel is the read-only chip of the Balance cell.
  {
    accessorKey: 'createdAt',
    header: 'Created',
    cell: ({ row }) => h('span', { class: 'whitespace-nowrap', title: row.original.createdAt }, timeAgo(row.original.createdAt))
  },
  {
    id: 'actions',
    header: 'Actions',
    cell: ({ row }) => {
      const job = row.original.runningJob
      const running = !!job
      const syncBlocked = syncBlockedReason(row.original)
      const subCreateBlocked = subCreateBlockedReason(row.original)
      // BUG-028: never disabled — a running job only annotates the tooltip (named by `runningJobReason`, so a
      // build / top-up / sub-create job is no longer announced as a login)
      const loginHint = running ? `${runningJobReason(job.type)} — login again anyway` : null
      // TASK-sync-queue-wait: Sync/Login never grey out for `runningJob` any more (the API queues a click
      // behind it instead of 409ing) — this badge is what used to be the grey button's tooltip, now shown
      // unconditionally so the row still says a job runs without blocking the buttons.
      // FEAT-085: pending → "รอคิว ลำดับที่ n" + the `waitingFor` reason as sub-text and a cancel button,
      // waiting → "กำลังจะเริ่ม", active → the running reason with a spinner (as before)
      const jobBadge = job
        ? h('span', { class: 'inline-flex items-center gap-0.5' }, [
            h(UTooltip, { text: runningJobQueueHint(job) }, () => h('span', {
              'class': 'flex items-center gap-1 whitespace-nowrap text-xs text-muted',
              'data-testid': 'ta-job-running',
              'data-type': job.type,
              'data-status': job.status,
              'data-queue-position': job.queuePosition ?? '',
              'data-waiting-for': job.waitingFor ?? ''
            }, [
              job.status === 'active'
                ? h(UIcon, { name: 'i-lucide-loader-circle', class: 'size-3.5 shrink-0 animate-spin text-primary' })
                : h(UIcon, { name: job.status === 'pending' ? 'i-lucide-clock' : 'i-lucide-hourglass', class: 'size-3.5 shrink-0 text-warning' }),
              h('span', { class: 'flex flex-col leading-tight' }, [
                h('span', runningJobBadgeText(job)),
                job.status === 'pending' && job.waitingFor
                  ? h('span', { 'class': 'text-[10px] text-dimmed', 'data-testid': 'ta-job-waiting-for' }, waitingForText(job.waitingFor) ?? '')
                  : null
              ])
            ])),
            // `POST /jobs/:id/cancel` is GOD / Admin (contract §4) — the same roles as the cards item
            job.status === 'pending' && canManageCards.value
              ? h(UTooltip, { text: 'ยกเลิกงานที่รอคิว' }, () => h(UButton, {
                  'icon': 'i-lucide-x',
                  'color': 'neutral',
                  'variant': 'ghost',
                  'size': 'xs',
                  'aria-label': 'ยกเลิกงานที่รอคิว',
                  'data-testid': 'ta-job-cancel',
                  'data-job-id': job.id,
                  'onClick': () => askCancelJob(row.original, job)
                }))
              : null
          ])
        : null
      const wide = wideActions.value
      return h('div', { class: 'flex items-center justify-end gap-1 whitespace-nowrap' }, [
        jobBadge,
        // 2026-10-12 — Edit credentials (never disabled: the modal only writes the four credential fields)
        h(UTooltip, { text: 'Edit', disabled: wide }, () => h('span', { class: 'inline-flex' }, [
          h(UButton, {
            'label': 'Edit',
            'icon': 'i-lucide-pencil',
            'color': 'neutral',
            'variant': 'outline',
            'size': 'xs',
            'ui': ACTION_LABEL_UI,
            'aria-label': 'Edit',
            'data-testid': 'ta-edit',
            'onClick': () => askEdit(row.original)
          })
        ])),
        // the tooltip trigger is a span so it still opens on hover while the button is disabled; below 2xl the
        // buttons are icon-only and the tooltip names the action
        h(UTooltip, { text: syncBlocked ?? 'Sync advertisers', disabled: wide && !syncBlocked }, () => h('span', { class: 'inline-flex' }, [
          h(UButton, {
            'label': 'Sync',
            'icon': 'i-lucide-refresh-cw',
            'color': 'neutral',
            'variant': 'outline',
            'size': 'xs',
            'ui': ACTION_LABEL_UI,
            'disabled': !!syncBlocked,
            'loading': syncStarting.value === row.original.id,
            'aria-label': 'Sync',
            'data-testid': 'ta-sync',
            'onClick': () => onSync(row.original)
          })
        ])),
        // TASK-bc-sub-create — icon-only on every viewport (a 4th label would widen the Actions column); the
        // tooltip is therefore always on and names the action or says why it is disabled
        h(UTooltip, { text: subCreateBlocked ?? 'สร้าง Sub BC' }, () => h('span', { class: 'inline-flex' }, [
          h(UButton, {
            'icon': 'i-lucide-building-2',
            'color': 'neutral',
            'variant': 'outline',
            'size': 'xs',
            'disabled': !!subCreateBlocked,
            'loading': subCreateAsking.value === row.original.id,
            'aria-label': 'สร้าง Sub BC',
            'data-testid': `ta-sub-create-${row.original.id}`,
            'data-id': row.original.id,
            'onClick': () => onAskSubCreate(row.original)
          })
        ])),
        // FEAT-097 — สร้างอัตโนมัติ (icon-only like สร้าง Sub BC); tooltip names the action or why it is disabled
        h(UTooltip, { text: autogenRowBlockedReason(row.original) ?? 'สร้างอัตโนมัติ' }, () => h('span', { class: 'inline-flex' }, [
          h(UButton, {
            'icon': 'i-lucide-sparkles',
            'color': 'neutral',
            'variant': 'outline',
            'size': 'xs',
            'disabled': !!autogenRowBlockedReason(row.original),
            'loading': autogenAsking.value === row.original.id,
            'aria-label': 'สร้างอัตโนมัติ',
            'data-testid': `ta-autogen-${row.original.id}`,
            'data-id': row.original.id,
            'onClick': () => onAskAutogen(row.original)
          })
        ])),
        h(UTooltip, { text: loginHint ?? 'Login', disabled: wide && !loginHint }, () => h('span', { class: 'inline-flex' }, [
          h(UButton, {
            'label': 'Login',
            'icon': 'i-lucide-log-in',
            'color': 'neutral',
            'variant': 'outline',
            'size': 'xs',
            'ui': ACTION_LABEL_UI,
            'loading': loginStarting.value === row.original.id,
            'aria-label': 'Login',
            'data-testid': 'ta-login',
            'onClick': () => onLogin(row.original)
          })
        ])),
        // 2026-10-16 — everything that is not an everyday action lives behind "⋯" (saved cards + Delete)
        h(UDropdownMenu, {
          items: moreActions(row.original),
          content: { align: 'end' }
        }, {
          'default': () => h(UButton, {
            'icon': 'i-lucide-ellipsis-vertical',
            'color': 'neutral',
            'variant': 'outline',
            'size': 'xs',
            'aria-label': 'More actions',
            'data-testid': 'ta-more'
          }),
          // the item object itself is not bound to the DOM — stamp the id onto the rendered item element
          'item-label': ({ item }: { item: RowAction }) => h('span', {
            class: 'truncate',
            onVnodeMounted: stampMenuItem(item.testid),
            onVnodeUpdated: stampMenuItem(item.testid)
          }, item.label)
        })
      ])
    }
  }
])

// ── states ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const errorDescription = computed<string | undefined>(() => {
  if (!error.value) return undefined
  const body = error.value.data as Partial<ApiErrorBody> | undefined
  return body?.error ?? error.value.message ?? undefined
})
const isEmpty = computed(() => status.value === 'success' && !error.value && accounts.value.length === 0)
// FEAT-029 — empty **because of** the filter: its own state so "No TikTok accounts yet" keeps its meaning
const isLaunchingEmpty = computed(() => isEmpty.value && launchingOnly.value)
// FEAT-076 — empty because of the prefix filter (the launching state wins when both filters are on)
const isPrefixEmpty = computed(() => isEmpty.value && !launchingOnly.value && prefixFilter.value !== PREFIX_FILTER_ALL)
// TASK-ta-workspace-filter — the list has rows, but none in the selected workspace (client-side, so `isEmpty` is
// untouched: the server-side states above keep their meaning)
const isWorkspaceEmpty = computed(() =>
  status.value === 'success' && !error.value && accounts.value.length > 0
  && workspaceFilter.value !== WORKSPACE_FILTER_ALL && inWorkspace.value.length === 0
)
const showTable = computed(() => !error.value && !isEmpty.value && !isWorkspaceEmpty.value)
</script>

<template>
  <UDashboardPanel id="tiktok-accounts">
    <template #header>
      <UDashboardNavbar title="TikTok accounts">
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
            data-testid="ta-refresh"
            @click="onRefresh()"
          />
          <UButton
            label="Batch upload"
            aria-label="Batch upload"
            icon="i-lucide-file-up"
            color="neutral"
            variant="outline"
            :ui="{ label: 'hidden lg:inline' }"
            data-testid="ta-batch-upload"
            @click="batchOpen = true"
          />
          <UButton
            label="Add account"
            aria-label="Add account"
            icon="i-lucide-plus"
            color="primary"
            :ui="{ label: 'hidden sm:inline' }"
            data-testid="ta-add"
            @click="addOpen = true"
          />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div
        data-testid="ta-page"
        :data-status="status"
        :data-launching-only="launchingOnly ? 'true' : 'false'"
        :data-delete-polling="deletePolling"
        class="flex flex-1 flex-col gap-4"
      >
        <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
          <UInput
            v-model="search"
            class="w-full sm:max-w-sm"
            icon="i-lucide-search"
            placeholder="Search label, email, profile name or id"
            :disabled="pending"
            data-testid="ta-search"
          />
          <!-- FEAT-029 — server-side filter: one GET per toggle, never persisted -->
          <USwitch
            v-model="launchingOnly"
            label="Launching only"
            data-testid="ta-filter-launching"
          />
          <!-- FEAT-076 — server-side filter by prefix, combined with the switch in one GET -->
          <USelectMenu
            v-model="prefixFilter"
            :items="prefixFilterItems"
            value-key="id"
            :search-input="{ placeholder: 'Search prefix' }"
            icon="i-lucide-tag"
            class="w-full sm:w-56"
            aria-label="Filter by prefix"
            :data-value="prefixFilter"
            data-testid="ta-filter-prefix"
          />
          <!-- TASK-ta-workspace-filter — client-side filter by workspace (no request; the rows carry workspaceId) -->
          <USelectMenu
            v-model="workspaceFilter"
            :items="workspaceFilterItems"
            value-key="id"
            :search-input="{ placeholder: 'Search workspace' }"
            icon="i-lucide-building-2"
            class="w-full sm:w-56"
            aria-label="Filter by workspace"
            :data-value="workspaceFilter"
            data-testid="ta-filter-workspace"
          />
          <!-- FEAT-076 — GOD only: bind the selected rows to a prefix -->
          <UButton
            v-if="isGod"
            :label="`ผูก prefix (${selectedIds.size})`"
            icon="i-lucide-tag"
            color="neutral"
            variant="outline"
            :disabled="selectedIds.size === 0"
            :data-count="selectedIds.size"
            data-testid="ta-bulk-prefix"
            @click="bulkPrefixOpen = true"
          />
          <!-- FEAT-084 — money mode of the Balance column (persisted per page) + the mode badge -->
          <div class="flex flex-wrap items-center gap-2 sm:ms-auto">
            <MoneyNote :mode="moneyMode" :converted="balanceConverted" :latest="balanceLatest" />
            <MoneyModeSwitch :mode="moneyMode" @update:mode="setMoneyMode" />
          </div>
        </div>

        <UAlert
          v-if="error"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          title="Could not load accounts"
          :description="errorDescription"
          data-testid="ta-error"
        >
          <template #actions>
            <UButton
              label="Retry"
              icon="i-lucide-refresh-cw"
              color="error"
              variant="solid"
              size="xs"
              :loading="pending"
              data-testid="ta-retry"
              @click="refresh()"
            />
          </template>
        </UAlert>

        <!-- FEAT-029 — the filter is on and no account is launching ads; the button turns the switch off -->
        <UEmpty
          v-else-if="isLaunchingEmpty"
          icon="i-lucide-rocket"
          title="No account is launching ads"
          description="Only accounts with at least one launching advertiser are listed while the filter is on."
          data-testid="ta-empty-launching"
        >
          <template #actions>
            <UButton
              label="Show all"
              icon="i-lucide-list"
              color="primary"
              data-testid="ta-filter-launching-off"
              @click="launchingOnly = false"
            />
          </template>
        </UEmpty>

        <!-- FEAT-076 — the prefix filter matches no account; the button resets it -->
        <UEmpty
          v-else-if="isPrefixEmpty"
          icon="i-lucide-tag"
          title="No account matches this prefix"
          description="Pick another prefix or show every account."
          data-testid="ta-empty-prefix"
        >
          <template #actions>
            <UButton
              label="ทุก prefix"
              icon="i-lucide-list"
              color="primary"
              data-testid="ta-filter-prefix-off"
              @click="prefixFilter = PREFIX_FILTER_ALL"
            />
          </template>
        </UEmpty>

        <!-- TASK-ta-workspace-filter — no account in the selected workspace; the button resets it -->
        <UEmpty
          v-else-if="isWorkspaceEmpty"
          icon="i-lucide-building-2"
          title="No account in this workspace"
          description="Pick another workspace or show every account."
          data-testid="ta-empty-workspace"
        >
          <template #actions>
            <UButton
              label="ทุก workspace"
              icon="i-lucide-list"
              color="primary"
              data-testid="ta-filter-workspace-off"
              @click="workspaceFilter = WORKSPACE_FILTER_ALL"
            />
          </template>
        </UEmpty>

        <UEmpty
          v-else-if="isEmpty"
          icon="i-lucide-user-round"
          title="No TikTok accounts yet"
          description="Add a TikTok Ads account and bind it to a free AdsPower profile."
          data-testid="ta-empty"
        >
          <template #actions>
            <UButton
              label="Add account"
              icon="i-lucide-plus"
              color="primary"
              data-testid="ta-empty-add"
              @click="addOpen = true"
            />
            <UButton
              label="Batch upload"
              icon="i-lucide-file-up"
              color="neutral"
              variant="outline"
              data-testid="ta-empty-batch"
              @click="batchOpen = true"
            />
          </template>
        </UEmpty>

        <div v-if="showTable" class="overflow-x-auto" data-testid="ta-table">
          <UTable
            v-model:expanded="expandedOrgs"
            :data="rows"
            :columns="columns"
            :loading="pending"
            loading-animation="carousel"
            class="shrink-0"
            :get-row-id="(account: TikTokAccount) => account.id"
            :ui="{
              base: 'border-separate border-spacing-0',
              thead: '[&>tr]:bg-elevated/50 [&>tr]:after:content-none',
              tbody: '[&>tr]:last:[&>td]:border-b-0',
              th: 'px-3 py-2 first:rounded-l-lg last:rounded-r-lg border-y border-default first:border-l last:border-r whitespace-nowrap',
              td: 'px-3 border-b border-default',
              separator: 'h-0'
            }"
          >
            <template #empty>
              {{ pending ? 'Loading accounts…' : 'No accounts match your search' }}
            </template>

            <!-- FEAT-059 — the Business Center orgs of the opened account (one `<tr>` per org inside this cell) -->
            <template #expanded="{ row }: { row: Row<TikTokAccount> }">
              <TiktokAccountsOrganizationRows
                :account="row.original"
                :state="orgsById[row.original.id]"
                :parent-errors="orgParentErrors"
                :parent-busy="orgParentBusy"
                :sync-blocked="syncBlockedReason(row.original)"
                :sync-starting="orgSyncStarting"
                :adv-create-blocked="advCreateBlockedReason(row.original)"
                :adv-create-asking="advCreateAsking"
                :adv-create-pending="advCreatePendingOrgs(row.original.id)"
                :adv-create-failed="advCreateFailedFor(row.original.id)"
                :tt-link-blocked="ttLinkBlockedReason(row.original)"
                :tt-link-asking="ttLinkAsking"
                :tt-link-pending="ttLinkPendingOrgs(row.original.id)"
                :tt-accounts="ttAccountsFor(row.original.id)"
                :tt-unlink-pending="ttUnlinkPendingFor(row.original.id)"
                :can-pay="canPay"
                :balance-blocked="balanceBlockedReason(row.original)"
                :balance-loading="orgBalanceLoadingFor(row.original.id)"
                @retry="loadOrgs(row.original.id, true)"
                @sync="org => onSync(row.original, org.orgId)"
                @advertisers="org => openAdvertisers(row.original, org)"
                @copy="org => copyText(org.orgId, 'BC org id copied')"
                @set-parent="payload => onSetOrgParent(row.original.id, payload)"
                @adv-create="org => onAskAdvCreate(row.original, org)"
                @tt-link="org => onAskTtLink(row.original, org)"
                @tt-accounts-retry="org => loadTtAccounts(row.original.id, org.orgId, true)"
                @tt-unlink="({ org, tt }) => onAskTtUnlink(row.original, org, tt)"
                @balance="org => onReloadOrgBalance(row.original, org)"
                @topup-created="patchTopup"
              />
            </template>
          </UTable>
        </div>

        <div
          v-if="!error"
          class="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-default pt-4 text-sm text-muted"
        >
          <span data-testid="ta-count">{{ rows.length }} accounts</span>
          <!-- FEAT-084 — THB total of the listed balances, always THB whatever the mode -->
          <span
            v-if="balanceTotal.any"
            class="flex flex-wrap items-baseline gap-x-2"
            data-testid="ta-balance-total"
            :data-thb="balanceTotal.thb"
          >
            <span class="font-medium text-highlighted tabular-nums">รวม {{ balanceTotal.approx ? '≈ ' : '' }}{{ formatThb(balanceTotal.thb) }}</span>
            <MoneySubLine :by-currency="balanceTotal.byCurrency" :unconverted="balanceTotal.unconverted" />
          </span>
        </div>
      </div>

      <TiktokAccountsAddModal v-model:open="addOpen" @created="refresh()" />
      <TiktokAccountsBatchModal v-model:open="batchOpen" @imported="refresh()" />
      <TiktokAccountsBulkPrefixModal
        v-if="isGod"
        v-model:open="bulkPrefixOpen"
        :account-ids="selectedList"
        @done="onBulkPrefixDone"
      />
      <TiktokAccountsEditModal
        v-model:open="editOpen"
        :account="editTarget"
        @updated="refresh()"
      />
      <TiktokAccountsDeleteModal
        v-model:open="deleteOpen"
        :account="deleteTarget"
        @deleted="onAccountDeleted"
      />
      <!-- FEAT-085 — cancel a job that still waits in the profile's queue (`pending` only) -->
      <UModal
        v-model:open="cancelJobOpen"
        title="ยกเลิกงานที่รอคิว?"
        :description="cancelJobTarget ? `${cancelJobTarget.account.label ?? cancelJobTarget.account.loginEmail} · ${runningJobBadgeText(cancelJobTarget.job)}` : ''"
        :dismissible="!cancelJobPosting"
        :ui="{ content: 'max-w-md' }"
        :content="cancelJobModalContent"
      >
        <template #body>
          <div class="flex flex-col gap-4">
            <p class="text-sm text-muted">
              งาน {{ cancelJobTarget ? runningJobReason(cancelJobTarget.job.type) : '' }} ยังไม่ได้เริ่ม — ยกเลิกแล้วจะถูกลบออกจากคิว
              และงานถัดไปของโปรไฟล์นี้จะได้เริ่มแทน
            </p>
            <div class="flex flex-wrap justify-end gap-2">
              <UButton
                label="ไม่ยกเลิก"
                color="neutral"
                variant="subtle"
                :disabled="cancelJobPosting"
                data-testid="ta-job-cancel-close"
                @click="cancelJobOpen = false"
              />
              <UButton
                label="ยกเลิกงาน"
                icon="i-lucide-x"
                color="error"
                :loading="cancelJobPosting"
                data-testid="ta-job-cancel-confirm"
                @click="runCancelJob"
              />
            </div>
          </div>
        </template>
      </UModal>
      <TiktokAccountsLoginModal
        v-model:open="loginOpen"
        :account-id="loginTarget?.id ?? null"
        :account-label="loginTarget?.label ?? loginTarget?.loginEmail ?? null"
        :job-id="loginJobId"
        @success="refreshAndFollowDiscovers()"
        @close="refreshAndFollowDiscovers()"
      />
      <TiktokAccountsAdvertisersSlideover
        v-model:open="advOpen"
        :account="advTarget"
        :bc-org-id="advOrgId"
        :org-name="advOrgName"
        @sync="onSync"
      />
      <TiktokAccountsFailureScreenshotModal
        v-model:open="failShotOpen"
        :account="failShotTarget"
      />
      <TiktokAccountsCardsModal
        v-model:open="cardsOpen"
        :account="cardsTarget"
      />
      <TiktokAccountsSubCreateModal
        v-model:open="subCreateOpen"
        :account="subCreateTarget"
        :suggest="subCreateSuggest"
        @created="onSubCreated"
      />
      <TiktokAccountsAdvCreateModal
        v-model:open="advCreateOpen"
        :account="advCreateTarget"
        :suggest="advCreateSuggest"
        @created="onAdvCreated"
      />
      <!-- FEAT-097 — auto-gen Sub BC + advertisers -->
      <TiktokAccountsAutogenModal
        v-model:open="autogenOpen"
        :account="autogenTarget"
        :suggest="autogenSuggest"
        @created="onAutogenCreated"
        @open-run="onAutogenOpenRun"
      />
      <TiktokAccountsAutogenPanel
        v-model:open="autogenPanelOpen"
        :account-label="autogenPanelLabel"
        :run="autogenPanelRun"
        :loading="autogenPanelLoading"
        :load-error="autogenPanelError"
        :action-busy="autogenActionBusy"
        @stop="onAutogenStop"
        @resume="onAutogenResume"
        @retry="onAutogenRetry"
        @retry-row="onAutogenRetryRow"
        @reload="onAutogenPanelReload"
      />
      <TiktokAccountsTtLinkModal
        v-model:open="ttLinkOpen"
        :account="ttLinkAccount"
        :org="ttLinkOrg"
        :initial="ttLinkInitial"
        :existing="ttLinkExisting"
        @nothing-found="onTtLinkNothingFound"
        @requested="onTtLinkRequested"
        @settled="onTtLinkSettled"
        @linked="onTtLinked"
      />
      <TiktokAccountsTtUnlinkModal
        v-model:open="ttUnlinkOpen"
        :account="ttUnlinkAccount"
        :org="ttUnlinkOrg"
        :tt="ttUnlinkTt"
        :follow="ttUnlinkFollow"
        @requested="(job: BcTtUnlinkAccepted) => onTtUnlinkOrdered(job.jobId)"
        @duplicate="onTtUnlinkOrdered"
      />
      <BrowserProfilesProxyModal
        v-model:open="proxyModalOpen"
        :profile="proxyTarget"
        @requested="onProxyRequested"
        @refresh="refresh()"
      />
      <TopupsPayModal
        v-model:open="modalOpen"
        :topup="payingTopup"
        :qr-image="qrImage"
        :busy="modalBusy"
        @confirm="onConfirmTopup"
        @cancel="onCancelTopup"
        @expired="onLeaseExpired"
      />
    </template>
  </UDashboardPanel>
</template>
