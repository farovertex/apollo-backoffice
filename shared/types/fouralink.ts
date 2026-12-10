/**
 * FEAT-107 — 4alink Links (block A). Views and bodies of `api-contract.md` v1 §2–§4
 * (`GET|PUT /fouralink-account`, `POST /fouralink-account/login`, `/fouralink-links*`).
 * The BO renders exactly these fields; nothing here is computed by the API for the BO only.
 */

// ── jobs (contract §2.2, §5) ─────────────────────────────────────────────────────────────────────────────────────────

export type FouralinkJobType = 'fouralinkLogin' | 'fouralinkLinkCreate' | 'fouralinkScriptRestore' | 'fouralinkRead'
export type FouralinkJobStatus = 'pending' | 'waiting' | 'active' | 'completed' | 'failed' | 'cancelled'
/** display only; an unknown value prints a generic text */
export type FouralinkJobStep = 'queued' | 'openingProfile' | 'loggingIn' | 'creatingLink' | 'placingScript' | 'reading' | 'done'

export interface FouralinkJobView {
  id: string
  type: FouralinkJobType
  status: FouralinkJobStatus
  step: FouralinkJobStep | string | null
  queuedAt: string | null
  finishedAt: string | null
}

/** contract §5 "Error codes" (queue-owned codes included) */
export type FouralinkErrorCode
  = | 'fouralinkAliasTaken'
    | 'fouralinkAliasRejected'
    | 'fouralinkSaveFailed'
    | 'fouralinkScriptNotPublic'
    | 'fouralinkLinkGone'
    | 'fouralinkPageChanged'
    | 'fouralinkTimeout'
    | 'fouralinkBadCredentials'
    | 'fouralinkLoginBlocked'
    | 'fouralinkLoginSuspended'
    | 'fouralinkLoginBudget'
    | 'fouralinkCaptchaFailed'
    | 'fouralinkAccountMissing'
    | 'profileBusy'
    | 'profileProvisionFailed'
    | 'workerLost'
    | 'claimLost'
    | 'browserUnreachable'

export interface FouralinkLastError {
  code: FouralinkErrorCode | string
  /** short English detail from the API (never shown as the main text; the BO maps `code` to Thai) */
  message: string
  at: string
}

// ── central account (contract §2.1, §3) ──────────────────────────────────────────────────────────────────────────────

export type FouralinkAccountStatus = 'notConfigured' | 'loggingIn' | 'connected' | 'badCredentials' | 'blocked' | 'error'

export interface FouralinkLoginBudget {
  failedLastHour: number
  maxPerHour: number
  nextAttemptAt: string | null
}

export interface FouralinkAccountView {
  configured: boolean
  status: FouralinkAccountStatus
  emailMasked: string | null
  browserProfile: { id: string, name: string, runState: string } | null
  loggedInAt: string | null
  /** `loggedInAt` + 30 days, an estimate (shown with "ราว") */
  sessionExpiresAt: string | null
  sessionCheckedAt: string | null
  loginBudget: FouralinkLoginBudget
  /** the account's last `fouralinkLogin` job only */
  job: FouralinkJobView | null
  lastError: FouralinkLastError | null
  updatedAt: string | null
}

/** `PUT /fouralink-account` (GOD) */
export interface FouralinkAccountBody {
  email: string
  password: string
}

// ── links (contract §2.2, §4) ────────────────────────────────────────────────────────────────────────────────────────

export type FouralinkLinkState = 'creating' | 'scriptPending' | 'ready' | 'failed' | 'gone'

export interface FouralinkButton {
  blockId: string
  text: string
  href: string
}

export interface FouralinkSnapshot {
  readAt: string
  scriptPresent: boolean
  scriptOnPublicPage: boolean
  otherCustomJs: boolean
  buttons: FouralinkButton[]
  pixelsIds: string[]
  pixelCodesLast4: string[]
}

export type FouralinkEventType
  = | 'created'
    | 'scriptPlaced'
    | 'scriptRestored'
    | 'scriptRemoved'
    | 'aliasChanged'
    | 'buttonsChanged'
    | 'pixelsChanged'
    | 'gone'
    | 'failed'

/** `detail` per type (contract §2.2 events table); every key optional on the reading side */
export interface FouralinkEventDetail {
  alias?: string | null
  from?: string | null
  to?: string | null
  added?: string[]
  removed?: string[]
  renamed?: { from: string, to: string }[]
  count?: number
  code?: string
}

export interface FouralinkEvent {
  at: string
  type: FouralinkEventType | string
  detail: FouralinkEventDetail | null
}

export interface FouralinkLinkView {
  id: string
  workspaceId: string
  workspaceName: string | null
  createdBy: { id: string, name: string } | null
  linkId: string | null
  alias: string | null
  previousAlias: string | null
  requestedAlias: string | null
  url: string | null
  editUrl: string | null
  state: FouralinkLinkState
  snapshot: FouralinkSnapshot | null
  job: FouralinkJobView | null
  lastError: FouralinkLastError | null
  /** oldest first, at most the newest 50 */
  events: FouralinkEvent[]
  createdAt: string
  updatedAt: string
}

/** `GET /fouralink-links` */
export interface FouralinkLinksResponse {
  links: FouralinkLinkView[]
  page: number
  limit: number
  total: number
}

export interface FouralinkLinksQuery {
  workspaceId?: string
  search?: string
  page?: number
  limit?: number
}

/** `GET /fouralink-links/script` */
export interface FouralinkScriptResponse {
  script: string
  marker: string
}

/** `POST /fouralink-links` */
export interface FouralinkCreateBody {
  workspaceId: string
  alias?: string | null
}

/** `POST /fouralink-links/:id/retry` — `alias` key present (also `null`) replaces `requestedAlias` */
export interface FouralinkRetryBody {
  alias?: string | null
}

/** BO only: the row action whose POST / DELETE is in flight */
export type FouralinkRowAction = 'refresh' | 'restore' | 'retry' | 'remove'

/** `DELETE /fouralink-links/:id` */
export interface FouralinkRemovedBody {
  ok: true
}

// ── errors (contract §0, §3, §4) ─────────────────────────────────────────────────────────────────────────────────────

export type FouralinkConflictReason
  = | 'jobInProgress'
    | 'notConfigured'
    | 'credentialsRejected'
    | 'loginBudget'
    | 'accountNotReady'
    | 'aliasTaken'
    | 'invalidState'
    | 'scriptPresent'
    | 'linkExists'

export interface FouralinkErrorBody {
  error: string
  reason?: FouralinkConflictReason | string
  /** 409 `accountNotReady` */
  status?: FouralinkAccountStatus
  /** 409 `loginBudget` */
  nextAttemptAt?: string
  issues?: { path: string, message: string }[]
}
