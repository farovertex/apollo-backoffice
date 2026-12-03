/**
 * FEAT-003 — `/tiktok-accounts` (apollo-api, functions 3.1 + 3.3 + delete from 3.2). Mirrors
 * mission-control/.ai/features/FEAT-003-tiktok-accounts/api-contract.md v1 ("Account view").
 * `password` is plaintext by human decision (2026-09-22): the BO masks it and never logs / screenshots it.
 * FEAT-004 (login flow, api-contract.md v1): the view gains `loginFailures`, `lastLoginError`, `openHumanTask`,
 * `runningJob`; `POST /tiktok-accounts/:id/login` answers 202 `LoginJobResponse` (named so it does not shadow auth.ts `LoginResponse`) or 409 `LoginConflictBody`.
 * FEAT-005 (discover advertisers, api-contract.md v1 §5): the view gains `bcOrgId`, `advertiserCount`,
 * `lastDiscoverAt`, `lastDiscoverError`; `runningJob.type` is `login | discover`, `trigger` may be `afterLogin`,
 * `step` may be a discover step; `POST /tiktok-accounts/:id/discover` answers 202 `DiscoverJobResponse`
 * (shared/types/advertisers.ts) or 409 `LoginConflictBody` (+ `jobType`).
 * FEAT-023 (batch upload + first login via mailbox, api-contract.md v1 §2–§5): the view gains `emailPassword`,
 * `pendingFirstLogin`, `firstLoginFail`, `firstLoginTries`; `POST /tiktok-accounts` takes `emailPassword` +
 * `pendingFirstLogin`; `POST /tiktok-accounts/batch` takes `BatchAccountsBody` and answers 201 `BatchAccountsResponse`.
 * `password` is the TikTok password, `emailPassword` the mailbox one — both plaintext in the account view only
 * (never logged, never screenshotted, never in a batch result row).
 * FEAT-028 (api-contract.md v1 §6/§7): a batch row may carry an optional `proxy` (the CSV's 4th column) and the
 * result gains the row status `stopped` + the top-level `stopped` count (the pool of free proxies ran dry).
 * FEAT-029 (api-contract.md v1 §4/§5): the view gains `launchingAds` + `launchingSince` (true while at least one
 * advertiser of the account is launching ads, system-written), and `GET /tiktok-accounts` takes the optional
 * query `launchingAds=1|true|0|false`.
 * FEAT-034 (api-contract.md v1 §4) — the balance moved fully to the account (`balanceAmount/Currency/At/Error`
 * are unchanged, now the only balance in the system) and the view gains `autoTopup` (`AccountAutoTopup`,
 * always an object, appended after `autoTopupDisabled`): system bookkeeping of the last auto top-up round
 * opened for this account. `GET /launch/targets` also carries the account balance now
 * (`shared/types/campaign-orders.ts`).
 * FEAT-036 (api-contract.md v1 §3/§4/§7) — optional `recoveryEmail` (the temp-mail address Microsoft's
 * identity/confirm page sends its security code to), inserted right after `emailPassword`; carried by
 * `POST /tiktok-accounts` and a batch row (key present only when non-empty), and by the new `PATCH
 * /tiktok-accounts/:id` (type only — no BO caller this round, prompt §3.4). `LoginError` gains
 * `mailboxIdentityCheck` (the mailbox driver could not pass account.live.com/identity/confirm).
 * FEAT-053 (api-contract.md v1 §2/§3) — the view gains `autoTopupChannel` (key 39, right after
 * `autoTopupDisabled`) and `PatchAccountBody` gains the same key as its sixth and only non-credential field
 * (GOD/Payment only: anybody else sending it gets 403, the whole request is refused).
 * FEAT-059 (api-contract.md v1 §7/§8) — one login may be admin of several Business Center orgs: the view gains
 * `organizationCount` (key 40, orgs with `missingSince null`), `runningJob` gains `bcOrgId` (key 8, the org a
 * discover job was scoped to — `null` = the whole login, and `null` for every non-discover job), and the new
 * `BcOrganization` / `OrganizationsResponse` mirror `GET /tiktok-accounts/:id/organizations`.
 * `PATCH /tiktok-accounts/:id/organizations/:orgId` takes `PatchOrganizationBody`.
 * TASK-bc-sub-create round 2 (brief `.ai/features/_queue/bc-sub-create-ui.prompt.md` "API contract") — three
 * routes behind the row action **สร้าง Sub BC**: `GET :id/bc-sub-create/suggest` (`BcSubCreateSuggest`),
 * `POST :id/bc-sub-create` (`BcSubCreateBody` → 202 `BcSubCreateJobResponse`, 409 `BcSubCreateConflictBody`) and
 * `GET :id/bc-sub-create/latest` (`BcSubCreateLatestResponse`). The job itself is `jobs.type = 'bcSubCreate'`;
 * nothing of it is stored on the account view (decision D3), the BO reads its state from `latest` only.
 * TASK-bc-adv-create round 2 (brief `.ai/features/_queue/bc-adv-create-ui.prompt.md` "API contract") — the same
 * three-route shape one level down, behind the **per-org** button **สร้างบัญชีโฆษณา** of the FEAT-059 drill-down:
 * (`JobType` also gained `bcAdvCreate` and `bcTtLink` — `runningJob.type` is the raw job type, so both can
 * reach the BO now that it starts those jobs itself.)
 * `GET :id/organizations/:orgId/bc-adv-create/suggest` (`BcAdvSuggest`),
 * `POST :id/organizations/:orgId/bc-adv-create` (`BcAdvCreateBody` → 202 `BcAdvCreateAccepted`, 409
 * `BcAdvConflictBody`) and `GET :id/organizations/:orgId/bc-adv-create/latest` (`BcAdvCreateLatestResponse`).
 * The job is `jobs.type = 'bcAdvCreate'` and, unlike the sub one, its state is per **org** — nothing of it is
 * stored on the account or the org view (decision D3); the new advertiser appears as a row through the per-org
 * discover the API chains after a proven create.
 * TASK-bc-tt-link round 2 (brief `.ai/features/_queue/bc-tt-link-ui.prompt.md` "สัญญา API") — the per-org button
 * **เพิ่มบัญชี TikTok**: `POST :id/organizations/:orgId/bc-tt-link` (no body → 202 `BcTtLinkAccepted`, 409
 * `BcTtLinkConflictBody`) issues an invitation **QR** inside the Business Center;
 * `GET :id/organizations/:orgId/bc-tt-link/latest` (`BcTtLinkLatestResponse`) carries the job + its `qrImage` and
 * the `linked` rows that appeared after a human scanned it, and
 * `GET :id/organizations/:orgId/tiktok-accounts?missing=false|all` (`BcTikTokAccountsResponse`) lists the TikTok
 * accounts (`BcTikTokAccount`, collection `bc_tiktok_accounts`) the BC has linked under that org. The job is
 * `jobs.type = 'bcTtLink'`; nothing of it is stored on the account or the org view. The second step reuses the
 * FEAT-059 per-org discover (`POST :id/discover { bcOrgId }`) — the system never links an account by itself.
 * FEAT-063 (api-contract.md v1) — the view gains `favorite` (key 41, right after `isActive`): `true` when **this
 * caller** (the admin reading the view) has starred the account, computed server-side from
 * `ADMINS.preferences.favoriteAccountIds`, never shared between admins. `PUT`/`DELETE /tiktok-accounts/:id/favorite`
 * toggle it (idempotent, no body) and answer `{ id, favorite }`.
 * FEAT-070 (api-contract.md v1 §1/§2/§6) — the view gains `workspaceName` (key 42, right after `workspaceId`:
 * `workspaces.name`, `null` when the workspace row is gone) and the embedded `browserProfile` grows from 4 to
 * **11** keys (`runState`, `provisionError`, `proxyId`, `proxyRef`, `proxy`, `proxyLastCheck`, `proxyUpdating` —
 * the same meaning as on `/browser-profiles/available` and `/proxies`), so the accounts page can show, check and
 * change the account's proxy from one list read.
 * FEAT-075 (api-contract.md v1 §1/§2/§3) — the auto top-up **rule** moves from the system settings to the account:
 * the view gains `autoTopupConfig` (key 44, right after `autoTopupChannel` and before `autoTopup`) with
 * `{ enabled, channel, cardId, minBalance, amount, card, updatedBy, updatedAt }`, and `PatchAccountBody` trades
 * `autoTopupChannel` (no longer accepted — sending it is a 400 unknown key) for the whole
 * `autoTopupConfig` block (`PatchAccountAutoTopupConfig`, always sent complete). The legacy view key
 * `autoTopupChannel` stays for one release (derived from the effective config) but nothing in the BO reads it
 * directly any more — go through `accountAutoTopupConfig()` / `accountAutoTopupChannel()` (`app/utils/topup.ts`).
 * FEAT-081 (api-contract.md v1 §1/§3) — `DELETE /tiktok-accounts/:id` is a **soft delete that always cascades**:
 * the old `?deleteProfile` query is gone (ignored by the API, never sent by the BO), the account's browser profile
 * is always deleted from AdsPower, and an account with `waiting|active` jobs answers **409**
 * `DeleteAccountConflict` (`reason: 'jobsRunning'` + `jobs: PendingAccountJob[]`) until the caller repeats the
 * request with `?force=1`. The account **view** is unchanged — a deleted account is simply never returned again.
 */
