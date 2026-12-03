/**
 * BUG-125 — the BO side of "balance per Business Center" (`app/utils/bc-balance.ts`): the multi-BC rule is the API's
 * (≥ 2 orgs without `missingSince`), the refusal texts are the API's byte for byte, and a multi-BC login's
 * account-level number is never printed without its BC. Imported by relative path (no Nuxt runtime).
 */
import { describe, expect, it } from 'vitest'
import {
  BALANCE_ORG_UNKNOWN_TEXT,
  BC_CURRENCY_UNKNOWN_TEXT,
  BC_ORG_MISSING_TEXT,
  BC_ORG_NOT_FOUND_TEXT,
  BC_ORG_REQUIRED_TEXT,
  balanceOrgName,
  balanceOrgText,
  bcLiveOrgs,
  bcOrgBalanceText,
  bcOrgCurrency,
  bcOrgLabel,
  bcOrgScopedBlockedReason,
  bcOrgTail,
  bcOrgTopupBlockedReason,
  isMultiBcAccount,
  isMultiBcCount
} from '../../app/utils/bc-balance'
import type { BcOrganization } from '../../shared/types/tiktok-accounts'

function org(orgId: string, extra: Partial<BcOrganization> = {}): BcOrganization {
  return {
    id: `row-${orgId}`,
    tiktokAccountId: 'acc',
    workspaceId: 'ws',
    orgId,
    name: null,
    parentOrgId: null,
    parentSource: null,
    isRoot: false,
    multiTierType: null,
    organizationType: null,
    status: null,
    currency: null,
    creatorId: null,
    verified: null,
    passTwoStepVerify: null,
    role: null,
    timezone: null,
    bcOrder: 0,
    advertiserCount: 0,
    lastDiscoverAt: null,
    lastDiscoverError: null,
    missingSince: null,
    balanceAmount: null,
    balanceCurrency: null,
    balanceAt: null,
    balanceError: null,
    createdAt: '2026-12-03T00:00:00.000Z',
    updatedAt: '2026-12-03T00:00:00.000Z',
    ...extra
  }
}

describe('multi-BC rule (the API\'s isSingleBc negated)', () => {
  it('≥ 2 live orgs is multi-BC; 0 / 1 / unknown is not', () => {
    expect(isMultiBcCount(2)).toBe(true)
    expect(isMultiBcCount(5)).toBe(true)
    expect(isMultiBcCount(1)).toBe(false)
    expect(isMultiBcCount(0)).toBe(false)
    expect(isMultiBcCount(undefined)).toBe(false)
    expect(isMultiBcAccount({ organizationCount: 2 })).toBe(true)
    expect(isMultiBcAccount({ organizationCount: 1 })).toBe(false)
    expect(isMultiBcAccount(null)).toBe(false)
  })

  it('a missing org does not count', () => {
    const rows = [org('1110101'), org('2220202', { missingSince: '2026-12-01T00:00:00.000Z' })]
    expect(bcLiveOrgs(rows).map(o => o.orgId)).toEqual(['1110101'])
    expect(bcLiveOrgs(null)).toEqual([])
  })
})

