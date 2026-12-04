/**
 * BUG-133 (round 2) — a figure in the pay popover is never shown or sent under another currency than the one it was
 * written in. `shouldClearAmount` is the rule the popover applies on open, when the displayed unit changes and when the
 * options answer settles (pure helper of `app/utils/topup.ts`, imported by relative path — no Nuxt runtime).
 */
import { describe, expect, it } from 'vitest'
import { normCurrency, shouldClearAmount } from '../../app/utils/topup'

describe('normCurrency', () => {
  it('upper-cases and trims; empty / missing = unknown', () => {
    expect(normCurrency(' usd ')).toBe('USD')
    expect(normCurrency('')).toBeNull()
    expect(normCurrency(null)).toBeNull()
    expect(normCurrency(undefined)).toBeNull()
  })
})

describe('shouldClearAmount — retry prefill', () => {
  it('same currency as the displayed one and as the answer: kept', () => {
    expect(shouldClearAmount({ amountCurrency: 'THB', fromPrefill: true, shown: 'THB', settled: 'THB' })).toBe(false)
    expect(shouldClearAmount({ amountCurrency: 'thb', fromPrefill: true, shown: 'THB', settled: undefined })).toBe(false)
  })

  it('the QA case: the row already shows USD (placeholder = answer), the prefill is the failed THB round: cleared at once', () => {
    expect(shouldClearAmount({ amountCurrency: 'THB', fromPrefill: true, shown: 'USD', settled: undefined })).toBe(true)
    expect(shouldClearAmount({ amountCurrency: 'THB', fromPrefill: true, shown: 'USD', settled: 'USD' })).toBe(true)
  })

  it('the placeholder equals the prefill but the answer says another currency: cleared when the answer settles', () => {
    expect(shouldClearAmount({ amountCurrency: 'THB', fromPrefill: true, shown: 'THB', settled: undefined })).toBe(false)
    expect(shouldClearAmount({ amountCurrency: 'THB', fromPrefill: true, shown: 'THB', settled: 'USD' })).toBe(true)
  })

  it('no unit shown yet (multi-BC before the BC is chosen): kept until a currency is known, then compared', () => {
    expect(shouldClearAmount({ amountCurrency: 'THB', fromPrefill: true, shown: null, settled: undefined })).toBe(false)
    expect(shouldClearAmount({ amountCurrency: 'THB', fromPrefill: true, shown: 'USD', settled: 'USD' })).toBe(true)
    expect(shouldClearAmount({ amountCurrency: 'THB', fromPrefill: true, shown: 'THB', settled: 'THB' })).toBe(false)
  })

  it('unknown prefill currency: cleared whatever is shown or answered', () => {
    expect(shouldClearAmount({ amountCurrency: null, fromPrefill: true, shown: 'THB', settled: undefined })).toBe(true)
    expect(shouldClearAmount({ amountCurrency: '', fromPrefill: true, shown: 'THB', settled: 'THB' })).toBe(true)
    expect(shouldClearAmount({ amountCurrency: undefined, fromPrefill: true, shown: null, settled: undefined })).toBe(true)
  })

  it('the answer cannot name the currency (null): the prefill is cleared', () => {
    expect(shouldClearAmount({ amountCurrency: 'THB', fromPrefill: true, shown: 'THB', settled: null })).toBe(true)
  })
})

describe('shouldClearAmount — typed amount (existing behaviour kept)', () => {
  it('kept when the unit does not change, cleared when the displayed or the settled unit differs', () => {
    expect(shouldClearAmount({ amountCurrency: 'THB', fromPrefill: false, shown: 'THB', settled: 'THB' })).toBe(false)
    expect(shouldClearAmount({ amountCurrency: 'THB', fromPrefill: false, shown: 'USD', settled: undefined })).toBe(true)
    expect(shouldClearAmount({ amountCurrency: 'THB', fromPrefill: false, shown: 'THB', settled: 'USD' })).toBe(true)
  })

  it('typed while no unit was shown: adopts the next unit (never cleared for that)', () => {
    expect(shouldClearAmount({ amountCurrency: null, fromPrefill: false, shown: 'USD', settled: 'USD' })).toBe(false)
    expect(shouldClearAmount({ amountCurrency: null, fromPrefill: false, shown: null, settled: undefined })).toBe(false)
  })

  it('an unknown settled currency leaves a typed amount alone (submit is blocked by the channel reasons instead)', () => {
    expect(shouldClearAmount({ amountCurrency: 'THB', fromPrefill: false, shown: 'THB', settled: null })).toBe(false)
  })
})
