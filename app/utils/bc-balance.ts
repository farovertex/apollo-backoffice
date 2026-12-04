/**
 * BUG-125 (human decision 2026-12-03 "เติม BC ที่เช็คยอด") — the BO side of "balance per Business Center".
 *
 * A TikTok login can be admin of several Business Centers (root + subs, FEAT-059) and each BC has its own wallet.
 * The API keeps the balance per BC (`BcOrganization.balance*`), names the BC of the account-level balance
 * (`TikTokAccount.balanceOrgId`) and **refuses** an account-level top-up of a multi-BC login that does not name the
 * BC (`bcOrgId`). The BO therefore:
 *   - decides "multi-BC" exactly like the API: **≥ 2 orgs of the login with `missingSince === null`**
 *     (`TikTokAccount.organizationCount` on the list, the live rows of `GET …/organizations` when it was read);
 *   - for a multi-BC login makes the admin pick (or be scoped to) one BC, shows that BC's name + `…last4` + its own
 *     balance/currency, and sends that `bcOrgId` — never a guessed BC, never a guessed currency;
 *   - for a single-BC login changes nothing at all (no new request key, no new element).
 *
 * The refusal texts below are the API's own (`apollo-api/src/topup/topup.service.ts`, `ORG_NOT_FOUND` of
 * `bc-organizations.service.ts`), copied byte for byte so the reason shown **before** a request is the same one the
 * API would answer with. The API's answer stays the authority: whatever it returns is shown as it comes.
 */
import { REPORT_DASH } from './reports'
import { balanceAmountText } from './topup'
import type { BcOrganization, TikTokAccount } from '#shared/types/tiktok-accounts'

/** `TOPUP_BC_ORG_REQUIRED.error` — multi-BC login, no BC named */
export const BC_ORG_REQUIRED_TEXT = 'บัญชีนี้มีหลาย BC — ระบุ BC ที่จะเติม (bcOrgId)'
/** `TOPUP_BC_ORG_MISSING.error` — the BC is not in the login's last Sync any more */
export const BC_ORG_MISSING_TEXT = 'BC นี้ไม่อยู่ในบัญชีแล้ว (หายจาก Sync ล่าสุด) — กด Sync ก่อน'
/** `ORG_NOT_FOUND` — the org is not one of this login's */
export const BC_ORG_NOT_FOUND_TEXT = 'ไม่พบ org'
/** `TOPUP_CURRENCY_UNKNOWN.error` — the API's row error for a BC that has no balance read yet */
export const BC_CURRENCY_UNKNOWN_TEXT = 'ยังไม่รู้สกุลเงินของบัญชีนี้ — กด Sync ก่อน'
/** `TOPUP_BC_ORG_UNKNOWN.error` — advertiser level: the advertiser's BC is not a live BC of the login */
export const BC_ORG_UNKNOWN_TEXT = 'ไม่รู้ว่า advertiser นี้อยู่ BC ไหนของบัญชี — กด Sync ก่อน'
/** `TOPUP_BC_ORG_ONE_ACCOUNT` — 400 of a bulk request that names a BC (the bulk modal never sends one) */
export const BC_ORG_ONE_ACCOUNT_TEXT = 'ระบุ BC (bcOrgId) ได้กับคำสั่งที่มีบัญชีเดียวเท่านั้น'

/** the BC's that the API counts (`missingSince === null`), in the API's order */
export function bcLiveOrgs(orgs: readonly BcOrganization[] | null | undefined): BcOrganization[] {
  return (orgs ?? []).filter(org => !org.missingSince)
}

/** multi-BC = ≥ 2 live orgs — the API's `isSingleBc()` negated (`organizationCount` counts the same rows) */
export function isMultiBcCount(count: number | null | undefined): boolean {
  return (count ?? 0) >= 2
}

/** `true` ⇔ the account-level flows of this login must name a BC (the list's own count) */
export function isMultiBcAccount(account: Pick<TikTokAccount, 'organizationCount'> | null | undefined): boolean {
  return isMultiBcCount(account?.organizationCount)
}

/** `…3809` — the last 4 characters of an `org_id` (`REPORT_DASH` when unknown) */
export function bcOrgTail(orgId: string | null | undefined): string {
  if (!orgId) return REPORT_DASH
  return orgId.length > 4 ? `…${orgId.slice(-4)}` : orgId
}

