/**
 * FEAT-107 — 4alink Links (block A). Views and bodies of `api-contract.md` v1 §2–§4
 * (`GET|PUT /fouralink-account`, `POST /fouralink-account/login`, `/fouralink-links*`).
 * The BO renders exactly these fields; nothing here is computed by the API for the BO only.
 * v1.3 (§9, spec "Addition A2"): Custom JS text / hash / script list in the snapshot, `PUT …/custom-js`, job
 * `fouralinkCustomJsSave`. The new snapshot keys are optional on the reading side: an API or a snapshot from before
 * v1.3 that lacks them reads as "text unknown" (`fouralinkCustomJsStatus`).
 * FEAT-109 (contract v1, a delta on 107 v1.4): tracking domain + Click URL + first button on the link view, the Voluum
 * state / `/click` count / `viaVoluum` in the snapshot, `job.step: creatingButton`, new events and error codes, 400 with a
 * stable `reason`. Every new key is optional on the reading side (a row from before FEAT-109 reads as "no domain").
 */

// ── jobs (contract §2.2, §5) ─────────────────────────────────────────────────────────────────────────────────────────

export type FouralinkJobType
  = | 'fouralinkLogin'
    | 'fouralinkLinkCreate'
    | 'fouralinkScriptRestore'
    | 'fouralinkRead'
    /** v1.3 `PUT /fouralink-links/:id/custom-js` */
    | 'fouralinkCustomJsSave'
export type FouralinkJobStatus = 'pending' | 'waiting' | 'active' | 'completed' | 'failed' | 'cancelled'
/** display only; an unknown value prints a generic text */
export type FouralinkJobStep
  = | 'queued'
    | 'openingProfile'
    | 'loggingIn'
    | 'creatingLink'
    | 'placingScript'
    | 'reading'
    | 'done'
    /** FEAT-109 create step 3 */
    | 'creatingButton'

export interface FouralinkJobView {
  id: string
  type: FouralinkJobType | string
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
    /** v1.3: the field changed in 4alink after the read the edit was based on; nothing written, snapshot re-read */
    | 'fouralinkCustomJsConflict'
    /** FEAT-109 §6: a write would make the field's counted length exceed 8,192; nothing written */
    | 'fouralinkCustomJsTooLong'
    | 'fouralinkVoluumTemplateMissing'
    | 'fouralinkVoluumTemplateInvalid'
    | 'fouralinkVoluumScriptNotPublic'
    | 'fouralinkVoluumScriptOtherDomain'
    | 'fouralinkVoluumScriptPartial'
    /** FEAT-109: only in `firstButtonFailed.detail.code` */
    | 'fouralinkButtonNotPublic'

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
  /** FEAT-109: destination is the row's `/click` (contract §1); `false` for a row without a domain; absent = old snapshot */
  viaVoluum?: boolean
}

/** FEAT-109 §1.1 — the Voluum group recogniser's verdict for the row's tracking domain */
export type FouralinkVoluumState = 'placed' | 'absent' | 'otherDomain' | 'partial'

export interface FouralinkVoluumScript {
  state: FouralinkVoluumState | string
  /** `placed`: the row's domain · `otherDomain`: the group's domain · else `null` */
  domain: string | null
}

/** v1.3 §9.1 one piece of the Custom JS field, document order */
export type FouralinkScriptKind = 'apollo' | 'external' | 'inline' | 'other' | 'voluum'

export interface FouralinkScriptPiece {
  kind: FouralinkScriptKind | string
  /** `external`: host + path, no scheme / query (≤ 200) · FEAT-109 `voluum`: the group's domain */
  src: string | null
  /** line count of the piece (≥ 1) */
  lines: number
}

