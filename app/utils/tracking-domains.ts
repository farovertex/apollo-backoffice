/**
 * FEAT-109 — Settings → "Tracking domains" (`/settings/tracking-domains`): Thai texts and pure helpers
 * (spec "UI behaviour → Settings", api-contract.md v1 §1, §2, §3). The API sends codes (409 `reason`, 400 `reason`);
 * every sentence the user reads lives here.
 */
import type { FetchError } from 'ofetch'
import type { TrackingDomainErrorBody } from '#shared/types/tracking-domains'

/** contract §1 `DOMAIN_RE`, applied after trim + lower-case (the API is the authority; this only spares a round trip) */
export const TRACKING_DOMAIN_RE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/
export const TRACKING_DOMAIN_NOTE_MAX = 200
/** contract §1 `TEMPLATE_MAX` on `N(template).length` */
export const VOLUUM_TEMPLATE_MAX = 8000
export const VOLUUM_PLACEHOLDER = '{{domain}}'

export const TRACKING_DOMAINS_TEXT = {
  title: 'Tracking domains',
  description: 'โดเมนติดตามของ Voluum ที่ให้เลือกตอนสร้างลิงก์ 4alink · ซ่อน = ไม่ให้เลือกตอนสร้าง ลิงก์ที่ใช้อยู่ไม่กระทบ',
  refresh: 'Refresh',
  loadFailed: 'โหลดรายการ tracking domain ไม่สำเร็จ',
  retry: 'ลองใหม่',
  empty: 'ยังไม่มี tracking domain',
  colDomain: 'โดเมน',
  colNote: 'หมายเหตุ',
  colStatus: 'สถานะ',
  colLinks: 'ลิงก์ที่ใช้',
  shown: 'แสดง',
  hidden: 'ซ่อน',
  hide: 'ซ่อน',
  show: 'แสดง',
  noteEdit: 'แก้หมายเหตุ',
  delete: 'ลบ',
  // add form
  addTitle: 'เพิ่มโดเมน',
  addDomain: 'โดเมน',
  addDomainPlaceholder: 'เช่น example.com',
  addNote: 'หมายเหตุ',
  addNotePlaceholder: 'เช่น cert ok (ไม่บังคับ)',
  addSubmit: 'เพิ่ม',
  added: 'เพิ่มโดเมนแล้ว',
  // errors
  invalidDomain: 'ใส่เฉพาะชื่อโดเมน เช่น example.com (ไม่มี https:// หรือ /)',
  duplicate: 'มีโดเมนนี้อยู่แล้ว',
  noteTooLong: 'หมายเหตุยาวไม่เกิน 200 ตัวอักษร',
  addFailed: 'เพิ่มโดเมนไม่สำเร็จ',
  updateFailed: 'บันทึกไม่สำเร็จ',
  deleteFailed: 'ลบไม่สำเร็จ',
  notFound: 'ไม่พบโดเมนนี้แล้ว โหลดรายการใหม่ให้แล้ว',
  // note modal
  noteModalTitle: 'แก้หมายเหตุ',
  noteSave: 'บันทึก',
  cancel: 'ยกเลิก',
  noteSaved: 'บันทึกหมายเหตุแล้ว',
  hiddenDone: 'ซ่อนโดเมนแล้ว',
  shownDone: 'แสดงโดเมนแล้ว',
  // delete modal
  deleteTitle: 'ลบโดเมนนี้?',
  deleteDescription: 'ลบได้เฉพาะโดเมนที่ไม่มีลิงก์ใช้อยู่ · ถ้ายังต้องเก็บไว้ให้กด "ซ่อน" แทน',
  deleteConfirm: 'ลบโดเมน',
  deleted: 'ลบโดเมนแล้ว',
  // template
  templateTitle: 'Voluum Tracking Script (แม่แบบ)',
  templateHelp: 'คัดลอกจาก Voluum → lander → Campaign Tracking Script แล้ววางที่นี่ โดยเขียนตำแหน่งของโดเมนทุกจุดเป็น {{domain}} — ตอนสร้างลิงก์ Apollo จะแทนด้วย tracking domain ที่เลือก',
  templateUnset: 'ยังไม่ได้ตั้งค่า — สร้างลิงก์ไม่ได้จนกว่าจะบันทึกแม่แบบ',
  templateLoadFailed: 'โหลดแม่แบบ Voluum Tracking Script ไม่สำเร็จ',
  templateSave: 'บันทึก',
  templateSaved: 'บันทึกแม่แบบแล้ว',
  templateSaveFailed: 'บันทึกแม่แบบไม่สำเร็จ',
  templateUnchanged: 'ยังไม่มีอะไรเปลี่ยน',
  // Addition B — feature switch
  enabledLabel: 'เปิดใช้งาน tracking domain ในการสร้างลิงก์ 4alink',
  enabledOffNote: 'ยังไม่เปิดใช้งาน — หน้าสร้างลิงก์ 4alink ยังทำงานแบบเดิม',
  enabledNotReady: 'เปิดใช้งานไม่ได้ — ต้องบันทึก template และมีโดเมนที่ไม่ซ่อนอย่างน้อย 1 รายการก่อน',
  enabledLoadFailed: 'โหลดสถานะการเปิดใช้งานไม่สำเร็จ',
  enabledSaveFailed: 'บันทึกการตั้งค่าไม่สำเร็จ',
  enabledOnDone: 'เปิดใช้งาน tracking domain แล้ว',
  enabledOffDone: 'ปิดใช้งาน tracking domain แล้ว'
} as const

