/**
 * FEAT-021 — presentation rules of one top-up round, shared by the advertisers slide-over (`ta-adv-topup-*`)
 * and the `/topups` page (`tp-row-*`). api-contract.md v1 §3/§4 and the **v1.1 addendum §C** decide which
 * element a row renders; this file is the single implementation of that table so the two surfaces can never
 * drift apart.
 *
 * Nothing here talks to the API and nothing invents a state: the API owns the status, the BO owns the words.
 * FEAT-029 adds the two words of an auto round: `topupTrigger()` (missing field ⇒ `manual`) and
 * `topupRequesterName()` (`requestedBy: null` ⇒ "ระบบ").
 *
 * FEAT-051 (api-contract v1 §1/§6, spec "UI behaviour") adds the **card channel** on top of exactly the same
 * table: `topupChannel()` reads a missing `channel` as `qr`, the three new states get a badge, and
 * `topupRowActions()` learns three buttons (`approve` / `cancel` / `otp`). **Every QR rule above is untouched**
 * (AC-31): `topupAmountError(amount)` with one argument still answers with the QR minimum, and no existing
 * function changed its name, its signature or its result.
 *
 * FEAT-053 (api-contract v1 §1/§3, AC-19/AC-22) — the numbers stop being hardcoded: `topupCardLimit()`,
 * `topupQrMinAmount()` and `topupRemainingToday()` read what `GET /topups/options` sent (`useTopupOptions`) and
 * fall back to `TOPUP_CARD_LIMITS` / `TOPUP_MIN_AMOUNT` **silently** when it did not answer, so every FEAT-051
 * rule still holds when the new endpoint is down. `accountAutoTopupChannel()` reads the account's auto channel.
 *
 * FEAT-075 (api-contract v1 §1.1/§3, spec "UI behaviour") — the auto top-up **rule** is per account now:
 * `accountAutoTopupConfig()` mirrors the API's `effectiveAutoTopupConfig()` (the block of the view wins, a row
 * without it is "off" with the legacy `autoTopupChannel` as its channel), `accountAutoTopupChannel()` reads
 * through it, `accountAutoTopupLabel()` is the text of the list chip `ta-auto-config`, and `isAutoTopupCard()` /
 * `autoTopupCardLabel()` are what the Edit modal's card select offers. Nothing here reads the system settings any
 * more — `rules` / `minAmounts` are gone from `/settings/auto-topup`.
 *
 * FEAT-077 (api-contract v1 §6.3/§6.4, spec "UI behaviour") — a QR round whose prefix is linked to a Telegram group
 * is **paid in the group**: `topupInTelegram()` is the one gate (block `pending`/`sent` while the round is still in
 * its QR phase), `topupRowActions()` answers `NO_ACTIONS` for it (the API would 409 a claim anyway),
 * `topupTelegramLine()` is the text of `<prefix>-telegram`, `topupBadgeLabel()`/`topupBadgeColor()` read
 * `รอจ่ายใน Telegram` for `readyToPay` + `sent`, and `topupCheckInfo()` prefixes `แจ้งจาก Telegram (<name>) · ` on a
 * `verifying` round somebody confirmed from the group. A missing/`null` block changes nothing.
 */
// `formatInt` is auto-imported inside the Nuxt app; the explicit import is what makes `tests/unit/*.test.ts`
// (plain vitest, no Nuxt runtime) able to import this module by relative path.
import { REPORT_DASH, formatClock, formatInt } from './reports'
// BUG-132 — `bc-balance.ts` imports this file back for `balanceAmountText`; both only call each other at run time
import { bcOrgLabel } from './bc-balance'
import type { AdminRole } from '#shared/types/auth'
import type { PaymentCardView } from '#shared/types/payment-cards'
import type { AccountAutoTopupCard, TikTokAccount } from '#shared/types/tiktok-accounts'
import type { TopupCardLimit, TopupCardSnapshot, TopupChannel, TopupOptionsResponse, TopupStatus, TopupTelegramStatus, TopupTrigger, TopupView, TopupWorkspaceRef } from '#shared/types/topups'

/** `TOPUP_MIN_AMOUNT` of the API (api-contract §1). The API's 400 body stays the authority — this is the hint. */
export const TOPUP_MIN_AMOUNT = 400

/**
 * FEAT-051 — the **default** `TOPUP_CARD_LIMITS` of the API (api-contract §3), mirrored here as a hint only.
 *
 * FEAT-053 — `GET /topups/options` is now the source of these numbers (`useTopupOptions`), and this table is
 * only the **fallback** used when that request did not answer 200 (spec assumption 9: the FEAT-051 UI rules keep
 * working byte for byte when the new endpoint is down). Nothing else reads it directly — go through
 * `topupCardLimit()` / `topupQrMinAmount()`.
 */
export const TOPUP_CARD_LIMITS: Record<string, { min: number, maxPerRound: number }> = {
  USD: { min: 10, maxPerRound: 500 },
  THB: { min: 400, maxPerRound: 20_000 }
}

/** the per-round rule the popover validates against: `min`/`maxPerRound` only (the per-day cap is the API's) */
export interface TopupRoundLimit {
  min: number
  maxPerRound: number
}

/**
 * FEAT-053 — the card limits of one currency: the server's table when `GET /topups/options` answered, else the
 * fallback above. `null` = that currency has no card channel at all (same meaning as before).
 */
export function topupCardLimit(
  currency: string | null | undefined,
  options?: TopupOptionsResponse | null
): TopupRoundLimit | null {
  const key = (currency ?? '').toUpperCase()
  if (!key) return null
  const fromApi = options?.card?.limits?.[key]
  if (fromApi) return { min: fromApi.min, maxPerRound: fromApi.maxPerRound }
  // the endpoint answered and simply does not list this currency → no card channel (do not fall back)
  if (options?.card?.limits) return null
  return TOPUP_CARD_LIMITS[key] ?? null
}

/**
 * FEAT-053 — `qr.minAmount` of the server, falling back to the hardcoded `TOPUP_MIN_AMOUNT`.
 *
 * TASK-topup-min-currency (2026-10-16): the QR minimum follows the **account's currency**, same rule as the card
 * channel (`min` of that currency's limits row; USD → 10). Order of truth:
 *   1. the server answered **for this account** (`card.account` present) → `qr.minAmount` is already per currency;
 *   2. a currency is known → `min` of that currency's row (the server's table when it answered, else the fallback);
 *   3. otherwise the server's global `qr.minAmount`, else `TOPUP_MIN_AMOUNT` (THB, the old behaviour).
 * Mirrors `qrMinAmountFor()` in the API — change one, change the other.
 */