import type { ThbBlock } from './fx'

import type { AvailableProfileProxy, ProfileRunState, ProxyRef } from './browser-profiles'
import type { HumanTaskKind } from './human-tasks'
import type { ProxyLastCheck } from './proxies'
import type { PrefixRef } from './prefixes'
import type { TopupChannel, TopupView } from './topups'
import type { AccountAdGroupGuard, AdGroupGuardEffective, AdGroupGuardLayerBody } from './ad-group-guard'

export type SessionStatus = 'unknown' | 'loggedIn' | 'loggedOut' | 'needsHuman' | 'disabled'

/** Reason the last login job stopped (`tiktokAccounts.lastLoginError`); null after a success or a manual Login. */
export type LoginError
  = 'badCredentials' | 'captchaFailed' | 'otpExpired' | 'otpRejected' | 'deviceVerify' | 'blocked' | 'timeout' | 'unknown'
    /** FEAT-036 — the mailbox driver could not pass account.live.com/identity/confirm (no recovery email · no match · code late · code rejected) */
    | 'mailboxIdentityCheck'

/** Reason the last discover job stopped (`tiktokAccounts.lastDiscoverError`); null after a success. */
export type DiscoverError = 'notLoggedIn' | 'noOrgId' | 'listApiFailed' | 'timeout' | 'unknown'

/**
 * Live step of a job (`jobs.step`). Login steps are shown by the LoginModal while running; the discover steps
 * (`openingOverview` … `saving`) only appear on `runningJob.type === 'discover'`.
 */
export type JobStep
  = 'starting' | 'checking' | 'fillingForm' | 'solvingCaptcha' | 'waitingHuman' | 'enteringOtp' | 'finishing'
    | 'openingOverview' | 'openingAccounts' | 'fetchingPages' | 'saving'

/**
 * `afterLogin` = discover job enqueued automatically by a login success (FEAT-005).
 * `scheduler` = login job enqueued by the first-login scan (FEAT-023 §6), never by a click.
 */
export type JobTrigger
  = 'manual' | 'retry' | 'human' | 'afterLogin' | 'afterDiscover' | 'afterPublish' | 'scheduler' | 'scheduled'

/**
 * FEAT-023 — why the automatic first login gave up (`tiktokAccounts.firstLoginFail`); null while it may still run
 * or after a success. Shown in the "First login" column; the flag itself is never a label on the UI.
 */
export type FirstLoginFail = 'email_fail' | 'captcha_fail' | 'otp_fail' | 'other_fail'

/** FEAT-023 — attempts per failure kind (`tiktokAccounts.firstLoginTries`); zeros on rows created before the feature. */
export interface FirstLoginTries {
  email: number
  captcha: number
  otp: number
  other: number
}

/**
 * FEAT-034 §4 — auto top-up **bookkeeping** of one TikTok account; always present on the view (old rows read as
 * `{ lastTriggeredAt: null, lastRoundId: null }`). Written by the system only, when it opens an auto round for
 * this account; the configuration (enabled / minBalance / amount / cooldown) lives in the system settings
 * (FEAT-030, unchanged).
 */
export interface AccountAutoTopup {
  /** ISO | null — only set when a round was really created */
  lastTriggeredAt: string | null
  /** id of the round created last; null until then */
  lastRoundId: string | null
}

/**
 * FEAT-075 (api-contract §3) — the card an auto round of this account would use **right now**: `snapshot()` minus
 * `holderName` (no PAN, no CVV — those never leave the API). `null` when the channel is `qr`, when no card is
 * configured and none is usable, or when the configured card was removed.
 */
export interface AccountAutoTopupCard {
  cardId: string
  /** `visa` | `mastercard` | `amex` | `unknown` */
  brand: string
  last4: string
  /** `MM/YY` */
  expiry: string
}

/**
 * FEAT-075 (api-contract §1.1/§3) — the auto top-up **rule of one account**, always present on the view: a row
 * written before the feature reads as the whole block off (`channel` = the legacy `autoTopupChannel ?? 'qr'`).
 * Set from the Edit modal's section "เติมเงินอัตโนมัติ" by `PATCH /tiktok-accounts/:id` (GOD or an Admin of the
 * account's workspace — a Payment-only admin gets 403). `minBalance`/`amount` are integers in the account's own
 * `balanceCurrency`.
 */
export interface AccountAutoTopupConfig {
  /** `false` = the kpi job never opens an auto round for this account, whatever the system switch says */
  enabled: boolean
  /** `qr` or `card`; stored even while `enabled` is false so the values survive a switch-off */
  channel: TopupChannel
  /** `null` = the account's usable default card at round time (and always `null` on the `qr` channel) */
  cardId: string | null
  /** integer ≥ 0 — a balance strictly below this opens a round; `null` = not configured yet */
  minBalance: number | null
  /** integer ≥ the channel minimum of the account's currency; `null` = not configured yet */
  amount: number | null
  /** resolved by the API: the card an auto round would use now (`cardId`, else the usable default) */
  card: AccountAutoTopupCard | null
  /** admin id who last wrote the block; `null` on a row that was never configured */
  updatedBy: string | null
  /** ISO | null */
  updatedAt: string | null
}

