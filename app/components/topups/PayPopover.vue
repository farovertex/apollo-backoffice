<script setup lang="ts">
/**
 * FEAT-021 (AC-16, L-1) — the "จ่ายเงิน" / "ลองใหม่" button and its amount popover.
 *
 * The new flow never opens a modal to ask for the amount: the button opens a small popover with one integer
 * field, and `POST /topups` turns the row into `waitingQr` immediately (api-contract v1.1 §C). The popover
 * closes as soon as the API answered 201; a 400 from the API is shown **with the API's own text** in
 * `ta-adv-topup-amount-error`, so the minimum can change on the API side without touching the BO.
 *
 * The inner ids are the same on both surfaces (slide-over and `/topups`); only the trigger differs
 * (`ta-adv-topup-pay` vs `tp-row-retry`), because the contract names them that way.
 *
 * `advertiserId: null` = an account-level round (BC payment page): `POST /topups/accounts` with this one account,
 * whose per-account `error` is shown like any other failure.
 *
 * FEAT-051 (AC-31/AC-32, spec "UI behaviour") — under the amount field there is now a **channel** chooser,
 * `[ QR ]` (default) and `[ บัตรเครดิต/เดบิต ]`:
 *   - **QR is untouched**: same single step, same `POST` body (no `channel` key at all), same `ta-adv-topup-submit`
 *     button, same error element, same test ids. A surface that never selects a card behaves exactly as before.
 *   - card → the button becomes "ถัดไป" (`ta-adv-topup-next`) and opens `TopupsCardPayModal` with the amount;
 *     the create request happens in there. The option is disabled with a visible reason when the account's
 *     currency is unknown or has no card limits (`cardChannelBlockedReason`), and the amount hint follows the
 *     per-currency minimum instead of the QR one (AC-6: USD 10 is valid).
 * The channel never reaches `POST /topups` from here, so nothing of the QR path can change by accident.
 *
 * FEAT-053 (AC-22) — the minimum, the per-round maximum and the list of currencies that have a card channel are
 * no longer hardcoded: opening the popover fires **one** `GET /topups/options?tiktokAccountId=…`
 * (`useTopupOptions`) and the numbers of that answer feed the same rules and the same messages as before. When
 * the request does not answer 200 nothing is shown and the fallback table of `app/utils/topup.ts` is used, so
 * the FEAT-051 behaviour is untouched. A currency with a per-day cap also renders one extra read-only line,
 * `<prefix>-remaining-today` ("เหลือวันนี้ X <CUR>"), which does not exist without a cap.
 *
 * FEAT-077 (spec "UI behaviour", AC-20, api-contract §6.5/§10) — when that same options answer says
 * `telegram.available === true` and the QR channel is selected, a switch `ta-adv-topup-telegram`
 * ("ส่ง Telegram (<chatTitle>)", **on** by default) sits under the channel chooser. On → the `POST` body is
 * byte-identical to before (no `sendTelegram` key); off → `sendTelegram: false`. Card channel, `available: false`
 * or no options answer → no element and never the key.
 *
 * BUG-125 (human decision 2026-12-03 "เติม BC ที่เช็คยอด") — a login can be admin of several Business Centers, each
 * with its own wallet, and the API refuses an account-level round of a multi-BC login that does not name the BC.
 *   - **account level, multi-BC** (`organizationCount >= 2`, or unknown + `bcOrgId` given → one
 *     `GET /tiktok-accounts/:id/organizations` decides): block `ta-adv-topup-bc` lists the live BCs
 *     (`ta-adv-topup-bc-option`, name + `…last4` + that BC's own balance) and nothing is picked for the admin; a
 *     surface scoped to one BC (`bcOrgId`: the retry of a round, the per-org entry) shows it locked instead.
 *     `ta-adv-topup-bc-selected` repeats the BC that will receive the money with its balance. The currency, the
 *     minimum, the QR support and the card limits are **that BC's** (`GET /topups/options?tiktokAccountId=&bcOrgId=`,
 *     re-read when the BC changes) and the body gains `bcOrgId`. No BC / a BC without a balance read / a BC gone
 *     from Sync / a 404 of that read → `ta-adv-topup-bc-reason` with the API's own text and nothing is sent.
 *   - **advertiser level, multi-BC**: the money goes to the advertiser's own BC (the API decides), so the body is
 *     unchanged; only the options read is scoped to `bcOrgId` (= the advertiser's BC) so the currency shown is the
 *     one the API will use. An advertiser without a BC → the API's `bcOrgUnknown` text, nothing sent.
 *   - **account level, scoped to a BC, single-BC login** (review follow-up): the request **names that BC anyway**
 *     (`bcOrgId` = the round's / row's / org's BC), the locked `ta-adv-topup-bc` shows where the money goes, and one
 *     `GET …/organizations` blocks a BC that is gone (`BC_ORG_MISSING_TEXT`) or not the login's
 *     (`BC_ORG_NOT_FOUND_TEXT`) before anything is sent; the API's own answer is shown whatever it is.
 *   - **single-BC, not scoped** (`organizationCount <= 1`): no new request, no new element, the body byte for byte as
 *     before.
 *
 * BUG-133 — the currency, the limits and the channel availability shown and validated here are the ones the API will
 * charge: the options answer of the target (scoped to the BC whenever the popover names one, the unscoped answer for a
 * single-BC login), never the account row's `balanceCurrency` — that row may be the last read of a BC that is gone.
 * `balanceCurrency` is only a **placeholder label** while the answer is loading or when the read failed; submit stays
 * blocked until the answer is in (`bcReady`), and an amount typed (or prefilled) in another currency than the settled
 * one is cleared. **A failed options read blocks** (human decision 2026-12-04, "ปิดปุ่มไปเลย"): the FEAT-053 silent
 * fallback to the hint table no longer enables a payment of an account-level / BC-known popover — `ta-adv-topup-bc-reason`
 * says the read failed and `ta-adv-topup-options-retry` reads it again (a 404 = "not this login's BC" has no retry).
 * Only an advertiser-level popover on a surface that does not know the BC count (`/topups`) is not options-driven and
 * keeps the round's own currency, as before.
 */