/** 400 `reason` of `PUT /settings/voluum-tracking-script` → Thai (spec "Settings → Section 2") */
export const VOLUUM_TEMPLATE_REASON_TEXT: Record<string, string> = {
  templateTooLong: 'ยาวเกิน 8,000 ตัวอักษร',
  templateNoDomain: 'ต้องมี {{domain}} อย่างน้อยหนึ่งจุด',
  templateNoLoader: 'ไม่พบ /g/.js ในสคริปต์',
  voluumTemplateNotRecognised: 'ระบบไม่รู้จักสคริปต์รูปแบบนี้ ยังบันทึกไม่ได้'
}

/**
 * Addition B (§10.4): the switch as the 4alink links page reads it from `GET /tracking-domains`. Anything but a literal
 * `true` (key missing, failed call, no response) is off — the page then looks and works as FEAT-107.
 */
export function trackingEnabledOf(res: { enabled?: unknown } | null | undefined): boolean {
  return res?.enabled === true
}

/**
 * Addition C: the Settings tab "Tracking domains" is in the tab bar only for a GOD and only while the switch is on.
 * The switch value is whatever the last successful read / write said; a failed or unanswered read never turns it on.
 * (The page route and `god-only` do not depend on this — the tab is only the way in from the UI.)
 */
export function trackingTabShown(isGod: boolean, switchEnabled: unknown): boolean {
  return isGod === true && switchEnabled === true
}

/** trim + lower-case, as the API stores it */
export function normalizeTrackingDomain(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase()
}

export function isValidTrackingDomain(value: string | null | undefined): boolean {
  return TRACKING_DOMAIN_RE.test(normalizeTrackingDomain(value))
}

/** contract §1 `N(text)` (CRLF → LF, trim) — the template's stored value */
export function normalizeVoluumTemplate(text: string | null | undefined): string {
  return (text ?? '').replace(/\r\n/g, '\n').trim()
}

/** `N(template).length`, the number counted against 8,000 */
export function voluumTemplateChars(text: string | null | undefined): number {
  return normalizeVoluumTemplate(text).length
}

/** occurrences of the literal `{{domain}}` */
export function voluumTemplatePlaceholders(text: string | null | undefined): number {
  const t = text ?? ''
  let n = 0
  for (let i = t.indexOf(VOLUUM_PLACEHOLDER); i !== -1; i = t.indexOf(VOLUUM_PLACEHOLDER, i + VOLUUM_PLACEHOLDER.length)) n++
  return n
}

/** "ใช้อยู่ n ลิงก์" */
export function trackingDomainLinksText(n: number): string {
  return `ใช้อยู่ ${n} ลิงก์`
}

/** delete 409 `inUse` */
export function trackingDomainInUseText(n: number | null | undefined): string {
  return `ลบไม่ได้ มี ${typeof n === 'number' ? n : '—'} ลิงก์ใช้โดเมนนี้อยู่ — ซ่อนแทน`
}

export interface TrackingDomainFailure {
  status: number | undefined
  reason: string
  body: Partial<TrackingDomainErrorBody> | undefined
  message: string
}

/**
 * one Thai sentence for a failed request of this page: 409 `duplicate` / `inUse`, a 400 template refusal by `reason`,
 * a 400 on `domain` (the invalid-domain text), 404, 403, else the API's first issue or the fallback.
 */
export function trackingDomainFailure(e: unknown, fallback: string): TrackingDomainFailure {
  const err = e as FetchError<Partial<TrackingDomainErrorBody>>
  const status = err.response?.status ?? err.statusCode
  const body = err.data ?? undefined
  const reason = body?.reason ?? (status ? String(status) : 'network')
  let message: string | undefined
  if (status === 409 && body?.reason === 'notReady') message = TRACKING_DOMAINS_TEXT.enabledNotReady
  else if (status === 409 && body?.reason === 'duplicate') message = TRACKING_DOMAINS_TEXT.duplicate
  else if (status === 409 && body?.reason === 'inUse') message = trackingDomainInUseText(body.linksCount)
  else if (status === 400 && body?.reason && VOLUUM_TEMPLATE_REASON_TEXT[body.reason]) message = VOLUUM_TEMPLATE_REASON_TEXT[body.reason]
  else if (status === 400 && body?.issues?.some(i => i.path === 'domain')) message = TRACKING_DOMAINS_TEXT.invalidDomain
  else if (status === 400 && body?.issues?.some(i => i.path === 'note')) message = TRACKING_DOMAINS_TEXT.noteTooLong
  else if (status === 404) message = TRACKING_DOMAINS_TEXT.notFound
  else if (status === 403) message = 'คุณไม่มีสิทธิ์ใช้งานส่วนนี้'
  else if (status === 400) message = body?.issues?.[0]?.message
  return { status, reason, body, message: message ?? fallback }
}