/** Populated browser profile (subset of BROWSER_PROFILES); `null` on the account view if the profile row is gone. */
export interface AccountBrowserProfile {
  id: string
  name: string
  /** FEAT-024 — `null` while the profile row is only reserved (create job still running) or the create failed */
  providerProfileId: string | null
  groupName: string | null
  /** FEAT-070 — the profile row's provider-side lifecycle (same enum as 2.1) */
  runState: ProfileRunState
  /** FEAT-070 — why the last provider op failed; a failed `provider{setProxy}` job writes its text here */
  provisionError: string | null
  /** FEAT-070 — `proxies._id` chosen in the BO (2.3 / 2.13); null for a synced profile or none */
  proxyId: string | null
  /** FEAT-070 — joined from `proxies` by `proxyId` (never username/password); null when none or the row is gone */
  proxyRef: ProxyRef | null
  /** FEAT-070 — the provider snapshot (what AdsPower has); a synced profile may have this and no `proxyRef` */
  proxy: AvailableProfileProxy | null
  /** FEAT-070 — the proxy row's last connectivity check; null without `proxyRef` or when never checked */
  proxyLastCheck: ProxyLastCheck | null
  /** FEAT-070 — `true` while a `provider{setProxy}` job of this profile is `waiting|active` */
  proxyUpdating: boolean
}

/**
 * Open (not expired) human task of the account, as embedded in the account view.
 * FEAT-051: `kind` may also be `paymentOtp` (the bank's 3DS code of a card top-up) — the login modal only ever
 * reacts to `otp`, the payment code is asked for on the round itself (`/topups`).
 */
export interface OpenHumanTask {
  id: string
  kind: HumanTaskKind
  createdAt: string
  expiresAt: string
}

/**
 * Every `jobs.type` the API knows (`JobType` of `apollo-api/src/jobs/job.schema.ts`, same order). The account
 * view's `runningJob.type` is the **raw** job type (`toRunningJobView` passes `j.type` through), so any of
 * these can reach the BO — not only the three the view used to carry. Widened on the lead's decision
 * (TASK-bc-sub-create round 2) when the BO started a `bcSubCreate` job itself; a page that only reacts to
 * `login` / `discover` keeps working, it just has to name the other types instead of guessing.
 */
export type JobType
  = 'login' | 'discover' | 'build' | 'kpiFetch' | 'topup' | 'provider'
    | 'utmFetch' | 'postInfoWarmup' | 'optToggle' | 'budget' | 'campaignDelete' | 'bcSubCreate'
    | 'bcAdvCreate' | 'bcTtLink' | 'bcTtUnlink'

/**
 * FEAT-085 (api-contract §1) — job status of an open job. `pending` = in the browser profile's waiting list (the
 * dispatcher has not released it yet) · `waiting` = released, about to be claimed by a worker · `active` = running.
 */
export type OpenJobStatus = 'pending' | 'waiting' | 'active'

/** FEAT-085 — 0 = manual/human · 1 = chained (afterLogin, afterDiscover, afterPublish, retry) · 2 = scheduled */
export type JobPriority = 0 | 1 | 2

/** FEAT-085 (api-contract §5.1) — dispatcher class, derived from the type by the API */
export type JobClass = 'exclusive' | 'heavy' | 'light' | 'none'

/**
 * FEAT-085 — why the head of the profile's pending list is not released: `profile` = another job holds the
 * profile · `exclusive` = a login (exclusive job) runs or waits ahead · `seat` = the node has no free seat ·
 * `otherNode` = the profile is open/assigned on another node. `null` unless `status === 'pending'`.
 */
export type JobWaitingFor = 'profile' | 'exclusive' | 'seat' | 'otherNode'

/**
 * FEAT-085 (api-contract §1) — the queue fields every job view carries. `queuePosition` = number of `pending`
 * rows of the same profile ahead of this one (0 = head, shown as "ลำดับที่ 1"); `null` unless pending.
 */
export interface JobQueueFields {
  priority: JobPriority
  class: JobClass
  queuePosition: number | null
  waitingFor: JobWaitingFor | null
}

/** Job of the account that is `pending`, `waiting` or `active`, as embedded in the account view. */
export interface RunningJob extends JobQueueFields {
  id: string
  type: JobType
  status: OpenJobStatus
  step: JobStep | null
  trigger: JobTrigger
  startedAt: string | null
  /** FEAT-031 — WORKER_INSTANCE of the process running this job; `null` while `waiting` */
  workerInstance: string | null
  /**
   * FEAT-059 — `jobs.payload.bcOrgId` of a `discover` job: the single Business Center org this run fetches the
   * advertisers of. `null` = the whole login (today's behaviour) and `null` for every other job type.
   */
  bcOrgId: string | null
}