import type { FetchError } from 'ofetch'
import type { PopoverProps } from '@nuxt/ui'
import type { ApiErrorBody } from '#shared/types/auth'
import type { AccountTopupResponse, TopupChannel, TopupView } from '#shared/types/topups'

const props = withDefaults(defineProps<{
  tiktokAccountId: string
  /** null → top up the TikTok account (BC) instead of one advertiser */
  advertiserId: string | null
  /** the amount of the failed round, prefilled on a retry (L-2) */
  defaultAmount?: number
  /** BUG-133 — the currency `defaultAmount` is in (the failed round's own); unknown = the prefill is cleared, never guessed */
  defaultAmountCurrency?: string | null
  /** `qrFailed` → the button reads "ลองใหม่" and carries `data-retry="true"` */
  retry?: boolean
  /** BUG-140 (N-10) — the failed round says ยืนยัน was already clicked: the confirmation repeats the warning (never blocks) */
  confirmClicked?: boolean
  /** `ta-adv-topup-pay` in the slide-over, `tp-row-retry` in the `/topups` table */
  triggerTestid?: string
  size?: 'xs' | 'sm' | 'md'
  disabled?: boolean
  /**
   * FEAT-051 — `balanceCurrency` of the TikTok account: `undefined` = this surface does not know it (the card
   * option stays open and the API's 409/400 text is what the admin reads), `null` = the account has none yet.
   */
  balanceCurrency?: string | null
  /** FEAT-051 — which channel the chooser starts on (a retry of a `cardFailed` round starts on `card`) */
  defaultChannel?: TopupChannel
  /** FEAT-051 — advertiser / BC name for the card modal and the confirm dialog */
  accountName?: string
  /**
   * FEAT-053 — the surface's own testid prefix, used **only** for the new "เหลือวันนี้" line
   * (`<prefix>-remaining-today`). Every other id inside the popover keeps the single `ta-adv-topup-*` set it has
   * had since FEAT-021 on all three surfaces (AC-23: none of them may change).
   */
  prefix?: 'ta-adv-topup' | 'tp-row' | 'ta-topup'
  /**
   * BUG-125 — `organizationCount` of the login (live BCs): `>= 2` = multi-BC, `<= 1` = single-BC (old behaviour
   * exactly), `undefined` = this surface does not know it (the `/topups` table) → an account-level popover scoped
   * to a BC reads the org list once to decide.
   */
  organizationCount?: number
  /**
   * BUG-125 — the Business Center this surface is scoped to: account level = the BC that receives the money
   * (locked, no picker — the retry of a round, a per-org entry); advertiser level = the advertiser's own BC (only
   * scopes the options read). `undefined`/`null` = not scoped (account level multi-BC → the admin picks).
   */
  bcOrgId?: string | null
}>(), {
  defaultAmount: undefined,
  defaultAmountCurrency: null,
  retry: false,
  confirmClicked: false,
  triggerTestid: 'ta-adv-topup-pay',
  size: 'xs',
  disabled: false,
  balanceCurrency: undefined,
  defaultChannel: 'qr',
  accountName: '',
  prefix: 'ta-adv-topup',
  organizationCount: undefined,
  bcOrgId: undefined
})

const emit = defineEmits<{
  created: [topup: TopupView]
}>()

const api = useApi()
const toast = useToast()

const open = ref(false)
const amount = ref<number | undefined>(props.defaultAmount)
const submitting = ref(false)
const serverError = ref<string | null>(null)
const touched = ref(false)
/**
 * TASK T2b (2026-10-29) — the amount field is `autofocus`ed by the HTML attribute **and** by the popover's own
 * focus trap (Reka UI `PopoverContent` auto-focuses the first focusable descendant on open, so removing the
 * attribute alone changes nothing). The FIRST control an admin clicks after opening — the channel toggle, the
 * Telegram switch below it, anything — therefore blurs this field before it was ever edited. `touched = true` on
 * that blur showed `ta-adv-topup-amount-error` for an amount nobody tried yet, inserting a new flex child above
 * the channel/switch/submit block and shifting all of them down by that line's height (+gap) **mid real pointer
 * gesture** (mousedown/focus → shift → mouseup lands on whatever moved into the old slot) — on the accounts-table
 * popover this made a plain mouse click on `ta-adv-topup-telegram` land on `ta-adv-topup-channel-qr` instead,
 * leaving the switch unchanged (qa-exec round 1, AC-20 account-level popover). `edited` makes blur show the error
 * only once the admin actually typed into the field; `submit()`/`next()` still force `touched = true` on their own
 * (a submit attempt with nothing typed yet must still show the error), so no existing assertion changes — every
 * spec that checks `ta-adv-topup-amount-error` fills the field before blurring.
 */