/** `<name> …3809` — what every BC picker / label prints; a BC without a name reads `BC …3809` */
export function bcOrgLabel(name: string | null | undefined, orgId: string | null | undefined): string {
  return `${(name ?? '').trim() || 'BC'} ${bcOrgTail(orgId)}`
}

/** the BC's own currency, uppercase; `null` = no balance read of this BC yet (the API refuses a round then) */
export function bcOrgCurrency(org: Pick<BcOrganization, 'balanceCurrency'> | null | undefined): string | null {
  const c = (org?.balanceCurrency ?? '').trim().toUpperCase()
  return c || null
}

/** `1,234.50 USD` of one BC; `''` when that BC has no amount yet (the caller prints its own "no balance" word) */
export function bcOrgBalanceText(org: Pick<BcOrganization, 'balanceAmount' | 'balanceCurrency'> | null | undefined): string {
  const amount = balanceAmountText(org?.balanceAmount)
  if (!amount) return ''
  const currency = bcOrgCurrency(org)
  return currency ? `${amount} ${currency}` : amount
}

/** the word printed for a BC that has no balance read yet */
export const BC_NO_BALANCE_TEXT = 'ยังไม่มียอด'

/** a multi-BC login whose account-level number has no `balanceOrgId` (read before BUG-125): say so, never hide it */
export const BALANCE_ORG_UNKNOWN_TEXT = 'ไม่รู้ว่าเป็นยอดของ BC ไหน'

/** the label under a multi-BC login's account-level number: `BC <name> …last4`, or the "unknown BC" warning */
export function balanceOrgText(
  account: Pick<TikTokAccount, 'bcOrgId' | 'bcOrgName' | 'balanceOrgId'>,
  orgs?: readonly BcOrganization[] | null
): string {
  const id = account.balanceOrgId ?? null
  return id ? `ยอดของ ${bcOrgLabel(balanceOrgName(account, orgs), id)}` : BALANCE_ORG_UNKNOWN_TEXT
}

/**
 * The name of the BC the account-level balance belongs to (`balanceOrgId`), as far as the caller knows it: the
 * root's name from the account row, else the org list when it was read, else `null` (the label then prints
 * `BC …last4`).
 */
export function balanceOrgName(
  account: Pick<TikTokAccount, 'bcOrgId' | 'bcOrgName' | 'balanceOrgId'>,
  orgs?: readonly BcOrganization[] | null
): string | null {
  const id = account.balanceOrgId ?? null
  if (!id) return null
  if (id === account.bcOrgId && account.bcOrgName) return account.bcOrgName
  return orgs?.find(org => org.orgId === id)?.name ?? null
}

/**
 * BUG-133 — `true` ⇔ the account-level number of the row (`balanceAmount` / `balanceCurrency`) is the wallet of a BC other
 * than the one the row stands for (`bcOrgId`): e.g. a sub BC that went missing from Sync since it was last read. Such a
 * number is never the login's own, so the surfaces that print it name the BC (`balanceOrgText`) even on a single-BC login.
 */
export function balanceOrgIsForeign(account: Pick<TikTokAccount, 'bcOrgId' | 'balanceOrgId'> | null | undefined): boolean {
  return !!account?.balanceOrgId && !!account.bcOrgId && account.balanceOrgId !== account.bcOrgId
}

/** why the BO will not let a top-up of this BC leave (the API's own text), `null` = it may */
export function bcOrgTopupBlockedReason(org: BcOrganization | null | undefined): string | null {
  if (!org) return BC_ORG_NOT_FOUND_TEXT
  if (org.missingSince) return BC_ORG_MISSING_TEXT
  if (!bcOrgCurrency(org)) return BC_CURRENCY_UNKNOWN_TEXT
  return null
}

/**
 * An account-level round scoped to one BC of a login that counts as single-BC (the BC is still named in the body):
 * the API's texts for a BC that is not the login's (`ไม่พบ org`) or gone from Sync, `null` = it may be sent.
 * A login without any org row (`[]`) is left to the API — it accepts the account's own BC there — and an unread
 * list (`null`) decides nothing.
 */
export function bcOrgScopedBlockedReason(
  orgs: readonly BcOrganization[] | null | undefined,
  orgId: string | null | undefined
): string | null {
  if (!orgs || orgs.length === 0 || !orgId) return null
  const org = orgs.find(o => o.orgId === orgId)
  if (!org) return BC_ORG_NOT_FOUND_TEXT
  return org.missingSince ? BC_ORG_MISSING_TEXT : null
}
