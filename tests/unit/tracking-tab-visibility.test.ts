/**
 * FEAT-109 Addition C — the Settings tab "Tracking domains" rule: a GOD, and only while the switch read `enabled: true`.
 */
import { describe, expect, it } from 'vitest'
import { trackingEnabledOf, trackingTabShown } from '../../app/utils/tracking-domains'

describe('trackingTabShown (AC-42..46)', () => {
  it('GOD, switch on → shown', () => {
    expect(trackingTabShown(true, true)).toBe(true)
  })
  it('GOD, switch off → hidden', () => {
    expect(trackingTabShown(true, false)).toBe(false)
  })
  it('GOD, read failed / unanswered (state stays off, never on) → hidden', () => {
    expect(trackingTabShown(true, trackingEnabledOf(undefined))).toBe(false)
    expect(trackingTabShown(true, trackingEnabledOf(null))).toBe(false)
    expect(trackingTabShown(true, undefined)).toBe(false)
    expect(trackingTabShown(true, 'true')).toBe(false)
  })
  it('Admin → hidden in both states', () => {
    expect(trackingTabShown(false, true)).toBe(false)
    expect(trackingTabShown(false, false)).toBe(false)
  })
})