const edited = ref(false)

const popoverContent = { 'data-testid': 'ta-adv-topup-popover' } as PopoverProps['content']

// ── FEAT-053 · the server's limits (one request per open, silent fallback) ───────────────────────────────────────────
const {
  options: topupOptions,
  pending: optionsPending,
  error: optionsError,
  load: loadOptions,
  reset: resetOptions
} = useTopupOptions()

// ── BUG-125 · which Business Center ──────────────────────────────────────────────────────────────────────────────────
const isAccountLevel = computed(() => props.advertiserId === null)
const scopeOrgId = computed(() => props.bcOrgId || null)
/**
 * BUG-125 (review follow-up) — an account-level popover scoped to a BC (the retry of a round, the `/topups` row, the
 * per-org entry): the request **always names that BC**, whatever the BC count — a login that turned single-BC since
 * (the round's BC went missing from Sync) must not fall back to the root BC and pay the wrong wallet.
 */
const scopedAccount = computed(() => isAccountLevel.value && scopeOrgId.value !== null)
/**
 * Scoped, and the surface already knows the login is single-BC: the BC list only *adds* the target BC to the
 * display and blocks a BC that is gone — it never gates the request (the body names the BC; the API decides).
 */
const advisoryOrgs = computed(() => scopedAccount.value
  && props.organizationCount !== undefined && !isMultiBcCount(props.organizationCount))
/** account level: the BC list is read when the login is known multi-BC, or this surface names a BC */
const needsOrgs = computed(() => isAccountLevel.value
  && (scopeOrgId.value !== null || (props.organizationCount !== undefined && isMultiBcCount(props.organizationCount))))
const {
  orgs,
  live: liveOrgs,
  pending: orgsPending,
  error: orgsError,
  load: loadOrgs,
  reset: resetOrgs
} = useAccountOrgs()
/** account level multi-BC: the fresh list decides once it answered (the API counts the same live rows) */
const accountMultiBc = computed(() => {
  if (!needsOrgs.value) return false
  return orgs.value !== null ? liveOrgs.value.length >= 2 : isMultiBcCount(props.organizationCount)
})
/** the "BC ที่จะเติม" block: multi-BC (picker / locked) and any scoped account-level popover (locked) */
const showBcBlock = computed(() => accountMultiBc.value || scopedAccount.value)
/** advertiser level multi-BC: the round goes to the advertiser's BC — only the currency has to be that BC's */
const advMultiBc = computed(() => !isAccountLevel.value && isMultiBcCount(props.organizationCount))
const multiBc = computed(() => accountMultiBc.value || advMultiBc.value)

/** the BC the admin picked in this open (account level, not scoped) — never preselected */
const pickedOrgId = ref<string | null>(null)
const selectedOrgId = computed(() => isAccountLevel.value ? (scopeOrgId.value ?? pickedOrgId.value) : scopeOrgId.value)
const selectedOrg = computed(() => orgs.value?.find(org => org.orgId === selectedOrgId.value) ?? null)
const selectedOrgLabel = computed(() => selectedOrgId.value ? bcOrgLabel(selectedOrg.value?.name, selectedOrgId.value) : '')

/** `false` = not ready to ask yet · `null` = the old unscoped read · a string = the numbers of that BC */
const optionsScope = computed<string | null | false>(() => {
  if (advMultiBc.value) return scopeOrgId.value ?? false
  if (!needsOrgs.value) return null
  // BUG-133 — a popover scoped to a BC asks for THAT BC's numbers (the body names it), single-BC login or not
  if (advisoryOrgs.value) return scopeOrgId.value
  if (orgs.value === null) return false
  if (!accountMultiBc.value) {
    if (!scopedAccount.value) return null
    // the named BC is not a row of this login: nothing to ask (`bcBlocked` says so with the API's text)
    return orgs.value.length > 0 && !selectedOrg.value ? false : scopeOrgId.value
  }
  return selectedOrg.value && !bcOrgTopupBlockedReason(selectedOrg.value) ? selectedOrg.value.orgId : false
})
/**
 * BUG-133 — the numbers come from the options answer: every account-level popover, and an advertiser-level one on a login
 * the surface knows to be single-BC. An advertiser-level popover that does not know the BC count (`/topups`) keeps the
 * round's own currency — an unscoped answer would be the wrong BC's there.
 */
const optionsDriven = computed(() => !multiBc.value && (isAccountLevel.value || props.organizationCount !== undefined))
/** the options read has an outcome (an answer, or the silent failure) — the placeholder currency is no longer the only one */
const optionsSettled = computed(() => !optionsPending.value && (topupOptions.value !== null || optionsError.value !== null))

/** BUG-133 — the options read this popover depends on is settled and FAILED (it never silently enables a payment) */
const optionsFailed = computed(() => (multiBc.value || optionsDriven.value) && !optionsPending.value
  && topupOptions.value === null && optionsError.value !== null)
