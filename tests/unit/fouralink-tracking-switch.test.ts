/**
 * FEAT-109 Addition B (feature switch, api-contract.md v1.2 §10) — pure rules: how the BO reads the switch, the create
 * body while it is off / on, the refusal texts.
 */
import { describe, expect, it } from 'vitest'
import { FOURALINK_VALIDATION_REASON_TEXT, fouralinkCreateBody } from '../../app/utils/fouralink'
import { TRACKING_DOMAINS_TEXT, trackingDomainFailure, trackingEnabledOf } from '../../app/utils/tracking-domains'

const WS = 'a'.repeat(24)

function fetchError(status: number, data: unknown) {
  return { response: { status }, statusCode: status, data } as unknown
}

describe('trackingEnabledOf (AC-39: anything but a literal true is off)', () => {
  it('true only for enabled: true', () => {
    expect(trackingEnabledOf({ enabled: true })).toBe(true)
  })
  it('false, missing key, wrong types, no response → off', () => {
    expect(trackingEnabledOf({ enabled: false })).toBe(false)
    expect(trackingEnabledOf({})).toBe(false)
    expect(trackingEnabledOf({ enabled: 'true' })).toBe(false)
    expect(trackingEnabledOf({ enabled: 1 })).toBe(false)
    expect(trackingEnabledOf(null)).toBe(false)
    expect(trackingEnabledOf(undefined)).toBe(false)
  })
})

describe('fouralinkCreateBody (AC-37 / AC-39)', () => {
  it('off: only workspaceId (+ alias); neither trackingDomain nor buttonText, not even null', () => {
    const body = fouralinkCreateBody({ workspaceId: WS, trackingOn: false, trackingDomain: 'a.example.com', buttonText: 'Go' })
    expect(body).toEqual({ workspaceId: WS })
    expect(Object.keys(body)).not.toContain('trackingDomain')
    expect(Object.keys(body)).not.toContain('buttonText')
    expect(fouralinkCreateBody({ workspaceId: WS, alias: 'my-link', trackingOn: false, trackingDomain: '', buttonText: null }))
      .toEqual({ workspaceId: WS, alias: 'my-link' })
  })
  it('on: trackingDomain and buttonText are always there (buttonText null = no button)', () => {
    expect(fouralinkCreateBody({ workspaceId: WS, trackingOn: true, trackingDomain: 'a.example.com', buttonText: null }))
      .toEqual({ workspaceId: WS, trackingDomain: 'a.example.com', buttonText: null })
    expect(fouralinkCreateBody({ workspaceId: WS, alias: 'x', trackingOn: true, trackingDomain: 'a.example.com', buttonText: 'Go' }))
      .toEqual({ workspaceId: WS, alias: 'x', trackingDomain: 'a.example.com', buttonText: 'Go' })
  })
  it('an empty alias is not sent (as FEAT-107)', () => {
    expect(fouralinkCreateBody({ workspaceId: WS, alias: '', trackingOn: false })).toEqual({ workspaceId: WS })
  })
})

describe('texts (spec "UI behaviour (BO)")', () => {
  it('the fixed Thai texts', () => {
    expect(TRACKING_DOMAINS_TEXT.enabledLabel).toBe('เปิดใช้งาน tracking domain ในการสร้างลิงก์ 4alink')
    expect(TRACKING_DOMAINS_TEXT.enabledOffNote).toBe('ยังไม่เปิดใช้งาน — หน้าสร้างลิงก์ 4alink ยังทำงานแบบเดิม')
    expect(TRACKING_DOMAINS_TEXT.enabledNotReady).toBe('เปิดใช้งานไม่ได้ — ต้องบันทึก template และมีโดเมนที่ไม่ซ่อนอย่างน้อย 1 รายการก่อน')
  })
  it('409 notReady → the fixed text, reason kept', () => {
    const f = trackingDomainFailure(fetchError(409, { error: 'x', reason: 'notReady', templateReady: false, domains: 0 }), 'fallback')
    expect(f.message).toBe(TRACKING_DOMAINS_TEXT.enabledNotReady)
    expect(f.reason).toBe('notReady')
  })
  it('other failures of the switch → fallback', () => {
    expect(trackingDomainFailure(fetchError(500, {}), TRACKING_DOMAINS_TEXT.enabledSaveFailed).message).toBe(TRACKING_DOMAINS_TEXT.enabledSaveFailed)
  })
  it('create 400 trackingDisabled has a Thai text', () => {
    expect(FOURALINK_VALIDATION_REASON_TEXT.trackingDisabled).toContain('tracking domain')
  })
})