export interface TikTokAccount {
  id: string
  workspaceId: string
  /** FEAT-070 — `workspaces.name` of `workspaceId`; null when that workspace row no longer exists */
  workspaceName: string | null
  /**
   * FEAT-076 (api-contract §5.5) — key 43 of 44, right after `workspaceName`: the account's prefix (routing only,
   * never an access rule); `null` = no prefix. `status: 'archived'` = the prefix is no longer offered for new accounts.
   */
  prefix: PrefixRef | null
  browserProfileId: string
  browserProfile: AccountBrowserProfile | null
  label: string | null
  loginEmail: string
  /** TikTok Ads password */
  password: string
  /** mailbox password of `loginEmail`, used by the automatic first login; null on rows created before FEAT-023 */
  emailPassword: string | null
  /** FEAT-036 — temp-mail address Microsoft's identity/confirm page sends its security code to; null = none */
  recoveryEmail: string | null
  /** the scheduler signs this account in once (mailbox then TikTok); the API turns it off on success or on a final failure */
  pendingFirstLogin: boolean
  firstLoginFail: FirstLoginFail | null
  firstLoginTries: FirstLoginTries
  sessionStatus: SessionStatus
  isActive: boolean
  /** FEAT-063 — true ⇔ the caller (this admin) starred the account; per-admin, never per workspace/team */
  favorite: boolean
  /** ISO | null — set by the login job's "check first" step */
  lastSessionCheckAt: string | null
  /** ISO | null — set by a successful login job */
  lastLoginAt: string | null
  /** consecutive failed login jobs; 2 stops automatic retries until a human presses Login (reset to 0) */
  loginFailures: number
  lastLoginError: LoginError | null
  /** Business Center `org_id` read by the discover job; null until the first successful discover */
  bcOrgId: string | null
  /** Business Center name from the organizations API; null when unknown */
  bcOrgName: string | null
  /** BC cash balance (`query_payment_summary` `sum_cash_balance.total_amount`, a string as TikTok sends it); null until read */
  balanceAmount: string | null
  balanceCurrency: string | null
  /** ISO | null — when `balanceAmount` was read (or credited by a paid account-level round) */
  balanceAt: string | null
  /** why the last balance read failed (Thai, shown as-is); null after a success */
  balanceError: string | null
  /** FEAT-080 — `balanceAmount` at the latest rate; `null` for THB / unknown currency / no rate (types only, not rendered yet) */
  balanceThb: ThbBlock | null
  /**
   * BUG-125 (key 49, right after `balanceThb`) — `org_id` of the Business Center the four `balance*` fields above
   * belong to (the last **successful** read, of any BC of this login). Single-BC login = `bcOrgId`; `null` = not
   * known (a row read before BUG-125). On a multi-BC login (`organizationCount >= 2`) the BO never shows the
   * account-level number without naming this BC, and never uses it for a money decision — the per-BC balance is
   * `BcOrganization.balance*`. Optional for an API that predates the key (missing ⇒ read like `null`).
   */
  balanceOrgId?: string | null
  /** the account-level top-up round of this row (active, or the latest `notFound`); null when none */
  topup: TopupView | null
  /**
   * FEAT-029 — true while at least one advertiser of this account has `launchingAds: true`; recomputed by the
   * publish write and by every kpi round that turns an advertiser off. Optional for an older API.
   */
  launchingAds?: boolean
  /** ISO | null — when the account flag went false → true (cleared when it goes off) */
  launchingSince?: string | null
  /**
   * FEAT-030 §4 — `true` = the kpi job never opens an auto top-up round for any advertiser of this account.
   * **Read-only**: no endpoint body accepts it (a human sets it directly in Mongo) and the BO shows no control
   * for it. Optional for an API that predates the feature (missing ⇒ `false`).
   */
  autoTopupDisabled?: boolean
  /**
   * FEAT-053 (api-contract §3, key 39) — which channel the system uses when it opens an auto top-up round for
   * this account.
   *
   * FEAT-075: **legacy**. The API still sends it (derived from `autoTopupConfig.channel`) for one more release,
   * but no BO surface reads it any more and `PATCH` no longer accepts it. Read the channel through
   * `accountAutoTopupChannel()` (`app/utils/topup.ts`), which prefers `autoTopupConfig`.
   */
  autoTopupChannel?: TopupChannel
  /**
   * FEAT-075 (api-contract §3, key 44) — the account's own auto top-up rule (switch, channel, card, thresholds).
   * Always present on the new view. Readers still go through `accountAutoTopupConfig()` (`app/utils/topup.ts`) so
   * an API/stub that predates the feature (or a hand-written Mongo row) degrades to "everything off" instead of
   * throwing.
   */
  autoTopupConfig: AccountAutoTopupConfig
  /** FEAT-034 — system bookkeeping of the last auto top-up round opened for this account; always present */
  autoTopup: AccountAutoTopup
  /** advertisers of this account with `missingSince === null`; recomputed by every successful discover */
  advertiserCount: number
  /**
   * FEAT-059 — Business Center orgs of this login with `missingSince === null` (`bc_organizations`); `0` for an
   * account that was never discovered. `> 1` is what turns the BC org cell of `/tiktok-accounts` into a
   * drill-down; `<= 1` renders exactly as before the feature.
   */
  organizationCount: number
  /** ISO | null — time of the last discover attempt (success or failure) */
  lastDiscoverAt: string | null
  lastDiscoverError: DiscoverError | null
  openHumanTask: OpenHumanTask | null
  runningJob: RunningJob | null
  /**
   * FEAT-071 (api-contract §4, key 42) — summary of the newest screenshot a failed login / discover / topup job
   * left for this account (no request on page load: it rides on the list body); `null` = none (or all expired,
   * retention 30 days). History is not cleared by a later success.
   */
  failureScreenshot: FailureScreenshotView | null
  createdBy: string
  createdAt: string
  updatedAt: string
  /**
   * FEAT-086 (api-contract §4.2, appended) — the account's own ad group guard layer. Optional for the reader: an
   * API/stub that predates the feature reads as `inherit` (`accountAdGroupGuard()`, `app/utils/ad-group-guard.ts`).
   */
  adGroupGuard?: AccountAdGroupGuard
  /** FEAT-086 — the rule that applies to this account today (account → workspace[currency]), `source` = layer */
  adGroupGuardEffective?: AdGroupGuardEffective
}

/** FEAT-071 — job types that keep a failure screenshot */
export type FailureScreenshotJobType = 'login' | 'discover' | 'topup'

/** FEAT-071 — type label shown on the badge / tooltip of a failure screenshot */
export const FAILURE_SCREENSHOT_TYPE_LABEL: Record<FailureScreenshotJobType, string> = {
  login: 'Login',
  discover: 'Sync',
  topup: 'Top up'
}

/** FEAT-071 — one failed job's screenshot, summary only (`at` = ISO) */
export interface FailureScreenshotView {
  jobId: string
  jobType: FailureScreenshotJobType
  stage: string | null
  error: string
  at: string
}

/** FEAT-071 — `GET /tiktok-accounts/:id/failure-screenshots` 200 body, newest first */
export interface FailureScreenshotsResponse {
  count: number
  screenshots: FailureScreenshotView[]
}

/** FEAT-071 — `GET /tiktok-accounts/:id/failure-screenshots/:jobId` 200: presigned URL (15 min) or inline bytes */
export interface FailureScreenshotImageUrl {
  mimeType: string
  url: string
  /** ISO */
  expiresAt: string
}
export interface FailureScreenshotImageInline {
  mimeType: string
  base64: string
}
export type FailureScreenshotImage = FailureScreenshotImageUrl | FailureScreenshotImageInline

export function isFailureScreenshotUrl(img: FailureScreenshotImage): img is FailureScreenshotImageUrl {
  return 'url' in img
}

/**
 * FEAT-059 — who wrote `BcOrganization.parentOrgId`: `auto` = the discover rule (one `multiTierType 1` root and
 * the same `creatorId`), `human` = a `PATCH …/organizations/:orgId` (never overwritten by a later discover),
 * `null` = nobody could decide yet (the row is a root, or its parent is unknown).
 */
export type BcOrgParentSource = 'auto' | 'human'

/**
 * FEAT-059 (api-contract.md v1 §7 "OrganizationView", 24 keys in this order) — one Business Center org of one
 * login, as returned by `GET /tiktok-accounts/:id/organizations`. Raw TikTok ints/strings are kept as-is;
 * `isRoot` is computed by the API (`orgId === account.bcOrgId`) and never stored.
 */
export interface BcOrganization {
  id: string
  tiktokAccountId: string
  workspaceId: string
  /** TikTok `organizations[].id` (= `org_id`), unique per login */
  orgId: string
  name: string | null
  /** `null` = root **or** unknown parent — read it together with `parentSource` and `isRoot` */
  parentOrgId: string | null
  parentSource: BcOrgParentSource | null
  /**
   * `orgId === tiktokAccounts.bcOrgId` — the login's root org. BUG-125: on a multi-BC login it is **not** the BC
   * a top-up goes to by default any more (the admin names the BC, `bcOrgId` of the request)
   */
  isRoot: boolean
  /** raw `multi_tier_type` (1 = root of a multi-tier BC) */
  multiTierType: number | null
  organizationType: number | null
  status: number | null
  currency: string | null
  creatorId: string | null
  verified: boolean | null
  /** raw `pass_two_step_verify` */
  passTwoStepVerify: boolean | null
  role: number | null
  timezone: string | null
  /** 0-based position in the last `organizations` response */
  bcOrder: number
  /** advertisers of this org with `missingSince === null` */
  advertiserCount: number
  /** ISO | null — per org: when this org's advertisers were last fetched (success or failure) */
  lastDiscoverAt: string | null
  lastDiscoverError: DiscoverError | null
  /** ISO | null — the org was not in the last successful `organizations` response (never deleted) */
  missingSince: string | null
  /**
   * BUG-125 (keys 21–24, right after `missingSince`, 28 keys) — **this BC's own** balance: the last read of this
   * org's wallet (a string as TikTok sends it). All four `null` = no read of this BC yet → the API refuses a
   * top-up of it (`ยังไม่รู้สกุลเงินของบัญชีนี้ — กด Sync ก่อน`) and the BO blocks before the request. On a multi-BC
   * login these are what the BO shows per BC and what decides the currency of a round of that BC. Optional for an
   * API that predates the keys (missing ⇒ `null`).
   */
  balanceAmount?: string | null
  balanceCurrency?: string | null
  /** ISO | null */
  balanceAt?: string | null
  /** why the last read of this BC failed (Thai, shown as-is); null after a success */
  balanceError?: string | null
  createdAt: string
  updatedAt: string
}