/** a failed read may be retried, except a 404 (that BC is not this login's: asking again changes nothing) */
const optionsRetryable = computed(() => optionsFailed.value && optionsError.value?.status !== 404 && optionsScope.value !== false)
const OPTIONS_FAILED_TEXT = 'อ่านสกุลเงินและวงเงินของบัญชีที่จะตัดเงินไม่สำเร็จ — ยังไม่รู้ว่าจะตัดเป็นสกุลไหน จึงยังจ่ายไม่ได้'
/** "กดอ่านใหม่" only when the retry button is offered (a 404 has none) */
function optionsFailedText(): string {
  const base = optionsRetryable.value ? `${OPTIONS_FAILED_TEXT} กดอ่านใหม่` : OPTIONS_FAILED_TEXT
  const detail = optionsError.value?.message
  return detail ? `${base} (${detail})` : base
}
function retryOptions() {
  const scope = optionsScope.value
  if (scope === false) return
  void loadOptions(props.tiktokAccountId, scope)
}

/** a scoped options read answered 404: the org is not this login's (the API's text) */
const optionsNotFound = computed(() => multiBc.value && optionsError.value?.status === 404
  ? (optionsError.value.message || BC_ORG_NOT_FOUND_TEXT)
  : null)

/** why nothing may be sent for the BC question (the API's own texts), `null` = fine / not a multi-BC login */
const bcBlocked = computed<string | null>(() => {
  if (advMultiBc.value) {
    // the advertiser's BC decides the currency of the round: no BC / no answer / no currency of that BC → the API's text
    if (!scopeOrgId.value) return BC_ORG_UNKNOWN_TEXT
    if (optionsError.value) return optionsError.value.status === 404 ? (optionsError.value.message || BC_ORG_UNKNOWN_TEXT) : optionsFailedText()
    if (topupOptions.value?.card?.account && !topupOptions.value.card.account.currency) return BC_CURRENCY_UNKNOWN_TEXT
    return null
  }
  // BUG-133 — the unit of the money comes from the options answer: no answer (failed read) = nothing may be sent
  if (optionsDriven.value && optionsFailed.value) return optionsFailedText()
  if (!needsOrgs.value) return null
  if (orgsError.value) return advisoryOrgs.value ? null : orgsError.value
  if (orgs.value === null) return null
  if (!accountMultiBc.value) return scopedSingleBlockedReason()
  if (!selectedOrgId.value) return BC_ORG_REQUIRED_TEXT
  return bcOrgTopupBlockedReason(selectedOrg.value) ?? optionsNotFound.value ?? (optionsFailed.value ? optionsFailedText() : null)
})
/** the BC list (when needed) and that BC's numbers have answered */
const bcReady = computed(() => (!needsOrgs.value || orgs.value !== null || (advisoryOrgs.value && orgsError.value !== null))
  && (multiBc.value ? !optionsPending.value : (!optionsDriven.value || optionsSettled.value)))
/** BUG-128 — the BC list / that BC's numbers are still being read: the buttons wait (loading), they are not silently dead */
const bcPending = computed(() => !bcReady.value && (orgsPending.value || optionsPending.value))

/**
 * Scoped to a BC on a login that counts as single-BC: the BC must still be one of the login's live rows (the API's
 * texts). A login without any org row is left to the API (it accepts the account's own BC there).
 */
function scopedSingleBlockedReason(): string | null {
  return scopedAccount.value ? bcOrgScopedBlockedReason(orgs.value, scopeOrgId.value) : null
}

/**
 * The currency of the wallet that receives the money. Single-BC (BUG-133): the options answer of the target (`null` = the
 * API does not know it); while it is loading — and when that read failed — the scoped BC's own row, else the surface's
 * `balanceCurrency`, as a placeholder label only (`bcReady` / `bcBlocked` keep submit off until the answer is in). Multi-BC: the API's answer for
 * that BC (`card.account.currency`), else that BC's own `balanceCurrency`; `undefined` while no usable BC is chosen, so
 * no channel reason / unit is printed for a BC nobody picked.
 */
const currency = computed<string | null | undefined>(() => {
  if (!multiBc.value) {
    if (!optionsDriven.value) return props.balanceCurrency
    const answered = topupOptions.value?.card?.account
    if (answered) return answered.currency
    return (selectedOrg.value ? bcOrgCurrency(selectedOrg.value) : null) ?? props.balanceCurrency
  }
  if (bcBlocked.value) return undefined
  if (advMultiBc.value) return topupOptions.value?.card?.account ? topupOptions.value.card.account.currency : undefined
  if (!selectedOrg.value) return undefined
  return topupOptions.value?.card?.account?.currency ?? bcOrgCurrency(selectedOrg.value)
})

/**
 * spread into the account-level body: the BC of a multi-BC login, and **always** the scoped BC (a retry / row / org
 * entry names the BC it shows, single-BC or not). An unscoped single-BC popover keeps the old body.
 */
const bcBody = computed<{ bcOrgId?: string }>(() => {
  const id = scopeOrgId.value ?? (accountMultiBc.value ? selectedOrgId.value : null)
  return isAccountLevel.value && id ? { bcOrgId: id } : {}
})

function pickOrg(orgId: string) {
  if (scopeOrgId.value) return
  pickedOrgId.value = orgId
  serverError.value = null
  // BUG-133 — another BC may be another currency: `watch(currency)` below clears a typed amount then, keeps it when the same
}