export function topupQrMinAmount(options?: TopupOptionsResponse | null, currency?: string | null): number {
  const perAccount = options?.card?.account ? options.qr?.minAmount : undefined
  if (Number.isInteger(perAccount)) return perAccount as number
  const key = (currency ?? '').toUpperCase()
  if (key) {
    const row = options?.card?.limits ? options.card.limits[key] : TOPUP_CARD_LIMITS[key]
    if (row && Number.isInteger(row.min)) return row.min
  }
  const min = options?.qr?.minAmount
  return Number.isInteger(min) ? (min as number) : TOPUP_MIN_AMOUNT
}

/**
 * TASK-topup-min-currency — the lowest QR minimum over every currency (10 with the default table): the floor of a
 * number input that serves accounts of **mixed or unknown** currencies (the bulk modal). The API's per-row 400 is
 * the real check; this only stops the browser from refusing a valid 10 USD before the handler runs.
 */
export function topupQrMinFloor(options?: TopupOptionsResponse | null): number {
  const table = options?.card?.limits ?? TOPUP_CARD_LIMITS
  const mins = Object.values(table).map(row => row.min).filter(Number.isInteger)
  return Math.min(topupQrMinAmount(options), ...mins)
}

/** unit word of the QR-minimum message: THB and "unknown" keep the historical `บาท`, any other currency its ISO code */
export function topupQrUnit(currency?: string | null): string {
  const key = (currency ?? '').toUpperCase()
  return key && key !== 'THB' ? key : 'บาท'
}

/** FEAT-053 — the whole limit row of the account's currency (incl. `maxPerDay`/`autoAmount`), API only */
export function topupAccountLimit(options?: TopupOptionsResponse | null): TopupCardLimit | null {
  return options?.card?.account?.limit ?? null
}

/**
 * FEAT-053 (AC-22) — how much of the per-day cap is left for this account+currency, or `null` when there is no
 * cap (`maxPerDay: null`) or the options could not be read. `null` ⇒ the "เหลือวันนี้" line is not rendered.
 */
export function topupRemainingToday(options?: TopupOptionsResponse | null): number | null {
  const remaining = options?.card?.account?.remainingToday
  return typeof remaining === 'number' ? remaining : null
}

/** FEAT-053 — "เหลือวันนี้ 100 USD" */
export function remainingTodayText(remaining: number, currency: string | null | undefined): string {
  return currency ? `เหลือวันนี้ ${formatInt(remaining)} ${currency}` : `เหลือวันนี้ ${formatInt(remaining)}`
}

/** FEAT-075 — the account's auto top-up rule as the BO reads it: never `undefined`, never a partial block */
export interface AccountAutoTopupState {
  enabled: boolean
  channel: TopupChannel
  cardId: string | null
  minBalance: number | null
  amount: number | null
  card: AccountAutoTopupCard | null
}

/** FEAT-075 — "nothing configured": what a row written before the feature reads as (api-contract §1.1) */
export const AUTO_TOPUP_CONFIG_OFF: AccountAutoTopupState = {
  enabled: false,
  channel: 'qr',
  cardId: null,
  minBalance: null,
  amount: null,
  card: null
}

/** an account as this module reads it — `null`/missing keys are the normal case for an older API or a stub */
type AccountConfigSource = Partial<Pick<TikTokAccount, 'autoTopupConfig' | 'autoTopupChannel'>> | null | undefined

function intOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * FEAT-075 (api-contract §1.1 `effectiveAutoTopupConfig`, mirrored for the browser) — **the one** reader of an
 * account's auto top-up rule. The block of the new view wins; a row/stub without it degrades to "off" with the
 * legacy `autoTopupChannel` as the channel (so a GOD who had picked `card` before the feature still sees `card`).
 * Numbers that are not finite (hand-written Mongo) read as `null`, exactly like the API's reader.
 */
export function accountAutoTopupConfig(account: AccountConfigSource): AccountAutoTopupState {
  const block = account?.autoTopupConfig
  if (!block) {
    return { ...AUTO_TOPUP_CONFIG_OFF, channel: account?.autoTopupChannel === 'card' ? 'card' : 'qr' }
  }
  return {
    enabled: block.enabled === true,
    channel: block.channel === 'card' ? 'card' : 'qr',
    cardId: block.cardId ?? null,
    minBalance: intOrNull(block.minBalance),
    amount: intOrNull(block.amount),
    card: block.card ?? null
  }
}

/**
 * FEAT-053 — the auto top-up channel of an account: a row written before the feature (and an API that predates
 * it) reads `qr`, exactly like the API's schema default (api-contract §3).
 *
 * FEAT-075 — the channel now lives in `autoTopupConfig`; the legacy top-level `autoTopupChannel` is only the
 * fallback for a row/stub without the block.
 */
export function accountAutoTopupChannel(account: AccountConfigSource): TopupChannel {
  return accountAutoTopupConfig(account).channel
}

/** FEAT-075 — `?` is what a configured-but-incomplete number reads as on the chip (never an empty gap) */
function configNumberText(value: number | null): string {
  return value === null ? '?' : formatInt(value)
}

/**
 * FEAT-075 (spec "UI behaviour" → accounts list) — the text of the `ta-auto-config` chip of one account:
 * `Auto: ปิด` · `Auto: QR 500/2,000 THB` · `Auto: บัตร ****1234 500/2,000 USD`. The numbers are
 * `minBalance/amount` (`?` when one of them is null), the currency the account's `balanceCurrency` (omitted while
 * it is unknown) and the mask only exists on the card channel once the API resolved a card.
 */
export function accountAutoTopupLabel(
  account: Partial<Pick<TikTokAccount, 'autoTopupConfig' | 'autoTopupChannel' | 'balanceCurrency'>> | null | undefined
): string {
  const config = accountAutoTopupConfig(account)
  if (!config.enabled) return 'Auto: ปิด'
  const parts = [`Auto: ${TOPUP_CHANNEL_LABEL[config.channel]}`]
  if (config.channel === 'card' && config.card?.last4) parts.push(cardMask(config.card.last4))
  parts.push(`${configNumberText(config.minBalance)}/${configNumberText(config.amount)}`)
  if (account?.balanceCurrency) parts.push(account.balanceCurrency)
  return parts.join(' ')
}

