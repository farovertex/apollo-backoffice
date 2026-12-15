/**
 * FEAT-109 — tracking domains and the Voluum tracking script template (api-contract.md v1 §2, §3).
 * Global (not workspace-scoped). `GET /tracking-domains` is GOD + Admin; every write and the template routes are GOD only.
 */

export interface TrackingDomainActor {
  id: string
  name: string
}

/** §2.1 */
export interface TrackingDomainView {
  id: string
  /** host only, lower-case */
  domain: string
  /** hidden = not offered at create; links that use it are unaffected */
  hidden: boolean
  /** typed by the GOD, ≤ 200 */
  note: string
  /** `fouralinkLinks` rows using this domain, any state */
  linksCount: number
  /** `null` = seeded */
  createdBy: TrackingDomainActor | null
  /** `null` = never edited */
  updatedBy: TrackingDomainActor | null
  createdAt: string
  updatedAt: string
}

/** `GET /tracking-domains[?all=1]` — sorted by creation */
export interface TrackingDomainsResponse {
  domains: TrackingDomainView[]
  /** a Voluum tracking script template is saved (§3) */
  templateReady: boolean
  /** Addition B (§10.4): the feature switch; a missing key reads as off */
  enabled?: boolean
}

/** Addition B (§10.2, §10.3): `GET` / `PUT /settings/fouralink-tracking` — GOD only */
export interface FouralinkTrackingSettingView {
  enabled: boolean
  updatedAt: string | null
  /** admin id */
  updatedBy: string | null
}

export interface FouralinkTrackingSettingBody {
  enabled: boolean
}

/** `POST /tracking-domains` */
export interface TrackingDomainCreateBody {
  domain: string
  note?: string
}

/** `PATCH /tracking-domains/:id` — at least one key; `domain` is not editable */
export interface TrackingDomainPatchBody {
  hidden?: boolean
  note?: string
}

/** `GET` / `PUT /settings/voluum-tracking-script` (§3) */
export interface VoluumTrackingScriptView {
  /** `null` = nothing saved yet */
  template: string | null
  chars: number
  /** occurrences of `{{domain}}` */
  placeholders: number
  updatedBy: TrackingDomainActor | null
  updatedAt: string | null
}

export interface VoluumTrackingScriptBody {
  template: string
}

/** 400 `reason` of `PUT /settings/voluum-tracking-script` (§3, order of the checks) */
export type VoluumTemplateRefusal
  = | 'templateTooLong'
    | 'templateNoDomain'
    | 'templateNoLoader'
    | 'voluumTemplateNotRecognised'

/** error bodies of these routes (contract §0, §2) */
export interface TrackingDomainErrorBody {
  error: string
  /** 409 `duplicate` / `inUse` / `notReady` (§10.3); 400 a refusal of §3 */
  reason?: 'duplicate' | 'inUse' | 'notReady' | VoluumTemplateRefusal | string
  /** 409 `inUse` */
  linksCount?: number
  issues?: { path: string, message: string }[]
}
