/**
 * FEAT-109 — pure rules of Settings → "Tracking domains" (`app/utils/tracking-domains.ts`; api-contract.md v1 §1–§3):
 * the domain check (contract `DOMAIN_RE` after trim + lower-case), the template's counts, and the error texts by reason.
 */
import { describe, expect, it } from 'vitest'
import {
  TRACKING_DOMAINS_TEXT,
  VOLUUM_TEMPLATE_REASON_TEXT,
  isValidTrackingDomain,
  normalizeTrackingDomain,
  trackingDomainFailure,
  trackingDomainInUseText,
  trackingDomainLinksText,
  voluumTemplateChars,
  voluumTemplatePlaceholders
} from '../../app/utils/tracking-domains'

describe('domain check (AC-2)', () => {
  it('trims and lower-cases', () => {
    expect(normalizeTrackingDomain('  CodingDrills.com ')).toBe('codingdrills.com')
    expect(isValidTrackingDomain('  CodingDrills.com ')).toBe(true)
  })
  it('accepts host names', () => {
    for (const d of ['dinallylimirect.com', 'a.b.example.co', 'x-1.io', 'track.my-site.online']) expect(isValidTrackingDomain(d)).toBe(true)
  })
  it('refuses a scheme, port, path, space, quote, underscore, IDN, single label, over 253', () => {
    const bad = [
      'https://example.com',
      'example.com:8080',
      'example.com/',
      'example.com/click',
      'exa mple.com',
      'example".com',
      'exa_mple.com',
      'ตัวอย่าง.com',
      'localhost',
      '-bad.com',
      'bad-.com',
      `${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(60)}.com`,
      ''
    ]
    for (const d of bad) expect(isValidTrackingDomain(d), d).toBe(false)
  })
})

describe('template counts', () => {
  it('counts the normalised length (CRLF → LF, trimmed)', () => {
    expect(voluumTemplateChars('  a\r\nb  ')).toBe(3)
    expect(voluumTemplateChars('')).toBe(0)
  })
  it('counts {{domain}} literally', () => {
    expect(voluumTemplatePlaceholders('https://{{domain}}/g/.js https://{{domain}}/x {{ domain }} {{domain}')).toBe(2)
    expect(voluumTemplatePlaceholders('{{domain}}{{domain}}')).toBe(2)
    expect(voluumTemplatePlaceholders(null)).toBe(0)
  })
})

describe('texts', () => {
  it('row and delete texts', () => {
    expect(trackingDomainLinksText(2)).toBe('ใช้อยู่ 2 ลิงก์')
    expect(trackingDomainInUseText(3)).toBe('ลบไม่ได้ มี 3 ลิงก์ใช้โดเมนนี้อยู่ — ซ่อนแทน')
  })
  function fetchError(status: number, data: unknown) {
    return { response: { status }, statusCode: status, data }
  }
  it('409 duplicate / inUse', () => {
    expect(trackingDomainFailure(fetchError(409, { error: 'conflict', reason: 'duplicate' }), 'x').message).toBe('มีโดเมนนี้อยู่แล้ว')
    const f = trackingDomainFailure(fetchError(409, { error: 'conflict', reason: 'inUse', linksCount: 4 }), 'x')
    expect(f.message).toBe('ลบไม่ได้ มี 4 ลิงก์ใช้โดเมนนี้อยู่ — ซ่อนแทน')
    expect(f.reason).toBe('inUse')
  })
  it('400 on domain → the invalid-domain text', () => {
    expect(trackingDomainFailure(fetchError(400, { error: 'validation', issues: [{ path: 'domain', message: 'Invalid' }] }), 'x').message)
      .toBe(TRACKING_DOMAINS_TEXT.invalidDomain)
  })
  it('the four template refusals by reason', () => {
    expect(VOLUUM_TEMPLATE_REASON_TEXT).toEqual({
      templateTooLong: 'ยาวเกิน 8,000 ตัวอักษร',
      templateNoDomain: 'ต้องมี {{domain}} อย่างน้อยหนึ่งจุด',
      templateNoLoader: 'ไม่พบ /g/.js ในสคริปต์',
      voluumTemplateNotRecognised: 'ระบบไม่รู้จักสคริปต์รูปแบบนี้ ยังบันทึกไม่ได้'
    })
    for (const [reason, text] of Object.entries(VOLUUM_TEMPLATE_REASON_TEXT)) {
      const f = trackingDomainFailure(fetchError(400, { error: 'validation', reason, issues: [{ path: 'template', message: 'en' }] }), 'x')
      expect(f.message).toBe(text)
      expect(f.reason).toBe(reason)
    }
  })
  it('unknown → fallback', () => {
    expect(trackingDomainFailure(fetchError(500, {}), 'fallback').message).toBe('fallback')
  })
})