export type TopupBadgeColor = 'neutral' | 'primary' | 'info' | 'warning' | 'success' | 'error'

/** spec "สถานะของหนึ่งรอบ" — one label and one colour per status */
export const TOPUP_BADGE: Record<TopupStatus, { label: string, color: TopupBadgeColor }> = {
  waitingQr: { label: 'กำลังรอ QR code', color: 'neutral' },
  qrFailed: { label: 'ขอ QR ไม่สำเร็จ', color: 'error' },
  readyToPay: { label: 'Ready to pay', color: 'primary' },
  paying: { label: 'กำลังจ่ายเงิน', color: 'warning' },
  verifying: { label: 'กำลังตรวจสอบเงิน', color: 'info' },
  paid: { label: 'สำเร็จ', color: 'success' },
  notFound: { label: 'ไม่พบยอด', color: 'error' },
  expired: { label: 'QR หมดอายุ', color: 'neutral' },
  // FEAT-051 (spec "UI behaviour") — the three states of the card channel
  pendingApproval: { label: 'รออนุมัติ', color: 'neutral' },
  awaitingOtp: { label: 'รอ OTP', color: 'warning' },
  cardFailed: { label: 'จ่ายด้วยบัตรไม่สำเร็จ', color: 'error' }
}

/** FEAT-051 — the word on the channel badge / the channel chooser */
export const TOPUP_CHANNEL_LABEL: Record<TopupChannel, string> = {
  qr: 'QR',
  card: 'บัตร'
}

/** every status, in the order of the state machine — the `status` filter of the history tab */
export const TOPUP_STATUSES = Object.keys(TOPUP_BADGE) as TopupStatus[]

/** badge text of a row: `paying` carries the name of the admin holding the lease (v1.1 §C) */
export function topupBadgeLabel(topup: TopupView | null | undefined): string {
  if (!topup) return ''
  // FEAT-077 — the one override: a QR posted to the group waits for a payer **there**
  if (isTelegramReadyToPay(topup)) return TOPUP_TELEGRAM_BADGE.label
  const base = TOPUP_BADGE[topup.status]?.label ?? topup.status
  if (topup.status === 'paying' && topup.payingBy?.displayName) {
    return `${base} · ${topup.payingBy.displayName}`
  }
  return base
}

export function topupBadgeColor(topup: TopupView | null | undefined): TopupBadgeColor {
  if (topup && isTelegramReadyToPay(topup)) return TOPUP_TELEGRAM_BADGE.color
  return topup ? (TOPUP_BADGE[topup.status]?.color ?? 'neutral') : 'neutral'
}

function remainingMs(iso: string | null | undefined, now: number): number {
  if (!iso) return 0
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return 0
  return Math.max(0, t - now)
}

/** milliseconds left on the 24 h QR clock (`qrExpiresAt`); 0 when there is no QR or it is over */
export function qrRemainingMs(topup: TopupView | null | undefined, now = Date.now()): number {
  return remainingMs(topup?.qrExpiresAt, now)
}

/** milliseconds left on the 5 min claim lease (`payingExpiresAt`); 0 when nobody holds it */
export function leaseRemainingMs(topup: TopupView | null | undefined, now = Date.now()): number {
  if (!topup || topup.status !== 'paying') return 0
  return remainingMs(topup.payingExpiresAt, now)
}

/** FEAT-051 — milliseconds left on the approval clock (`approvalExpiresAt`, `TOPUP_APPROVAL_TTL_HOURS`) */
export function approvalRemainingMs(topup: TopupView | null | undefined, now = Date.now()): number {
  if (!topup || topup.status !== 'pendingApproval') return 0
  return remainingMs(topup.approvalExpiresAt, now)
}

/** FEAT-051 — milliseconds left on the bank's OTP (`humanTask.expiresAt`, `TOPUP_OTP_WAIT_MS`) */
export function otpRemainingMs(topup: TopupView | null | undefined, now = Date.now()): number {
  return remainingMs(topup?.humanTask?.expiresAt, now)
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

/** `4:59` — mm:ss, used for the claim lease (v1.1 §C `ta-adv-topup-lease-remain`) */
export function formatRemain(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(total / 60)}:${pad(total % 60)}`
}

/** `23:59:01` — hh:mm:ss, used for the QR clock (v1.1 §C `ta-adv-topup-qr-remain`) */
export function formatRemainLong(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`
}

/** the admin looking at the row — only the id and the roles matter for the action rules */
export interface TopupViewer {
  id: string | null
  roles: AdminRole[]
}

/**
 * Which controls the row renders (v1.1 §C). Exactly one of `pay` / `open` is ever true; `recheck` comes with
 * `pay` on `notFound`, `release` is the GOD-only lease breaker of someone else's `paying` round.
 */
export interface TopupRowActions {
  /** start a new round: "จ่ายเงิน", or "ลองใหม่" when `retry` */
  pay: boolean
  /** the pay button is a retry of a failed round (same amount prefilled) */
  retry: boolean
  /** `claim` + pay modal ("Ready to pay" / re-open my own `paying` round) */
  open: boolean
  /** GOD breaks someone else's lease ("ปลดการจอง", AC-19) */
  release: boolean
  /** "ตรวจอีกครั้ง" on a `notFound` round (AC-8b / D15) */
  recheck: boolean
  /** FEAT-051 — "จ่ายเงิน" on a `pendingApproval` card round: the confirm dialog → `POST /topups/:id/approve` */
  approve: boolean
  /** FEAT-051 — "ยกเลิก" a `pendingApproval` card round → `POST /topups/:id/cancel` */
  cancel: boolean
  /** FEAT-051 — "กรอก OTP" on an `awaitingOtp` round → the OTP modal */
  otp: boolean
}

const NO_ACTIONS: TopupRowActions = {
  pay: false,
  retry: false,
  open: false,
  release: false,
  recheck: false,
  approve: false,
  cancel: false,
  otp: false
}