/**
 * BUG-125 — optional body of `POST /topups/accounts/:id/balance`: read the balance of **one** BC of the login.
 * Omitted (no body at all, byte for byte the old request) = the account's own BC (`bcOrgId`). 404 `ไม่พบ org` /
 * 409 `reason: 'bcOrgMissing'` are shown with the API's own text.
 */
export interface AccountBalanceBody {
  bcOrgId: string
}

/** FEAT-059 — `GET /tiktok-accounts/:id/organizations` 200 body (not paginated; root first, see the contract). */
export interface OrganizationsResponse {
  count: number
  organizations: BcOrganization[]
}

/**
 * FEAT-059 (BO) — the org drill-down state of **one** account row: the page owns the request and the cache
 * (one GET per account per page lifetime), `TiktokAccountsOrganizationRows` only renders it. Same shape as
 * `BannedCampaignsState` of `/reports/banned`. `data` survives a reload so a re-read never blanks the rows.
 */
export interface OrganizationsState {
  pending: boolean
  error: string | null
  data: BcOrganization[] | null
}

/**
 * FEAT-059 — `PATCH /tiktok-accounts/:id/organizations/:orgId` body: the human sets (or clears) the parent of an
 * org the rule could not decide. The write always stamps `parentSource: 'human'`. 200 answers the org view;
 * 404 `ไม่พบ org`, 409 `root ตั้งแม่ไม่ได้` / `org แม่ต้องเป็น root` are shown inline as the API sends them.
 */
export interface PatchOrganizationBody {
  parentOrgId: string | null
}

/**
 * FEAT-059 — optional body of `POST /tiktok-accounts/:id/discover`: sync the advertisers of **one** org.
 * The account-level Sync keeps sending **no body at all** (not `{}`).
 */
export interface DiscoverOrgBody {
  bcOrgId: string
}

/**
 * TASK-bc-sub-create — currency of a new sub Business Center. Only these two (decision D2); the timezone is
 * fixed to Asia/Bangkok and is therefore not a field of the body at all.
 */
export type BcSubCurrency = 'THB' | 'USD'

/**
 * TASK-bc-sub-create — why a sub BC cannot be created right now. `suggest.reason` and the 409 body share the
 * set; `nameTaken` is a POST-only answer (the typed name collides) and `exhausted` means `001`…`999` are used.
 * Human texts: `app/utils/bc-sub-create.ts` (`bcSubCreateReasonText`).
 */
export type BcSubCreateReason
  = 'noOrgId' | 'noProfile' | 'inactive' | 'duplicate' | 'exhausted' | 'nameTaken'

/**
 * TASK-bc-sub-create — `GET /tiktok-accounts/:id/bc-sub-create/suggest` 200 body. `name` is `<bcOrgName> NNN`
 * with the lowest unused 3-digit number (`''` when the login was never synced, i.e. `reason: 'noOrgId'`),
 * `taken` lists the `<bcOrgName> NNN` names that are already used (sorted) — the modal turns a typed name that
 * is in this list into an inline error without asking the API.
 */
export interface BcSubCreateSuggest {
  name: string
  currency: BcSubCurrency
  /** name of the root Business Center the sub is created under; `null` = never synced */
  bcOrgName: string | null
  taken: string[]
  canCreate: boolean
  reason: BcSubCreateReason | null
}

/** TASK-bc-sub-create — `POST /tiktok-accounts/:id/bc-sub-create` body (the API trims + collapses whitespace). */
export interface BcSubCreateBody {
  name: string
  currency: BcSubCurrency
}

/** TASK-bc-sub-create — `POST /tiktok-accounts/:id/bc-sub-create` 202 body (`name` as the API normalised it). */
export interface BcSubCreateJobResponse {
  jobId: string
  name: string
  currency: BcSubCurrency
}

/** TASK-bc-sub-create — 409 body of the POST: the API's own Thai text plus the machine-readable reason. */
export interface BcSubCreateConflictBody {
  error: string
  reason: BcSubCreateReason
}

/**
 * TASK-bc-sub-create — proof of a finished create (`jobs.payload.bcSubCreate.result`): `null` for a dry run and
 * for every failed round. `apiPath` is a path only (no query, no body — AGENTS.md §5).
 */
export interface BcSubCreateResult {
  orgId: string | null
  name: string
  currency: string | null
  timezone: string | null
  apiPath: string | null
}

/** TASK-bc-sub-create — status of the `bcSubCreate` job (`jobs.status`); the BO polls until a terminal one. */
export type BcSubCreateJobStatus = 'pending' | 'waiting' | 'active' | 'completed' | 'failed' | 'cancelled'

/**
 * TASK-bc-sub-create — one `bcSubCreate` job as `GET …/bc-sub-create/latest` returns it. `lastLog` is the
 * message of the last `error` log entry when the job failed, else the last entry (already redacted by the API).
 */
export interface BcSubCreateJobView {
  id: string
  status: BcSubCreateJobStatus
  error: string | null
  step: string | null
  name: string
  currency: string
  dryRun: boolean
  result: BcSubCreateResult | null
  lastLog: string | null
  createdAt: string
  finishedAt: string | null
}

/** TASK-bc-sub-create — `GET /tiktok-accounts/:id/bc-sub-create/latest` 200 body; `job: null` = never ran. */
export interface BcSubCreateLatestResponse {
  job: BcSubCreateJobView | null
}

/**
 * TASK-bc-adv-create — why an advertiser (ad account) cannot be created under an org right now. `suggest.reason`
 * and the 409 body of the POST share the set, except `noOrg`: an org that is not this account's is a **404**
 * `{ error: 'ไม่พบ org' }` on suggest **and** on the POST (verified against the API), so `noOrg` never arrives as
 * a `reason` — the key only carries the 404's fallback text. `nameTaken` is POST-only (the typed name collides)
 * and `exhausted` means `001`…`999` of this org's name are all used. Human texts: `app/utils/bc-adv-create.ts`.
 */
export type BcAdvConflictReason
  = 'noOrg' | 'orgMissing' | 'noOrgName' | 'noProfile' | 'inactive' | 'duplicate' | 'exhausted' | 'nameTaken'

/**
 * TASK-bc-adv-create — `GET /tiktok-accounts/:id/organizations/:orgId/bc-adv-create/suggest` 200 body. `name` is
 * `<orgName> NNN` with the lowest unused 3-digit number (`''` when the org row carries no name, i.e.
 * `reason: 'noOrgName'`), `taken` lists the `<orgName> NNN` names already used by an advertiser of this org or by
 * a queued/running/completed `bcAdvCreate` job of it (sorted) — the modal turns a typed name that is in this list
 * into an inline error without asking the API. The timezone is fixed (decision D2) and sent for display only.
 */