describe('labels', () => {
  it('name + …last4, a nameless BC reads "BC …last4"', () => {
    expect(bcOrgTail('7616636543968673809')).toBe('…3809')
    expect(bcOrgLabel('Sub A', '7616636543968670202')).toBe('Sub A …0202')
    expect(bcOrgLabel(null, '7616636543968670202')).toBe('BC …0202')
    expect(bcOrgLabel('  ', '7616636543968670202')).toBe('BC …0202')
  })

  it('a BC balance prints grouped digits + its own currency, nothing when unread', () => {
    expect(bcOrgBalanceText(org('1', { balanceAmount: '6091.06', balanceCurrency: 'thb' }))).toBe('6,091.06 THB')
    expect(bcOrgBalanceText(org('1'))).toBe('')
    expect(bcOrgCurrency(org('1', { balanceCurrency: ' usd ' }))).toBe('USD')
    expect(bcOrgCurrency(org('1'))).toBeNull()
  })

  it('the account-level number of a multi-BC login always names its BC', () => {
    const account = { bcOrgId: '7616636543968670101', bcOrgName: 'Root', balanceOrgId: '7616636543968670101' }
    expect(balanceOrgName(account)).toBe('Root')
    expect(balanceOrgText(account)).toBe('ยอดของ Root …0101')
    const sub = { ...account, balanceOrgId: '7616636543968670202' }
    expect(balanceOrgName(sub)).toBeNull()
    expect(balanceOrgText(sub)).toBe('ยอดของ BC …0202')
    expect(balanceOrgText(sub, [org('7616636543968670202', { name: 'Sub' })])).toBe('ยอดของ Sub …0202')
    expect(balanceOrgText({ ...account, balanceOrgId: null })).toBe(BALANCE_ORG_UNKNOWN_TEXT)
  })
})

describe('bcOrgTopupBlockedReason — the API\'s refusal texts, before the request', () => {
  it('texts are the API\'s byte for byte', () => {
    expect(BC_ORG_REQUIRED_TEXT).toBe('บัญชีนี้มีหลาย BC — ระบุ BC ที่จะเติม (bcOrgId)')
    expect(BC_ORG_MISSING_TEXT).toBe('BC นี้ไม่อยู่ในบัญชีแล้ว (หายจาก Sync ล่าสุด) — กด Sync ก่อน')
    expect(BC_ORG_NOT_FOUND_TEXT).toBe('ไม่พบ org')
    expect(BC_CURRENCY_UNKNOWN_TEXT).toBe('ยังไม่รู้สกุลเงินของบัญชีนี้ — กด Sync ก่อน')
  })

  it('unknown org / missing org / no balance read → blocked; a read BC → open', () => {
    expect(bcOrgTopupBlockedReason(null)).toBe(BC_ORG_NOT_FOUND_TEXT)
    expect(bcOrgTopupBlockedReason(org('1', { missingSince: '2026-12-01T00:00:00.000Z', balanceCurrency: 'THB' }))).toBe(BC_ORG_MISSING_TEXT)
    expect(bcOrgTopupBlockedReason(org('1'))).toBe(BC_CURRENCY_UNKNOWN_TEXT)
    // the raw organizations-API currency is NOT a balance read: the API refuses, so does the BO (never guess)
    expect(bcOrgTopupBlockedReason(org('1', { currency: 'USD' }))).toBe(BC_CURRENCY_UNKNOWN_TEXT)
    expect(bcOrgTopupBlockedReason(org('1', { balanceAmount: '0', balanceCurrency: 'USD' }))).toBeNull()
  })
})

describe('bcOrgScopedBlockedReason (scoped account-level round, single-BC login)', () => {
  const live = org('7600000000000005001')
  const gone = org('7600000000000005002', { missingSince: '2026-12-01T00:00:00.000Z' })

  it('a live BC of the login may be sent', () => {
    expect(bcOrgScopedBlockedReason([live], live.orgId)).toBeNull()
  })

  it('a BC that disappeared from Sync → the API text, nothing is sent', () => {
    expect(bcOrgScopedBlockedReason([live, gone], gone.orgId)).toBe(BC_ORG_MISSING_TEXT)
  })

  it('a BC that is not a row of the login → "ไม่พบ org"', () => {
    expect(bcOrgScopedBlockedReason([live], '7600000000000009999')).toBe(BC_ORG_NOT_FOUND_TEXT)
  })

  it('no org row at all / list not read / no BC named → left to the API', () => {
    expect(bcOrgScopedBlockedReason([], live.orgId)).toBeNull()
    expect(bcOrgScopedBlockedReason(null, live.orgId)).toBeNull()
    expect(bcOrgScopedBlockedReason([live], null)).toBeNull()
  })
})