/** only GOD and Payment may change a round; Admin is read-only (spec D17) */
export function canPayTopups(viewer: TopupViewer): boolean {
  return viewer.roles.includes('GOD') || viewer.roles.includes('Payment')
}

export function canReleaseTopups(viewer: TopupViewer): boolean {
  return viewer.roles.includes('GOD')
}

export function topupRowActions(topup: TopupView | null | undefined, viewer: TopupViewer): TopupRowActions {
  if (!canPayTopups(viewer)) return NO_ACTIONS

  if (!topup) return { ...NO_ACTIONS, pay: true }

  // FEAT-077 — paid in the Telegram group: no pay / open / claim / release (claim + qr answer 409 `reason: 'telegram'`)
  if (topupInTelegram(topup)) return NO_ACTIONS

  switch (topup.status) {
    case 'qrFailed':
      return { ...NO_ACTIONS, pay: true, retry: true }
    case 'expired':
    case 'paid':
      return { ...NO_ACTIONS, pay: true }
    case 'notFound':
      return { ...NO_ACTIONS, pay: true, recheck: true }
    case 'readyToPay':
      return { ...NO_ACTIONS, open: true }
    case 'paying':
      // FEAT-051 — a card round in `paying` is the worker's: there is no lease, no QR and no claim to break
      if (topupChannel(topup) === 'card') return NO_ACTIONS
      return topup.payingBy && viewer.id && topup.payingBy.id === viewer.id
        ? { ...NO_ACTIONS, open: true }
        : { ...NO_ACTIONS, release: canReleaseTopups(viewer) }
    // FEAT-051 (spec "UI behaviour", AC-34)
    case 'pendingApproval':
      return { ...NO_ACTIONS, approve: true, cancel: true }
    case 'awaitingOtp':
      return { ...NO_ACTIONS, otp: true }
    case 'cardFailed':
      return { ...NO_ACTIONS, pay: true, retry: true }
    // waitingQr and verifying are worker/scheduler territory — the row only shows a badge
    default:
      return NO_ACTIONS
  }
}

/** the amount a retry starts from (L-2: a new round with the amount of the failed one) */
export function retryAmount(topup: TopupView | null | undefined): number | undefined {
  return topup && Number.isInteger(topup.amount) ? topup.amount : undefined
}

/** upper-case currency code; `null` for empty / missing (= unknown) */
export function normCurrency(c: string | null | undefined): string | null {
  return (c ?? '').trim().toUpperCase() || null
}

/**
 * BUG-133 (round 2) — must the amount in the pay popover's field be cleared? A figure is never shown or sent under another
 * currency than the one it was written in. Pure so the rule is unit-tested.
 *  - `amountCurrency`: the currency the figure was written in — the typed amount: the unit shown when it was typed (`null` =
 *    no unit was shown, it adopts the next one); a retry prefill: the failed round's own currency (`null` = unknown).
 *  - `fromPrefill`: the figure is still the untouched retry prefill (the admin has not typed since).
 *  - `shown`: the unit the label prints now (`null` = none printed — multi-BC before a BC is chosen).
 *  - `settled`: the currency the options answer says will be charged; `undefined` = not answered yet, `null` = answered
 *    "unknown".
 * Kept only when the two currencies are known and equal. A prefill whose currency is unknown is cleared; so is a prefill when
 * the answer cannot name the currency (a typed amount is left alone then, as before — submit stays blocked on that anyway).
 */
export function shouldClearAmount(input: {
  amountCurrency: string | null | undefined
  fromPrefill: boolean
  shown: string | null | undefined
  settled: string | null | undefined
}): boolean {
  const own = normCurrency(input.amountCurrency)
  if (!own) return input.fromPrefill
  const shown = normCurrency(input.shown)
  if (shown && shown !== own) return true
  if (input.settled === undefined) return false
  const settled = normCurrency(input.settled)
  if (!settled) return input.fromPrefill
  return settled !== own
}

/** "ตรวจแล้ว 3 ครั้ง · ล่าสุด 12:35" (+ the error of the last check) — `ta-adv-topup-check-info` */
export function topupCheckInfo(topup: TopupView | null | undefined): string {
  if (!topup) return ''
  const parts: string[] = [`ตรวจแล้ว ${topup.checkCount ?? 0} ครั้ง`]
  if (topup.lastCheckAt) parts.push(`ล่าสุด ${formatClock(topup.lastCheckAt)}`)
  if (topup.error) parts.push(topup.error)
  // FEAT-077 — somebody pressed "แจ้งจ่ายแล้ว" in the group (nobody in the BO confirmed this round)
  const pressedBy = topup.status === 'verifying' ? topup.telegram?.paidPressedBy?.name : null
  if (pressedBy) parts.unshift(`แจ้งจาก Telegram (${pressedBy})`)
  return parts.join(' · ')
}

// ── FEAT-077 · Telegram QR group ─────────────────────────────────────────────────────────────────────────────────────

/** `none` = not a Telegram round (`telegram` null or missing — every row before the feature, every card round) */
export type TopupTelegramState = 'none' | TopupTelegramStatus

export function topupTelegramState(topup: Pick<TopupView, 'telegram'> | null | undefined): TopupTelegramState {
  const status = topup?.telegram?.status
  return status === 'pending' || status === 'sent' || status === 'failed' ? status : 'none'
}

/**
 * The statuses in which the QR of a round is still waiting to be paid. A Telegram block outlives them (a `sent`
 * round that reached `paid` keeps `telegram.status: 'sent'`), so every Telegram rule of the row is limited to this
 * phase — afterwards the row is an ordinary finished round (new round / "ตรวจอีกครั้ง" as before, spec B7).
 */
const TELEGRAM_QR_PHASE: readonly TopupStatus[] = ['waitingQr', 'readyToPay', 'paying']

/** FEAT-077 — the round is paid in the group: no pay button, the `<prefix>-telegram` line instead (spec "UI behaviour") */
export function topupInTelegram(topup: TopupView | null | undefined): boolean {
  if (!topup || !TELEGRAM_QR_PHASE.includes(topup.status)) return false
  const state = topupTelegramState(topup)
  return state === 'pending' || state === 'sent'
}

function isTelegramReadyToPay(topup: TopupView): boolean {
  return topup.status === 'readyToPay' && topupTelegramState(topup) === 'sent'
}