export interface FouralinkSnapshot {
  readAt: string
  scriptPresent: boolean
  scriptOnPublicPage: boolean
  otherCustomJs: boolean
  buttons: FouralinkButton[]
  pixelsIds: string[]
  pixelCodesLast4: string[]
  /**
   * v1.3: the field's normalised text (CRLF → LF, trimmed). `null` = unknown (read before v1.3), too long, or a list
   * answer (`GET /fouralink-links` never carries it). Missing key = an API before v1.3 = unknown.
   */
  customJs?: string | null
  /** v1.3: sha256 hex of the normalised text; `null` exactly when the text is unknown (set also when too long) */
  customJsHash?: string | null
  /** v1.3: the field is longer than 100,000 characters — text not kept, edit refused */
  customJsTooLong?: boolean
  /** v1.3: max 50; `[]` for a snapshot written before v1.3 */
  scripts?: FouralinkScriptPiece[]
  /** FEAT-109: `null` for a row without a tracking domain or a snapshot written before FEAT-109 */
  voluumScript?: FouralinkVoluumScript | null
  /** FEAT-109: buttons with `viaVoluum: true`; `null` for a row without a domain / an old snapshot */
  clickButtons?: number | null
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
    /** v1.3: a `fouralinkCustomJsSave` wrote the field */
    | 'customJsEdited'
    /** v1.3: a read found the field changed (not by Apollo's own save) */
    | 'customJsChanged'
    /** FEAT-109 §4.1 */
    | 'voluumScriptPlaced'
    | 'voluumScriptRestored'
    | 'firstButtonCreated'
    | 'firstButtonFailed'
    | 'voluumScriptRemoved'
    | 'voluumScriptDomainChanged'
    | 'voluumScriptPartial'
    | 'clickButtonAdded'
    | 'clickButtonRemoved'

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
  /** `customJsEdited` */
  by?: { id: string, name: string } | null
  /** `customJsEdited`, `customJsChanged` (`charsBefore` null when the old text was not kept) */
  charsBefore?: number | null
  charsAfter?: number | null
  /** `customJsEdited` */
  scriptPresentBefore?: boolean
  scriptPresentAfter?: boolean
  /** FEAT-109 `voluumScriptPlaced` / `voluumScriptRestored` / `voluumScriptDomainChanged` */
  domain?: string | null
  /** FEAT-109 `firstButtonCreated` */
  text?: string | null
  /** FEAT-109 `customJsEdited` (`null` for a row without a domain) */
  voluumStateBefore?: FouralinkVoluumState | string | null
  voluumStateAfter?: FouralinkVoluumState | string | null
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
  /** FEAT-109: set at create, never changes; `null` = a row from before FEAT-109 (none of the Voluum lines apply) */
  trackingDomain?: string | null
  /** FEAT-109: `https://<trackingDomain>/click` or `null` */
  clickUrl?: string | null
  /** FEAT-109: the first button's name typed at create / retry, or `null` */
  requestedButtonText?: string | null
  /** FEAT-109 §4.1: the requested first button was not created and the page has no button */
  firstButtonFailed?: boolean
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
  /** FEAT-109 §4.2: the write limit on the counted length (8,192); missing = an API before FEAT-109 */
  customJsMax?: number
}

/** `POST /fouralink-links` */
export interface FouralinkCreateBody {
  workspaceId: string
  alias?: string | null
  /** FEAT-109: required while the switch is on (one of `GET /tracking-domains`); never sent while off (400 `trackingDisabled`) */
  trackingDomain?: string
  /** FEAT-109: `null` / absent = no first button; else 1..60 characters; never sent while off (400 `trackingDisabled`) */
  buttonText?: string | null
}

/**
 * `POST /fouralink-links/:id/retry` — `alias` key present (also `null`) replaces `requestedAlias`.
 * FEAT-109 §4.4: `buttonText` likewise, only for a row with a tracking domain (else 400 `noTrackingDomainOnRow`).
 */
export interface FouralinkRetryBody {
  alias?: string | null
  buttonText?: string | null
}

/** v1.3 `PUT /fouralink-links/:id/custom-js` — `baseHash` = the `snapshot.customJsHash` the editor was opened with */
export interface FouralinkCustomJsBody {
  customJs: string
  baseHash: string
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
    /** v1.3 `PUT …/custom-js`: `baseHash` ≠ the stored hash */
    | 'staleSnapshot'
    /** v1.3 `PUT …/custom-js`: text unknown or too long */
    | 'customJsUnavailable'
    /** FEAT-109 §4.3: no non-hidden tracking domain exists */
    | 'noTrackingDomain'
    /** FEAT-109 §4.3–§4.5: no Voluum tracking script template saved */
    | 'voluumTemplateMissing'

/** FEAT-109 §0: a 400 raised by the service after zod carries one of these */
export type FouralinkValidationReason
  = | 'trackingDomainNotListed'
    | 'noTrackingDomainOnRow'
    | 'customJsTooLong'

export interface FouralinkErrorBody {
  error: string
  reason?: FouralinkConflictReason | FouralinkValidationReason | string
  /** 409 `accountNotReady` */
  status?: FouralinkAccountStatus
  /** 409 `loginBudget` */
  nextAttemptAt?: string
  issues?: { path: string, message: string }[]
}