/**
 * BUG-133 — the currency the amount in the field is written in: the one displayed when it was typed, or, for a retry
 * prefill, the failed round's own currency (`null` = typed while no unit was shown — it adopts the next one; or a prefill
 * whose currency is unknown, which is never kept). The figure stays only while that currency equals the one displayed AND,
 * once the options answered, the one the answer says will be charged — otherwise it is cleared instead of being shown or
 * sent in the wrong unit (round 2: also when the row's placeholder already equalled the answer, so `currency` never changed).
 */
const amountCurrency = ref<string | null>(null)
/** the figure in the field is still the untouched retry prefill */
const amountFromPrefill = ref(false)

/** the unit the amount label prints right now (`null` = none: multi-BC before a BC is chosen) */
const displayedCurrency = computed(() => {
  const cur = normCurrency(currency.value)
  if (multiBc.value && !cur) return null
  return cur ?? 'THB'
})
/**
 * the currency the options answer says will be charged: `undefined` = no answer yet (pending / failed / not asked) or this
 * popover is not options-driven (then the displayed one is all there is), `null` = answered but the API does not know it
 */
const settledCurrency = computed<string | null | undefined>(() => {
  if (!multiBc.value && !optionsDriven.value) return undefined
  if (optionsPending.value) return undefined
  const answered = topupOptions.value?.card?.account
  return answered ? normCurrency(answered.currency) : undefined
})

function reconcileAmount() {
  if (!open.value || typeof amount.value !== 'number') return
  if (shouldClearAmount({
    amountCurrency: amountCurrency.value,
    fromPrefill: amountFromPrefill.value,
    shown: displayedCurrency.value,
    settled: settledCurrency.value
  })) {
    amount.value = undefined
    amountCurrency.value = null
    amountFromPrefill.value = false
    edited.value = false
    touched.value = false
    serverError.value = null
    return
  }
  // typed while no unit was shown: it adopts the unit that is now known
  if (!amountCurrency.value) amountCurrency.value = settledCurrency.value ?? displayedCurrency.value
}

function onAmountInput() {
  edited.value = true
  amountFromPrefill.value = false
  amountCurrency.value = normCurrency(currency.value)
}

watch(currency, (next) => {
  if (!open.value || !normCurrency(next)) return
  reconcileAmount()
  // the channel the popover started on was chosen from the placeholder currency — redo it unless the admin picked one
  if (optionsDriven.value && !channelPicked.value) channel.value = startChannel()
})
// the options answered (or another BC's answer is in): the settled currency may differ from the placeholder that stayed on screen
watch([displayedCurrency, settledCurrency], reconcileAmount)

/** `min`/`maxPerRound` of this account's currency — the server's row when it answered, else the hint table */
const cardLimit = computed(() => topupCardLimit(currency.value, topupOptions.value))
/** how much of the per-day cap is left; null = no cap for this currency, or options unavailable → no line */
const remainingToday = computed(() => topupRemainingToday(topupOptions.value))

// ── FEAT-051 · channel ───────────────────────────────────────────────────────────────────────────────────────────────
const channel = ref<TopupChannel>(props.defaultChannel)
/** the admin pressed a channel in this open (BUG-133: the settled currency never overrides that) */
const channelPicked = ref(false)
const cardOpen = ref(false)

/** why the card option cannot be used (unknown currency / a currency without card limits), null = it can */
const cardBlocked = computed(() => cardChannelBlockedReason(currency.value, topupOptions.value))
/**
 * TASK-topup-qr-usd (2026-10-26) — why the QR option cannot be used (a USD account tops up by card only), null = it
 * can. Known from the currency prop at once (fallback list) and confirmed by `qr.enabled` once the options answer.
 */
const qrBlocked = computed(() => qrChannelBlockedReason(currency.value, topupOptions.value))
const isCard = computed(() => channel.value === 'card')

// ── FEAT-077 · "ส่ง Telegram" (manual QR round of an account whose prefix is linked to a group) ──────────────────────
const telegramOption = computed(() => topupOptions.value?.telegram?.available === true ? topupOptions.value.telegram : null)
const showTelegram = computed(() => telegramOption.value !== null && !isCard.value)
const sendTelegram = ref(true)
const telegramLabel = computed(() => `ส่ง Telegram (${telegramOption.value?.chatTitle || REPORT_DASH})`)
/** spread into the QR body: nothing while the switch is on (or absent), `{ sendTelegram: false }` when switched off */
const telegramBody = computed<{ sendTelegram?: false }>(() => (showTelegram.value && !sendTelegram.value ? { sendTelegram: false } : {}))

function selectChannel(next: TopupChannel) {
  if (next === 'card' && cardBlocked.value) return
  if (next === 'qr' && qrBlocked.value) return
  channel.value = next
  channelPicked.value = true
  serverError.value = null
}

/** the channel the popover starts on: card when asked for (or when QR is closed for this currency) and allowed */
function startChannel(): TopupChannel {
  return (props.defaultChannel === 'card' || qrBlocked.value) && !cardBlocked.value ? 'card' : 'qr'
}

// the options answer may close QR after the popover opened (currency unknown to the surface) — move off it
watch(qrBlocked, (blocked) => {
  if (blocked && !isCard.value && !cardBlocked.value) channel.value = 'card'
})