/** spec "UI behaviour" — `readyToPay` + `sent` reads this instead of `TOPUP_BADGE.readyToPay` (`TOPUP_BADGE` untouched) */
export const TOPUP_TELEGRAM_BADGE: { label: string, color: TopupBadgeColor } = { label: 'รอจ่ายใน Telegram', color: 'info' }

/** what `<prefix>-telegram` shows (`data-tg-status` = `status`) */
export interface TopupTelegramLine {
  status: TopupTelegramStatus
  /** `Telegram · <chatTitle>` — `null` for the muted `failed` line, which has no title row */
  title: string | null
  text: string
  /** the `title` attribute (the API's `lastError` on `failed`) */
  hint: string | null
}

/**
 * The Telegram line of a row, or `null` when there is none: `pending` / `sent` while the round is in the group,
 * `failed` while the fallen-back round still waits for a payer in the BO (the normal buttons are back next to it).
 */
export function topupTelegramLine(topup: TopupView | null | undefined): TopupTelegramLine | null {
  if (!topup?.telegram || !TELEGRAM_QR_PHASE.includes(topup.status)) return null
  const tg = topup.telegram
  const title = `Telegram · ${tg.chatTitle || REPORT_DASH}`
  switch (tg.status) {
    case 'pending':
      return { status: 'pending', title, text: 'รอ QR แล้วจะส่งเข้ากลุ่ม', hint: null }
    case 'sent':
      return { status: 'sent', title, text: `ส่งแล้ว ${formatClock(tg.sentAt)} · รอจ่ายในกลุ่ม`, hint: null }
    case 'failed':
      return { status: 'failed', title: null, text: 'ส่ง Telegram ไม่สำเร็จ — จ่ายที่นี่', hint: tg.lastError || null }
    default:
      return null
  }
}

/**
 * BUG-132 — the Business Center an account-level round pays for, as `<name> …last4`: the round's own `bcOrgName`; when
 * the view does not carry it (`null` / an API that predates the field) and the round names a BC (`bcOrgId`) the view
 * cannot prove that BC is the login's root, so it prints `BC …last4` rather than the root's name (`account.bcOrgName`).
 * `''` for an advertiser-level round, and for a legacy account-level round without any `bcOrgId` (the caller then falls
 * back to the login's own name).
 */
export function topupBcLabel(topup: TopupView | null | undefined): string {
  if (!topup || topup.level !== 'account' || !topup.bcOrgId) return ''
  return bcOrgLabel(topup.bcOrgName, topup.bcOrgId)
}

/** what the round tops up: the advertiser's name, or for an account-level round the BC it pays for / the account label */
export function topupTargetName(topup: TopupView | null | undefined): string {
  if (!topup) return ''
  if (topup.level === 'account') {
    // BUG-132 — the ROUND's BC, never the login's root name; only a legacy round with no `bcOrgId` reads the root name
    return topupBcLabel(topup) || topup.account?.bcOrgName || topup.account?.label || 'BC'
  }
  return topup.advertiser?.name ?? ''
}

/** FEAT-029 — ชื่อคนขอรอบ: `requestedBy === null` ⇔ รอบที่ระบบเปิดเอง (trigger `auto`) */
export function topupRequesterName(topup: Pick<TopupView, 'requestedBy'> | null | undefined): string {
  if (!topup) return REPORT_DASH
  return topup.requestedBy ? topup.requestedBy.displayName || REPORT_DASH : 'ระบบ'
}

/** FEAT-029 — `manual` for rows written before the field existed */
export function topupTrigger(topup: Pick<TopupView, 'trigger'> | null | undefined): TopupTrigger {
  return topup?.trigger === 'auto' ? 'auto' : 'manual'
}

/**
 * FEAT-072 (spec "UI behaviour", AC-12) — `tp-row-source[data-source]`: `none` for a manual round, or an auto
 * round whose `source` is `null`/missing (written before FEAT-072, or an API/stub that predates it); `empty`
 * when the snapshot found no ad switched on (`adCount === 0`); `ads` otherwise.
 */
export function topupSourceState(topup: Pick<TopupView, 'trigger' | 'source'> | null | undefined): 'none' | 'empty' | 'ads' {
  if (topupTrigger(topup) !== 'auto' || !topup?.source) return 'none'
  return topup.source.adCount === 0 ? 'empty' : 'ads'
}

/**
 * FEAT-072 (api-contract v1 §1.1, spec AC-4/AC-5, A7) — the three-step text of a round's workspace, shared by
 * the `tp-row-workspace` cell and the `tp-filter-workspace` item labels so they can never drift apart: the
 * owner's name, else the workspace's own name, else the old `…<last 6 of id>` fallback. `workspace` missing or
 * `undefined` (an API/stub that predates FEAT-072) reads like `{ name: null, ownerName: null }`.
 */
export function topupWorkspaceText(workspaceId: string, workspace?: TopupWorkspaceRef | null): string {
  if (workspace?.ownerName) return workspace.ownerName
  if (workspace?.name) return workspace.name
  return `…${workspaceId.slice(-6)}`
}

// ── FEAT-051 · channel and card ──────────────────────────────────────────────────────────────────────────────────────

/** `qr` for every round that does not say otherwise — rows written before the feature included (AC-1) */
export function topupChannel(topup: Pick<TopupView, 'channel'> | null | undefined): TopupChannel {
  return topup?.channel === 'card' ? 'card' : 'qr'
}

/** the card of a round, `null` on a QR round (or on an API that predates the feature) */
export function topupCard(topup: TopupView | null | undefined): TopupCardSnapshot | null {
  return topup?.card ?? null
}

const CARD_BRAND_LABEL: Record<string, string> = {
  visa: 'Visa',
  mastercard: 'Mastercard',
  amex: 'Amex',
  jcb: 'JCB',
  unionpay: 'UnionPay',
  discover: 'Discover',
  unknown: 'บัตร'
}

/** `mastercard` → `Mastercard`; an unknown brand is shown as the API sent it (never empty) */
export function cardBrandLabel(brand: string | null | undefined): string {
  if (!brand) return 'บัตร'
  return CARD_BRAND_LABEL[brand.toLowerCase()] ?? brand
}

/** `****9706` */
export function cardMask(last4: string | null | undefined): string {
  return `****${last4 ?? '????'}`
}