export interface BcAdvSuggest {
  name: string
  /** `bc_organizations.orgId` the advertiser is created under (echo of the path parameter) */
  orgId: string
  /** name of that org; `null` = the row has no name yet (`reason: 'noOrgName'`) */
  orgName: string | null
  /** always `Asia/Bangkok` this round — a hint in the modal, never a field */
  timezone: string
  taken: string[]
  canCreate: boolean
  reason: BcAdvConflictReason | null
}

/**
 * TASK-bc-adv-create — `POST /tiktok-accounts/:id/organizations/:orgId/bc-adv-create` body. Only the name: the
 * server decides `timezone`, `dryRun` and `chainDiscover` and answers 400 when any of them is sent (D2).
 */
export interface BcAdvCreateBody {
  name: string
}

/** TASK-bc-adv-create — 202 body of the POST (`name` as the API normalised it, `orgId` echoed back). */
export interface BcAdvCreateAccepted {
  jobId: string
  name: string
  orgId: string
}

/** TASK-bc-adv-create — 409 body of the POST: the API's own Thai text plus the machine-readable reason. */
export interface BcAdvConflictBody {
  error: string
  reason: BcAdvConflictReason
}

/**
 * TASK-bc-adv-create — proof of a finished create (`jobs.payload.bcAdvCreate.result`): `null` for a dry run and
 * for every failed round. `apiPath` is a path only (no query, no body — AGENTS.md §5).
 */
export interface BcAdvCreateResult {
  advertiserId: string | null
  name: string
  timezone: string | null
  apiPath: string | null
}

/** TASK-bc-adv-create — status of the `bcAdvCreate` job (`jobs.status`); the BO polls until a terminal one. */
export type BcAdvCreateJobStatus = 'pending' | 'waiting' | 'active' | 'completed' | 'failed' | 'cancelled'

/**
 * TASK-bc-adv-create — one `bcAdvCreate` job as `GET …/organizations/:orgId/bc-adv-create/latest` returns it
 * (the latest job **of that org**, any status). `lastLog` is the message of the last `error` log entry when the
 * job failed, else the last entry (already redacted by the API).
 */
export interface BcAdvCreateJob {
  id: string
  status: BcAdvCreateJobStatus
  error: string | null
  step: string | null
  orgId: string
  name: string
  timezone: string
  dryRun: boolean
  result: BcAdvCreateResult | null
  lastLog: string | null
  createdAt: string
  finishedAt: string | null
}

/** TASK-bc-adv-create — `GET …/organizations/:orgId/bc-adv-create/latest` 200 body; `job: null` = never ran. */
export interface BcAdvCreateLatestResponse {
  job: BcAdvCreateJob | null
}

/**
 * TASK-bc-tt-link — why "เพิ่มบัญชี TikTok" (issue a QR under one Business Center org) cannot be ordered right
 * now. Same shape as `BcAdvConflictReason` and the same exception: `noOrg` is a **404** `{ error: 'ไม่พบ org' }`
 * on the POST and on `GET …/tiktok-accounts`, never a 409 `reason`, so the key only carries the 404's fallback
 * text. Checked in this order by the API's `preflight()`: `orgMissing` → `noProfile` → `inactive` → `duplicate`
 * (FEAT-085: `running` / `needsHuman` are gone). Human texts: `app/utils/bc-tt-link.ts` (copied from the API's `BC_TT_LINK_CONFLICT`).
 */
export type BcTtLinkConflictReason
  = 'noOrg' | 'orgMissing' | 'noProfile' | 'inactive' | 'unlinkRunning' | 'duplicate'

/** TASK-bc-tt-link — 202 body of `POST …/organizations/:orgId/bc-tt-link` (no request body at all). */
export interface BcTtLinkAccepted {
  jobId: string
  orgId: string
}

/** TASK-bc-tt-link — 409 body of that POST: the API's own Thai text plus the machine-readable reason. */
export interface BcTtLinkConflictBody {
  error: string
  reason: BcTtLinkConflictReason
  /** FEAT-098 — only on `unlinkRunning`: the open `bcTtUnlink` job of this org that blocks a new QR */
  jobId?: string
  status?: string
  assetIdLast4?: string
}

/**
 * TASK-bc-tt-link — proof of a `bcTtLink` job that reached the QR screen (`jobs.payload.bcTtLink.result`);
 * `null` while the job is still `waiting` / `active` and on a failure before the QR was visible.
 * `qrImage` is a `data:image/png;base64,…` URL of the **invitation** QR (public: anybody who scans it links their
 * TikTok account into this BC — shown to an admin only, never logged, never screenshotted into a report).
 * `scanned` / `adPostingSelected` are the job's own bookkeeping; `assetsBefore` = how many TikTok accounts the BC
 * saw **before** the QR was issued.
 */
export interface BcTtLinkResult {
  qrImage: string | null
  qrText: string | null
  scanned: boolean
  adPostingSelected: boolean
  assetsBefore: number | null
}

/** TASK-bc-tt-link — status of the `bcTtLink` job (`jobs.status`); the BO polls until a terminal one. */
export type BcTtLinkJobStatus = 'pending' | 'waiting' | 'active' | 'completed' | 'failed' | 'cancelled'

/**
 * TASK-bc-tt-link — the latest `bcTtLink` job **of one org** as `GET …/bc-tt-link/latest` returns it (any
 * status). `error` is a code (`tabMissing` | `addButtonMissing` | `stepStuck` | `qrMissing` |
 * `permissionNotSelected` | `gate` | `notLoggedIn` | `profile locked` | …) and `lastLog` the Thai line that
 * explains it (already redacted by the API). `permission` is `adPosting` this round.
 */
export interface BcTtLinkJob {
  id: string
  status: BcTtLinkJobStatus
  error: string | null
  step: string | null
  orgId: string
  permission: string
  result: BcTtLinkResult | null
  lastLog: string | null
  createdAt: string
  finishedAt: string | null
}

/**
 * TASK-bc-tt-link — one row of `bc_tiktok_accounts`: a **TikTok account used to post clips / publish ads** that
 * the Business Center has linked, per org (asset type 8). Not to be confused with `TikTokAccount`, which is the
 * BC **login** this page lists. Written by discover only, so a row appears after the admin scanned the QR and
 * somebody pressed Sync. `roles` are TikTok's permission codes (5011 = "แสดงเป็นโฆษณาเท่านั้น") and
 * `relationStatus` 1 = "เชื่อมโยงอยู่" — texts in `app/utils/bc-tt-link.ts`.
 */
export interface BcTikTokAccount {
  id: string
  orgId: string
  assetId: string
  name: string | null
  username: string | null
  avatar: string | null
  roles: number[]
  relationStatus: number | null
  relationType: number | null
  ownerName: string | null
  ownerType: number | null
  verifiedStatus: number | null
  accountStatus: number | null
  canShare: boolean | null
  bcOrder: number
  firstSeenAt: string
  lastSeenAt: string
  missingSince: string | null
  createdAt: string
  updatedAt: string
  /** FEAT-098 — linked into this org itself and positively identified as such; fail-closed on the API */
  canUnlink: boolean
  /** FEAT-098 — the `pending` / `waiting` / `active` `bcTtUnlink` job of this asset, `null` when none */
  openUnlinkJobId: string | null
}

/**
 * FEAT-098 (contract "Changes to the existing bc-tt-link routes") — where else a scanned account is linked, as far
 * as **this system** has synced it (spec A7). `count` includes workspaces the caller can't access; `orgs` names only
 * the ones it can, so `count - orgs.length` is the "และอีก N org" of the warning.
 */
