/**
 * FEAT-111 — TikTok Events test runner (api-contract.md v1 §2, §3). Mirrors the API's views; the BO never stores them.
 */

export type TteMode = 'full' | 'clickOnly'
/** the page's mode choice: the two run modes plus the BO-only checklist `trace` (never a run) */
export type TtePageMode = TteMode | 'trace'
export type TteDriver = 'fake' | 'http'
export type TteRunStatus = 'queued' | 'running' | 'completed' | 'failed'
export type TteRunError = 'noRunner' | 'runnerLost' | 'unknown'
export type TteStationKind = 'simulated' | 'real'
export type TteStationStatus = 'pending' | 'ok' | 'failed' | 'skipped' | 'notVisible'
/** §5; a code the BO does not know is shown through the API's own `line` */
export type TteStationCode
  = | 'unreachable'
    | 'notRedirecting'
    | 'keitaroFiltered'
    | 'valuesLost'
    | 'hostNotAllowed'
    | 'tooManyHops'
    | 'voluumNoLander'
    | 'noCid'
    | 'postbackRefused'
    | 'clickOnly'
    | 'notReached'
    | 'notVisible'

export interface TteStation {
  n: number
  kind: TteStationKind
  status: TteStationStatus
  code: TteStationCode | string | null
  line: string
}

export interface TteInjected {
  ttclid: string
  adId: string
  adsetId: string
  campaignId: string
  memberId: string
}

export type TteLanderState = 'ok' | 'missing' | 'mismatch'
export interface TteLanderSeen {
  externalid: TteLanderState
  ttclid: TteLanderState
  adId: TteLanderState
  adsetId: TteLanderState
  campaignId: TteLanderState
}

export interface TteHop {
  host: string
  status: number
}

export type TteEventType = 'Registered' | 'Deposited'
export interface TteEvent {
  type: TteEventType
  txid: string
  payout: number
  currency: string
  sentAt: string
  /** the status Voluum answered, or null when the request got no answer */
  httpStatus: number | null
}

export type TteGreenState = 'pending' | 'waiting' | 'done' | 'failed' | 'skipped'
export type TteGreenEventState = 'waiting' | 'green' | 'greenBefore' | 'notGreen'
export type TteGreenEventCode = 'CompleteRegistration' | 'Purchase'
export interface TteGreenEvent {
  eventCode: TteGreenEventCode
  state: TteGreenEventState
  statusRaw: number | null
  totalEvents: number | null
  lastReceivedAt: string | null
}
export interface TteGreen {
  pixelId: string
  pixelName: string
  pixelCodeTail: string
  state: TteGreenState
  error: string | null
  errorText: string | null
  checks: number
  lastCheckedAt: string | null
  nextCheckAt: string | null
  deadlineAt: string | null
  events: TteGreenEvent[]
}

/**
 * contract v1.3 §9: `full` for a GOD, `summary` for every other role (the API withholds the flow data). The BO renders
 * by this value and never by the role of the session; a missing value (old API) is read as `full`.
 */
export type TteView = 'full' | 'summary'

export interface TteRunView {
  id: string
  /** v1.3: 6 lower-case hex characters, shown as `#<ref>` (optional only for an API older than v1.3) */
  ref?: string
  /** v1.3: what this answer carries, see `TteView` */
  view?: TteView
  mode: TteMode
  link: string
  status: TteRunStatus
  error: TteRunError | string | null
  errorText: string | null
  driver: TteDriver
  requestedBy: { id: string, username: string }
  /** null while queued and in the `summary` view */
  runner: { node: string, userAgent: string } | null
  stations: TteStation[]
  checked: number
  passed: number
  stoppedAt: number | null
  injected: TteInjected | null
  landerSeen: TteLanderSeen | null
  hops: TteHop[]
  voluumHost: string | null
  landerHost: string | null
  landerPixelTail: string | null
  cid: string | null
  events: TteEvent[]
  conversionsAccepted: number
  postbackSent: boolean
  green: TteGreen | null
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  durationMs: number | null
}

/** POST /tiktok-events-test/runs */
export interface TteRunCreateBody {
  mode: TteMode
  url: string
  pixelId?: string
}
/** 202 of POST and 200 of GET /tiktok-events-test/runs/:id */
export interface TteRunResponse {
  run: TteRunView
}
/** GET /tiktok-events-test/runs */
export interface TteRunListResponse {
  runs: TteRunView[]
  page: number
  limit: number
  total: number
  /** the driver this API process is configured with */
  driver: TteDriver
}
/** 409 `fullRunToday` */
export interface TteFullRunTodayBody {
  error: string
  reason: 'fullRunToday'
  firstRunAt: string
  /** only when the caller may read that run */
  runId?: string
}