/** `Mastercard ****9706 · NARUXONG SOMBUN (10/29)` — the one line the modal, the dialog and the row share */
export function cardSummary(card: TopupCardSnapshot | PaymentCardView | null | undefined): string {
  if (!card) return ''
  const parts = [`${cardBrandLabel(card.brand)} ${cardMask(card.last4)}`]
  if (card.holderName) parts.push(card.holderName)
  return card.expiry ? `${parts.join(' · ')} (${card.expiry})` : parts.join(' · ')
}

/** a card the API would accept for a new round: `removed` and `expired` cards are not offered */
export function isUsableCard(card: PaymentCardView): boolean {
  return card.status !== 'removed' && card.status !== 'expired'
}

/**
 * FEAT-075 (api-contract §2.3 gate 6 `isUsableCard`) — a card the **auto** round may be configured with: status
 * `pending` or `bound` **and** an expiry that is not in the past (a card is valid through the last day of its
 * month). `isUsableCard()` above only looks at the status, which is right for the manual pay modal (the admin
 * retypes the card anyway) but not for a rule that will be used months later.
 */
export function isAutoTopupCard(card: PaymentCardView, now = new Date()): boolean {
  if (card.status !== 'pending' && card.status !== 'bound') return false
  const month = card.expiryMonth
  const year = card.expiryYear
  if (Number.isInteger(month) && Number.isInteger(year) && month >= 1 && month <= 12) {
    return new Date(year, month, 1).getTime() > now.getTime()
  }
  // no usable MM/YY numbers → fall back to the `MM/YY` string the view also carries
  return cardExpiryError(card.expiry ?? '', now) === null
}

/** FEAT-075 — `Visa ****4242 (10/29)`: the label of one option of `ta-edit-auto-card` */
export function autoTopupCardLabel(card: Pick<AccountAutoTopupCard, 'brand' | 'last4' | 'expiry'> | null | undefined): string {
  if (!card) return `บัตร ${cardMask(null)}`
  const head = `${cardBrandLabel(card.brand)} ${cardMask(card.last4)}`
  return card.expiry ? `${head} (${card.expiry})` : head
}

/** the card the pay modal starts with: the default one, else the newest usable one */
export function pickDefaultCard(cards: PaymentCardView[] | null | undefined): PaymentCardView | null {
  const usable = (cards ?? []).filter(isUsableCard)
  return usable.find(c => c.isDefault) ?? usable[0] ?? null
}

/**
 * Why the card channel cannot be used for this account, or `null` when it can (as far as the BO can tell).
 *  - `undefined` → the surface does not know the account's currency: the option stays enabled and the API's own
 *    409/400 text is what the admin reads (the BO never invents a reason).
 *  - `null`       → the account has no `balanceCurrency` yet (AC-5, the API answers 409).
 *  - a currency the server has no limits for → the API answers 400 (AC-6).
 *
 * FEAT-053: the list of supported currencies comes from `GET /topups/options` when it answered; the wording is
 * unchanged (AC-22: "ข้อความเดิมของ FEAT-051 เป๊ะ", only the numbers/currencies behind it are the server's).
 */
export function cardChannelBlockedReason(
  currency: string | null | undefined,
  options?: TopupOptionsResponse | null
): string | null {
  if (currency === undefined) return null
  if (!currency) return 'ยังไม่รู้สกุลเงินของบัญชีนี้ — กด Sync หรืออ่านยอดคงเหลือก่อน'
  if (!topupCardLimit(currency, options)) return `ช่องทางบัตรไม่รองรับสกุลเงิน ${currency}`
  return null
}

/**
 * TASK-topup-qr-usd (human decision 2026-10-26) — the currencies the **QR channel refuses**: a USD account tops up
 * by card only. Fallback copy of the API's `QR_UNSUPPORTED_CURRENCIES` (`src/topup/card-rules.ts`), used only when
 * `GET /topups/options` did not answer — change one, change the other.
 */
export const QR_UNSUPPORTED_CURRENCIES: readonly string[] = ['USD']

/** the API's own 400 text / auto-round skip reason, byte for byte (`qrUnsupportedText()` in the API) */
export function qrUnsupportedText(currency: string): string {
  return `ช่องทาง QR ไม่รองรับสกุลเงิน ${currency.trim().toUpperCase()} — ใช้ช่องทางบัตร`
}

/**
 * Why the QR channel cannot be used for this account, or `null` when it can (as far as the BO can tell).
 *  - the server answered **for this account** (`card.account` present, `qr.enabled` a boolean) → its verdict wins;
 *  - otherwise a known currency is checked against `qr.unsupportedCurrencies` of the server, else the fallback list;
 *  - `undefined` / `null` currency → `null` (unknown currency keeps QR open, same as the API's `qrSupportedFor`).
 * The wording is the API's 400 text, so the popover, the bulk modal and the per-row error read the same.
 */
export function qrChannelBlockedReason(
  currency: string | null | undefined,
  options?: TopupOptionsResponse | null
): string | null {
  const account = options?.card?.account
  if (account && typeof options?.qr?.enabled === 'boolean') {
    if (options.qr.enabled) return null
    return qrUnsupportedText(account.currency ?? currency ?? '')
  }
  const key = (currency ?? '').trim().toUpperCase()
  if (!key) return null
  const list = options?.qr?.unsupportedCurrencies ?? QR_UNSUPPORTED_CURRENCIES
  return list.includes(key) ? qrUnsupportedText(key) : null
}

/** digits only — spaces and dashes of a typed card number / expiry are not part of the value */
export function onlyDigits(value: string | null | undefined): string {
  return (value ?? '').replace(/\D+/g, '')
}

/** 13–19 digits (api-contract §1); the message is a hint, the API's 400 is the authority */
export function cardNumberError(value: string): string | null {
  const digits = onlyDigits(value)
  if (!digits) return 'กรอกหมายเลขบัตร'
  if (digits.length < 13 || digits.length > 19) return 'หมายเลขบัตรต้องเป็นตัวเลข 13–19 หลัก'
  return null
}