export interface BcTtLinkedElsewhere {
  count: number
  orgs: { name: string | null, orgIdLast4: string }[]
  lastSeenAt: string | null
}

/** FEAT-098 — a `linked` row of `bc-tt-link/latest`; the list route's rows do not carry `linkedElsewhere`. */
export interface BcTtLinkedAccount extends BcTikTokAccount {
  linkedElsewhere: BcTtLinkedElsewhere
}

/** FEAT-098 — one open `bcTtUnlink` job of the org; while any exists a QR must not be scanned. */
export interface BcTtLinkUnlinking {
  assetId: string
  name: string | null
  username: string | null
  jobId: string
  status: string
}

/**
 * TASK-bc-tt-link — `GET …/organizations/:orgId/bc-tt-link/latest` 200 body. `job: null` = no QR was ever
 * ordered for this org. `linked` = the TikTok accounts that appeared **after** that job issued its QR (so:
 * somebody scanned it and a discover ran) — empty until then, which is exactly what "สแกนแล้ว ตรวจสอบ" waits for.
 */
export interface BcTtLinkLatestResponse {
  job: BcTtLinkJob | null
  linked: BcTtLinkedAccount[]
  /** FEAT-098 — present even when `job` is null */
  unlinking: BcTtLinkUnlinking[]
  /** FEAT-098 AC-26 — an unlink with outcome `unlinked` finished after `job.createdAt`, so this QR and its `linked` are not reused */
  qrStale: boolean
}

/**
 * FEAT-098 — **unlink** one TikTok account from one org: `POST …/tiktok-accounts/:assetId/unlink` (no body → 202
 * `BcTtUnlinkAccepted`, 404/409 `BcTtUnlinkConflictBody`) orders a `bcTtUnlink` job which clicks through the real
 * Business Center page and proves the result from the asset list; `GET …/unlink/latest` follows it. Texts of every
 * code: `app/utils/bc-tt-unlink.ts`.
 */
export type BcTtUnlinkConflictReason
  = 'noOrg' | 'noAsset' | 'orgMissing' | 'assetMissing' | 'notOwned' | 'noProfile' | 'inactive' | 'duplicate'

export interface BcTtUnlinkAccepted {
  jobId: string
  orgId: string
  assetId: string
}

export interface BcTtUnlinkConflictBody {
  error: string
  reason: BcTtUnlinkConflictReason
  /** only on `duplicate`: the job already open for this asset */
  jobId?: string
  status?: string
  queuePosition?: number | null
}

export type BcTtUnlinkOutcome = 'unlinked' | 'alreadyGone' | 'dryRun'

export interface BcTtUnlinkResult {
  outcome: BcTtUnlinkOutcome
  assetsBefore: number | null
  assetsAfter: number | null
  proofMs: number | null
  /** the page's own POST, evidence only: it never decides success */
  deleteApiCode: number | null
  /** the per-org discover submitted after success; `null` for a dry run or when submitting failed */
  resyncJobId: string | null
}

/** FEAT-098 — newest job of this account + org + asset, any status; `result` is null until it finishes. */
export interface BcTtUnlinkJob extends JobQueueFields {
  id: string
  status: BcTtLinkJobStatus
  error: string | null
  step: string | null
  orgId: string
  assetId: string
  result: BcTtUnlinkResult | null
  lastLog: string | null
  createdAt: string
  finishedAt: string | null
}

export interface BcTtUnlinkLatestResponse {
  job: BcTtUnlinkJob | null
}

/**
 * FEAT-098 — what the page knows about the unlink of one account + org + asset, kept after the job ended so the
 * modal can show the outcome. `job: null` = accepted, first `latest` not read yet. `error` = `latest` answered 404,
 * so there is nothing left to follow.
 */
export interface BcTtUnlinkFollow {
  jobId: string
  job: BcTtUnlinkJob | null
  error: string | null
}

/** TASK-bc-tt-link — `missing` query of `GET …/organizations/:orgId/tiktok-accounts` (default `false`). */
export type BcTikTokAccountsMissing = 'false' | 'all'

/** TASK-bc-tt-link — `GET …/organizations/:orgId/tiktok-accounts` 200 body, sorted by `bcOrder`. */
export interface BcTikTokAccountsResponse {
  accounts: BcTikTokAccount[]
}

/**
 * TASK-bc-tt-link (BO) — the linked-TikTok-accounts state of **one org** of the drill-down: the page owns the
 * request and the cache (one GET per org per page lifetime, re-read when a discover of that account ends or a
 * scan was just confirmed), `TiktokAccountsOrganizationRows` only renders the chip + its popover. Same shape as
 * `OrganizationsState`, so `data` survives a re-read and the chip never blanks.
 */
export interface BcTikTokAccountsState {
  pending: boolean
  error: string | null
  data: BcTikTokAccount[] | null
}

/**
 * FEAT-029 §5 — `launchingAds` query of `GET /tiktok-accounts`: `1` → only accounts that are launching ads,
 * `0` → only the others, omitted → every account (today's behaviour).
 */
export type AccountsLaunchingFilter = '1' | '0'

/** `GET /tiktok-accounts` 200 body (sorted `createdAt` desc, no pagination). */
export interface AccountsResponse {
  count: number
  accounts: TikTokAccount[]
}

/** `POST /tiktok-accounts` body (`createTikTokAccountSchema`). `label` omitted or empty → null. */
export interface CreateAccountBody {
  loginEmail: string
  /** TikTok Ads password */
  password: string
  /** FEAT-023 — mailbox password, required */
  emailPassword: string
  browserProfileId: string
  label?: string
  /** FEAT-023 — omitted = true on the API side; the BO always sends it so the checkbox is the only source */
  pendingFirstLogin?: boolean
  /** FEAT-036 — present only when the Add modal field is filled (trimmed, lowercased); omitted = null on the account */
  recoveryEmail?: string
  /**
   * FEAT-076 (§5.2) — optional at the API (A1), **always sent by the Add modal** (the pick is required there).
   * Admin not managing it → 403 `คุณไม่ได้ดูแล prefix นี้`; archived / unknown → 404 `ไม่พบ prefix`.
   */
  prefixId?: string
}

/** FEAT-023 — one CSV line of `POST /tiktok-accounts/batch`; `label` is always null for imported rows. */
export interface BatchAccountRow {
  loginEmail: string
  emailPassword: string
  password: string
  /**
   * FEAT-028 §6/§7 — present **only** when the CSV had the 4th `proxy` column: `''` (empty cell) = auto-select a
   * free proxy for that row, a `type://[user:pass@]host:port` URL = create-or-reuse that proxy. The key is absent
   * for a 3-column file, which means "use the caller's Default settings mode" (AS-3). No client-side URL check.
   */
  proxy?: string
  /**
   * FEAT-036 §7 — present **only** when the CSV had the 5th `recovery_email` column and the cell was non-empty
   * (trimmed, lowercased); an empty cell or a 3/4-column file sends no key, which means `recoveryEmail: null` on
   * the account. The BO parser refuses a malformed value before any request.
   */
  recoveryEmail?: string
}

/** FEAT-023 — `POST /tiktok-accounts/batch` body (§5): 1..1000 rows, one flag for the whole file. */
export interface BatchAccountsBody {
  pendingFirstLogin: boolean
  /** FEAT-076 (§5.2) — top-level, one prefix for the whole file; the gate runs once before any row */
  prefixId?: string
  rows: BatchAccountRow[]
}