/** TASK-topup-min-currency — the QR minimum of **this account's currency** (USD → 10, same as the card channel) */
const qrMin = computed(() => topupQrMinAmount(topupOptions.value, currency.value))

const localError = computed(() =>
  isCard.value
    ? topupAmountError(amount.value, { channel: 'card', currency: currency.value, limit: cardLimit.value })
    : topupAmountError(amount.value, { qrMin: qrMin.value, currency: currency.value })
)
const errorText = computed(() => serverError.value ?? (touched.value ? localError.value : null))
/** QR selected while closed for this currency (both channels blocked) → nothing can be sent */
const channelBlocked = computed(() => (isCard.value ? cardBlocked.value : qrBlocked.value) !== null)
const canSubmit = computed(() => !submitting.value && !props.disabled && localError.value === null && !channelBlocked.value
  && bcBlocked.value === null && bcReady.value)

/** the amount label says which currency is being typed — for both channels once the account's currency is known */
const amountLabel = computed(() => {
  const cur = currency.value
  // BUG-125 — a multi-BC login whose BC (and so its currency) is not settled yet: no unit rather than a guessed "บาท"
  if (multiBc.value && !cur) return 'จำนวนเงิน'
  return cur && cur.toUpperCase() !== 'THB'
    ? `จำนวนเงิน (${cur.toUpperCase()})`
    : 'จำนวนเงิน (บาท)'
})

/**
 * `min` of the number input is also the browser's own constraint: with a THB minimum left in place a valid USD
 * amount (10) would be refused by the browser before the handler ever runs — for QR and card alike.
 */
const amountMin = computed(() => {
  if (!isCard.value) return qrMin.value
  return cardLimit.value?.min ?? 1
})

watch(open, (isOpen) => {
  if (!isOpen) {
    // the next open reads the limits again (the cap moves with every round somebody pays)
    resetOptions()
    // BUG-125 — and the per-BC balances
    resetOrgs()
    return
  }
  amount.value = props.defaultAmount
  // BUG-133 — a prefill is in the failed round's own currency; unknown = cleared by `reconcileAmount` (never guessed as the displayed one)
  amountCurrency.value = props.defaultAmount === undefined ? null : normCurrency(props.defaultAmountCurrency)
  amountFromPrefill.value = props.defaultAmount !== undefined
  serverError.value = null
  touched.value = false
  edited.value = false
  sendTelegram.value = true
  pickedOrgId.value = null
  channelPicked.value = false
  channel.value = startChannel()
  // BUG-133 — compare the prefill's currency with the displayed one right away (the placeholder may already differ from it)
  reconcileAmount()
  // BUG-125 — a multi-BC (or not-yet-known) login reads its BCs first; the options read follows the chosen BC
  if (needsOrgs.value) {
    void loadOrgs(props.tiktokAccountId)
    // a scoped single-BC popover keeps its own (unscoped) options read; the list only adds the BC display
    if (!advisoryOrgs.value) return
  }
  // FEAT-053 — exactly one `GET /topups/options` per open (single-BC: the unscoped query, byte for byte as before)
  if (optionsScope.value !== false) void loadOptions(props.tiktokAccountId, optionsScope.value)
})

// BUG-125 — the BC list answered / another BC was picked → the numbers of that BC (one read per BC)
watch(optionsScope, (scope) => {
  if (!open.value || scope === false) return
  void loadOptions(props.tiktokAccountId, scope)
})

/** card: step two is the modal; the round is created there, not here */
/**
 * BUG-125 — what the card modal needs of the BC decision, frozen when "ถัดไป" is pressed: closing the popover drops
 * the BC list and the options answer (next open reads them fresh), but the modal must keep paying **that** BC in
 * **that** currency. BUG-133: a single-BC login freezes the settled currency as well (`orgId` null, `label` '' — the modal
 * then shows no BC row and sends no `bcOrgId`, exactly as before), so closing the popover can never swap it back to the
 * account row's placeholder.
 */
const cardBc = ref<{ orgId: string | null, label: string, currency: string | null } | null>(null)

function next() {
  touched.value = true
  serverError.value = null
  if (!canSubmit.value) return
  // account level: the BC that receives the money · advertiser level: the advertiser's BC (scopes the options read only);
  // BUG-133 — an unscoped single-BC login freezes the settled currency too (no BC row: `orgId` null, `label` '')
  cardBc.value = multiBc.value || scopedAccount.value
    ? { orgId: (isAccountLevel.value ? bcBody.value.bcOrgId : scopeOrgId.value) ?? null, label: selectedOrgLabel.value, currency: currency.value ?? null }
    : { orgId: null, label: '', currency: currency.value ?? null }
  open.value = false
  cardOpen.value = true
}

function onCardCreated(topup: TopupView) {
  emit('created', topup)
}

/** one handler for the form: QR creates the round right here, card goes to the modal (AC-31 keeps QR identical) */
function onSubmit() {
  if (isCard.value) {
    next()
    return
  }
  void submit()
}