/** `MM/YY`, not in the past (AC-30 is the API's; this is the hint that saves a round trip) */
export function cardExpiryError(value: string, now = new Date()): string | null {
  const digits = onlyDigits(value)
  if (!digits) return 'กรอกวันหมดอายุ (MM/YY)'
  if (digits.length !== 4) return 'วันหมดอายุต้องเป็น MM/YY'
  const month = Number(digits.slice(0, 2))
  const year = 2000 + Number(digits.slice(2))
  if (month < 1 || month > 12) return 'เดือนต้องเป็น 01–12'
  // a card is valid through the last day of its month
  const endOfMonth = new Date(year, month, 1).getTime()
  if (endOfMonth <= now.getTime()) return 'บัตรหมดอายุแล้ว'
  return null
}

/** 3–4 digits */
export function cardCvvError(value: string): string | null {
  const digits = onlyDigits(value)
  if (!digits) return 'กรอก CVV/CVC'
  if (digits.length < 3 || digits.length > 4) return 'CVV/CVC ต้องเป็นตัวเลข 3–4 หลัก'
  return null
}

/** required, ≤ 64 (api-contract §1) */
export function cardHolderError(value: string): string | null {
  const name = (value ?? '').trim()
  if (!name) return 'กรอกชื่อผู้ถือบัตร'
  if (name.length > 64) return 'ชื่อผู้ถือบัตรยาวเกิน 64 ตัวอักษร'
  return null
}

/** `4111…` → `visa`; only used for the live brand hint next to the number field, never sent to the API */
export function cardBrandFromNumber(value: string): string | null {
  const digits = onlyDigits(value)
  if (digits.length < 2) return null
  if (digits.startsWith('4')) return 'visa'
  if (/^3[47]/.test(digits)) return 'amex'
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'mastercard'
  if (digits.startsWith('35')) return 'jcb'
  if (digits.startsWith('62')) return 'unionpay'
  return null
}

/** the last 4 digits of what is being typed (the confirm dialog shows them; the number itself never travels) */
export function cardLast4FromNumber(value: string): string {
  const digits = onlyDigits(value)
  return digits.slice(-4)
}

/** "400.00 THB" — ยอดคงเหลือหลังบวกเงินฝากที่ตรวจผ่าน */
export function balanceText(amount: string | null | undefined, currency: string | null | undefined): string {
  if (!amount) return ''
  return currency ? `${amount} ${currency}` : amount
}

/** ยอดคงเหลือที่เขียนลงรอบตอน `paid` */
export function topupBalanceText(topup: TopupView | null | undefined): string {
  return balanceText(topup?.balanceAmount, topup?.balanceCurrency)
}

/**
 * 2026-10-16 — "6091.06" → "6,091.06": only the digits of the Balance cell, so a long number can be read at a
 * glance. The stored string stays the authority (`data-amount` keeps it byte for byte); anything that does not
 * parse as a number is rendered unchanged.
 */
export function balanceAmountText(amount: string | null | undefined): string {
  const raw = (amount ?? '').trim()
  if (!raw) return ''
  const n = Number(raw)
  if (!Number.isFinite(n)) return raw
  const decimals = raw.includes('.') ? (raw.split('.')[1]?.length ?? 0) : 0
  return n.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
}

/**
 * 2026-10-16 — the badge colour of the currency next to that amount. THB is the common case and stays quiet
 * (neutral); every other currency gets a colour so a USD/foreign account is spotted while scanning the column.
 * A currency we have no rule for is `warning` on purpose — it is worth noticing.
 */
export function balanceCurrencyColor(currency: string | null | undefined): 'neutral' | 'info' | 'warning' {
  const key = (currency ?? '').toUpperCase()
  if (key === 'THB') return 'neutral'
  if (key === 'USD') return 'info'
  return 'warning'
}

/**
 * integer baht ≥ `TOPUP_MIN_AMOUNT`; the message mirrors the API's 400 text (api-contract §4).
 *
 * FEAT-051: called with **one argument it is the QR rule, byte for byte as before** (AC-1/AC-31). With
 * `{ channel: 'card', currency }` it uses the per-currency `min`/`maxPerRound` instead (AC-6: USD 10 must pass
 * without tripping the QR minimum of 400). An unknown currency has no local rule — only "an integer" is checked
 * and the API's 400/409 decides the rest.
 *
 * FEAT-053 (AC-22): `limit` / `qrMin` carry the numbers `GET /topups/options` sent. **The two messages are
 * unchanged** — only the numbers inside them may now come from the server instead of the fallback table.
 */
export function topupAmountError(
  amount: number | undefined | null,
  options?: { channel?: TopupChannel, currency?: string | null, limit?: TopupRoundLimit | null, qrMin?: number }
): string | null {
  if (amount === undefined || amount === null || Number.isNaN(amount)) return 'กรอกจำนวนเงิน'

  if (options?.channel === 'card') {
    if (!Number.isInteger(amount) || amount <= 0) return 'amount ต้องเป็นจำนวนเต็ม'
    const currency = (options.currency ?? '').toUpperCase()
    const limits = options.limit !== undefined ? options.limit : (currency ? TOPUP_CARD_LIMITS[currency] : undefined)
    if (!limits) return null
    if (amount < limits.min || amount > limits.maxPerRound) {
      return `amount ต้องเป็นจำนวนเต็ม ${limits.min}–${limits.maxPerRound} ${currency}`
    }
    return null
  }

  // TASK-topup-min-currency: the QR minimum and its unit follow the account's currency (`qrMin` is computed by the
  // caller via `topupQrMinAmount(options, currency)`); THB and "unknown" keep the historical message byte for byte
  const qrMin = Number.isInteger(options?.qrMin) ? (options?.qrMin as number) : TOPUP_MIN_AMOUNT
  if (!Number.isInteger(amount) || amount < qrMin) {
    return `amount ต้องเป็นจำนวนเต็มตั้งแต่ ${qrMin} ${topupQrUnit(options?.currency)}`
  }
  return null
}

/**
 * 2026-11-27 — the worker reads TikTok's permission API at top-up time and, on status 8, ends the round with this
 * exact text (`TOPUP_ADVERTISER_SUSPENDED` in apollo-api `topup-rules.ts` / `CARD_FAIL_TEXT.advertiserSuspended`)
 * **and** flips the advertiser to `suspended` / `banned` in the DB. The slide-over only receives the round over SSE,
 * so it applies the same flip to the row it already shows instead of waiting for the next list read.
 */
