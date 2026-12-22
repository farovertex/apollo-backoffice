/**
 * FEAT-110 — Tracking set F2 (Voluum traffic source + lander). Views and bodies of `api-contract.md` v1 §2–§4
 * (`GET|PUT /voluum-account`, `POST /voluum-account/check`, `/tracking-sets*`; v1.4 R13 `checkError`). The BO renders exactly these fields.
 * Values the BO only displays are typed as `<union> | string` so an unknown value from a newer API prints a fallback
 * instead of breaking the page.
 */

// ── jobs (contract §2.1, §2.2) ───────────────────────────────────────────────────────────────────────────────────────

export type VoluumJobType = 'voluumSessionCheck' | 'voluumSetCreate'
export type VoluumJobStatus = 'pending' | 'waiting' | 'active' | 'completed' | 'failed' | 'cancelled'
/** account job: `queued` · `openingProfile` · `checkingSession` · `done`; set job adds the four entity steps */
export type VoluumJobStep
  = | 'queued'
    | 'openingProfile'
    | 'checkingSession'
    | 'creatingTrafficSource'
    | 'creatingLander'
    | 'verifyingLander'
    | 'savingLander'
    | 'done'

export interface VoluumJobView {
  id: string
  type: VoluumJobType | string
  status: VoluumJobStatus
  step: VoluumJobStep | string | null
  queuedAt: string | null
  finishedAt: string | null
}

/**
 * contract §7 + v1.2 R5 (job error codes) — `lastError.code`, event `failed.detail.code`. Every code the API writes:
 * its `VOLUUM_ERROR_CODES` (`apollo-api/src/voluum/voluum-errors.ts`), `unknown` (a `VoluumFlowError` without a known
 * code) and `forceClose` (the cancel reason of a forced profile close, written as the job's `error`).
 */
export type VoluumErrorCode
  = | 'voluumSessionExpired'
    | 'voluumPageChanged'
    | 'voluumGuardBlocked'
    | 'voluumLinkNotReady'
    | 'voluumTemplateMissing'
    | 'voluumNameTaken'
    | 'voluumDuplicateName'
    | 'voluumWorkspaceNotAvailable'
    | 'voluumFormMismatch'
    | 'voluumQuotaExceeded'
    | 'voluumSaveFailed'
    | 'voluumReadbackMismatch'
    | 'voluumEntityMissing'
    | 'voluumDomainNotAvailable'
    | 'voluumClickUrlMismatch'
    | 'voluumScriptMismatch'
    | 'voluumLanderVerifyFailed'
    | 'voluumVerifyTimeout'
    | 'voluumTimeout'
    | 'voluumQueueTimeout'
    | 'profileProvisionFailed'
    | 'workerLost'
    | 'claimLost'
    | 'browserUnreachable'
    | 'profileBusy'
    | 'cancelled'
    | 'forceClose'
    | 'unknown'

export interface VoluumLastError {
  code: VoluumErrorCode | string
  /** short English detail (never the main text; the BO maps `code` to Thai — `voluumPageChanged` quotes it) */
  message: string
  at: string
}

// ── central account (contract §2.1) ──────────────────────────────────────────────────────────────────────────────────

export type VoluumAccountStatus = 'notConfigured' | 'checking' | 'needsLogin' | 'connected' | 'error'

export interface VoluumAccountView {
  configured: boolean
  status: VoluumAccountStatus | string
  /** `system_settings.fouralinkTracking.enabled`, read per request; always present */
  trackingEnabled: boolean
  voluumWorkspace: string | null
  browserProfile: { id: string, name: string, runState: string | null } | null
  sessionCheckedAt: string | null
  /** the account's last `voluumSessionCheck` */
  job: VoluumJobView | null
  /** the reason of the standing status (`needsLogin` / `error`); a session check that ended without a verdict does not touch it */
  lastError: VoluumLastError | null
  /**
   * contract v1.4 R13 — set when the last session check **failed without a verdict** (it never read the panel: status,
   * `sessionCheckedAt` and `lastError` stay as they were); cleared when a new check is accepted and when a check completes.
   * The BO says it once, in the check's end toast; the strip never shows it.
   */
  checkError: VoluumLastError | null
  updatedAt: string | null
}

/** `PUT /voluum-account` (GOD) */
export interface VoluumAccountBody {
  voluumWorkspace?: string
}

// ── tracking sets (contract §2.2, §2.3) ──────────────────────────────────────────────────────────────────────────────

export type TrackingSetState = 'creating' | 'failed' | 'landerReady'
export type VoluumEntityState = 'pending' | 'created' | 'mismatch'
export type VoluumVerifyState = 'notRun' | 'passed' | 'failed'

export interface TrackingSetTrafficSource {
  state: VoluumEntityState | string
  voluumId: string | null
  name: string | null
  saveSentAt: string | null
  createdAt: string | null
}

export interface TrackingSetLander extends TrackingSetTrafficSource {
  /** the Lander URL typed (null until known) */
  url: string | null
  verify: { state: VoluumVerifyState | string, at: string | null } | null
  scriptMatches: boolean | null
}

export type TrackingSetEventType
  = | 'requested'
    | 'resumeRequested'
    | 'trafficSourceCreated'
    | 'trafficSourceAdopted'
    | 'landerVerified'
    | 'landerVerifyFailed'
    | 'landerCreated'
    | 'landerAdopted'
    | 'mismatch'
    | 'trafficSourceMissing'
    | 'landerMissing'
    | 'failed'
    | 'dryRun'

export interface TrackingSetEvent {
  at: string
  type: TrackingSetEventType | string
  detail?: Record<string, unknown> | null
}

export interface TrackingSetView {
  id: string
  workspaceId: string
  workspaceName: string | null
  createdBy: { id: string, name: string } | null
  name: string
  state: TrackingSetState | string
  /** read from the link row at view time; a deleted link row → `null` */
  link: { id: string, alias: string | null, url: string | null, state: string } | null
  trackingDomain: string
  clickUrl: string | null
  voluumWorkspace: string
  trafficSource: TrackingSetTrafficSource
  lander: TrackingSetLander
  progress: { done: number, total: number }
  canDelete: boolean
  job: VoluumJobView | null
  lastError: VoluumLastError | null
  /** oldest first; `[]` in list rows */
  events: TrackingSetEvent[]
  createdAt: string
  updatedAt: string
}

export interface TrackingSetsResponse {
  sets: TrackingSetView[]
  page: number
  limit: number
  total: number
}

/** `GET /tracking-sets/usable-links` item */
export interface VoluumUsableLink {
  /** Apollo row id of the 4alink link (= `linkId` of the create body) */
  id: string
  alias: string | null
  url: string | null
  workspaceId: string
  workspaceName: string | null
  trackingDomain: string
  clickUrl: string | null
  voluumScriptState: string | null
  clickButtons: number | null
  usable: boolean
  reason: 'voluumScriptNotPlaced' | 'noClickButton' | string | null
}

export interface VoluumUsableLinksResponse {
  links: VoluumUsableLink[]
}

/** `POST /tracking-sets` */
export interface TrackingSetCreateBody {
  linkId: string
  name: string
}

/** 400 / 404 / 409 / 502 bodies (contract §0) */
export interface VoluumErrorBody {
  error: string
  reason?: string
  /** 409 `accountNotReady` */
  status?: string
  /** 409 `linkNotReady` / `voluumScriptNotPlaced` / `invalidState` */
  state?: string
  /** 409 `linkHasSet` */
  setId?: string
  issues?: { path: string, message: string }[]
}