async function submit() {
  touched.value = true
  serverError.value = null
  if (!canSubmit.value) return
  submitting.value = true
  try {
    if (props.advertiserId === null) {
      // retry: 0 — exactly one round per click
      const res = await api<AccountTopupResponse>('/topups/accounts', {
        method: 'POST',
        retry: 0,
        // BUG-125 — `bcOrgId` only for a multi-BC login (the BC shown in `ta-adv-topup-bc-selected`)
        body: { tiktokAccountIds: [props.tiktokAccountId], amount: amount.value, ...bcBody.value, ...telegramBody.value }
      })
      const row = res.results?.[0]
      open.value = false
      if (row?.ok && row.topup) emit('created', row.topup)
      else failToast(row?.error ?? 'ทำรายการไม่สำเร็จ', 409)
      return
    }
    // retry: 0 — exactly one round per click
    const res = await api<{ topup: TopupView, jobId: string }>('/topups', {
      method: 'POST',
      retry: 0,
      body: {
        tiktokAccountId: props.tiktokAccountId,
        advertiserId: props.advertiserId,
        amount: amount.value,
        ...telegramBody.value
      }
    })
    open.value = false
    emit('created', res.topup)
  } catch (e) {
    const err = e as FetchError<Partial<ApiErrorBody>>
    const status = err.response?.status ?? err.statusCode
    const message = err.data?.error ?? err.message ?? 'ทำรายการไม่สำเร็จ'
    if (status === 400) {
      serverError.value = message
    } else {
      open.value = false
      failToast(message, status)
    }
  } finally {
    submitting.value = false
  }
}

function failToast(message: string, status: number | undefined) {
  toast.add({
    'title': 'ขอ QR ไม่สำเร็จ',
    'description': message,
    'color': status === 409 ? 'warning' : 'error',
    'data-testid': 'ta-toast'
  } as Parameters<typeof toast.add>[0])
}
</script>