export const TOPUP_ADVERTISER_SUSPENDED = 'บัญชีโฆษณาถูกระงับ (TikTok) — เติมเงินไม่ได้'

export function topupSaysSuspended(topup: Pick<TopupView, 'status' | 'error'>): boolean {
  return (topup.status === 'qrFailed' || topup.status === 'cardFailed') && (topup.error ?? '').startsWith(TOPUP_ADVERTISER_SUSPENDED)
}

/**
 * BUG-140 (N-7) — Thai text of every `CardFailReason` of the API (`CARD_FAIL_TEXT` in apollo-api `src/topup/card-rules.ts`,
 * copied byte for byte). The API keeps the **code** in `topups.error` of a `cardFailed` round that stopped before ยืนยัน, and in
 * `jobs.error` (the failure-screenshot modal); the Thai sentence only exists on the API side, so the BO labels the code.
 */
export const CARD_FAIL_LABEL: Readonly<Record<string, string>> = {
  cancelled: 'ยกเลิกรอบนี้แล้ว',
  approvalExpired: 'ไม่มีใครกดจ่ายเงินภายในเวลาที่กำหนด',
  notApproved: 'รอบนี้ยังไม่มีคนอนุมัติให้จ่าย',
  currencyMismatch: 'สกุลเงินบนหน้าชำระเงินไม่ตรงกับรอบนี้',
  savedCardMissing: 'ไม่พบบัตรใบนี้ในรายการที่ TikTok จำไว้',
  cvvRequired: 'ต้องกรอก CVV — แก้ข้อมูลบัตรใน BO',
  cardExpired: 'บัตรหมดอายุแล้ว',
  cardMissing: 'ไม่พบบัตรของรอบนี้',
  channelDisabled: 'ช่องทางบัตรปิดอยู่ที่เซิร์ฟเวอร์',
  rejected: 'TikTok ปฏิเสธการชำระเงิน',
  advertiserSuspended: 'บัญชีโฆษณาถูกระงับ (TikTok) — เติมเงินไม่ได้',
  amountMismatch: 'ยอดของบิลไม่ตรงกับรอบนี้ — ไม่กดจ่าย',
  billUnverified: 'ตรวจยอดของบิลก่อนจ่ายไม่ได้ — ไม่กดจ่าย',
  payNotClicked: 'ยังไม่ได้กดปุ่มชำระเงิน (ปุ่มกดไม่ได้หรือไม่พบ) — บัตรไม่ถูกตัดเงิน',
  unknown: 'จ่ายด้วยบัตรไม่สำเร็จ'
}

/**
 * BUG-140 (N-7) — the text to show for a stored failure value. Only an **exact** known code is replaced; a free Thai
 * sentence (TikTok's own message, a worker text), a non-card reason (`notLoggedIn`, a login job's code) or anything
 * unknown comes back unchanged, so the value is never blank. `null` / empty stay as given.
 */
export function cardFailLabel<T extends string | null | undefined>(value: T): T | string {
  if (typeof value !== 'string') return value
  const code = value.trim()
  return Object.hasOwn(CARD_FAIL_LABEL, code) ? CARD_FAIL_LABEL[code]! : value
}

/**
 * BUG-140 (F-1) — the card map belongs to **top-up** jobs only. `FailureScreenshotView.jobType` is `'login' | 'discover' | 'topup'` and
 * a login job stores `LoginErrorCode`, a discover job `DiscoverErrorCode`; both contain `unknown` (and `notLoggedIn`), which would read as
 * "จ่ายด้วยบัตรไม่สำเร็จ". Any other job type shows the stored text exactly as the API sent it.
 */
export function failureShotErrorText(jobType: string | null | undefined, error: string): string {
  return jobType === 'topup' ? cardFailLabel(error) : error
}

/**
 * BUG-140 (F-1) — `topups.error` holds a bare card code only on a `cardFailed` round (`failCardRound`: `opts.message || reason`, and
 * `unknown` of the stale-round sweep). A `qrFailed` round always carries the flow's Thai text (`TOPUP_GENERIC_ERROR` or a message), so it is
 * never mapped; only `cardFailed` goes through the card map.
 */
export function topupErrorText(topup: Pick<TopupView, 'status' | 'error'>): string | null {
  return topup.status === 'cardFailed' ? cardFailLabel(topup.error) : topup.error
}

/**
 * BUG-140 (N-10) — a stopped round whose error says ยืนยัน was **already clicked** (a bill may exist on TikTok). The API
 * writes it in `topups.error` in three wordings (`CONFIRM_CLICKED_WARNING` "แต่กดยืนยันไปแล้วหนึ่งครั้ง (… อย่ากดซ้ำ)" ·
 * the bill gate's `BILL_STOP_BEFORE_QR` "กดยืนยันและกดขอ QR ไปแล้วหนึ่งครั้ง (… อย่ากดซ้ำ)" · the lost-job
 * `ORPHAN_CONFIRM_WARNING` "อาจกดยืนยันไปแล้ว (… อย่ากดซ้ำ)"); the stable parts are the phrase "กดยืนยัน[และกดขอ QR ]ไปแล้ว"
 * and the closing "อย่ากดซ้ำ". Only a `qrFailed` / `cardFailed` row is looked at (the two states that offer "ลองใหม่").
 */
export const TOPUP_CONFIRM_CLICKED_MARKER = /กดยืนยัน(?:และกดขอ QR )?ไปแล้ว|อย่ากดซ้ำ/

export function topupSaysConfirmClicked(topup: Pick<TopupView, 'status' | 'error'> | null | undefined): boolean {
  if (!topup) return false
  return (topup.status === 'qrFailed' || topup.status === 'cardFailed') && TOPUP_CONFIRM_CLICKED_MARKER.test(topup.error ?? '')
}

/** BUG-140 (N-10) — the warning shown in every retry confirmation of such a round (popover, card confirm dialog, bulk modal) */
export const TOPUP_CONFIRM_CLICKED_WARNING_TITLE = 'รอบก่อนกดยืนยันที่ TikTok ไปแล้ว'
export const TOPUP_CONFIRM_CLICKED_WARNING_TEXT = 'บิลถูกสร้างที่ TikTok แล้ว — ตรวจที่หน้า TikTok ก่อนลองใหม่ · การลองใหม่จะกดยืนยันอีกครั้งและสร้างบิลใบใหม่'