/**
 * FEAT-023 — result of one batch row. `skip` = the email already exists in the file or in the workspace
 * (`error: 'duplicate'`), `fail` = profile create / bind failed. Never carries a password.
 * FEAT-028 §6 — `stopped` = the row was never processed because an earlier row exhausted the free-proxy pool
 * (`error: 'stopped: no proxy available'`); nothing was created for it, re-uploading the file continues there.
 */
export interface BatchRowResult {
  loginEmail: string
  status: 'ok' | 'skip' | 'fail' | 'stopped'
  id?: string
  error?: string
}

/** FEAT-023 — `POST /tiktok-accounts/batch` 201 body (§5). No login is enqueued by this call. */
export interface BatchAccountsResponse {
  ok: number
  skip: number
  fail: number
  /** FEAT-028 §6 — rows left unprocessed after the free-proxy pool ran dry; always present, `0` when none */
  stopped: number
  rows: BatchRowResult[]
}

/**
 * `POST /tiktok-accounts/:id/login` 202 body. FEAT-085 — `reused: true` = a `pending`/`waiting` login (or discover
 * of the same scope) of this account already existed and its id came back instead of a new row.
 */
export interface LoginJobResponse {
  jobId: string
  reused?: boolean
}

/**
 * FEAT-085 (api-contract §3) — the complete set of 409 `reason` codes after the dispatcher (busy codes such as
 * `jobRunning` / `buildInProgress` / `running` / `needsHuman` / `fetching` / `pending` are gone).
 */
export type JobConflictReason
  = 'duplicate' | 'inactive' | 'accountDeleted' | 'banned' | 'notLoggedIn' | 'profileProvisioning'
    | 'notDiscovered' | 'noBcOrg' | 'roundOpen' | 'invalidState' | 'notCancellable' | 'deleting'

/**
 * FEAT-085 (api-contract §3) — 409 `duplicate`: a job for the same target is already pending/waiting/active.
 * `queuePosition` is null unless that job is `pending`.
 */
export interface DuplicateConflictBody {
  error: string
  reason: 'duplicate'
  jobId: string
  status: OpenJobStatus
  queuePosition: number | null
}

/**
 * `POST /tiktok-accounts/:id/login` and `…/discover` 409 body. FEAT-085: no busy 409 any more (a pending/waiting
 * job is answered with 202 `reused`), only `inactive` / `accountDeleted` / `profileProvisioning`. `jobId` /
 * `humanTaskId` are kept optional for an API that has not been upgraded yet.
 */
export interface LoginConflictBody {
  error: string
  reason?: 'inactive' | 'accountDeleted' | 'profileProvisioning' | 'duplicate'
  jobId?: string
  jobType?: 'login' | 'discover'
  humanTaskId?: string
}

/** FEAT-085 (api-contract §4) — `POST /jobs/:id/cancel` 200 body. */
export interface CancelJobResponse {
  job: JobQueueFields & {
    id: string
    type: JobType
    status: 'cancelled'
    error: string | null
    tiktokAccountId: string | null
    browserProfileId: string | null
    createdAt: string
    finishedAt: string | null
  }
}

/** FEAT-085 — 409 of `POST /jobs/:id/cancel`: the job is active or finished. */
export interface CancelJobConflict {
  error: string
  reason: 'notCancellable'
  status: string
}

/**
 * FEAT-075 (api-contract §2) — the `autoTopupConfig` key of `PATCH /tiktok-accounts/:id`: the block is always
 * sent **whole** (a partial block is a 400), and only when it differs from the row's effective config. `cardId` is
 * `null` on the `qr` channel and may be `null` on the `card` channel when the account has exactly one usable card
 * (the worker then resolves the usable default at round time). `minBalance`/`amount` are `null` while the admin
 * left the inputs empty — allowed with `enabled: false`, a 400 with `enabled: true`.
 */
export interface PatchAccountAutoTopupConfig {
  enabled: boolean
  channel: TopupChannel
  cardId: string | null
  minBalance: number | null
  amount: number | null
}

/**
 * `PATCH /tiktok-accounts/:id` body (`.strict()`, every key optional, at least one required). Sent by the Edit
 * modal (`TiktokAccountsEditModal`, 2026-10-12 human request) with **only the keys the user changed**. Exactly
 * these seven fields are editable (FEAT-076 added `prefixId`); anything else (profile, flags) is 400 on the API.
 * FEAT-036 history: the body used to carry `recoveryEmail` alone (a string sets it, `null` clears it — unchanged).
 * TASK-account-label (2026-10-14): `label` joined the editable keys — trimmed ≤ 100, `''`/`null` clears it.
 * FEAT-053 history: the sixth key used to be `autoTopupChannel` (GOD/Payment only).
 * FEAT-075: that key is **gone** (the API answers 400 `ไม่รู้จัก field "autoTopupChannel"`); the sixth key is now
 * `autoTopupConfig`, writable by GOD or an Admin of the account's workspace (Payment-only → 403).
 */
export interface PatchAccountBody {
  /** trimmed ≤ 100; `''` or `null` clears it (response `label: null`) */
  label?: string | null
  loginEmail?: string
  /** mailbox password */
  emailPassword?: string
  recoveryEmail?: string | null
  /** TikTok Ads password */
  password?: string
  /**
   * FEAT-075 (api-contract §2) — the whole auto top-up block of the account. The API answers 403 (role),
   * 409 (currency unknown), 503 (no card key) or 400 (validation / card gates) and the BO shows that text as-is;
   * on a failure **nothing** of the request is written, so the modal just stays open.
   */
  autoTopupConfig?: PatchAccountAutoTopupConfig
  /**
   * FEAT-076 (§5.2) — the 7th key: sent only when the Edit modal's Prefix select changed; `null` detaches.
   */
  prefixId?: string | null
  /**
   * FEAT-086 (§4.1) — the whole ad group guard block, sent only when `{ mode, rule }` changed; `inherit`/`off`
   * carry no `rule`. 409 `currencyUnknown` for `custom` on an account whose currency is not known.
   */
  adGroupGuard?: AdGroupGuardLayerBody
}

/** FEAT-063 — `PUT`/`DELETE /tiktok-accounts/:id/favorite` 200 body (`id` echoed back as a string). */
export interface FavoriteToggleResponse {
  id: string
  favorite: boolean
}

/**
 * FEAT-081 (api-contract §1.2) — one `waiting|active` job of the account as the 409 of
 * `DELETE /tiktok-accounts/:id` lists it. **Every** job type, `kpiFetch` included (unlike `runningJob` of the
 * account view, which hides kpi): the delete cancels all of them.
 */
export interface PendingAccountJob extends JobQueueFields {
  id: string
  type: JobType
  status: OpenJobStatus
  step: JobStep | null
  createdAt: string
}

/**
 * FEAT-081 (api-contract §1.2) — the **409** body of `DELETE /tiktok-accounts/:id`.
 * `reason: 'jobsRunning'` = the account still has pending jobs and the delete would cancel them: the delete modal
 * switches to its warning state, lists `jobs` and asks once more → `DELETE …?force=1`. A 409 **without** `reason`
 * (or any other 4xx/5xx) is a plain failure and only produces an error toast with `error` verbatim.
 */
export interface DeleteAccountConflict {
  error: string
  reason?: 'jobsRunning'
  jobs?: PendingAccountJob[]
}