<template>
  <UPopover v-model:open="open" :content="popoverContent">
    <UButton
      :label="retry ? 'ลองใหม่' : 'จ่ายเงิน'"
      :size="size"
      color="primary"
      :icon="qrBlocked ? 'i-lucide-credit-card' : 'i-lucide-qr-code'"
      :disabled="disabled"
      :data-testid="triggerTestid"
      :data-retry="retry ? 'true' : 'false'"
    />

    <template #content>
      <form :class="showBcBlock || retry && confirmClicked ? 'flex w-72 max-w-[calc(100vw-2rem)] flex-col gap-2 p-3' : 'flex w-60 flex-col gap-2 p-3'" @submit.prevent="onSubmit">
        <!-- BUG-140 (N-10) — the failed round already pressed ยืนยัน: a bill may exist on TikTok, retrying makes another -->
        <TopupsConfirmClickedWarning v-if="retry && confirmClicked" testid="ta-adv-topup-confirm-warning" size="sm" />
        <!--
          BUG-125 — multi-BC login, account level: which Business Center receives the money (never preselected;
          locked when the surface is scoped to one BC). Not rendered at all for a single-BC login.
        -->
        <div
          v-if="showBcBlock"
          class="flex flex-col gap-1"
          data-testid="ta-adv-topup-bc"
          :data-org-id="selectedOrgId ?? ''"
          :data-locked="scopeOrgId ? 'true' : 'false'"
        >
          <span class="text-xs text-muted">BC ที่จะเติม</span>
          <p v-if="orgs === null && orgsPending" class="text-xs text-muted" data-testid="ta-adv-topup-bc-loading">
            กำลังโหลด BC…
          </p>
          <div
            v-else-if="!scopeOrgId && orgs !== null"
            class="flex flex-col gap-1"
            role="radiogroup"
            aria-label="BC ที่จะเติม"
          >
            <UButton
              v-for="org in liveOrgs"
              :key="org.orgId"
              size="xs"
              block
              role="radio"
              :aria-checked="pickedOrgId === org.orgId"
              :color="pickedOrgId === org.orgId ? 'primary' : 'neutral'"
              :variant="pickedOrgId === org.orgId ? 'soft' : 'outline'"
              class="justify-start text-left"
              data-testid="ta-adv-topup-bc-option"
              :data-org-id="org.orgId"
              :data-currency="bcOrgCurrency(org) ?? ''"
              :data-amount="org.balanceAmount ?? ''"
              @click="pickOrg(org.orgId)"
            >
              <span class="flex min-w-0 flex-1 flex-col">
                <span class="break-words" :title="org.orgId">{{ bcOrgLabel(org.name, org.orgId) }}</span>
                <span class="text-xs tabular-nums opacity-80">{{ bcOrgBalanceText(org) || BC_NO_BALANCE_TEXT }}</span>
              </span>
            </UButton>
          </div>
          <p
            v-if="selectedOrgId && (orgs !== null || (advisoryOrgs && !orgsPending))"
            class="rounded-md bg-elevated/60 px-2 py-1 text-xs break-words text-highlighted"
            data-testid="ta-adv-topup-bc-selected"
            :data-org-id="selectedOrgId"
            :data-amount="selectedOrg?.balanceAmount ?? ''"
            :data-currency="bcOrgCurrency(selectedOrg) ?? ''"
            :title="selectedOrgId"
          >
            {{ selectedOrg || accountMultiBc ? `เติมเข้า ${selectedOrgLabel} · ยอด ${bcOrgBalanceText(selectedOrg) || BC_NO_BALANCE_TEXT}` : `เติมเข้า ${selectedOrgLabel}` }}
          </p>
        </div>
        <p
          v-if="bcBlocked"
          class="text-xs text-warning"
          data-testid="ta-adv-topup-bc-reason"
          :data-options-failed="optionsFailed ? 'true' : 'false'"
        >
          {{ bcBlocked }}
        </p>
        <!-- BUG-133 — the options read failed: nothing can be sent until it is read again -->
        <UButton
          v-if="optionsRetryable"
          label="อ่านใหม่"
          icon="i-lucide-rotate-cw"
          color="neutral"
          variant="subtle"
          size="xs"
          block
          data-testid="ta-adv-topup-options-retry"
          @click="retryOptions"
        />

        <label class="text-xs text-muted" for="ta-adv-topup-amount-input">{{ amountLabel }}</label>
        <UInput
          id="ta-adv-topup-amount-input"
          v-model.number="amount"
          type="number"
          inputmode="numeric"
          :min="amountMin"
          step="1"
          :placeholder="String(amountMin)"
          autofocus
          data-testid="ta-adv-topup-amount"
          @update:model-value="onAmountInput"
          @blur="touched = touched || edited"
        />
        <p v-if="errorText" class="text-xs text-error" data-testid="ta-adv-topup-amount-error">
          {{ errorText }}
        </p>

        <!--
          FEAT-053 (AC-22) — how much of the account's per-day card cap is left. Rendered **only** when
          `GET /topups/options` answered and that currency has a `maxPerDay`; no cap / no answer = no element.
        -->
        <p
          v-if="remainingToday !== null"
          class="text-xs tabular-nums text-muted"
          :data-testid="`${prefix}-remaining-today`"
          :data-remaining="remainingToday"
          :data-currency="currency ?? ''"
        >
          {{ remainingTodayText(remainingToday, currency) }}
        </p>

        <!-- FEAT-051 — channel: QR is the default and keeps the single-step flow -->
        <div
          class="flex flex-col gap-1"
          role="radiogroup"
          aria-label="ช่องทางการจ่ายเงิน"
          data-testid="ta-adv-topup-channel"
          :data-channel="channel"
        >
          <div class="grid grid-cols-2 gap-1">
            <!-- TASK-topup-qr-usd — QR is closed for a USD account; the reason is the API's own text -->
            <UTooltip :text="qrBlocked ?? 'QR code ของบัญชีนี้'">
              <UButton
                label="QR"
                icon="i-lucide-qr-code"
                size="xs"
                block
                role="radio"
                :aria-checked="!isCard"
                :color="!isCard ? 'primary' : 'neutral'"
                :variant="!isCard ? 'solid' : 'outline'"
                :disabled="!!qrBlocked"
                data-testid="ta-adv-topup-channel-qr"
                @click="selectChannel('qr')"
              />
            </UTooltip>
            <UTooltip :text="cardBlocked ?? 'บัตรเครดิต/เดบิตของบัญชีนี้'">
              <UButton
                label="บัตร"
                icon="i-lucide-credit-card"
                size="xs"
                block
                role="radio"
                :aria-checked="isCard"
                :color="isCard ? 'primary' : 'neutral'"
                :variant="isCard ? 'solid' : 'outline'"
                :disabled="!!cardBlocked"
                data-testid="ta-adv-topup-channel-card"
                @click="selectChannel('card')"
              />
            </UTooltip>
          </div>
          <p v-if="cardBlocked" class="text-xs text-warning" data-testid="ta-adv-topup-channel-reason">
            {{ cardBlocked }}
          </p>
          <p v-if="qrBlocked" class="text-xs text-warning" data-testid="ta-adv-topup-channel-qr-reason">
            {{ qrBlocked }}
          </p>
        </div>

        <!-- FEAT-077 — only when this account's manual QR round would go to its prefix's Telegram group -->
        <USwitch
          v-if="showTelegram"
          v-model="sendTelegram"
          :label="telegramLabel"
          size="sm"
          :ui="{ label: 'text-xs break-words' }"
          data-testid="ta-adv-topup-telegram"
        />

        <UButton
          v-if="!isCard"
          type="submit"
          label="ยืนยัน"
          color="primary"
          size="sm"
          block
          :loading="submitting || bcPending"
          :disabled="!!qrBlocked || !!bcBlocked || !bcReady"
          data-testid="ta-adv-topup-submit"
        />
        <UButton
          v-else
          type="submit"
          label="ถัดไป"
          icon="i-lucide-arrow-right"
          color="primary"
          size="sm"
          block
          :loading="bcPending"
          :disabled="!!bcBlocked || !bcReady"
          data-testid="ta-adv-topup-next"
        />
      </form>
    </template>
  </UPopover>

  <!-- step two of the card channel: which card + the confirm dialog + the one create request -->
  <TopupsCardPayModal
    v-model:open="cardOpen"
    :tiktok-account-id="tiktokAccountId"
    :advertiser-id="advertiserId"
    :amount="amount ?? null"
    :currency="cardBc ? cardBc.currency : (currency ?? null)"
    :account-name="accountName"
    :bc-org-id="cardBc?.orgId ?? null"
    :bc-label="cardBc?.label ?? ''"
    :confirm-clicked="retry && confirmClicked"
    @created="onCardCreated"
  />
</template>
