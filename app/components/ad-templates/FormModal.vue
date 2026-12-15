<script setup lang="ts">
/**
 * FEAT-012 + FEAT-057 — Create / Duplicate / Edit ad template (function 6.9; api-contract.md **v1**
 * `POST /ad-templates`, `PATCH /ad-templates/:id`).
 *
 * One component for all three modes: `template === null` → create (`POST` with a **complete 6-key** config
 * prefilled from `options.systemDefault`, never `catalogVersion`), a row → edit (`PATCH` with **only the changed
 * keys**; each changed top-level `config` key is sent whole — the API replaces it wholesale, it never
 * deep-merges).
 *
 * **FEAT-057** (api-contract v1 §5, §5.1 · spec AC-14, AC-15, AC-16) — `duplicateFrom` is the third mode:
 * `template` stays `null`, so this is an ordinary **create** (one `POST`, the `Create` button, system defaults
 * for keys the source lacks), but the whole state is pre-filled from that row through the same `stateFrom()` /
 * `configStateFrom()` mapping edit mode uses (identity, instant page incl. the CTA-image mode and its
 * thumbnail, CTA values, tracking, tri-state, the 4 UTM values, the add-on card and its thumbnail), the name
 * starts as `<source name> (copy)`, the title/description say where it came from, and the body carries one extra
 * key `duplicateOf: <source id>`.
 * The **Spark code** is the reason that key exists: the view the BO holds is masked (`hasCode` / `codeLast4`),
 * so a duplicate of an `authCode` source opens in `keep` mode with the hint reading
 * `Spark code copied from the source template (…<last4>)` and sends the bare
 * `identity.post: { selection: 'authCode' }` — the API copies the stored code server-side (§5.1). **Change code**
 * + typing switches to `{ selection: 'authCode', code }` as usual, and a source without a stored code (legacy
 * `first` / `named`) opens with the empty, required input of a plain create.
 * A 201 toasts `Template duplicated` and the page reloads page 1 through `created` (never `updated`, so the
 * FEAT-045 UTM-sync prompt cannot fire for a duplicate); a 409 on the name, a 404 on `duplicateOf` and every
 * other refusal land exactly where the create path already puts them (name field / `adt-form-error`), modal
 * open. Nothing is created until Create is pressed, so cancelling leaves no copy behind.
 * Everything that belongs to a **saved** document keeps reading `template`: the post-info section
 * (`adt-post-info`) and the read-only UTM ids are not rendered for a duplicate.
 *
 * Every radio group is built from `options` (`{ value, label }`) — including the single-valued `identityMode`,
 * `identitySource` and `destinationMode` lists (spec A3) — so no enum label is hard-coded in the BO. The five
 * section headings are the only Thai strings in this file; the long consent sentence comes from
 * `options.allowOnTiktokPlatformsLabel` (spec A4).
 *
 * The form state mirrors the API body (`name`, `description`, `config.*`) **exactly**, which makes a zod issue
 * path and an API `issues[].path` land on the same `UFormField` name (`config.identity.post.text`,
 * `config.tracking.clickUrl`, …). The one deviation is `config.allowOnTiktokPlatforms`, which holds the radio
 * value (`inherit` / `on` / `off`) and is mapped to `null` / `true` / `false` when the body is built.
 *
 * **FEAT-017** (api-contract v1 §2, §8 · spec AC-28, AC-29): the two unions the build worker needs are the only
 * ones the form offers any more — `identity.post` is always `authCode` (the **secret** Spark authorization code)
 * and `destination.page` is always `create` (the instant page the build makes: button text, landing URL, tone,
 * language, hand cursor). The `first` / `named` variants stay valid on the API side for templates that were
 * saved earlier, but they can no longer be chosen here: such a template opens with `adt-legacy-notice`, an empty
 * code and the defaulted instant-page fields, and saving it converts it.
 * The ad-template view includes the stored Spark `code`. On edit the text input is prefilled with it and a
 * save sends that value back. A response that only has the older masked shape (`hasCode` / `codeLast4`) still
 * shows the hint: while the hint is shown the PATCH body sends `identity.post = { selection: 'authCode' }` and
 * the API keeps the stored code. The code is never logged and never put in a toast.
 *
 * **FEAT-038** (api-contract v1 §2, §6 · spec U1, AC-22…AC-26): a 6th section "UTM" records which UTM set the
 * ad's sign-up link counts under. The toggle `adt-utm-enabled` decides the whole block: off → the body sends
 * `config.utm: null`, on → prefix (from `options.utmPrefixes`, never a hard-coded list) + `utm_source` /
 * `utm_medium` / `utm_campaign`, all four required. The four fields are hidden with `v-show` (the convention of
 * the section bodies below), while the "ยังไม่ตั้งรายการ Prefix" line of an empty `utmPrefixes` list stays
 * readable either way — nothing can be bound until a GOD fills that list. The paste box only runs `parseUtm()` and
 * is never sent. The three ids (`sourceId` / `mediumId` / `campaignId`) are filled in by the API after it proved
 * the set exists in the 3rd-party system: they are shown read-only (`adt-utm-ids`) and never sent back.
 * **FEAT-042** (api-contract v1 §1.1, §2.2, §2.3 · spec §Behaviour — BO 1, AC-13): the section
 * "โพสต์ที่ผูกไว้" (`adt-post-info`) under the code field shows what TikTok says that code points at — chip,
 * cover, owner, caption, kind, validity window — and offers "ตรวจ" / "ตรวจอีกครั้ง"
 * (`POST /ad-templates/:id/post-info/verify`), which polls `GET /ad-templates/:id` every 2 s for at most 2 min
 * while the status is `verifying`.
 * **Every save the API accepted closes the modal** (human decision 2026-10-16) — a new Spark code included,
 * which drops the stay-open-and-poll of spec A-3. The lookup keeps running on the API side and its result is
 * read in the table; a later edit shows it in the section and can ask again.
 * The code is never part of the section, of a toast or of a log line.
 *
 * A `config.utm` issue is not a field — it is rendered under the section (`adt-utm-error`), and so is the
 * `{ error }` text of a **502** (which also raises a toast and keeps the modal open with the values intact).
 * A template saved before FEAT-038 has no `utm` key at all: it opens with the toggle off and a save leaves
 * `utm` out of the PATCH entirely.
 *
 * **FEAT-050** (api-contract v1 §1, §2, §7 · spec AC-15…AC-17, AC-20): a 7th section "Add-On เชิงโต้ตอบ"
 * (`addon`, between `cta` and `tracking` since the human moved it there on 2026-10-16) carries the 8th config
 * key `addOn` — the display card the build puts on the ad.
 * The switch `adt-addon-enabled` decides the whole block exactly like `adt-utm-enabled` does: off → the body
 * sends `config.addOn: null`, on → the picked image (`adt-addon-pick` mounts FEAT-049's `MediaPicker`, which
 * lists, searches and uploads into the public library) plus `zoomClicks` (−5…5) and `displaySeconds` (2…10),
 * all four keys always sent together. Only the **id** is stored: the thumbnail comes from the view's
 * `addOnImage` on open and from what the picker emitted after a pick, and its `src` always goes through
 * `mediaSrc()` — a media URL is never built here. `config.addOn.imageId` is not a `UFormField`, so that issue
 * (and the client "pick an image first") lands under the picker as `adt-addon-image-error`, while
 * `config.addOn` itself and any other deeper path land under the section as `adt-addon-error` — the same two-level
 * shape FEAT-038 uses for UTM. A template saved before this feature has no `addOn` key: it opens with the switch
 * off and a save that does not touch it leaves `addOn` out of the PATCH entirely (BUG-008 class, spec AC-16).
 *
 * **FEAT-054** (api-contract v3 §7.4 · spec AC-15, AC-16, AC-21) — inside `destination` (NOT a new section), the
 * instant page's own Call-to-Action button: a ข้อความ/รูปภาพ radio (`adt-cta-image-mode`) decides whether
 * `buttonImageId` travels as `null` (text — the existing `buttonText` field, `v-show`n while this mode is on)
 * or as a picked id (`adt-cta-image-pick` mounts a **second** `MediaPicker`, `assetType="call-action"`).
 * `buttonText` is sent **exactly as the form holds it** regardless of mode — never injected, never cleared on a
 * mode switch, so a value typed before switching to รูปภาพ survives for switching back. It is **required only
 * in text mode** (v3 reverses v1's "always required": an image-mode button carries no text, so an empty value
 * there is valid); its `UFormField` stays mounted (`v-show`), exactly like the collapsible section bodies, so
 * the value is preserved either way. The ratio
 * warning (`adt-cta-image-ratio-warn`) and every size/mime/`accept` value come from the shared
 * `GET /media/options` cache (`useMediaUpload()`, `utils/media.ts#mediaRecommendedFor/mediaRatioWarning`) —
 * nothing is hard-coded. The id is not a `UFormField`, so its 400 lands at the picker (`adt-cta-image-error`);
 * a path one level deeper (not expected by the contract, kept defensively) lands under the section
 * (`adt-cta-image-section-error`) — the same two-level shape as `config.addOn.imageId` above. The list badge
 * is `adt-cta-image-badge` (`utils/ad-cta-image.ts`), next to `adt-addon-badge`.
 * ★ `config.destination.page.buttonImageId` (this feature) and `config.cta` (the ad's own call-to-action,
 * section 5 below) are unrelated keys that happen to share the English word "CTA" — never conflated.
 *
 * The "Call to action" multi-select carries one button in its hint slot (`adt-form-cta-all`, human request
 * 2026-10-16): it selects every option `/options` offers, and a second press clears the list again (the field
 * stays required, so an empty list still fails validation).
 *
 * **FEAT-061** (api-contract v1 §1.3 · spec AC-22): the 9th config key `adTexts` (trimmed, unique, non-empty
 * strings ≤ `limits.textMaxLength`) gets its own collapsible section before Call to action (`adt-sec-adtexts`,
 * tag input `adt-ad-texts`, the API's own Thai messages). **2026-10-21 (human decision):** the form requires
 * **1..`limits.adTextsMax`** texts — the aio ad page's "ข้อความ (n/5)" block must hold at least one or TikTok
 * refuses to publish — so a template saved before the feature (reads as `[]`) cannot be saved again until a
 * text is added; the body always carries `adTexts`. The CTA picker marks every value the **Smart+ ad page** does not offer
 * (`options.smartPlusCtaValues`) with the badge `adt-cta-not-smart` and warns once
 * (`adt-cta-smart-warning`) while such a value is selected — non-blocking, the build would fail at `checking`.
 * Without that options key (an older API) there are no badges and no warning.
 *
 * Layout: eight sections — `adname`, then **UTM**, then TikTok's five as an **accordion** in the TikTok page
 * order with `addon` in between: `identity`, `destination`, `adtexts` (FEAT-061), `cta`, `addon`, `tracking`.
 * `adname` and `utm` are always open and have no toggle (human decision 2026-10-11: UTM is ours and is set on
 * every template, so its "ผูก UTM" switch is visible at once and the section sits before ตัวตน; its live badge
 * `adt-sec-utm-default` still reads `ไม่ผูก` while the switch is off, AS-8). `identity` / `destination` / `cta` /
 * `tracking` sit behind `adt-sec-<id>-toggle`, are collapsed while every control in them equals
 * `options.systemDefault` (badge `adt-sec-<id>-default` = `Default`, live) and auto-expand when one of their
 * fields carries a client or API error.
 * The collapsed body is hidden with `v-show` (never unmounted) so every value is still submitted and an error can
 * be rendered the moment its section opens — `UCollapsible`'s `unmountOnHide: false` only sets
 * `hidden="until-found"`, which is not reliably "hidden" for a test runner, and unmounting would drop the field an
 * error has to land on.
 *
 * **TASK-template-form-ux** (human request 2026-10-21) — three things make the long form readable on a wide
 * screen, none of which changes a single value, request or test id:
 * 1. **Width + two columns.** The dialog grows with the viewport (`max-w-3xl` → `lg:max-w-5xl` → `xl:max-w-6xl`;
 *    the unprefixed `max-w-3xl` stays so tailwind-merge still drops the theme's own `max-w-lg` below `sm`), and
 *    every section body is a `grid gap-4 xl:grid-cols-2`. Below `xl` that grid is a single column with the same
 *    1 rem rhythm `space-y-4` had, so tablet and mobile are byte-for-byte the old layout. Fields that must stay
 *    full width carry `xl:col-span-2`: the ad-texts tag input, the CTA multi-select and its warning, every
 *    image/preview block (CTA button image, add-on card), the description textarea, the long consent radio, the
 *    nested `sm:grid-cols-*` rows (tone/language, zoom/seconds, the whole UTM block) and every section-level
 *    error (`adt-utm-error`, `adt-addon-error`, `adt-cta-image-section-error`).
 * 2. **`adt-form-expand-all`** above the first section opens / collapses all five collapsible sections at once
 *    and remembers the choice in `localStorage` (`useLocalStorage('adt-form-expand-all', false)`). The default —
 *    no stored value, i.e. `false` — leaves `syncExpanded()` **exactly** as it was (collapsed while the section
 *    equals `options.systemDefault`, AS-8); only an explicit "กางทั้งหมด" makes every open on the next open.
 *    The error paths (`expandSectionsOf`, `onFormError`, the API issues) are untouched and still win.
 * 3. **`adt-sec-<id>-summary`** — a muted one-liner next to the heading of a **collapsed** section, computed from
 *    the current state with the labels `/options` serves (never a hard-coded enum label). ★ It never carries a
 *    secret: the `identity` summary only says *whether* a Spark code is bound
 *    (`ผูกโพสต์ด้วยรหัสแล้ว` / `ยังไม่ได้ใส่รหัส`), never the code, its mask or its last 4 characters.
 *
 * FEAT-090 (api-contract.md v1 §2.1 / §2.3 / §7, spec "UI behaviour" §1) — a UTM key belongs to exactly one
 * admin. Three additions, all inside the UTM section:
 * 1. `options.utmPrefixes` is now per caller (an Admin only gets the prefixes they manage), so the empty line
 *    `adt-utm-no-prefixes` reads `คุณยังไม่ได้ดูแล prefix ใด — ติดต่อ GOD` for an Admin — without the settings
 *    link, which is GOD-only. A GOD keeps the old sentence and the link.
 * 2. **GOD only**, while the switch is on: `adt-utm-owner` (`USelect` over one `GET /admins` per modal open,
 *    non-deleted rows) + `adt-utm-owner-help`. Default = the row's `utmOwner` (edit / duplicate) else the GOD
 *    themself. It is sent as the **top-level** body key `utmOwnerAdminId` (never inside `config`, which is
 *    copied verbatim into orders) and only when the body really carries a non-null `config.utm`. An Admin never
 *    sends it.
 * 3. Error routing: 400 at `config.utm` (`UTM ชุดนี้ถูกใช้โดย … อยู่แล้ว — เปลี่ยน campaign`) keeps using the
 *    existing section place `adt-utm-error`; 400 at `config.utm.prefix` (`คุณไม่ได้ดูแล prefix นี้`) the prefix
 *    field; 400 at `utmOwnerAdminId` **and** the 404 `ไม่พบ admin` the owner select.
 *
 * **FEAT-104** (api-contract v1 §2.1–§2.4 · spec AC-18, decisions 6, 12, 14, 17, 20) — the destination radio
 * (`adt-form-destination-mode`, `options.destinationMode`) now offers **Website URL** (`url`). With `url`:
 * - no URL input: the read-only line `adt-url-pixel-note` says the ad uses the site link of the pixel chosen per
 *   advertiser at launch; the Instant Page fields (page, button text / image, landing URL, tone, language, hand
 *   cursor) are not rendered (their values stay in the state, so switching back restores them);
 * - the ad-texts section and the Add-On section are replaced by one short explanation each
 *   (`adt-adtexts-hidden-note`, `adt-addon-hidden-note`); the body carries `adTexts: []` (a template that had texts
 *   says so in `adt-adtexts-cleared-note`) and `addOn` as the switch says — while a display card is still on, the
 *   reason + the action `adt-addon-remove` render in `adt-addon-url-conflict` and the save is refused client-side
 *   (the API's 400 at `config.addOn` lands in the same place);
 * - Call to action (api-contract v1.2 §2.1b · spec AC-26): the picker lists only `options.urlCtaValues` (an API
 *   without the key: everything but `donateNow`); switching to Website URL drops the other values from the
 *   selection and says which in `adt-cta-url-removed-note` (switching back does not re-add them); the body never
 *   carries one, and the API's 400 at `config.cta.values` shows at the field. Instant Page: picker as before;
 * - the new always-open section `adt-sec-product-details` holds the switch
 *   `adt-pd-clear` and the add / remove list (`adt-pd-input`, `adt-pd-add`, `adt-pd-item`, `adt-pd-remove`, counter
 *   `adt-pd-count`, inline message `adt-pd-error`; limits from `options.limits`).
 * Instant Page: form and body exactly as before (no `productDetails` key).
 *
 * **FEAT-108** (api-contract v1 §2 / §4 · spec AC-22) — the radio's third item `websiteUrl` ("เว็บไซต์ — ยอดขาย
 * (ระบุ URL)", from `options.destinationMode`). It has **its own flag, `isWebsiteUrl`; `isUrl` (the Lead mode) is not
 * widened** — every block that is hidden in both modes says so in the template (`!isUrl && !isWebsiteUrl`). With it:
 * - the required URL field `adt-form-destination-url` (`config.destination.url`: http(s), ≤ `limits.urlMaxLength`);
 * - the Instant Page fields, the ad-text section, the Add-On section and the product-details section are not
 *   rendered; one note says so (`adt-website-adtexts-note`, `adt-website-addon-note`); the body carries
 *   `destination { mode: 'websiteUrl', url }`, `adTexts: []`, `addOn: null`;
 * - product details (api-contract v1.4 · owner decision W20): the section `adt-sec-product-details` is shown for
 *   `websiteUrl` exactly as for `url` (`isProductDetails` = `isUrl || isWebsiteUrl`: same component, test ids,
 *   limits, client rules and body key `productDetails { clearSuggested, items }`); a template stored without the
 *   key (created before v1.4) opens with the default `{ clearSuggested: false, items: [] }`. Switching to Instant
 *   Page does not send the key (the state keeps it, so switching back restores it); between `url` and `websiteUrl`
 *   the block is kept;
 * - the Lead-only places (`adt-url-pixel-note`, the CTA pruning of `url`) do not apply: the CTA list stays the full one;
 * - the API's 400 at `config.destination.url` lands on the URL field (it is a field of its own, so `ISSUE_FOLD`'s
 *   `config.destination` → `config.destination.mode` does not catch it).
 * Instant Page and Website URL (Lead): form and body exactly as before.
 */
import * as z from 'zod'
import type { FetchError } from 'ofetch'
import type { Form, FormErrorEvent, FormSubmitEvent, ModalProps } from '@nuxt/ui'
import type { ApiErrorBody } from '#shared/types/auth'
import type { AdminsResponse } from '#shared/types/admins'
import { ctaValuesFrom } from '~/utils/ad-cta'
import { UTM_NAME_MAX_LENGTH, UTM_PREFIX_MAX_LENGTH, parseUtm } from '~/utils/utm'
import {
  AD_ADD_ON_MESSAGES,
  AD_ADD_ON_SECONDS_DEFAULT,
  AD_ADD_ON_SECONDS_MAX,
  AD_ADD_ON_SECONDS_MIN,
  AD_ADD_ON_TYPE,
  AD_ADD_ON_ZOOM_DEFAULT,
  AD_ADD_ON_ZOOM_MAX,
  AD_ADD_ON_ZOOM_MIN
} from '~/utils/ad-add-on'
import {
  formatMediaDimensions,
  isMediaRatioOff,
  mediaRatioWarning,
  mediaRecommendedFor,
  mediaSrc
} from '~/utils/media'
import { BUTTON_IMAGE_MESSAGES } from '~/utils/ad-cta-image'
import type { MediaPickerSelection } from '#shared/types/media'
import type {
  AdAddOn,
  AdAddOnImage,
  AdConfig,
  AdConfigRequest,
  AdCta,
  AdCtaValue,
  AdInstantPageLanguage,
  AdInstantPageTone,
  AdPageSelection,
  AdPostSelection,
  AdTemplate,
  AdTemplateLimits,
  AdTemplateOptions,
  AdTemplatePostInfo,
  AdTemplatePostInfoSummary,
  AdAddOnOptimizations,
  AdCreativeOptimizations,
  AdProductDetails,
  CreateAdTemplateBody,
  OptionItem,
  PatchAdTemplateBody,
  TriState,
  UtmRef,
  UtmRefBody,
  VerifyPostInfoResponse
} from '#shared/types/ad-templates'
import { instantPageOf } from '#shared/types/ad-templates'
import {
  ADD_ON_OPTIMIZATION_FALLBACK_LABELS,
  ADD_ON_OPTIMIZATION_KEYS,
  CREATIVE_OPTIMIZATION_FALLBACK_LABELS,
  CREATIVE_OPTIMIZATION_KEYS,
  DESTINATION_URL,
  DESTINATION_WEBSITE_URL,
  addOnOptimizationsForBody,
  creativeOptimizationsForBody,
  defaultAddOnOptimizations,
  defaultCreativeOptimizations,
  destinationOfConfig,
  isProductDetailsMode,
  normalizeAddOnOptimizations,
  normalizeCreativeOptimizations,
  optimizationLabel,
  productDetailsForBody,
  storedAddOnOptimizations,
  storedCreativeOptimizations,
  storedProductDetails
} from '~/utils/objective'

const props = withDefaults(defineProps<{
  /** null = create, a row = edit */
  template: AdTemplate | null
  /** fetched once per page lifetime and passed down — the modal never re-fetches it */
  options: AdTemplateOptions
  /**
   * FEAT-057 — **duplicate mode**: `template` stays `null` (so every create code path applies: `POST`, the
   * `Create` button, the system defaults for keys the source lacks) while the form is pre-filled from this row
   * and the POST carries `duplicateOf: <row.id>`. `null` = plain create / edit.
   */
  duplicateFrom?: AdTemplate | null
}>(), { duplicateFrom: null })

const emit = defineEmits<{
  created: [template: AdTemplate]
  updated: [template: AdTemplate]
}>()

const open = defineModel<boolean>('open', { default: false })
// UModal's root is renderless, so a `data-testid` on the component lands nowhere; `content` is v-bound onto the
// rendered DialogContent element (the dialog QA locates as `adt-form-modal`).
const modalContent = { 'data-testid': 'adt-form-modal' } as ModalProps['content']

const api = useApi()
const toast = useToast()
// display-only, like the sidebar: the link to the GOD-only prefix settings is hidden for everybody else
const { admin } = useAuth()
const isGod = computed(() => admin.value?.roles?.includes('GOD') === true)

/**
 * The row the form works on. Every accepted save closes the modal (human decision 2026-10-16), so this is
 * simply the prop — nothing switches a create into an edit while the modal is open any more.
 */
const editing = computed<AdTemplate | null>(() => props.template)

const isEdit = computed(() => editing.value !== null)
/** FEAT-057 — create, pre-filled from another row (`duplicateOf` travels in the POST) */
const isDuplicate = computed(() => props.template === null && props.duplicateFrom !== null)
/**
 * FEAT-057 — the row the form reads its values from: the edited one, or the duplicate source (null for a plain
 * create). Everything that is about the **saved** document (the post-info section, the UTM ids the API filled in)
 * keeps reading `editing` instead: a duplicate has no document yet.
 */
const sourceRow = computed<AdTemplate | null>(() => props.template ?? props.duplicateFrom)

const modalTitle = computed(() => {
  if (isEdit.value) return 'Edit ad template'
  return isDuplicate.value ? 'Duplicate ad template' : 'Create ad template'
})

const modalDescription = computed(() => {
  if (isEdit.value) return 'Changes apply to future orders only.'
  if (isDuplicate.value) return `Starts from “${props.duplicateFrom?.name ?? ''}”. Saved as a new template of yours.`
  return 'Starts from the TikTok system defaults.'
})

// ── FEAT-017 fixed selections and instant-page defaults (spec L-10; `/options` only supplies their labels) ───────────
const POST_AUTH_CODE = 'authCode'
const PAGE_CREATE = 'create'
/** the two variants that can still be stored but are not offered any more → `adt-legacy-notice` */
const LEGACY_SELECTIONS: ReadonlySet<string> = new Set(['first', 'named'])
const DEFAULT_TONE = 'dark'
const DEFAULT_LANGUAGE = 'th'
const DEFAULT_HAND_CURSOR = true
/** api-contract §2.1 — `code` trim 1..500; `/options.limits` does not serve this one (see bo.md) */
const CODE_MAX_LENGTH = 500

// ── FEAT-038 UTM (api-contract §2.1 `utmRefBodySchema`, §2.2 the 502 bodies) ─────────────────────────────────────────
/** the client texts mirror the API's own zod messages so a client and a server refusal read the same */
const UTM_MESSAGES = {
  prefixRequired: 'เลือก Prefix',
  required: 'ต้องไม่ว่าง',
  prefixTooLong: `prefix ยาวเกิน ${UTM_PREFIX_MAX_LENGTH} ตัว`,
  nameTooLong: (field: string) => `${field} ยาวเกิน ${UTM_NAME_MAX_LENGTH} ตัว`,
  /** 502 — the API could not reach / was refused by the 3rd-party UTM system; its `error` text is the detail */
  gatewayTitle: 'ตรวจ UTM ไม่ได้',
  gatewayFallback: 'ตรวจ UTM กับระบบปลายทางไม่ได้ — ลองใหม่อีกครั้ง'
} as const

// ── FEAT-090 UTM key owner (api-contract v1 §2.1, §2.3, spec "UI behaviour" §1) ──────────────────────────────────────
/** the texts of the UTM key owner block; `adminNotFound` is the API's own 404 text (`UTM_KEY_MESSAGES`) */
const UTM_OWNER_TEXT = {
  label: 'เจ้าของ UTM',
  help: 'เจ้าของ UTM ชุดนี้ (ใช้คำนวณรายงาน) — ตั้งได้เฉพาะตอนจอง key ใหม่ · key ที่มีเจ้าของแล้วย้ายได้ที่ Settings → UTM keys',
  /** `GET /admins` failed — the select keeps the preselected owner, the save still works */
  loadFailed: 'โหลดรายชื่อ admin ไม่สำเร็จ',
  adminNotFound: 'ไม่พบ admin'
} as const
/** an Admin who manages no prefix cannot bind anything — and has nobody to click (no settings page for them) */
const UTM_NO_PREFIX_ADMIN = 'คุณยังไม่ได้ดูแล prefix ใด — ติดต่อ GOD'
const UTM_NO_PREFIX_GOD = 'ยังไม่ตั้งรายการ Prefix'

// ── form state (mirrors the API body; every enum is a plain string so an unknown option value still renders) ─────────
interface ConfigState {
  adNamePrefix: string
  /** `post` is always `authCode`; `code` is empty unless the user typed one (create, or after "Change code") */
  identity: { mode: string, source: string, post: { selection: string, code: string } }
  /** `page` is always `create` — the values of the instant page the build makes */
  destination: {
    mode: string
    /** FEAT-108 — `websiteUrl` only (the Sales Website destination URL); `''` otherwise */
    url: string
    page: {
      selection: string
      buttonText: string
      url: string
      tone: string
      language: string
      showHandCursor: boolean
      /**
       * FEAT-054 — UI-only toggle, never sent itself: `'text'` → the body's `buttonImageId` is `null` and
       * `buttonText` above is required (unchanged); `'image'` → the body's `buttonImageId` is `buttonImageId`
       * below and `buttonText` is sent as-is (may be `''`, not required — v3) but kept, never cleared, for
       * switching back.
       */
      buttonMode: 'text' | 'image'
      /** `''` while nothing is picked — the client validation then refuses the save (`adt-cta-image-error`) */
      buttonImageId: string
      /** display-only: the view's `buttonImage` on open, or the picker's selection after a pick */
      buttonImage: AdAddOnImage | null
    }
  }
  /** UI-only encoding of the tri-state: `inherit` ↔ null, `on` ↔ true, `off` ↔ false */
  allowOnTiktokPlatforms: string
  /** selected call-to-action keys, in dropdown order */
  cta: { values: string[] }
  /** FEAT-061 — the ad texts of the Smart+ ad page ("ข้อความ (n/5)"), trimmed and unique */
  adTexts: string[]
  tracking: { impressionUrl: string, clickUrl: string }
  /** FEAT-038 — `enabled` is the UI encoding of `utm !== null`; the ids are never part of the form state */
  utm: UtmState
  /** FEAT-050 — `enabled` is the UI encoding of `addOn !== null`; `image` is display-only */
  addOn: AddOnState
  /** FEAT-104 — Website URL only (sent only while `destination.mode === 'url'`) */
  productDetails: AdProductDetails
  /** FEAT-108 v1.5 (W22) — Sales Website only (sent only while `destination.mode === 'websiteUrl'`); default all unticked */
  creativeOptimizations: AdCreativeOptimizations
  addOnOptimizations: AdAddOnOptimizations
}

interface UtmState {
  enabled: boolean
  prefix: string
  source: string
  medium: string
  campaign: string
}

/**
 * FEAT-050 — `config.addOn` as the form holds it. Only `imageId` is ever sent; `image` is the thumbnail /
 * name / size of that id (the view's `addOnImage` on open, the picker's selection after a pick) and is never
 * part of a request body. The two numbers can be `null` while the input is empty — the client validation then
 * refuses the save with the API's own range text.
 */
interface AddOnState {
  enabled: boolean
  imageId: string
  zoomClicks: number | null
  displaySeconds: number | null
  image: AdAddOnImage | null
}

interface FormState {
  name: string
  description: string
  config: ConfigState
  /**
   * FEAT-090 — the UTM key owner the **GOD** picked (`''` = nobody picked yet → the API defaults to the caller).
   * Part of the form state (not a bare ref) so an edit of it clears the server errors like every other field;
   * it is a **top-level** body key, never part of `config` (api-contract §2.1, A7), and it is only ever sent by
   * a GOD together with a non-null `config.utm`.
   */
  utmOwnerAdminId: string
}

// ── tri-state consent (`inherit ↔ null`, `on ↔ true`, `off ↔ false` — spec A4) ──────────────────────────────────────
const TRI_ON = 'on'
const TRI_OFF = 'off'
const TRI_INHERIT = 'inherit'

function triToRadio(value: TriState | undefined): string {
  if (value === true) return TRI_ON
  if (value === false) return TRI_OFF
  return TRI_INHERIT
}

function radioToTri(value: string | undefined): TriState {
  if (value === TRI_ON) return true
  if (value === TRI_OFF) return false
  return null
}

/**
 * The config part of the state, from any `AdConfig` (the system default on create, the row on edit).
 * The two selections are forced to `authCode` / `create`; a stored `create` page keeps its five values, anything
 * else (a legacy `first` / `named` page, or the system default) starts from the defaults of spec L-10.
 * The Spark code is seeded from the view when the template carries one.
 */
/**
 * FEAT-038 — the stored `config.utm` as the form holds it. A missing key (a template saved before the feature)
 * and an explicit `null` are the same thing here: the toggle starts off and the four inputs are empty.
 */
function utmStateFrom(utm: UtmRef | null | undefined): UtmState {
  return {
    enabled: !!utm,
    prefix: utm?.prefix ?? '',
    source: utm?.source ?? '',
    medium: utm?.medium ?? '',
    campaign: utm?.campaign ?? ''
  }
}

/** the four body strings of a stored `utm` (the ids are dropped — the API fills them in on every save) */
function utmBodyOf(utm: UtmRef | null | undefined): UtmRefBody | null {
  if (!utm) return null
  return { prefix: utm.prefix, source: utm.source, medium: utm.medium, campaign: utm.campaign }
}

/**
 * FEAT-050 — the stored `config.addOn` as the form holds it. A missing key (a template saved before the
 * feature) and an explicit `null` are the same thing: the switch starts off with the form defaults (`0` / `2`).
 * A stored blob is read **permissively** — an out-of-range number from a direct insert still shows up in its
 * field, so the admin can see and fix it instead of silently losing the add-on; the client validation refuses
 * the save until it is inside the range.
 */
function addOnStateFrom(
  addOn: AdAddOn | null | undefined,
  image: AdAddOnImage | null | undefined
): AddOnState {
  const row = addOn && typeof addOn === 'object' ? (addOn as Partial<AdAddOn>) : null
  return {
    enabled: row !== null,
    imageId: typeof row?.imageId === 'string' ? row.imageId : '',
    zoomClicks: typeof row?.zoomClicks === 'number' ? row.zoomClicks : AD_ADD_ON_ZOOM_DEFAULT,
    displaySeconds: typeof row?.displaySeconds === 'number' ? row.displaySeconds : AD_ADD_ON_SECONDS_DEFAULT,
    // the resolved image only belongs to the stored id — a different id means no thumbnail until one is picked
    image: image && image.id === row?.imageId ? image : null
  }
}

function storedSparkCode(config: AdConfig | null | undefined): string {
  const post = config?.identity?.post
  if (post?.selection !== POST_AUTH_CODE || !('code' in post) || typeof post.code !== 'string') return ''
  return post.code
}

/**
 * FEAT-054 — the stored `buttonImageId` of a `create` page (`undefined`/`null`/anything but a non-empty
 * string all read as "no image", like `addOnStateFrom()`'s own defensive reads).
 */
function storedButtonImageId(page: AdPageSelection | null): string | null {
  if (!page || page.selection !== PAGE_CREATE) return null
  const row = page as Partial<{ buttonImageId: string | null }>
  return typeof row.buttonImageId === 'string' && row.buttonImageId !== '' ? row.buttonImageId : null
}

function configStateFrom(
  config: AdConfig,
  addOnImage: AdAddOnImage | null = null,
  buttonImage: AdAddOnImage | null = null
): ConfigState {
  const page = instantPageOf(config?.destination)?.page
  const createPage = page?.selection === PAGE_CREATE ? page : null
  const cta = config?.cta
  const buttonImageId = storedButtonImageId(page ?? null)
  return {
    adNamePrefix: config?.adNamePrefix ?? '',
    identity: {
      mode: config?.identity?.mode ?? '',
      source: config?.identity?.source ?? '',
      post: {
        selection: POST_AUTH_CODE,
        code: storedSparkCode(config)
      }
    },
    destination: {
      mode: config?.destination?.mode ?? '',
      url: config?.destination?.mode === DESTINATION_WEBSITE_URL ? config.destination.url ?? '' : '',
      page: {
        selection: PAGE_CREATE,
        buttonText: createPage?.buttonText ?? '',
        url: createPage?.url ?? '',
        tone: createPage?.tone ?? DEFAULT_TONE,
        language: createPage?.language ?? DEFAULT_LANGUAGE,
        showHandCursor: createPage?.showHandCursor ?? DEFAULT_HAND_CURSOR,
        buttonMode: buttonImageId ? 'image' : 'text',
        buttonImageId: buttonImageId ?? '',
        // the resolved image only belongs to the stored id — a different id means no thumbnail until picked
        buttonImage: buttonImageId && buttonImage && buttonImage.id === buttonImageId ? buttonImage : null
      }
    },
    allowOnTiktokPlatforms: triToRadio(config?.allowOnTiktokPlatforms),
    cta: {
      values: [...ctaValuesFrom(cta, props.options.systemDefault?.cta?.values ?? [])]
    },
    // FEAT-061 — additive key: a template saved before the feature has none at all → `[]`
    adTexts: [...(config?.adTexts ?? [])],
    tracking: {
      impressionUrl: config?.tracking?.impressionUrl ?? '',
      clickUrl: config?.tracking?.clickUrl ?? ''
    },
    utm: utmStateFrom(config?.utm),
    addOn: addOnStateFrom(config?.addOn, addOnImage),
    // FEAT-104 — an Instant Page row has none: the contract's default block (sent only once `url` is chosen)
    productDetails: {
      clearSuggested: config?.productDetails?.clearSuggested === true,
      items: [...(config?.productDetails?.items ?? [])]
    },
    // FEAT-108 v1.5 — a row without the keys (any other mode, or a website row before v1.5) opens all unticked
    creativeOptimizations: normalizeCreativeOptimizations(config?.creativeOptimizations),
    addOnOptimizations: normalizeAddOnOptimizations(config?.addOnOptimizations)
  }
}

/**
 * The whole form state from a row: the edited one, or — FEAT-057 — the duplicate source, which goes through
 * exactly the same `configStateFrom()` mapping (identity, instant page incl. the CTA-image mode and its
 * thumbnail, CTA values, tracking, tri-state, the 4 UTM values, the add-on card and its thumbnail; keys the
 * source lacks fall back to the system defaults, as in a plain create). A duplicate starts with
 * `<source> (copy)` as its name; nothing else is renamed.
 */
function stateFrom(template: AdTemplate | null): FormState {
  const source = template ?? props.duplicateFrom
  const config = source ? source.config : props.options.systemDefault
  const duplicate = template === null && source !== null
  return {
    name: source ? (duplicate ? `${source.name} (copy)` : source.name) : '',
    description: source?.description ?? '',
    config: configStateFrom(config, source?.addOnImage ?? null, source?.buttonImage ?? null),
    // FEAT-090 (spec §1) — the row's own owner when it has one (edit / duplicate), else the GOD themself
    utmOwnerAdminId: source?.utmOwner?.id ?? admin.value?.id ?? ''
  }
}

const state = reactive<FormState>(stateFrom(null))
const submitting = ref(false)
const submitError = ref<{ title: string, description?: string } | null>(null)

/**
 * BUG-007 — errors that came from the API, by `UFormField` name. They are bound to each field's `error` prop
 * instead of going through `UForm.setErrors()`, because `UForm` re-validates a field 300 ms after the last
 * keystroke in it and that debounced pass overwrites anything `setErrors()` put there. Owning the state means no
 * timing can drop it; it is cleared as soon as the user edits anything, and before every submit.
 */
const serverErrors = ref<Record<string, string>>({})

/**
 * FEAT-061 — inline message of the ad-texts tag input: a rejected tag never reaches `state`, so zod would have
 * nothing to complain about (the `agt-form-languages` precedent of the ad-group form).
 */
const adTextsError = ref<string | null>(null)

/**
 * FEAT-038 — what the API said about the UTM **set** rather than about one of its fields: a 400 whose issue
 * path is exactly `config.utm` ("ไม่พบ UTM นี้ในระบบปลายทาง …") and the `{ error }` text of a 502. It is not a
 * `UFormField` name, so it gets its own place under the section (`adt-utm-error`).
 */
const utmSectionError = ref<string | null>(null)

/**
 * FEAT-050 — the same two places for the add-on: a 400 on `config.addOn.imageId` ("ไม่พบรูปนี้ในคลังรูป …")
 * belongs to the picker, not to a `UFormField` (`adt-addon-image-error`), and `config.addOn` itself (or any
 * deeper path that is not one of the two numbers) belongs to the whole section (`adt-addon-error`).
 */
const addOnImageServerError = ref<string | null>(null)
const addOnSectionError = ref<string | null>(null)

/**
 * FEAT-054 — the same two places for the instant-page button image: a 400 on
 * `config.destination.page.buttonImageId` belongs to the picker (`adt-cta-image-error`), anything one level
 * deeper (not expected by the contract, kept defensively) belongs to the section (`adt-cta-image-section-error`).
 */
const buttonImageServerError = ref<string | null>(null)
const buttonImageSectionError = ref<string | null>(null)

function clearServerErrors() {
  serverErrors.value = {}
  utmSectionError.value = null
  addOnImageServerError.value = null
  addOnSectionError.value = null
  buttonImageServerError.value = null
  buttonImageSectionError.value = null
}

// any edit invalidates what the server said about the form
watch(state, clearServerErrors, { deep: true })

// the submit button sits in the modal footer, outside the <form> → submit through the exposed api
const formRef = useTemplateRef<Form<Schema>>('formRef')

// ── accordion (TikTok's four sections collapse; adname and UTM are always open) ──────────────────────────────────────
type SectionId = 'adname' | 'identity' | 'destination' | 'adtexts' | 'cta' | 'tracking' | 'addon' | 'utm'

/**
 * The sections that own `config` keys (for `SECTION_OF_KEY` and the live badges) — every one but `utm` is
 * collapsible. The heading is the section's TikTok title — the only Thai text this file spells out itself
 * (`Call to action` is English on TikTok too).
 */
const SECTIONS = [
  { id: 'identity' as const, heading: 'ตัวตน', keys: ['identity'] as const },
  {
    id: 'destination' as const,
    heading: 'จุดหมายปลายทาง',
    keys: ['destination', 'allowOnTiktokPlatforms'] as const
  },
  { id: 'adtexts' as const, heading: 'ข้อความโฆษณา', keys: ['adTexts'] as const },
  { id: 'cta' as const, heading: 'Call to action', keys: ['cta'] as const },
  { id: 'addon' as const, heading: 'Add-On เชิงโต้ตอบ', keys: ['addOn'] as const },
  { id: 'tracking' as const, heading: 'การตั้งค่าการติดตามของบริษัทอื่น', keys: ['tracking'] as const },
  { id: 'utm' as const, heading: 'UTM', keys: ['utm'] as const }
] satisfies readonly { id: SectionId, heading: string, keys: readonly (keyof AdConfig)[] }[]

/** UTM is always open: not in `expanded`, never toggled, never synced */
const COLLAPSIBLE_IDS = SECTIONS.filter(section => section.id !== 'utm').map(section => section.id)

/** which section a `config` key (and therefore a `UFormField` name) belongs to */
const SECTION_OF_KEY: Record<string, SectionId> = Object.fromEntries(
  SECTIONS.flatMap(section => section.keys.map(key => [key, section.id] as [string, SectionId]))
)

const expanded = reactive<Record<string, boolean>>(
  Object.fromEntries(COLLAPSIBLE_IDS.map(id => [id, false] as [string, boolean]))
)

function toggleSection(id: SectionId) {
  expanded[id] = !expanded[id]
}

/** `UFormField` name → section (`config.identity.post.text` → `identity`); `adname` needs no expanding */
function sectionOfField(name: string | undefined): SectionId | null {
  if (!name) return null
  if (!name.startsWith('config.')) return null
  const key = name.slice('config.'.length).split('.')[0] ?? ''
  return SECTION_OF_KEY[key] ?? null
}

/** a `config.utm.*` error needs no expanding — that section is always visible */
function expandSectionsOf(names: (string | undefined)[]) {
  for (const name of names) {
    const id = sectionOfField(name)
    if (id && id in expanded) expanded[id] = true
  }
}

// ── the Spark authorization code (write-only secret) ─────────────────────────────────────────────────────────────────
/** the label `/options` gives a fixed selection (`authCode` / `create`); the value itself if the list is older */
function labelOf(items: OptionItem[] | undefined, value: string): string {
  return items?.find(item => item.value === value)?.label ?? value
}

const postSelectionLabel = computed(() => labelOf(props.options.postSelection, POST_AUTH_CODE))
const pageSelectionLabel = computed(() => labelOf(props.options.pageSelection, PAGE_CREATE))

/**
 * The loaded template already has a stored code (its masked view says so) → the hint can be offered.
 * FEAT-057: in duplicate mode the **source** is the row that carries the mask, and the API copies that stored
 * code server-side when the body omits it (api-contract §5.1) — so the very same hint applies.
 */
const hasStoredCode = computed(() => {
  const post = sourceRow.value?.config?.identity?.post
  return post?.selection === POST_AUTH_CODE && 'hasCode' in post && post.hasCode === true
})

/**
 * The last 4 characters of the stored code, `null` when it is shorter than 5 characters (spec L-11).
 * FEAT-079: the owner's view carries the **full** `code` (not the masked `hasCode`/`codeLast4` shape — only a
 * non-owner view is masked, `ad-templates.dto.ts` `canEdit ? d.config : maskAdConfig(d.config)`), so the locked
 * hint (which renders from this value regardless of who is viewing) derives the last 4 from whichever shape the
 * served view actually has.
 */
const codeLast4 = computed(() => {
  const post = sourceRow.value?.config?.identity?.post
  if (post?.selection !== POST_AUTH_CODE) return null
  if ('codeLast4' in post) return post.codeLast4
  if ('code' in post && typeof post.code === 'string') {
    return post.code.length >= 5 ? post.code.slice(-4) : null
  }
  return null
})

/**
 * `••••<last4>`, or `••••` when the stored code is shorter than 5 characters (spec L-11).
 * FEAT-057 — in duplicate mode the line says where that code comes from instead (spec "UI behaviour").
 */
const codeHint = computed(() => {
  if (isDuplicate.value) return `Spark code copied from the source template (…${codeLast4.value ?? ''})`
  return `••••${codeLast4.value ?? ''}`
})

/** the sentence under the hint — "the saved code" on an edit, "the source's code" on a duplicate */
const codeKeepHelp = computed(() =>
  isDuplicate.value
    ? 'The code of the source template is copied unless you change it.'
    : 'The saved code is kept unless you change it.'
)

/**
 * `keep` = the hint is shown and the body carries `{ selection: 'authCode' }` (the API keeps the stored code);
 * `new` = the text input is shown and its value is sent. Create and a legacy template always start at `new`.
 */
const codeMode = ref<'keep' | 'new'>('new')

/**
 * FEAT-079 fix round 1: `codeLocked` (declared below, needs `postInfo` which this function also reads through
 * it) must win over `hasStoredCode` — the owner's view has the full `code`, not the masked `hasCode`, so
 * `hasStoredCode` alone is `false` for an owner and would default to `new` (prefilled input, editable) even for
 * a verified template. Every other state keeps today's rule (masked view → `keep`, everything else → `new`).
 */
function resetCodeMode() {
  codeMode.value = (codeLocked.value || hasStoredCode.value) ? 'keep' : 'new'
}

/** the input is shown (and therefore required) whenever the stored code is not being kept */
const codeIsRequired = computed(() => codeMode.value === 'new')

function changeCode() {
  state.config.identity.post.code = ''
  codeMode.value = 'new'
  clearServerErrors()
}

function keepCode() {
  state.config.identity.post.code = ''
  codeMode.value = 'keep'
  clearServerErrors()
}

/** a template stored before FEAT-017 (post or page still `first` / `named`) has to be completed before it builds */
const isLegacyTemplate = computed(() => {
  const config = editing.value?.config
  if (!config) return false
  return LEGACY_SELECTIONS.has(config.identity?.post?.selection ?? '')
    || LEGACY_SELECTIONS.has(instantPageOf(config.destination)?.page?.selection ?? '')
})

// ── the bound post (FEAT-042 · spec §Behaviour — BO 1, AC-13) ───────────────────────────────────────────────────────
/** `GET /ad-templates/:id` every 2 s, for at most 2 min, while the lookup is still `verifying` */
const POST_POLL_MS = 2000
const POST_POLL_MAX_MS = 120_000

/**
 * What the section renders. On open it starts as whatever the row carried (a list row has the 6-key summary),
 * and the first read upgrades it to the full view the card needs (caption, duration, image count).
 */
const postInfo = ref<AdTemplatePostInfo | AdTemplatePostInfoSummary | null>(null)
/** the verify request is in flight (the button spins; the poll is unaffected) */
const postVerifying = ref(false)
/** `data-polling` of the section */
const postPolling = ref(false)
/** the 2 min are over and the status is still `verifying` → display-only line, the table takes over */
const postGaveUp = ref(false)
let postTimer: ReturnType<typeof setInterval> | null = null
let postDeadline = 0
// bumped on every open/close and read so a late answer never lands in a closed (or re-opened) modal
let postSession = 0

const postTemplateId = computed(() => editing.value?.id ?? null)
const postCheckedAt = computed(() => postInfoCheckedAt(postInfo.value))
const postCaption = computed(() => (isFullPostInfo(postInfo.value) ? postInfo.value.caption : null))
const postKind = computed(() => postInfoKindLabel(postInfo.value))
const postUntil = computed(() => postInfoUntilLabel(postInfo.value))
const postReason = computed(() => postInfoReason(postInfo.value))
const postIsVerifying = computed(() => isPostInfoVerifying(postInfo.value))
const postIsVerified = computed(() => isPostInfoVerified(postInfo.value))
/**
 * FEAT-079 (AC-10) — a code TikTok already verified is not editable on an edit: the "keep" block loses its
 * Change button. Duplicate and create are unaffected; if the user already pressed "Change code" (`codeMode`
 * `new`) the input stays even when a refresh turns the status to `verified`.
 */
const codeLocked = computed(() => isEdit.value && !isDuplicate.value && postIsVerified.value)

function stopPostPolling() {
  if (postTimer) {
    clearInterval(postTimer)
    postTimer = null
  }
  postPolling.value = false
}

function startPostPolling() {
  if (postTimer || !postTemplateId.value) return
  postDeadline = Date.now() + POST_POLL_MAX_MS
  postGaveUp.value = false
  postPolling.value = true
  postTimer = setInterval(() => {
    if (Date.now() >= postDeadline) {
      stopPostPolling()
      // the worker may still answer — the table shows the result, this modal stops asking
      postGaveUp.value = true
      return
    }
    void readPostInfo()
  }, POST_POLL_MS)
}

/** one read of the single-template view; a failed tick keeps the last known state and the next tick retries */
async function readPostInfo() {
  const id = postTemplateId.value
  if (!id) return
  const s = ++postSession
  try {
    // retry: 0 — exactly one request per tick
    const fresh = await api<AdTemplate>(`/ad-templates/${encodeURIComponent(id)}`, { retry: 0 })
    if (s !== postSession || !open.value) return
    postInfo.value = fresh.postInfo ?? null
  } catch {
    // display-only: nothing to tell the user about one missed poll tick
  }
}

/** on open: render what the row carried, then read the full view */
function initPostInfo() {
  postSession++
  postGaveUp.value = false
  postInfo.value = editing.value?.postInfo ?? null
  if (editing.value) void readPostInfo()
}

/** "ตรวจ" / "ตรวจอีกครั้ง" — 202 starts a new lookup, 409 means one is already running (api-contract §2.2) */
async function verifyPost() {
  const id = postTemplateId.value
  if (!id || postVerifying.value) return
  postVerifying.value = true
  try {
    // retry: 0 — exactly one POST per click
    const res = await api<VerifyPostInfoResponse>(
      `/ad-templates/${encodeURIComponent(id)}/post-info/verify`,
      { method: 'POST', retry: 0 }
    )
    postInfo.value = res.postInfo ?? null
    postGaveUp.value = false
    if (isPostInfoVerifying(postInfo.value)) startPostPolling()
  } catch (e) {
    const err = e as FetchError<Partial<ApiErrorBody>>
    const status = err.response?.status ?? err.statusCode
    if (status === 409) {
      toast.add({
        title: 'กำลังตรวจอยู่แล้ว',
        description: err.data?.error,
        icon: 'i-lucide-loader-circle',
        color: 'info'
      })
      // the row is `waiting|claimed` (or the feature is off) — the fresh read decides whether to poll
      await readPostInfo()
      postGaveUp.value = false
      if (isPostInfoVerifying(postInfo.value)) startPostPolling()
      return
    }
    toast.add({
      title: 'สั่งตรวจโพสต์ไม่ได้',
      description: err.data?.error ?? err.message,
      icon: 'i-lucide-triangle-alert',
      color: 'error'
    })
  } finally {
    postVerifying.value = false
  }
}

// the poll follows the status: it starts when a lookup is running and stops the moment a result lands
watch(postIsVerifying, (running) => {
  if (running && open.value) startPostPolling()
  else if (!running) stopPostPolling()
})

onUnmounted(stopPostPolling)

// ── the call-to-action list ──────────────────────────────────────────────────────────────────────────────────────────
/**
 * One button toggles the whole list: it selects every option `/options` offers, and a second press clears the
 * selection again. "Every option" means the options list, not what is stored — a key the list no longer knows
 * (an older template) counts as nothing here, just as `configFromState()` drops it on save.
 */
const ctaAllSelected = computed(() => {
  const all = ctaItems.value.map(item => item.value)
  if (all.length === 0) return false
  const picked = new Set(state.config.cta.values)
  return all.every(value => picked.has(value))
})

function toggleCtaAll() {
  state.config.cta.values = ctaAllSelected.value ? [] : ctaItems.value.map(item => item.value)
}

/**
 * FEAT-104 (api-contract v1.2 §2.1b · spec AC-26) — TikTok's Lead path does not have every call to action: with
 * a Website URL destination only `options.urlCtaValues` can be chosen (the API answers 400 at
 * `config.cta.values` otherwise). An API that does not serve the key yet: everything but `donateNow`.
 * Instant Page: the whole `options.ctaValue` list, as before.
 */
const URL_CTA_EXCLUDED_FALLBACK: readonly string[] = ['donateNow']

function isUrlCta(value: string): boolean {
  const allowed = props.options.urlCtaValues
  return Array.isArray(allowed) ? allowed.includes(value) : !URL_CTA_EXCLUDED_FALLBACK.includes(value)
}

/** what the picker offers (and what "select all" selects) for the current destination */
const ctaItems = computed<OptionItem[]>(() =>
  state.config.destination.mode === DESTINATION_URL
    ? props.options.ctaValue.filter(item => isUrlCta(item.value))
    : props.options.ctaValue
)

/** the values the last switch to Website URL (or the load of a Website URL row) took out of the selection */
const ctaRemovedForUrl = ref<string[]>([])

const URL_CTA_REMOVED_NOTE = 'ปลายทาง Website URL ไม่มี call to action นี้ จึงเอาออกจากที่เลือกไว้'

/**
 * Drops the values a Website URL template cannot have from the selection and remembers them for the note
 * `adt-cta-url-removed-note`. Idempotent; nothing is ever put back (a later switch to Instant Page only hides
 * the note). An empty result is left to the existing "at least 1" validation.
 */
function pruneCtaForUrl() {
  if (state.config.destination.mode !== DESTINATION_URL) return
  const removed = state.config.cta.values.filter(value => !isUrlCta(value))
  if (removed.length === 0) return
  state.config.cta.values = state.config.cta.values.filter(value => isUrlCta(value))
  ctaRemovedForUrl.value = removed
  // the note lives in the section body — a collapsed section would hide it
  expanded.cta = true
}

watch(() => state.config.destination.mode, (mode) => {
  if (mode === DESTINATION_URL) pruneCtaForUrl()
  else ctaRemovedForUrl.value = []
  // FEAT-108 v1.5 (W22) — switching **to** `websiteUrl` starts from the stored ticks of a stored `websiteUrl` row,
  // else from the default (all unticked); switching away leaves nothing to carry: the body has no such key then
  if (mode === DESTINATION_WEBSITE_URL) {
    const stored = sourceRow.value?.config
    state.config.creativeOptimizations = storedCreativeOptimizations(stored) ?? defaultCreativeOptimizations()
    state.config.addOnOptimizations = storedAddOnOptimizations(stored) ?? defaultAddOnOptimizations()
  }
})

/**
 * FEAT-061 (spec "UI behaviour → Ad-templates form") — the Smart+ ad page only offers 10 of the CTAs
 * (`options.smartPlusCtaValues`). Every other value gets the badge "ไม่มีบน Smart+" in the picker, and a
 * selected one raises the warning `adt-cta-smart-warning` (the build fails at `checking`). The key is absent on
 * an API that predates the feature → `null`, and then there are no badges and no warning at all.
 */
const smartPlusCtaValues = computed<Set<string> | null>(() => {
  const values = props.options.smartPlusCtaValues
  return Array.isArray(values) ? new Set(values) : null
})

const SMART_PLUS_CTA_BADGE = 'ไม่มีบน Smart+'
const SMART_PLUS_CTA_WARNING = 'ค่านี้ไม่มีบนหน้าโฆษณา Smart+ — build จะล้มที่ขั้น checking'

function isSmartPlusCta(value: string): boolean {
  const set = smartPlusCtaValues.value
  return set === null || set.has(value)
}

/** the selected values the Smart+ ad page does not offer (empty while the API serves no list) */
const nonSmartPlusSelected = computed(() =>
  smartPlusCtaValues.value === null
    ? []
    : state.config.cta.values.filter(value => !isSmartPlusCta(value))
)

// ── the UTM section (FEAT-038 · spec U1) ─────────────────────────────────────────────────────────────────────────────
/**
 * The prefixes offered by the select: the settings list from `/options`, plus the prefix this template is bound
 * to when a GOD has meanwhile removed it from the list (settings `inUse`). Without that the value would
 * disappear from the control and an unrelated save would wipe the binding.
 */
const utmPrefixItems = computed<string[]>(() => {
  const listed = props.options.utmPrefixes ?? []
  // FEAT-057: in duplicate mode the pre-filled prefix is the source's — keep it selectable for the same reason
  const bound = sourceRow.value?.config?.utm?.prefix ?? ''
  return bound && !listed.includes(bound) ? [...listed, bound] : [...listed]
})

/** no prefix has been set up yet → the select has nothing to offer (GOD gets the link to the settings page) */
const noUtmPrefixes = computed(() => utmPrefixItems.value.length === 0)

/**
 * FEAT-090 (spec §1) — `options.utmPrefixes` is now per caller: an **Admin** only gets the active prefixes they
 * manage (`prefixes.adminIds`), so an empty list for them does not mean "nothing is set up" but "you manage
 * none" — and there is nothing they could click (the settings page is GOD-only). A GOD keeps the old sentence
 * and the link.
 */
const noUtmPrefixesText = computed(() => (isGod.value ? UTM_NO_PREFIX_GOD : UTM_NO_PREFIX_ADMIN))

// ── FEAT-090 · the UTM key owner (GOD only) ─────────────────────────────────────────────────────────────────────────
interface OwnerItem { value: string, label: string }

/** the admins `GET /admins` served (GOD-only endpoint), non-deleted, one request per modal open */
const ownerAdmins = ref<OwnerItem[]>([])
const ownerAdminsPending = ref(false)
const ownerAdminsError = ref<string | null>(null)
let ownerAdminsSeq = 0

async function loadOwnerAdmins() {
  const seq = ++ownerAdminsSeq
  ownerAdminsPending.value = true
  ownerAdminsError.value = null
  try {
    // retry: 0 — exactly one GET per open
    const res = await api<AdminsResponse>('/admins', { retry: 0 })
    if (seq !== ownerAdminsSeq) return
    ownerAdmins.value = (res.admins ?? [])
      .filter(a => a.status !== 'deleted')
      .map(a => ({ value: a.id, label: a.displayName }))
  } catch (e) {
    if (seq !== ownerAdminsSeq) return
    const err = e as FetchError<Partial<ApiErrorBody>>
    ownerAdmins.value = []
    ownerAdminsError.value = err.data?.error ?? err.message ?? UTM_OWNER_TEXT.loadFailed
  } finally {
    if (seq === ownerAdminsSeq) ownerAdminsPending.value = false
  }
}

function resetOwnerAdmins() {
  ownerAdminsSeq++
  ownerAdmins.value = []
  ownerAdminsPending.value = false
  ownerAdminsError.value = null
}

/**
 * The items the select offers: whoever `GET /admins` served, plus the currently selected owner when that answer
 * does not contain them (a deleted admin still owning a key, or a failed / pending request) — so the control
 * never shows a bare id and a save never silently moves the key to the GOD.
 */
const ownerItems = computed<OwnerItem[]>(() => {
  const picked = state.utmOwnerAdminId
  if (!picked || ownerAdmins.value.some(a => a.value === picked)) return ownerAdmins.value
  const name = sourceRow.value?.utmOwner?.id === picked
    ? sourceRow.value.utmOwner.displayName
    : (admin.value?.id === picked ? admin.value.displayName : picked)
  return [...ownerAdmins.value, { value: picked, label: name }]
})

/** the owner block is a GOD control and only matters while a UTM set is bound */
const showUtmOwner = computed(() => isGod.value && state.config.utm.enabled)

/** the three ids the API answered with, display-only; absent for a create and for an unbound / old template */
const utmIds = computed(() => {
  const utm = editing.value?.config?.utm
  if (!utm?.sourceId && !utm?.mediumId && !utm?.campaignId) return null
  return `id: source ${utm?.sourceId ?? '—'} · medium ${utm?.mediumId ?? '—'} · campaign ${utm?.campaignId ?? '—'}`
})

/** the paste box is a helper, not a value: it never enters `state` and therefore never reaches the API */
const utmPaste = ref('')

function onUtmPaste(text: string) {
  utmPaste.value = text
  const found = parseUtm(text)
  // only the keys that were really found are overwritten — the others keep what the user typed
  if (found.utm_source !== undefined) state.config.utm.source = found.utm_source
  if (found.utm_medium !== undefined) state.config.utm.medium = found.utm_medium
  if (found.utm_campaign !== undefined) state.config.utm.campaign = found.utm_campaign
}

// ── the Add-On section (FEAT-050 · spec "UI behaviour") ─────────────────────────────────────────────────────────────
/** `v-model:open` of FEAT-049's `MediaPicker` — a modal inside this modal, opened by `adt-addon-pick` */
const addOnPickerOpen = ref(false)

/** the thumbnail of the picked / stored image, `null` while nothing is picked or the view resolved no image */
const addOnImage = computed(() => state.config.addOn.image)

/** `<img src>` of that image — FEAT-049's consumer rule, never a hand-built media URL (api-contract §7) */
const addOnImageSrc = computed(() => {
  const url = addOnImage.value?.url
  return url ? mediaSrc(url) : null
})

/** `750×421` — the byte size is not part of `addOnImage` / the picker's selection (see bo.md "Deviations") */
const addOnImageSize = computed(() => {
  const image = addOnImage.value
  return image ? formatMediaDimensions(image.width, image.height) : ''
})

/**
 * What is shown under the picker: the API's own refusal of the id if there is one, else the client issue of a
 * switch that is on without an image (`adt-addon-image-error`, the same message the submit is blocked with).
 */
const addOnImageError = computed(() => {
  if (addOnImageServerError.value) return addOnImageServerError.value
  if (state.config.addOn.enabled && state.config.addOn.imageId === '') return AD_ADD_ON_MESSAGES.imageRequired
  return null
})

/**
 * The picker emits `{ id, name, url, width, height }` (an existing image or one it just uploaded). Only the id
 * is form state; the rest is kept for the thumbnail / name / size and is never sent back to the API.
 */
function onAddOnImage(selection: MediaPickerSelection) {
  state.config.addOn.imageId = selection.id
  state.config.addOn.image = {
    id: selection.id,
    name: selection.name,
    width: selection.width,
    height: selection.height,
    url: selection.url
  }
  addOnImageServerError.value = null
  addOnSectionError.value = null
}

// ── the instant page's own CTA button as an image (FEAT-054 · spec "UI behaviour") ─────────────────────────────────
// ★ unrelated to `config.cta` (section 5 below) — see the file doc comment.
/** the ข้อความ/รูปภาพ radio — our own UI toggle, not a TikTok enum, so its two labels are plain Thai */
const BUTTON_MODE_ITEMS: { value: 'text' | 'image', label: string }[] = [
  { value: 'text', label: 'ข้อความ' },
  { value: 'image', label: 'รูปภาพ' }
]

/** `v-model:open` of the second `MediaPicker` instance, opened by `adt-cta-image-pick` */
const buttonImagePickerOpen = ref(false)

/** the thumbnail of the picked / stored image, `null` while nothing is picked or the view resolved no image */
const buttonImage = computed(() => state.config.destination.page.buttonImage)

/** `<img src>` of that image — never a hand-built media URL (same rule as `addOnImageSrc`) */
const buttonImageSrc = computed(() => {
  const url = buttonImage.value?.url
  return url ? mediaSrc(url) : null
})

const buttonImageSize = computed(() => {
  const image = buttonImage.value
  return image ? formatMediaDimensions(image.width, image.height) : ''
})

/**
 * The shared `GET /media/options` cache (module-level in `useMediaUpload`, same instance the page's upload
 * modal and the picker use) — loaded here too so the ratio warning is correct even before the picker is ever
 * opened (e.g. an edit that opens straight onto an already-picked image).
 */
const buttonImageOptions = useMediaUpload()
onMounted(() => {
  void buttonImageOptions.loadOptions()
})

/** non-blocking — ±10 % off `recommended['call-action']`, never a hard-coded 686×88 (spec AC-16) */
const buttonImageRatioWarning = computed(() => {
  const image = buttonImage.value
  if (!image) return null
  const size = mediaRecommendedFor(buttonImageOptions.options.value?.recommended, 'call-action')
  return isMediaRatioOff(image.width, image.height, size) ? mediaRatioWarning(size) : null
})

/**
 * What is shown under the picker: the API's own refusal of the id if there is one, else the client issue of
 * "รูปภาพ" mode without a picked image yet (the same message the submit is blocked with).
 */
const buttonImageError = computed(() => {
  if (buttonImageServerError.value) return buttonImageServerError.value
  const page = state.config.destination.page
  if (page.buttonMode === 'image' && page.buttonImageId === '') return BUTTON_IMAGE_MESSAGES.imageRequired
  return null
})

/** the picker emits `{ id, name, url, width, height }`; only the id is sent, the rest is the thumbnail */
function onButtonImagePick(selection: MediaPickerSelection) {
  state.config.destination.page.buttonImageId = selection.id
  state.config.destination.page.buttonImage = {
    id: selection.id,
    name: selection.name,
    width: selection.width,
    height: selection.height,
    url: selection.url
  }
  buttonImageServerError.value = null
  buttonImageSectionError.value = null
}

/** "เอาออก" — clears the pick; the mode stays on "รูปภาพ" so the required check keeps the user on this field */
function removeButtonImage() {
  state.config.destination.page.buttonImageId = ''
  state.config.destination.page.buttonImage = null
  buttonImageServerError.value = null
  buttonImageSectionError.value = null
}

// ── "Default" badges (live) ──────────────────────────────────────────────────────────────────────────────────────────
/** the config the current state would send — the single source for the badges and for the POST/PATCH bodies */
const currentConfig = computed(() => configFromState())

const sectionIsDefault = computed<Record<string, boolean>>(() => {
  const next = currentConfig.value
  const base = props.options.systemDefault
  return Object.fromEntries(
    SECTIONS.map(section =>
      [
        section.id,
        // UTM is not a TikTok setting: "unbound" is its default, whatever `systemDefault` says (badge "ไม่ผูก")
        section.id === 'utm'
          ? !state.config.utm.enabled
          // FEAT-050: the default of `addOn` is `null`, and an older `/options` has no such key at all —
          // "switch off" is the default either way (comparing `null` with an absent key never matches)
          : section.id === 'addon'
            ? !state.config.addOn.enabled
            : section.keys.every(key => deepEqual(next[key], base?.[key]))
      ] as [string, boolean]
    )
  )
})

/**
 * Collapse every section that is at the system default, expand the others (open, reset, reset-to-defaults) —
 * unless the admin asked for everything to be open (`adt-form-expand-all`, remembered in `localStorage`).
 * **The default (`false`, nothing stored) is the original behaviour, unchanged** (spec AS-8).
 */
function syncExpanded() {
  if (expandAllPref.value) {
    setAllSections(true)
    return
  }
  const byDefault = sectionIsDefault.value
  for (const id of COLLAPSIBLE_IDS) expanded[id] = !byDefault[id]
}

// ── "กางทั้งหมด / ยุบทั้งหมด" (TASK-template-form-ux) ───────────────────────────────────────────────────────────────
/**
 * Whether the admin wants every collapsible section open when the modal opens. `false` is both the initial value
 * and what "ยุบทั้งหมด" stores, so a browser that never pressed the button behaves exactly as before.
 */
const expandAllPref = useLocalStorage('adt-form-expand-all', false)

function setAllSections(open: boolean) {
  for (const id of COLLAPSIBLE_IDS) expanded[id] = open
}

/** what the button offers: the label / icon follow the **current** state, not the stored preference */
const allSectionsExpanded = computed(() => COLLAPSIBLE_IDS.every(id => expanded[id] === true))

function toggleExpandAll() {
  const next = !allSectionsExpanded.value
  expandAllPref.value = next
  setAllSections(next)
}

// ── the one-line summary of a collapsed section (TASK-template-form-ux) ──────────────────────────────────────────────
/** `a · b · c` of the parts that have something to say, `null` when none of them does (then nothing is rendered) */
function joinSummary(parts: (string | null | undefined)[]): string | null {
  const kept = parts.filter((part): part is string => typeof part === 'string' && part.trim() !== '')
  return kept.length ? kept.join(' · ') : null
}

/**
 * The Thai texts of the summaries. Everything that names a TikTok value reads its label from `options`; these are
 * only the words around them.
 * ★ `codeSet` / `codeMissing` are deliberately a yes/no: the Spark authorization code (and its mask) is a secret
 * and never appears in a summary (AGENTS.md §5).
 */
const SUMMARY_TEXT = {
  codeSet: 'ผูกโพสต์ด้วยรหัสแล้ว',
  codeMissing: 'ยังไม่ได้ใส่รหัส',
  buttonText: 'ปุ่มข้อความ',
  buttonImage: 'ปุ่มเป็นรูป',
  adTexts: (n: number) => `${n} ข้อความ`,
  adTextsNone: 'ยังไม่มีข้อความ',
  cta: (n: number) => `${n} ปุ่ม`,
  ctaNone: 'ยังไม่เลือก',
  addOnOn: 'เปิด',
  addOnOff: 'ปิด',
  addOnZoom: (n: number) => `ซูม ${n}`,
  addOnSeconds: (n: number) => `${n} วินาที`,
  trackingNone: 'ไม่ได้ตั้ง'
} as const

/** is a Spark code bound right now? (the stored one is kept, or one was typed) — never *which* code */
const hasPostCode = computed(() =>
  codeMode.value === 'keep' ? hasStoredCode.value : state.config.identity.post.code.trim() !== ''
)

/** by section id, for the collapsed header. `null` = nothing worth saying → no `<span>` at all */
const sectionSummary = computed<Record<string, string | null>>(() => {
  const c = state.config
  const page = c.destination.page
  const tracking = [
    c.tracking.impressionUrl.trim() ? 'impression' : '',
    c.tracking.clickUrl.trim() ? 'click' : ''
  ]
  return {
    identity: joinSummary([
      labelOf(props.options.identityMode, c.identity.mode),
      labelOf(props.options.identitySource, c.identity.source),
      hasPostCode.value ? SUMMARY_TEXT.codeSet : SUMMARY_TEXT.codeMissing
    ]),
    destination: joinSummary([
      labelOf(props.options.destinationMode, c.destination.mode),
      // FEAT-104 — a Website URL template has no instant-page button to describe (FEAT-108: nor a Website one)
      c.destination.mode === DESTINATION_URL || c.destination.mode === DESTINATION_WEBSITE_URL
        ? ''
        : (page.buttonMode === 'image' ? SUMMARY_TEXT.buttonImage : SUMMARY_TEXT.buttonText),
      labelOf(props.options.triState, c.allowOnTiktokPlatforms)
    ]),
    adtexts: c.adTexts.length ? SUMMARY_TEXT.adTexts(c.adTexts.length) : SUMMARY_TEXT.adTextsNone,
    cta: c.cta.values.length ? SUMMARY_TEXT.cta(c.cta.values.length) : SUMMARY_TEXT.ctaNone,
    addon: c.addOn.enabled
      ? joinSummary([
          SUMMARY_TEXT.addOnOn,
          c.addOn.zoomClicks === null ? '' : SUMMARY_TEXT.addOnZoom(c.addOn.zoomClicks),
          c.addOn.displaySeconds === null ? '' : SUMMARY_TEXT.addOnSeconds(c.addOn.displaySeconds)
        ])
      : SUMMARY_TEXT.addOnOff,
    tracking: joinSummary(tracking) ?? SUMMARY_TEXT.trackingNone
  }
})

function resetForm() {
  Object.assign(state, stateFrom(editing.value))
  resetCodeMode()
  // FEAT-061 — not part of `clearServerErrors()`: that one runs on **every** state change (the deep watcher),
  // which would wipe the message of a rejected tag before it could be read (the `tagErrors` precedent of the
  // ad-group form). `onAdTextsUpdate` clears it itself as soon as a change is fully accepted.
  adTextsError.value = null
  pdDraft.value = ''
  pdError.value = null
  utmPaste.value = ''
  addOnPickerOpen.value = false
  buttonImagePickerOpen.value = false
  submitting.value = false
  submitError.value = null
  clearServerErrors()
  formRef.value?.clear()
  syncExpanded()
  // FEAT-104 (AC-26) — after `syncExpanded()`: a Website URL row that still carries an excluded value opens
  // with its CTA section expanded and the note
  ctaRemovedForUrl.value = []
  pruneCtaForUrl()
}

watch(open, (isOpen) => {
  if (isOpen) {
    // FEAT-079 fix round 1: `initPostInfo()` first — `resetForm()` → `resetCodeMode()` reads `codeLocked`,
    // which needs `postInfo` to already carry the row's status, not the previous session's (or a closed
    // modal's `null`). `initPostInfo()`'s own read is synchronous for this part (`editing.value?.postInfo`);
    // the network refresh it also starts stays async and unaffected by the order.
    initPostInfo()
    resetForm()
    // FEAT-090 (api-contract §7) — one `GET /admins` per open, GOD only (the endpoint is GOD-only)
    if (isGod.value) void loadOwnerAdmins()
    return
  }
  resetOwnerAdmins()
  stopPostPolling()
  postSession++
  postInfo.value = null
  postGaveUp.value = false
  // the pickers are modals inside this one — they must never outlive it
  addOnPickerOpen.value = false
  buttonImagePickerOpen.value = false
})

/**
 * "Reset to TikTok defaults" — config controls only, name/description untouched, no request.
 * The stored Spark code is **not** a TikTok default: an edit puts that code back in the field. A masked
 * template (no `code` in the view) goes back to the hint. A create / legacy template keeps the empty input.
 * FEAT-038: the UTM binding is ours, not TikTok's — it is restored the same way, so this button never silently
 * unbinds a template.
 * FEAT-104 B3: the button never changes the **kind** of the template — the destination mode selected at the click
 * is kept (the ad group form's reset keeps the objective the same way). The product details are ours, not a
 * TikTok default: an edit / duplicate of a stored `url` row gets its stored block back, anything else the empty
 * default. On Website URL the url rules apply to the defaults: no ad texts, no add-on, and `pruneCtaForUrl()`
 * below takes the values the url list does not offer out of the CTA selection.
 */
function resetToDefaults() {
  const mode = state.config.destination.mode
  const next = configStateFrom(props.options.systemDefault)
  if (mode !== '') next.destination.mode = mode
  // FEAT-057: in duplicate mode "the stored code / the bound UTM" are the source's — restored the same way
  next.identity.post.code = storedSparkCode(sourceRow.value?.config)
  next.utm = utmStateFrom(sourceRow.value?.config?.utm)
  const stored = sourceRow.value?.config
  next.productDetails = isProductDetailsMode(destinationOfConfig(stored))
    ? {
        clearSuggested: stored?.productDetails?.clearSuggested === true,
        items: [...(stored?.productDetails?.items ?? [])]
      }
    : { clearSuggested: false, items: [] }
  // FEAT-108 v1.5 — ours, not a TikTok default: a stored `websiteUrl` row gets its ticks back, anything else all unticked
  next.creativeOptimizations = storedCreativeOptimizations(stored) ?? defaultCreativeOptimizations()
  next.addOnOptimizations = storedAddOnOptimizations(stored) ?? defaultAddOnOptimizations()
  if (next.destination.mode === DESTINATION_URL) {
    next.adTexts = []
    next.addOn = addOnStateFrom(null, null)
  }
  // FEAT-108 — the URL is ours, not a TikTok default: a stored `websiteUrl` row gets its URL back; no texts, no add-on
  next.destination.url = stored?.destination?.mode === DESTINATION_WEBSITE_URL ? stored.destination.url ?? '' : ''
  if (next.destination.mode === DESTINATION_WEBSITE_URL) {
    next.adTexts = []
    next.addOn = addOnStateFrom(null, null)
  }
  state.config = next
  pdDraft.value = ''
  pdError.value = null
  resetCodeMode()
  submitError.value = null
  clearServerErrors()
  formRef.value?.clear()
  syncExpanded()
  ctaRemovedForUrl.value = []
  pruneCtaForUrl()
}

// ── validation (mirrors api-contract.md; an invalid form never reaches the network) ──────────────────────────────────
const DEFAULT_LIMITS: Required<AdTemplateLimits> = {
  textMaxLength: 100,
  urlMaxLength: 2048,
  adTextsMax: 5,
  // FEAT-104 — the contract's own numbers, for an API that does not serve them yet
  productDetailsMaxItems: 15,
  productDetailMaxLength: 25
}
/** the API's own numbers (spec A2) — never hard-coded when `/options` serves them */
const limits = computed<Required<AdTemplateLimits>>(() => ({
  textMaxLength: props.options.limits?.textMaxLength ?? DEFAULT_LIMITS.textMaxLength,
  urlMaxLength: props.options.limits?.urlMaxLength ?? DEFAULT_LIMITS.urlMaxLength,
  // FEAT-061 — `adTextsMax` is new; an API that predates it behaves like the contract's 5
  adTextsMax: props.options.limits?.adTextsMax ?? DEFAULT_LIMITS.adTextsMax,
  productDetailsMaxItems: props.options.limits?.productDetailsMaxItems ?? DEFAULT_LIMITS.productDetailsMaxItems,
  productDetailMaxLength: props.options.limits?.productDetailMaxLength ?? DEFAULT_LIMITS.productDetailMaxLength
}))

// ── FEAT-104 · Website URL destination + product details ───────────────────────────────────────────────────────────
const isUrl = computed(() => state.config.destination.mode === DESTINATION_URL)
/** FEAT-108 — the Sales Website destination; deliberately **not** part of `isUrl` (that flag is the Lead behaviour) */
const isWebsiteUrl = computed(() => state.config.destination.mode === DESTINATION_WEBSITE_URL)
/** W20 / api-contract v1.4 — the product-details block belongs to both URL modes (Lead `url`, Sales `websiteUrl`) */
const isProductDetails = computed(() => isProductDetailsMode(state.config.destination.mode))

// ── FEAT-108 api-contract v1.5 (owner decision W22) · optimisation checkboxes of the Sales Website mode ────────────────
/** page chrome of the two groups; the item labels come from `/ad-templates/options` (fallback: the contract's texts) */
const OPTIMIZATION_TEXT = {
  heading: 'การปรับแต่งอัตโนมัติของ TikTok',
  creativeGroup: 'การปรับแต่งชิ้นงาน',
  addOnGroup: 'การปรับแต่งบริการเสริม',
  help: 'ติ๊ก = ระบบเปิดรายการนั้นใน TikTok · ไม่ติ๊ก = ระบบปิดให้'
} as const
const creativeOptimizationItems = computed(() => CREATIVE_OPTIMIZATION_KEYS.map(key => ({
  key,
  label: optimizationLabel(props.options.creativeOptimizations, key, CREATIVE_OPTIMIZATION_FALLBACK_LABELS)
})))
const addOnOptimizationItems = computed(() => ADD_ON_OPTIMIZATION_KEYS.map(key => ({
  key,
  label: optimizationLabel(props.options.addOnOptimizations, key, ADD_ON_OPTIMIZATION_FALLBACK_LABELS)
})))

/** the API's own sentences (api-contract §2.1 `URL_DESTINATION_MESSAGES`, `PRODUCT_DETAILS_MESSAGES`) */
const URL_MESSAGES = {
  addOn: 'ปลายทาง Website URL ไม่มี Add-On บัตรดิสเพลย์ — เอาบัตรดิสเพลย์ออกก่อนบันทึก',
  pdTooMany: (max: number) => `รายละเอียดสินค้าได้ไม่เกิน ${max} ข้อ`,
  pdDuplicate: 'รายละเอียดสินค้าห้ามซ้ำ',
  pdEmpty: 'รายละเอียดสินค้าว่างไม่ได้',
  pdTooLong: (max: number) => `รายละเอียดสินค้ายาวเกิน ${max} ตัว`
} as const

/** FEAT-108 — the API's own sentences (`WEBSITE_URL_MESSAGES`, api-contract §2.2) + the page chrome of the Sales Website mode */
const WEBSITE_TEXT = {
  urlRequired: 'URL ปลายทางว่างไม่ได้',
  urlFormat: 'ต้องเป็น URL ที่ขึ้นต้นด้วย http:// หรือ https://',
  urlTooLong: (max: number) => `URL ยาวเกิน ${max} ตัว`,
  urlLabel: 'URL ปลายทาง',
  urlHelp: 'หน้าเว็บที่โฆษณาพาไป — worker พิมพ์ URL นี้ในหน้าสร้างโฆษณา (TikTok อาจต่อพารามิเตอร์ท้าย URL เอง)',
  urlPlaceholder: 'https://shop.example.com/landing',
  adTextsNote: 'ข้อความโฆษณา — ซ่อนเมื่อปลายทางเป็นเว็บไซต์ (ยอดขาย): โฆษณาใช้ข้อความของโพสต์',
  adTextsCleared: (n: number) => `ข้อความโฆษณา ${n} ข้อความของ template นี้จะถูกล้างเมื่อบันทึก`,
  addOnNote: 'Add-On เชิงโต้ตอบ — ซ่อนเมื่อปลายทางเป็นเว็บไซต์ (ยอดขาย)',
  addOnCleared: 'template นี้ตั้งบัตรดิสเพลย์ไว้ — จะถูกเอาออกเมื่อบันทึก',
  modeHelp: 'ใช้กับ ad group แบบ Sales ที่เลือกตำแหน่ง "เว็บไซต์"'
} as const

/** the page chrome of the Website URL variant (mock "ล้อ BO จริง") */
const URL_TEXT = {
  modeHelp: {
    instantPage: 'ใช้กับ ad group แบบ Sales',
    url: 'ใช้กับ ad group แบบ Lead generation'
  },
  pixelNote: 'ใช้ลิงก์เว็บที่ใช้สร้าง pixel ของ advertiser นั้น — ไม่ต้องกรอก',
  pixelHelp: 'แต่ละบัญชีจึงได้ลิงก์ของตัวเอง และ domain ตรงกับ pixel เสมอ',
  adTextsHidden: 'ข้อความโฆษณา — ซ่อนเมื่อปลายทางเป็นเว็บไซต์: โฆษณาใช้ข้อความของโพสต์',
  adTextsCleared: (n: number) => `ข้อความโฆษณา ${n} ข้อความของ template นี้จะถูกล้างเมื่อบันทึก`,
  addOnHidden: 'Add-On เชิงโต้ตอบ — ซ่อนเมื่อปลายทางเป็นเว็บไซต์ (ทางนี้ไม่มี Add-On บน TikTok)',
  addOnConflict: 'template นี้ตั้งบัตรดิสเพลย์ไว้ ปลายทางแบบเว็บไซต์ไม่มี Add-On นี้ จึงบันทึกไม่ได้',
  addOnRemove: 'เอาบัตรดิสเพลย์ออก',
  pdHeading: 'สินค้าเด่น · รายละเอียดสินค้า',
  pdClear: 'ล้างข้อความที่ TikTok เติมให้เองหลังใส่ URL',
  pdLabel: 'ข้อความที่เพิ่มเอง',
  pdCount: (n: number, max: number, len: number) => `${n} / ${max} · ข้อละไม่เกิน ${len} ตัวอักษร`,
  pdHintClear: 'โฆษณาจะมีเฉพาะข้อความในรายการนี้',
  pdHintKeep: (max: number) => `ข้อความในรายการนี้ถูกเพิ่มต่อจากที่ TikTok เติมให้ (รวมกันไม่เกิน ${max})`,
  pdPlaceholder: 'พิมพ์ข้อความ',
  pdAdd: 'เพิ่ม',
  pdRemove: 'ลบข้อความนี้'
} as const

const destinationModeHelp = computed(() => {
  if (isWebsiteUrl.value) return WEBSITE_TEXT.modeHelp
  return isUrl.value ? URL_TEXT.modeHelp.url : URL_TEXT.modeHelp.instantPage
})

/** the text typed into the product-details input, and why the last add was refused */
const pdDraft = ref('')
const pdError = ref<string | null>(null)

function addProductDetail() {
  const max = limits.value
  const text = pdDraft.value.trim()
  const items = state.config.productDetails.items
  if (text === '') {
    pdError.value = URL_MESSAGES.pdEmpty
    return
  }
  if (text.length > max.productDetailMaxLength) {
    pdError.value = URL_MESSAGES.pdTooLong(max.productDetailMaxLength)
    return
  }
  if (items.includes(text)) {
    pdError.value = URL_MESSAGES.pdDuplicate
    return
  }
  if (items.length >= max.productDetailsMaxItems) {
    pdError.value = URL_MESSAGES.pdTooMany(max.productDetailsMaxItems)
    return
  }
  state.config.productDetails.items = [...items, text]
  pdDraft.value = ''
  pdError.value = null
}

function removeProductDetail(index: number) {
  state.config.productDetails.items = state.config.productDetails.items.filter((_, i) => i !== index)
  pdError.value = null
}

function onPdDraft(value: string) {
  pdDraft.value = value
  pdError.value = null
}

/** decision 6 — the display card has to go before a Website URL template can be saved */
function removeAddOnForUrl() {
  state.config.addOn.enabled = false
}

const pdFull = computed(() => state.config.productDetails.items.length >= limits.value.productDetailsMaxItems)

/**
 * FEAT-061 (api-contract §1.3) — the `config.adTexts` messages are the API's own, so a client refusal and a
 * 400 read the same sentence.
 */
const AD_TEXT_MESSAGES = {
  // 2026-10-21 (human decision): the aio ad page needs at least one text in "ข้อความ (n/5)" or TikTok will not
  // publish — the form requires 1..`adTextsMax` (the API still stores `[]`; the worker then fails at `checking`)
  required: 'ต้องมีข้อความโฆษณาอย่างน้อย 1 ข้อความ',
  tooMany: (max: number) => `adTexts ได้ไม่เกิน ${max} รายการ`,
  empty: 'ข้อความโฆษณาว่างไม่ได้',
  tooLong: (max: number) => `ข้อความโฆษณายาวเกิน ${max} ตัว`,
  duplicate: 'adTexts ห้ามซ้ำ'
} as const

/**
 * The ad texts the body carries: trimmed, empties dropped, duplicates dropped, at most `adTextsMax` — plus the
 * message of the first rejection so the tag input can explain what it refused instead of swallowing it.
 */
function normalizeAdTexts(next: readonly string[] | null | undefined): { accepted: string[], message: string | null } {
  const max = limits.value
  const accepted: string[] = []
  let message: string | null = null
  for (const raw of next ?? []) {
    const text = raw.trim()
    if (text === '') {
      message ??= AD_TEXT_MESSAGES.empty
      continue
    }
    if (text.length > max.textMaxLength) {
      message ??= AD_TEXT_MESSAGES.tooLong(max.textMaxLength)
      continue
    }
    if (accepted.includes(text)) {
      message ??= AD_TEXT_MESSAGES.duplicate
      continue
    }
    if (accepted.length >= max.adTextsMax) {
      message ??= AD_TEXT_MESSAGES.tooMany(max.adTextsMax)
      continue
    }
    accepted.push(text)
  }
  return { accepted, message }
}

/**
 * `UInputTags` is left permissive on purpose (`duplicate` allowed, no `max`) so every rejected entry can be
 * explained; the accepted list replaces the model as a **new array** (`TagsInputRoot` keeps its own copy and
 * only re-syncs on a new reference), so a rejected tag never stays on screen.
 */
function onAdTextsUpdate(next: string[] | null) {
  const { accepted, message } = normalizeAdTexts(next)
  state.config.adTexts = accepted
  adTextsError.value = message
}

const HTTP_URL_RE = /^https?:\/\//i

/** api-contract §2.2 — the landing URL must parse **and** use `https:` (`ต้องเป็น URL ที่ขึ้นต้นด้วย https://`) */
function isHttpUrl(value: string): boolean {
  if (!HTTP_URL_RE.test(value)) return false
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol)
  } catch {
    return false
  }
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

function makeSchema(max: Required<AdTemplateLimits>, requireCode: boolean) {
  return z.object({
    name: z.string().trim().min(1, 'Name is required').max(100, 'Name must be at most 100 characters'),
    description: z.string().trim().max(500, 'Description must be at most 500 characters'),
    // FEAT-090 — GOD-only top-level key; `''` means "do not send it" (the API then owns the key itself)
    utmOwnerAdminId: z.string(),
    config: z.object({
      adNamePrefix: z.string().trim().max(100, 'Prefix must be at most 100 characters'),
      identity: z.object({
        mode: z.string().min(1, 'Identity is required'),
        source: z.string().min(1, 'Identity source is required'),
        post: z.object({
          selection: z.string().min(1, 'Post selection is required'),
          code: z.string().trim().max(
            CODE_MAX_LENGTH,
            `Code must be at most ${CODE_MAX_LENGTH} characters`
          )
        })
      }),
      destination: z.object({
        mode: z.string().min(1, 'Destination is required'),
        // FEAT-108 — validated in the refinement below, and only for the Sales Website mode
        url: z.string().trim(),
        page: z.object({
          selection: z.string().min(1, 'Page selection is required'),
          buttonText: z.string().trim().max(
            max.textMaxLength,
            `Button text must be at most ${max.textMaxLength} characters`
          ),
          url: z.string().trim().max(
            max.urlMaxLength,
            `URL must be at most ${max.urlMaxLength} characters`
          ),
          tone: z.string().min(1, 'Tone is required'),
          language: z.string().min(1, 'Language is required'),
          showHandCursor: z.boolean(),
          // FEAT-054 — `buttonMode` is UI-only (never sent); `buttonImageId` is a real schema field but has
          // no `UFormField`, exactly like `config.addOn.imageId` below — the required check only blocks submit,
          // its message is rendered at the picker by `buttonImageError`.
          buttonMode: z.enum(['text', 'image']),
          buttonImageId: z.string()
        })
      }),
      allowOnTiktokPlatforms: z.string().min(1, 'Consent is required'),
      cta: z.object({
        values: z.array(z.string())
      }),
      adTexts: z.array(z.string()),
      tracking: z.object({
        impressionUrl: z.string().trim(),
        clickUrl: z.string().trim()
      }),
      utm: z.object({
        enabled: z.boolean(),
        prefix: z.string().trim().max(UTM_PREFIX_MAX_LENGTH, UTM_MESSAGES.prefixTooLong),
        source: z.string().trim().max(UTM_NAME_MAX_LENGTH, UTM_MESSAGES.nameTooLong('source')),
        medium: z.string().trim().max(UTM_NAME_MAX_LENGTH, UTM_MESSAGES.nameTooLong('medium')),
        campaign: z.string().trim().max(UTM_NAME_MAX_LENGTH, UTM_MESSAGES.nameTooLong('campaign'))
      }),
      // FEAT-050 — `image` is display-only and is not part of the schema (zod drops it). `nullish`: clearing a
      // `UInputNumber` emits `undefined`, and that must read as "out of range" (the text below), not as zod's
      // own "expected number, received undefined".
      addOn: z.object({
        enabled: z.boolean(),
        imageId: z.string(),
        zoomClicks: z.number().nullish(),
        displaySeconds: z.number().nullish()
      }),
      // FEAT-104 — validated in the refinement below, and only for a Website URL template
      productDetails: z.object({
        clearSuggested: z.boolean(),
        items: z.array(z.string())
      }),
      // FEAT-108 v1.5 — plain booleans, nothing to refuse client-side (a checkbox cannot be invalid)
      creativeOptimizations: z.object({
        imageQuality: z.boolean(),
        resize: z.boolean()
      }),
      addOnOptimizations: z.object({
        productOverlay: z.boolean(),
        ctaOptimization: z.boolean(),
        adCard: z.boolean()
      })
    })
  }).superRefine((data, ctx) => {
    // FEAT-104 — a Website URL template has no instant page and no ad texts (both are not sent): only the
    // display-card rule (decision 6) and the product-details limits apply to its destination-specific part
    const url = data.config.destination.mode === DESTINATION_URL
    // FEAT-108 — the Sales Website mode: no instant page, no ad texts, no add-on and no product details (all are
    // not sent / sent empty), but a destination URL of its own
    const website = data.config.destination.mode === DESTINATION_WEBSITE_URL
    // the Spark code is required whenever the input is on screen (create, legacy template, or "Change code")
    if (requireCode && data.config.identity.post.code === '') {
      ctx.addIssue({
        code: 'custom',
        path: ['config', 'identity', 'post', 'code'],
        message: 'Spark post code is required'
      })
    }

    // the new instant page needs a button text and an https landing URL (api-contract §2.2) — but only in text
    // mode (api-contract v3 §7.4): the image mode's button carries no text, so an empty `buttonText` there is
    // valid and must not block submit.
    if (!url && !website && data.config.destination.page.buttonMode === 'text' && data.config.destination.page.buttonText === '') {
      ctx.addIssue({
        code: 'custom',
        path: ['config', 'destination', 'page', 'buttonText'],
        message: 'Button text is required'
      })
    }

    // FEAT-108 — the Website URL: required, ≤ the API's limit, http(s) (the API's own sentences)
    if (website) {
      const websiteUrl = data.config.destination.url
      const urlPath = ['config', 'destination', 'url']
      if (websiteUrl === '') {
        ctx.addIssue({ code: 'custom', path: urlPath, message: WEBSITE_TEXT.urlRequired })
      } else if (websiteUrl.length > max.urlMaxLength) {
        ctx.addIssue({ code: 'custom', path: urlPath, message: WEBSITE_TEXT.urlTooLong(max.urlMaxLength) })
      } else if (!isHttpUrl(websiteUrl)) {
        ctx.addIssue({ code: 'custom', path: urlPath, message: WEBSITE_TEXT.urlFormat })
      }
    }

    const pageUrl = url || website ? null : data.config.destination.page.url
    if (pageUrl === null) {
      // FEAT-104 — Website URL: the link comes from the pixel chosen per advertiser (decision 17)
    } else if (pageUrl === '') {
      ctx.addIssue({
        code: 'custom',
        path: ['config', 'destination', 'page', 'url'],
        message: 'Landing page URL is required'
      })
    } else if (pageUrl.length <= max.urlMaxLength && !isHttpsUrl(pageUrl)) {
      ctx.addIssue({
        code: 'custom',
        path: ['config', 'destination', 'page', 'url'],
        message: 'URL must start with https://'
      })
    }

    // FEAT-054 — the radio is on "รูปภาพ" but nothing was picked yet; `buttonImageId` is not a `UFormField`
    // (same shape as `config.addOn.imageId` below), so this only blocks the submit — the message itself is
    // rendered under the picker by `buttonImageError`.
    if (!url && !website && data.config.destination.page.buttonMode === 'image' && data.config.destination.page.buttonImageId === '') {
      ctx.addIssue({
        code: 'custom',
        path: ['config', 'destination', 'page', 'buttonImageId'],
        message: BUTTON_IMAGE_MESSAGES.imageRequired
      })
    }

    if (data.config.cta.values.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['config', 'cta', 'values'],
        message: 'Select at least one call to action'
      })
    }

    // FEAT-061 — the tag input already refuses these; zod is the backstop
    // 2026-10-21 — `[]` is no longer valid: TikTok needs at least one ad text (1..`adTextsMax`)
    // FEAT-104 — a Website URL template always sends `adTexts: []` (decision 14), so nothing to check there
    // FEAT-108 — the Sales Website mode sends `[]` too (the ad uses the post's text, decision W12)
    const adTexts = url || website ? [] : data.config.adTexts
    const adTextsPath = ['config', 'adTexts']
    if (!url && !website && adTexts.length === 0) {
      ctx.addIssue({ code: 'custom', path: adTextsPath, message: AD_TEXT_MESSAGES.required })
    }
    if (adTexts.length > max.adTextsMax) {
      ctx.addIssue({ code: 'custom', path: adTextsPath, message: AD_TEXT_MESSAGES.tooMany(max.adTextsMax) })
    }
    if (adTexts.some(text => text.trim() === '')) {
      ctx.addIssue({ code: 'custom', path: adTextsPath, message: AD_TEXT_MESSAGES.empty })
    }
    if (adTexts.some(text => text.trim().length > max.textMaxLength)) {
      ctx.addIssue({ code: 'custom', path: adTextsPath, message: AD_TEXT_MESSAGES.tooLong(max.textMaxLength) })
    }
    if (new Set(adTexts.map(text => text.trim())).size !== adTexts.length) {
      ctx.addIssue({ code: 'custom', path: adTextsPath, message: AD_TEXT_MESSAGES.duplicate })
    }

    // both tracking URLs are optional; when filled they must be an http(s) URL within the API's limit
    const urls = [
      { key: 'impressionUrl', value: data.config.tracking.impressionUrl },
      { key: 'clickUrl', value: data.config.tracking.clickUrl }
    ] as const
    for (const { key, value } of urls) {
      if (value === '') continue
      const path = ['config', 'tracking', key]
      if (value.length > max.urlMaxLength) {
        ctx.addIssue({ code: 'custom', path, message: `URL must be at most ${max.urlMaxLength} characters` })
      } else if (!HTTP_URL_RE.test(value)) {
        ctx.addIssue({ code: 'custom', path, message: 'URL must start with http:// or https://' })
      }
    }

    // FEAT-038 — all four values are required while the toggle is on; off means `utm: null` and no check at all
    if (data.config.utm.enabled) {
      if (data.config.utm.prefix === '') {
        ctx.addIssue({ code: 'custom', path: ['config', 'utm', 'prefix'], message: UTM_MESSAGES.prefixRequired })
      }
      for (const key of ['source', 'medium', 'campaign'] as const) {
        if (data.config.utm[key] === '') {
          ctx.addIssue({ code: 'custom', path: ['config', 'utm', key], message: UTM_MESSAGES.required })
        }
      }
    }

    // FEAT-050 — everything the API would answer 400 for is refused here first (spec AC-17): an image has to be
    // picked, and both numbers have to be integers inside their range. The switch off means `addOn: null` and
    // no check at all. `config.addOn.imageId` is not a field, so its issue only blocks the submit — the message
    // itself is rendered under the picker by `addOnImageError`.
    // FEAT-104 decision 6 — no display card on the Website URL path: the save is refused until it is removed
    // (`adt-addon-url-conflict` shows the reason + the remove action; `config.addOn` is not a field)
    if (url && data.config.addOn.enabled) {
      ctx.addIssue({ code: 'custom', path: ['config', 'addOn'], message: URL_MESSAGES.addOn })
    }

    // FEAT-104 / W20 — product details (url and websiteUrl): ≤ max items, each trimmed 1..max characters, no duplicates
    if (url || website) {
      const items = data.config.productDetails.items
      const itemsPath = ['config', 'productDetails', 'items']
      if (items.length > max.productDetailsMaxItems) {
        ctx.addIssue({ code: 'custom', path: itemsPath, message: URL_MESSAGES.pdTooMany(max.productDetailsMaxItems) })
      }
      if (items.some(item => item.trim() === '')) {
        ctx.addIssue({ code: 'custom', path: itemsPath, message: URL_MESSAGES.pdEmpty })
      }
      if (items.some(item => item.trim().length > max.productDetailMaxLength)) {
        ctx.addIssue({ code: 'custom', path: itemsPath, message: URL_MESSAGES.pdTooLong(max.productDetailMaxLength) })
      }
      if (new Set(items.map(item => item.trim())).size !== items.length) {
        ctx.addIssue({ code: 'custom', path: itemsPath, message: URL_MESSAGES.pdDuplicate })
      }
    }

    // FEAT-108 — the Sales Website mode sends `addOn: null` whatever the switch still holds (not refused, W14)
    if (!url && !website && data.config.addOn.enabled) {
      if (data.config.addOn.imageId === '') {
        ctx.addIssue({
          code: 'custom',
          path: ['config', 'addOn', 'imageId'],
          message: AD_ADD_ON_MESSAGES.imageRequired
        })
      }
      const numbers = [
        {
          key: 'zoomClicks',
          value: data.config.addOn.zoomClicks,
          min: AD_ADD_ON_ZOOM_MIN,
          max: AD_ADD_ON_ZOOM_MAX,
          message: AD_ADD_ON_MESSAGES.zoomRange
        },
        {
          key: 'displaySeconds',
          value: data.config.addOn.displaySeconds,
          min: AD_ADD_ON_SECONDS_MIN,
          max: AD_ADD_ON_SECONDS_MAX,
          message: AD_ADD_ON_MESSAGES.secondsRange
        }
      ] as const
      for (const field of numbers) {
        const ok = field.value !== null && field.value !== undefined
          && Number.isInteger(field.value)
          && field.value >= field.min
          && field.value <= field.max
        if (!ok) {
          ctx.addIssue({ code: 'custom', path: ['config', 'addOn', field.key], message: field.message })
        }
      }
    }
  })
}

type Schema = z.output<ReturnType<typeof makeSchema>>

// rebuilt when `/options` announces other limits, and when the code input appears / disappears
const schema = computed(() => makeSchema(limits.value, codeIsRequired.value))

// ── body building ────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * The complete 6-key config the API expects, from the current state (api-contract §8 "Request rules").
 * `post` carries the code only while the input is on screen — keeping the hint sends the bare
 * `{ selection: 'authCode' }` and never the view's `hasCode` / `codeLast4`.
 */
function configFromState(): AdConfigRequest {
  const c = state.config
  const prefix = c.adNamePrefix.trim()

  const post: AdPostSelection = codeIsRequired.value
    ? { selection: 'authCode', code: c.identity.post.code.trim() }
    : { selection: 'authCode' }

  const page: AdPageSelection = {
    selection: 'create',
    buttonText: c.destination.page.buttonText.trim(),
    url: c.destination.page.url.trim(),
    tone: c.destination.page.tone as AdInstantPageTone,
    language: c.destination.page.language as AdInstantPageLanguage,
    showHandCursor: c.destination.page.showHandCursor,
    // FEAT-054 — `null` while the radio is on "ข้อความ"; the picked id while it is on "รูปภาพ"
    buttonImageId: c.destination.page.buttonMode === 'image' && c.destination.page.buttonImageId !== ''
      ? c.destination.page.buttonImageId
      : null
  }

  // dropdown order, only keys the options list still knows — FEAT-104 (AC-26): for a Website URL template that
  // list is `ctaItems` (no excluded value can travel, whatever the state holds)
  const picked = new Set(c.cta.values)
  const cta: AdCta = {
    values: ctaItems.value
      .map(item => item.value)
      .filter((value): value is AdCtaValue => picked.has(value))
  }

  // FEAT-061 — trimmed, no empties, no duplicates, at most `adTextsMax` (the tag input refuses these too)
  const adTexts = normalizeAdTexts(c.adTexts).accepted

  const impressionUrl = c.tracking.impressionUrl.trim()
  const clickUrl = c.tracking.clickUrl.trim()

  // FEAT-038 — the four strings while the toggle is on, `null` while it is off; never the three ids
  const utm: UtmRefBody | null = c.utm.enabled
    ? {
        prefix: c.utm.prefix.trim(),
        source: c.utm.source.trim(),
        medium: c.utm.medium.trim(),
        campaign: c.utm.campaign.trim()
      }
    : null

  // FEAT-050 — all four keys travel together while the switch is on (the API requires every one of them),
  // `null` while it is off; never `addOnImage` and never a URL (the API is strict, api-contract §7)
  const addOn: AdAddOn | null = c.addOn.enabled
    ? {
        type: AD_ADD_ON_TYPE,
        imageId: c.addOn.imageId,
        zoomClicks: c.addOn.zoomClicks ?? AD_ADD_ON_ZOOM_DEFAULT,
        displaySeconds: c.addOn.displaySeconds ?? AD_ADD_ON_SECONDS_DEFAULT
      }
    : null

  // FEAT-104 — Website URL: `{ mode: 'url' }` only, `adTexts: []`, plus `productDetails`; the Instant Page body
  // is exactly what it was (no `productDetails` key). `addOn` follows the switch in both variants — for `url` the
  // client refuses a non-null one before it is sent, and the API's 400 lands in `adt-addon-url-conflict`.
  const url = c.destination.mode === DESTINATION_URL
  // FEAT-108 — Sales Website: `{ mode: 'websiteUrl', url }`, `adTexts: []`, `addOn: null`; W20 (v1.4): `productDetails`
  // travels like on `url`
  const website = c.destination.mode === DESTINATION_WEBSITE_URL
  const productDetails = productDetailsForBody(c.destination.mode, c.productDetails)
  // FEAT-108 v1.5 (W22) — all members of both objects on `websiteUrl`, no key at all on `url` / `instantPage`
  const creativeOptimizations = creativeOptimizationsForBody(c.destination.mode, c.creativeOptimizations)
  const addOnOptimizations = addOnOptimizationsForBody(c.destination.mode, c.addOnOptimizations)

  return {
    adNamePrefix: prefix === '' ? null : prefix,
    identity: {
      mode: c.identity.mode as AdConfigRequest['identity']['mode'],
      source: c.identity.source as AdConfigRequest['identity']['source'],
      post
    },
    destination: url
      ? { mode: DESTINATION_URL }
      : website
        ? { mode: DESTINATION_WEBSITE_URL, url: c.destination.url.trim() }
        : { mode: c.destination.mode as 'instantPage', page },
    allowOnTiktokPlatforms: radioToTri(c.allowOnTiktokPlatforms),
    cta,
    tracking: {
      impressionUrl: impressionUrl === '' ? null : impressionUrl,
      clickUrl: clickUrl === '' ? null : clickUrl
    },
    utm,
    addOn: website ? null : addOn,
    adTexts: url || website ? [] : adTexts,
    ...(productDetails ? { productDetails } : {}),
    ...(creativeOptimizations ? { creativeOptimizations } : {}),
    ...(addOnOptimizations ? { addOnOptimizations } : {})
  }
}

/**
 * FEAT-090 (api-contract §2.1 / §7) — `utmOwnerAdminId` travels **only** when the caller is a GOD and the body
 * really carries a non-null `config.utm` (an Admin sending it gets 400 `utmOwnerGodOnly`, and a GOD sending it
 * without UTM gets 400 `utmOwnerWithoutUtm`). An empty selection sends nothing: the API then owns the key for
 * the GOD themself.
 */
function ownerIdToSend(utm: UtmRefBody | null | undefined): string | null {
  if (!isGod.value || !utm) return null
  const id = state.utmOwnerAdminId.trim()
  return id === '' ? null : id
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => deepEqual(item, b[i]))
  }
  const ra = a as Record<string, unknown>
  const rb = b as Record<string, unknown>
  const keys = new Set([...Object.keys(ra), ...Object.keys(rb)])
  for (const key of keys) {
    if (!deepEqual(ra[key], rb[key])) return false
  }
  return true
}

/** the 8 top-level `config` keys, in `CONFIG_KEYS` order (FEAT-050 api-contract.md v1 §1 rule 5) */
const CONFIG_KEYS = [
  'adNamePrefix', 'identity', 'destination', 'allowOnTiktokPlatforms', 'cta', 'tracking', 'utm', 'addOn',
  'adTexts', 'productDetails', 'creativeOptimizations', 'addOnOptimizations'
] as const satisfies readonly (keyof AdConfig)[]

/**
 * The stored config in the shape the form would send it back, so the diff below does not report a change that
 * is not one. A view that includes `code` is compared with that code. A masked view (`hasCode` / `codeLast4`)
 * becomes `{ selection: 'authCode' }`, which is what `configFromState()` builds while the hint is shown.
 * FEAT-038: `utm` is compared **without** the ids (the form never holds them) and a **missing** key counts as
 * `null`, so an old template that is left unbound sends no `utm` in the PATCH at all (spec U1).
 * FEAT-050: `addOn` follows that precedent — a **missing** key is normalised to `null` here, which is exactly
 * what `configFromState()` builds while the switch is off, so a template that predates the feature and is left
 * alone sends **no** `addOn` in the PATCH (spec AC-16; without this normalisation `deepEqual(null, undefined)`
 * would report a change and the body would carry `addOn: null` on every unrelated save — the BUG-008 class).
 * FEAT-054: `destination.page.buttonImageId` follows the same precedent, one level deeper — unlike `utm`/`addOn`
 * (whole optional top-level keys) this field sits inside `destination`, which is already always present, so the
 * normalisation here is just that one leaf: a **missing** `buttonImageId` (a template saved before this
 * feature) is read as `null`, exactly what `configFromState()` builds while the radio is on "ข้อความ" — without
 * it an unrelated save of such a template would needlessly resend the whole `destination` key.
 */
function diffBaseFrom(original: AdTemplate): Partial<AdConfigRequest> {
  const config = original.config
  if (!config) return {}
  // FEAT-104 — only an Instant Page destination has a `page` to normalise; `{ mode: 'url' }` is compared as is
  const instantPage = instantPageOf(config.destination)
  const page = instantPage?.page
  const base = {
    ...config,
    destination: instantPage
      ? {
          ...instantPage,
          page: page?.selection === PAGE_CREATE
            ? { ...page, buttonImageId: (page as Partial<{ buttonImageId: string | null }>).buttonImageId ?? null }
            : page
        }
      : config.destination,
    // FEAT-104 / W20 — a stored `url` or `websiteUrl` row without the block reads as the API's default (what the
    // form builds then); an Instant Page row has none
    productDetails: storedProductDetails(config),
    // FEAT-108 v1.5 — a stored `websiteUrl` row without the keys reads as all `false` (what the form builds then:
    // a rename-only save sends nothing); every other mode has none
    creativeOptimizations: storedCreativeOptimizations(config),
    addOnOptimizations: storedAddOnOptimizations(config),
    utm: utmBodyOf(config.utm),
    addOn: config.addOn ?? null,
    // FEAT-061 — a **missing** `adTexts` counts as `[]` (what `configFromState()` builds while the input is
    // empty), so an unrelated save of an older template sends no `adTexts` at all (the `utm`/`addOn` precedent)
    adTexts: config.adTexts ?? []
  } as unknown as Partial<AdConfigRequest>
  const post = config.identity?.post
  if (post?.selection !== POST_AUTH_CODE) return base
  const code = storedSparkCode(config).trim()
  const requestPost: AdPostSelection = code
    ? { selection: POST_AUTH_CODE, code }
    : { selection: POST_AUTH_CODE }
  return {
    ...base,
    identity: { ...config.identity, post: requestPost }
  }
}

/**
 * Only the keys whose value really changed; each changed `config` key is sent whole.
 * One addition for FEAT-017 (spec AC-28): as soon as the save carries **anything**, `config.identity` travels
 * with it, even when nothing in it changed — so every real save of an `authCode` template states the post
 * explicitly (`{ selection: 'authCode' }` while the hint is shown, `{ selection: 'authCode', code }` after
 * "Change code") and the API's keep-code rule (§2.4) decides. A save with no change at all still sends nothing
 * ("Nothing changed", FEAT-012).
 */
function patchBodyFrom(original: AdTemplate, name: string, description: string | null): PatchAdTemplateBody {
  const body: PatchAdTemplateBody = {}
  if (name !== original.name) body.name = name
  if (description !== original.description) body.description = description

  const next = configFromState()
  const base = diffBaseFrom(original)
  const changed: Partial<AdConfigRequest> = {}
  let hasConfigChange = false
  for (const key of CONFIG_KEYS) {
    if (!deepEqual(next[key], base[key])) {
      // each key carries its complete value — the API replaces it wholesale
      Object.assign(changed, { [key]: next[key] })
      hasConfigChange = true
    }
  }

  const touched = hasConfigChange || body.name !== undefined || body.description !== undefined
  if (touched && changed.identity === undefined) {
    changed.identity = next.identity
    hasConfigChange = true
  }

  if (hasConfigChange) body.config = changed
  // FEAT-090 — only when this very PATCH re-states the UTM set (a save that leaves `utm` untouched never
  // touches the key, so the owner has nothing to decide)
  const owner = ownerIdToSend(changed.utm)
  if (owner) body.utmOwnerAdminId = owner
  return body
}

// ── API errors → the right field ─────────────────────────────────────────────────────────────────────────────────────
/**
 * Every `UFormField` name an API issue can land on. A collapsed section counts: it is expanded before the message
 * is shown (a collapsed body is hidden, not unmounted); an issue on `config.identity.post.code` additionally
 * brings the password input back (see `showApiError`).
 */
const FIELD_NAMES: ReadonlySet<string> = new Set([
  'name', 'description',
  // FEAT-090 — the GOD-only owner select (400 `utmOwnerGodOnly` / `utmOwnerWithoutUtm`, and the 404 below)
  'utmOwnerAdminId',
  'config.adNamePrefix',
  'config.identity.mode', 'config.identity.source',
  'config.identity.post.selection', 'config.identity.post.code',
  'config.destination.mode',
  // FEAT-108 — the Sales Website URL (a field of its own: not folded onto the mode)
  'config.destination.url',
  'config.destination.page.selection',
  'config.destination.page.buttonText', 'config.destination.page.url',
  'config.destination.page.tone', 'config.destination.page.language',
  'config.destination.page.showHandCursor',
  'config.allowOnTiktokPlatforms',
  'config.cta.values',
  'config.adTexts',
  'config.tracking.impressionUrl', 'config.tracking.clickUrl',
  'config.utm.prefix', 'config.utm.source', 'config.utm.medium', 'config.utm.campaign',
  'config.addOn.zoomClicks', 'config.addOn.displaySeconds',
  // FEAT-104 — `items.<i>` folds onto the list, `config.productDetails` itself onto the list too (ISSUE_FOLD)
  'config.productDetails.clearSuggested', 'config.productDetails.items',
  // FEAT-108 v1.5 — the two groups: a 400 at the key or at one member lands under the group (ISSUE_FOLD)
  'config.creativeOptimizations', 'config.addOnOptimizations'
])

/**
 * FEAT-038 — `config.utm` itself (and any deeper path that is not one of the four inputs, e.g. the strict-key
 * refusal `config.utm.sourceId`, which the BO never provokes) belongs to the whole set: it is shown under the
 * section as `adt-utm-error`, not on a field.
 */
function isUtmSectionPath(path: string): boolean {
  if (path === 'config.utm') return true
  return path.startsWith('config.utm.') && !FIELD_NAMES.has(path)
}

/** FEAT-050 — the picked image (`ไม่พบรูปนี้ในคลังรูป — เลือกรูปใหม่`): under the picker, not on a field */
const ADD_ON_IMAGE_PATH = 'config.addOn.imageId'

/**
 * FEAT-050 — `config.addOn` itself (not an object / not `null`) and every other deeper path that is neither one
 * of the two numbers nor the image (`config.addOn.type`, the strict-key refusal `config.addOn.foo`, …) belong to
 * the whole section: `adt-addon-error`, the same shape as `adt-utm-error`.
 */
function isAddOnSectionPath(path: string): boolean {
  if (path === 'config.addOn') return true
  if (!path.startsWith('config.addOn.')) return false
  return path !== ADD_ON_IMAGE_PATH && !FIELD_NAMES.has(path)
}

/** FEAT-054 — the picked id (`notFound` / `wrongType` / `wrongMime` / the zod id message): under the picker */
const BUTTON_IMAGE_PATH = 'config.destination.page.buttonImageId'

/**
 * FEAT-054 — defensive sibling of `isAddOnSectionPath`: the contract (§1.4) always answers at exactly
 * `BUTTON_IMAGE_PATH`, so nothing today lands one level deeper — but if it ever did, it is folded onto the
 * section (`adt-cta-image-section-error`) rather than silently dropped, the same two-level shape as `addOn`.
 */
function isButtonImageSectionPath(path: string): boolean {
  return path !== BUTTON_IMAGE_PATH && path.startsWith(`${BUTTON_IMAGE_PATH}.`)
}

/**
 * Issue paths that are not a field themselves, folded onto the control that owns them
 * (api-contract.md "BO-side surfaces" → issue folding).
 */
const ISSUE_FOLD: Readonly<Record<string, string>> = {
  'config.identity': 'config.identity.mode',
  'config.identity.post': 'config.identity.post.selection',
  'config.destination': 'config.destination.mode',
  'config.destination.page': 'config.destination.page.selection',
  'config.cta': 'config.cta.values',
  'config.tracking': 'config.tracking.impressionUrl',
  'config.productDetails': 'config.productDetails.items'
}

/**
 * The `UFormField` an API issue belongs to, or `null` for the form-level alert. An unmatched deeper path is
 * folded segment by segment onto its owner; `catalogVersion`, `config` alone and an empty path match nothing and
 * go to `adt-form-error` (the BO never sends `catalogVersion`).
 */
function resolveFieldName(path: string): string | null {
  let candidate = path
  while (candidate !== '') {
    if (FIELD_NAMES.has(candidate)) return candidate
    const folded = ISSUE_FOLD[candidate]
    if (folded) return folded
    const cut = candidate.lastIndexOf('.')
    if (cut === -1) return null
    candidate = candidate.slice(0, cut)
  }
  return null
}

function showApiError(e: unknown, fallback: string) {
  const err = e as FetchError<Partial<ApiErrorBody>>
  const status = err.response?.status ?? err.statusCode
  const data = err.data

  // 409 duplicate name → always at the name field
  if (status === 409) {
    serverErrors.value.name = data?.error ?? 'Name already used in this workspace'
    return
  }

  // FEAT-090 — the API answers a **404** (not a zod issue) when the GOD named an unknown / deleted admin as
  // the UTM key owner: that is about the owner select, not about the form as a whole (api-contract §2.1 step 5)
  if (status === 404 && data?.error === UTM_OWNER_TEXT.adminNotFound) {
    serverErrors.value.utmOwnerAdminId = data.error
    return
  }

  // 502 — the API reached the check but the 3rd-party UTM system refused / did not answer (api-contract §2.2).
  // The values stay in the form, the modal stays open, and the reason is readable in both places.
  if (status === 502) {
    const message = data?.error ?? err.message ?? UTM_MESSAGES.gatewayFallback
    utmSectionError.value = message // the UTM section is always open — nothing to expand
    toast.add({
      title: UTM_MESSAGES.gatewayTitle,
      description: message,
      icon: 'i-lucide-triangle-alert',
      color: 'error'
    })
    return
  }

  const issues = data?.issues ?? []
  if (issues.length) {
    const unmatched: { path: string, message: string }[] = []
    const matched: string[] = []
    const next: Record<string, string> = {}
    let utmSection: string | null = null
    let addOnImage: string | null = null
    let addOnSection: string | null = null
    let buttonImagePicker: string | null = null
    let buttonImageSection: string | null = null
    for (const issue of issues) {
      // the UTM set as a whole ("ไม่พบ UTM นี้ในระบบปลายทาง …") — under the section, never on a field
      if (isUtmSectionPath(issue.path)) {
        utmSection = issue.message
        matched.push('config.utm')
        continue
      }
      // FEAT-050 — the two add-on places that are not `UFormField`s
      if (issue.path === ADD_ON_IMAGE_PATH) {
        addOnImage = issue.message
        matched.push('config.addOn')
        continue
      }
      if (isAddOnSectionPath(issue.path)) {
        addOnSection = issue.message
        matched.push('config.addOn')
        continue
      }
      // FEAT-054 — the instant-page button image, same two-level shape
      if (issue.path === BUTTON_IMAGE_PATH) {
        buttonImagePicker = issue.message
        matched.push('config.destination')
        continue
      }
      if (isButtonImageSectionPath(issue.path)) {
        buttonImageSection = issue.message
        matched.push('config.destination')
        continue
      }
      const name = resolveFieldName(issue.path)
      if (name) {
        next[name] = issue.message
        matched.push(name)
      } else unmatched.push(issue)
    }
    serverErrors.value = next
    utmSectionError.value = utmSection
    addOnImageServerError.value = addOnImage
    addOnSectionError.value = addOnSection
    buttonImageServerError.value = buttonImagePicker
    buttonImageSectionError.value = buttonImageSection
    // the field has to be on screen for its message to be read
    expandSectionsOf(matched)
    // the API refused the code (e.g. the stored post was not `authCode` after all) → the input has to come back
    if (next['config.identity.post.code'] !== undefined) codeMode.value = 'new'
    if (unmatched.length) {
      submitError.value = {
        title: data?.error ?? fallback,
        description: unmatched.map(i => (i.path ? `${i.path}: ${i.message}` : i.message)).join(' · ')
      }
    }
    return
  }

  submitError.value = { title: data?.error ?? err.message ?? fallback }
}

/** client validation failed — open every section that holds an errored field before the messages are read */
function onFormError(event: FormErrorEvent) {
  expandSectionsOf((event.errors ?? []).map(issue => issue.name))
}

// ── submit ───────────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Every save that the API accepted closes the modal — a new Spark code included (human decision 2026-10-16,
 * which replaces FEAT-042 spec A-3: such a save used to stay open and poll the lookup for up to 2 min).
 * The lookup still runs on the API side; its result is read in the table, and the post section of a later edit
 * offers "ตรวจอีกครั้ง" for a fresh look. A save the API refused keeps the modal open with the values intact,
 * exactly as before.
 */
async function onSubmit(event: FormSubmitEvent<Schema>) {
  if (submitting.value) return
  submitError.value = null
  clearServerErrors()

  const name = event.data.name
  const description = event.data.description === '' ? null : event.data.description
  const original = editing.value

  if (original) {
    const body = patchBodyFrom(original, name, description)
    if (Object.keys(body).length === 0) {
      // nothing to send — the API would answer 400 on an empty body
      open.value = false
      toast.add({ title: 'Nothing changed', description: original.name, color: 'info' })
      return
    }
    submitting.value = true
    try {
      // retry: 0 — exactly one PATCH per submit
      const updated = await api<AdTemplate>(`/ad-templates/${encodeURIComponent(original.id)}`, {
        method: 'PATCH',
        body,
        retry: 0
      })
      open.value = false
      toast.add({ title: 'Template updated', description: updated.name, color: 'success' })
      emit('updated', updated)
    } catch (e) {
      showApiError(e, 'Could not update the template')
    } finally {
      submitting.value = false
    }
    return
  }

  // create always sends the complete 6-key config and never `catalogVersion` (the API stamps it)
  const config = configFromState()
  const body: CreateAdTemplateBody = { name, description, config }
  // FEAT-090 — GOD only, and only with a bound UTM set (api-contract §2.1 steps 0/1)
  const ownerId = ownerIdToSend(config.utm)
  if (ownerId) body.utmOwnerAdminId = ownerId
  // FEAT-057 — one single POST for a duplicate too; `duplicateOf` is the only extra key (api-contract §5), and
  // it is what lets `config.identity.post` be the bare `{ selection: 'authCode' }` while the keep hint is shown
  // (§5.1: the API copies the source's secret code — the BO never sees it)
  const duplicate = isDuplicate.value
  const source = props.duplicateFrom
  if (duplicate && source) body.duplicateOf = source.id
  submitting.value = true
  try {
    // retry: 0 — exactly one POST per submit
    const created = await api<AdTemplate>('/ad-templates', { method: 'POST', body, retry: 0 })
    open.value = false
    toast.add({
      title: duplicate ? 'Template duplicated' : 'Template created',
      description: created.name,
      color: 'success'
    })
    emit('created', created)
  } catch (e) {
    showApiError(e, duplicate ? 'Could not duplicate the template' : 'Could not create the template')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="modalTitle"
    :description="modalDescription"
    :dismissible="!submitting"
    :ui="{ content: 'max-w-3xl sm:max-w-3xl lg:max-w-5xl xl:max-w-6xl' }"
    :content="modalContent"
  >
    <template #body>
      <UForm
        ref="formRef"
        :schema="schema"
        :state="state"
        class="space-y-4"
        @submit="onSubmit"
        @error="onFormError"
      >
        <!-- a template saved before FEAT-017 still points at a library post / page → it cannot build yet -->
        <UAlert
          v-if="isLegacyTemplate"
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          title="This template was saved with the old post and page settings"
          description="Builds need a Spark post code and the values of the instant page they create. Fill in the code and the instant page fields below, then save — the old settings are replaced."
          data-testid="adt-legacy-notice"
        />

        <!--
          TASK-template-form-ux — one button for the whole accordion, remembered in `localStorage`. It sits above
          the first section and never touches `adname` / `utm` (they have no toggle at all).
        -->
        <div class="flex justify-end">
          <UButton
            :label="allSectionsExpanded ? 'ยุบทั้งหมด' : 'กางทั้งหมด'"
            :icon="allSectionsExpanded ? 'i-lucide-chevrons-down-up' : 'i-lucide-chevrons-up-down'"
            color="neutral"
            variant="ghost"
            size="xs"
            :aria-pressed="allSectionsExpanded"
            data-testid="adt-form-expand-all"
            @click="toggleExpandAll"
          />
        </div>

        <!-- 1. ad name — always open, no toggle -->
        <section class="grid gap-4 xl:grid-cols-2" data-testid="adt-sec-adname">
          <h3 class="text-sm font-semibold text-highlighted xl:col-span-2">
            ชื่อโฆษณา
          </h3>

          <UFormField
            label="Name"
            name="name"
            required
            :error="serverErrors['name']"
          >
            <UInput
              v-model="state.name"
              placeholder="Spark promo"
              class="w-full"
              :disabled="submitting"
              data-testid="adt-form-name"
            />
          </UFormField>

          <!-- the only multi-line control of this section → full width on a wide screen -->
          <UFormField
            label="Description"
            name="description"
            hint="Optional"
            class="xl:col-span-2"
            :error="serverErrors['description']"
          >
            <UTextarea
              v-model="state.description"
              :rows="2"
              placeholder="What this template is for"
              class="w-full"
              :disabled="submitting"
              data-testid="adt-form-description"
            />
          </UFormField>

          <UFormField
            label="Ad name prefix"
            name="config.adNamePrefix"
            hint="Optional"
            help="Leave empty to let TikTok name the ad automatically."
            :error="serverErrors['config.adNamePrefix']"
          >
            <UInput
              v-model="state.config.adNamePrefix"
              placeholder="TH-"
              class="w-full"
              :disabled="submitting"
              data-testid="adt-form-prefix"
            />
          </UFormField>
        </section>

        <!-- 2. UTM (FEAT-038) — ours, not TikTok's: which UTM set the ad's sign-up link counts under. Always open. -->
        <section class="border-t border-default pt-4">
          <h3 class="flex items-center gap-2 py-1 text-sm font-semibold text-highlighted">
            <span>UTM</span>
            <UBadge
              v-if="sectionIsDefault.utm"
              color="neutral"
              variant="subtle"
              size="sm"
              data-testid="adt-sec-utm-default"
            >
              ไม่ผูก
            </UBadge>
          </h3>

          <!--
            The UTM block keeps its own `sm:grid-cols-2` / `sm:grid-cols-3` rows, so every child spans both
            columns of the section grid: at `xl` it looks exactly as it does below it.
          -->
          <div
            id="adt-sec-utm"
            class="mt-4 grid gap-4 xl:grid-cols-2 xl:*:col-span-2"
            data-testid="adt-sec-utm"
          >
            <p class="text-xs text-muted" data-testid="adt-sec-utm-hint">
              ต้องสร้างในระบบปลายทางไว้ก่อน และชื่อต้องตรงทุกตัวอักษร
            </p>

            <USwitch
              v-model="state.config.utm.enabled"
              label="ผูก UTM"
              :disabled="submitting"
              data-testid="adt-utm-enabled"
            />

            <!--
              The list is a GOD setting: while it is empty nothing can be bound, so the line stays readable
              whether or not the toggle is on (the select below is disabled for the same reason).
            -->
            <p
              v-if="noUtmPrefixes"
              class="flex flex-wrap items-center gap-1 text-xs text-muted"
              data-testid="adt-utm-no-prefixes"
            >
              <!-- FEAT-090 — an Admin reads "you manage no prefix" and has no page to go to; a GOD keeps the link -->
              <span>{{ noUtmPrefixesText }}</span>
              <!-- only a GOD can maintain the list · FEAT-076: managed on /settings/prefixes (utm is read-only) -->
              <NuxtLink
                v-if="isGod"
                to="/settings/prefixes"
                class="text-primary hover:underline"
                data-testid="adt-utm-settings-link"
              >
                ตั้งค่าที่ Settings
              </NuxtLink>
            </p>

            <!-- `v-show`, like the collapsible section bodies: the four fields are hidden while the switch is off -->
            <div v-show="state.config.utm.enabled" class="space-y-4">
              <div class="grid gap-4 sm:grid-cols-2">
                <UFormField
                  label="Prefix"
                  name="config.utm.prefix"
                  required
                  :error="serverErrors['config.utm.prefix']"
                >
                  <USelect
                    v-model="state.config.utm.prefix"
                    :items="utmPrefixItems"
                    placeholder="— เลือก Prefix —"
                    class="w-full"
                    :disabled="submitting || noUtmPrefixes"
                    data-testid="adt-utm-prefix"
                  />
                </UFormField>

                <!-- helper only: `parseUtm` fills the three inputs; the text itself is never sent -->
                <UFormField label="วาง URL หรือ query เพื่อแยกค่าให้">
                  <UInput
                    :model-value="utmPaste"
                    placeholder="utm_source=facebook&amp;utm_medium=ads&amp;utm_campaign=vip"
                    class="w-full"
                    autocomplete="off"
                    spellcheck="false"
                    :disabled="submitting"
                    data-testid="adt-utm-paste"
                    @update:model-value="onUtmPaste(String($event))"
                  />
                </UFormField>
              </div>

              <div class="grid gap-4 sm:grid-cols-3">
                <UFormField
                  label="utm_source"
                  name="config.utm.source"
                  required
                  :error="serverErrors['config.utm.source']"
                >
                  <UInput
                    v-model="state.config.utm.source"
                    placeholder="facebook"
                    class="w-full"
                    :maxlength="UTM_NAME_MAX_LENGTH"
                    :disabled="submitting"
                    data-testid="adt-utm-source"
                  />
                </UFormField>

                <UFormField
                  label="utm_medium"
                  name="config.utm.medium"
                  required
                  :error="serverErrors['config.utm.medium']"
                >
                  <UInput
                    v-model="state.config.utm.medium"
                    placeholder="ads"
                    class="w-full"
                    :maxlength="UTM_NAME_MAX_LENGTH"
                    :disabled="submitting"
                    data-testid="adt-utm-medium"
                  />
                </UFormField>

                <UFormField
                  label="utm_campaign"
                  name="config.utm.campaign"
                  required
                  :error="serverErrors['config.utm.campaign']"
                >
                  <UInput
                    v-model="state.config.utm.campaign"
                    placeholder="vip"
                    class="w-full"
                    :maxlength="UTM_NAME_MAX_LENGTH"
                    :disabled="submitting"
                    data-testid="adt-utm-campaign"
                  />
                </UFormField>
              </div>

              <!--
                FEAT-090 — GOD only: who owns the UTM key this save claims. A new key is booked for the chosen
                admin (reports then count its sign-ups / deposits for them); a key that already has an owner
                keeps it (the API answers `utmInUse` when they differ) and is moved on Settings → UTM keys.
              -->
              <div v-if="showUtmOwner" class="grid gap-4 sm:grid-cols-2">
                <UFormField
                  :label="UTM_OWNER_TEXT.label"
                  name="utmOwnerAdminId"
                  :error="serverErrors['utmOwnerAdminId']"
                >
                  <USelect
                    v-model="state.utmOwnerAdminId"
                    :items="ownerItems"
                    value-key="value"
                    :loading="ownerAdminsPending"
                    :placeholder="ownerAdminsPending ? 'กำลังโหลด admin…' : '— เลือกเจ้าของ —'"
                    icon="i-lucide-user"
                    class="w-full"
                    :disabled="submitting"
                    data-testid="adt-utm-owner"
                  />
                  <template v-if="ownerAdminsError" #hint>
                    <span class="text-error" data-testid="adt-utm-owner-admins-error">{{ ownerAdminsError }}</span>
                  </template>
                </UFormField>
                <p class="self-center text-xs text-muted" data-testid="adt-utm-owner-help">
                  {{ UTM_OWNER_TEXT.help }}
                </p>
              </div>

              <!-- display-only: the ids the API got from the UTM system on the last successful save -->
              <p v-if="utmIds" class="text-xs break-all text-muted" data-testid="adt-utm-ids">
                {{ utmIds }}
              </p>
            </div>

            <!-- the set as a whole was refused (400 `config.utm`) or could not be checked (502) -->
            <p
              v-if="utmSectionError"
              class="text-sm break-words text-error"
              role="alert"
              data-testid="adt-utm-error"
            >
              {{ utmSectionError }}
            </p>
          </div>
        </section>

        <!-- 3. identity (Spark Ads › authorized posts) -->
        <section class="border-t border-default pt-4">
          <h3 class="text-sm font-semibold text-highlighted">
            <button
              type="button"
              class="flex w-full cursor-pointer items-center gap-2 py-1 text-left"
              :aria-expanded="expanded.identity"
              aria-controls="adt-sec-identity"
              data-testid="adt-sec-identity-toggle"
              @click="toggleSection('identity')"
            >
              <UIcon
                :name="expanded.identity ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                class="size-4 shrink-0 text-muted"
              />
              <span>ตัวตน</span>
              <UBadge
                v-if="sectionIsDefault.identity"
                color="neutral"
                variant="subtle"
                size="sm"
                data-testid="adt-sec-identity-default"
              >
                Default
              </UBadge>
              <!-- ★ never the Spark code itself, only whether one is bound (AGENTS.md §5) -->
              <span
                v-if="!expanded.identity && sectionSummary.identity"
                class="min-w-0 flex-1 truncate text-xs font-normal text-muted"
                data-testid="adt-sec-identity-summary"
              >{{ sectionSummary.identity }}</span>
            </button>
          </h3>

          <div
            v-show="expanded.identity"
            id="adt-sec-identity"
            class="mt-4 grid gap-4 xl:grid-cols-2"
            data-testid="adt-sec-identity"
          >
            <UFormField
              label="Identity"
              name="config.identity.mode"
              required
              :error="serverErrors['config.identity.mode']"
            >
              <URadioGroup
                v-model="state.config.identity.mode"
                :items="options.identityMode"
                value-key="value"
                :disabled="submitting"
                data-testid="adt-form-identity-mode"
              />
            </UFormField>

            <UFormField
              label="Source"
              name="config.identity.source"
              required
              :error="serverErrors['config.identity.source']"
            >
              <URadioGroup
                v-model="state.config.identity.source"
                :items="options.identitySource"
                value-key="value"
                :disabled="submitting"
                data-testid="adt-form-identity-source"
              />
            </UFormField>

            <!-- the post source is fixed (`authCode`); only its label comes from `/options` -->
            <UFormField
              label="Post"
              name="config.identity.post.selection"
              :error="serverErrors['config.identity.post.selection']"
            >
              <p class="text-sm text-highlighted" data-testid="adt-form-post-selection">
                {{ postSelectionLabel }}
              </p>
            </UFormField>

            <UFormField
              v-if="codeIsRequired"
              label="Spark post code"
              name="config.identity.post.code"
              required
              help="The authorization code of the TikTok post. Shown again when you edit this template."
              :error="serverErrors['config.identity.post.code']"
            >
              <UInput
                v-model="state.config.identity.post.code"
                type="text"
                autocomplete="off"
                autocapitalize="off"
                spellcheck="false"
                placeholder="Paste the code"
                class="w-full"
                :maxlength="500"
                :disabled="submitting"
                data-testid="adt-post-code"
              />
              <template v-if="hasStoredCode" #hint>
                <UButton
                  label="Keep the saved code"
                  color="neutral"
                  variant="link"
                  size="xs"
                  class="p-0"
                  :disabled="submitting"
                  data-testid="adt-post-code-keep"
                  @click="keepCode"
                />
              </template>
            </UFormField>

            <UFormField
              v-else
              label="Spark post code"
              name="config.identity.post.code"
              :error="serverErrors['config.identity.post.code']"
            >
              <div class="flex flex-wrap items-center gap-2">
                <!-- FEAT-057 — in duplicate mode the same place reads "copied from the source template (…last4)" -->
                <span
                  class="text-sm text-highlighted"
                  :class="isDuplicate ? 'break-words' : 'font-mono'"
                  data-testid="adt-post-code-hint"
                >{{ codeHint }}</span>
                <UButton
                  v-if="!codeLocked"
                  label="Change code"
                  icon="i-lucide-key-round"
                  color="neutral"
                  variant="outline"
                  size="xs"
                  :disabled="submitting"
                  data-testid="adt-post-code-change"
                  @click="changeCode"
                />
              </div>
              <template #help>
                <span v-if="codeLocked" data-testid="adt-post-code-locked">
                  รหัสตรวจผ่านแล้ว แก้ไม่ได้ — ถ้าต้องเปลี่ยนโพสต์ให้ Duplicate หรือสร้าง template ใหม่
                </span>
                <template v-else>
                  {{ codeKeepHelp }}
                </template>
              </template>
            </UFormField>

            <!--
              FEAT-042 — what TikTok says the saved code points at. Rendered for every template that exists
              (including one that was never checked) and right after a save that started a lookup; never for a
              create that has not been saved yet. The code itself is not part of it.
            -->
            <!-- the post card (cover + caption) is a preview → full width on a wide screen -->
            <div
              v-if="isEdit"
              class="space-y-2 rounded-lg border border-default bg-elevated/30 p-3 xl:col-span-2"
              data-testid="adt-post-info"
              :data-polling="postPolling ? 'true' : 'false'"
              :data-status="postInfoStatusAttr(postInfo)"
            >
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-sm font-medium text-highlighted">โพสต์ที่ผูกไว้</span>
                <AdTemplatesPostStatus :post-info="postInfo" />
                <UButton
                  v-if="!postIsVerifying"
                  :label="postIsVerified ? 'ตรวจอีกครั้ง' : 'ตรวจ'"
                  :icon="postIsVerified ? 'i-lucide-refresh-cw' : 'i-lucide-search-check'"
                  color="neutral"
                  variant="outline"
                  size="xs"
                  class="ms-auto"
                  :loading="postVerifying"
                  :disabled="submitting"
                  data-testid="adt-post-verify"
                  @click="verifyPost"
                />
              </div>

              <div v-if="postIsVerified" class="flex items-start gap-3" data-testid="adt-post-card">
                <AdTemplatesPostCover
                  :template-id="postTemplateId"
                  :checked-at="postCheckedAt"
                  :ok="hasPostCover(postInfo)"
                  size="card"
                />
                <div class="min-w-0 flex-1 space-y-1">
                  <p class="truncate text-sm font-medium text-highlighted" data-testid="adt-post-owner">
                    {{ postInfo?.ownerName ?? '—' }}
                  </p>
                  <p
                    v-if="postCaption"
                    class="line-clamp-2 text-xs break-words text-muted"
                    data-testid="adt-post-caption"
                  >
                    {{ postCaption }}
                  </p>
                  <div class="flex flex-wrap items-center gap-2">
                    <UBadge
                      v-if="postKind"
                      color="neutral"
                      variant="subtle"
                      size="sm"
                      class="whitespace-nowrap"
                      data-testid="adt-post-kind"
                    >
                      {{ postKind }}
                    </UBadge>
                    <span v-if="postUntil" class="text-xs text-muted" data-testid="adt-post-until">
                      {{ postUntil }}
                    </span>
                  </div>
                </div>
              </div>

              <!-- `invalid`: TikTok's own answer · `failed`: why we could not ask -->
              <p
                v-if="postReason"
                class="text-xs break-words"
                :class="postInfo?.status === 'invalid' ? 'text-error' : 'text-warning'"
                data-testid="adt-post-reason"
              >
                {{ postReason }}
              </p>

              <p v-if="postGaveUp" class="text-xs text-muted" data-testid="adt-post-timeout">
                ยังไม่ได้ผล — ปิดแล้วดูในตารางได้
              </p>
            </div>
          </div>
        </section>

        <!-- 4. destination (instant page) + platform consent -->
        <section class="border-t border-default pt-4">
          <h3 class="text-sm font-semibold text-highlighted">
            <button
              type="button"
              class="flex w-full cursor-pointer items-center gap-2 py-1 text-left"
              :aria-expanded="expanded.destination"
              aria-controls="adt-sec-destination"
              data-testid="adt-sec-destination-toggle"
              @click="toggleSection('destination')"
            >
              <UIcon
                :name="expanded.destination ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                class="size-4 shrink-0 text-muted"
              />
              <span>จุดหมายปลายทาง</span>
              <UBadge
                v-if="sectionIsDefault.destination"
                color="neutral"
                variant="subtle"
                size="sm"
                data-testid="adt-sec-destination-default"
              >
                Default
              </UBadge>
              <span
                v-if="!expanded.destination && sectionSummary.destination"
                class="min-w-0 flex-1 truncate text-xs font-normal text-muted"
                data-testid="adt-sec-destination-summary"
              >{{ sectionSummary.destination }}</span>
            </button>
          </h3>

          <div
            v-show="expanded.destination"
            id="adt-sec-destination"
            class="mt-4 grid gap-4 xl:grid-cols-2"
            data-testid="adt-sec-destination"
          >
            <UFormField
              label="Destination"
              name="config.destination.mode"
              required
              :error="serverErrors['config.destination.mode']"
            >
              <URadioGroup
                v-model="state.config.destination.mode"
                :items="options.destinationMode"
                value-key="value"
                :disabled="submitting"
                data-testid="adt-form-destination-mode"
              />
              <!-- FEAT-104 — which ad group objective each destination pairs with (decision 3) -->
              <template v-if="options.destinationMode.length > 1" #help>
                <span data-testid="adt-destination-mode-help">{{ destinationModeHelp }}</span>
              </template>
            </UFormField>

            <!--
              FEAT-104 — Website URL: no URL input (decision 17) — the build uses the site link of the pixel chosen
              per advertiser at launch. The Instant Page fields below are not rendered (their values stay in the
              state, so switching back restores them).
            -->
            <UFormField v-if="isUrl" label="URL เว็บไซต์" :help="URL_TEXT.pixelHelp">
              <p
                class="rounded-md border border-default bg-elevated/50 px-3 py-2 text-sm text-muted"
                data-testid="adt-url-pixel-note"
              >
                {{ URL_TEXT.pixelNote }}
              </p>
            </UFormField>

            <!--
              FEAT-108 — Sales Website: the destination URL of the ad (the worker types it on the ad page). Required,
              http(s), ≤ `limits.urlMaxLength`; the API's 400 at `config.destination.url` lands here.
            -->
            <UFormField
              v-if="isWebsiteUrl"
              :label="WEBSITE_TEXT.urlLabel"
              name="config.destination.url"
              required
              :help="WEBSITE_TEXT.urlHelp"
              :error="serverErrors['config.destination.url']"
              class="xl:col-span-2"
            >
              <UInput
                v-model="state.config.destination.url"
                type="url"
                :placeholder="WEBSITE_TEXT.urlPlaceholder"
                :disabled="submitting"
                class="w-full"
                data-testid="adt-form-destination-url"
              />
            </UFormField>

            <!-- the Instant Page fields exist in neither Website mode (Lead `isUrl`, Sales `isWebsiteUrl`) -->
            <template v-if="!isUrl && !isWebsiteUrl">
              <!-- the destination is fixed (`create`); only its label comes from `/options` -->
              <UFormField
                label="Instant page"
                name="config.destination.page.selection"
                :error="serverErrors['config.destination.page.selection']"
              >
                <p class="text-sm text-highlighted" data-testid="adt-form-page-selection">
                  {{ pageSelectionLabel }}
                </p>
              </UFormField>

              <!--
              FEAT-054 — the CTA button of the instant page: text (today's behaviour, unchanged) or an image
              from the library. `buttonText` is sent as the form holds it regardless of mode (kept for
              switching back, never injected), so its field is `v-show`n rather than removed — exactly like the
              collapsible section bodies. Required only in text mode (v3): an image-mode button carries no
              text, so an empty value there is valid.
            -->
              <URadioGroup
                v-model="state.config.destination.page.buttonMode"
                :items="BUTTON_MODE_ITEMS"
                value-key="value"
                orientation="horizontal"
                class="xl:col-span-2"
                :disabled="submitting"
                data-testid="adt-cta-image-mode"
              />

              <UFormField
                v-show="state.config.destination.page.buttonMode === 'text'"
                label="Button text"
                name="config.destination.page.buttonText"
                required
                help="The call-to-action button on the instant page the build creates."
                :error="serverErrors['config.destination.page.buttonText']"
              >
                <UInput
                  v-model="state.config.destination.page.buttonText"
                  placeholder="Shop now"
                  class="w-full"
                  :maxlength="limits.textMaxLength"
                  :disabled="submitting"
                  data-testid="adt-page-button-text"
                />
              </UFormField>

              <!-- image + preview + its own error → full width on a wide screen -->
              <div v-show="state.config.destination.page.buttonMode === 'image'" class="space-y-2 xl:col-span-2">
                <div class="flex flex-wrap items-start gap-3">
                  <!-- the thumbnail of the picked / stored image -->
                  <img
                    v-if="buttonImageSrc"
                    :src="buttonImageSrc"
                    :alt="buttonImage?.name ?? ''"
                    class="max-h-24 w-auto max-w-32 rounded-md border border-default object-contain"
                    data-testid="adt-cta-image"
                  >
                  <div
                    v-else
                    class="flex size-16 shrink-0 items-center justify-center rounded-md border border-dashed border-default text-muted"
                    data-testid="adt-cta-image-empty"
                  >
                    <UIcon name="i-lucide-image" class="size-5" />
                  </div>

                  <div class="flex min-w-0 flex-1 flex-col gap-1">
                    <span
                      v-if="buttonImage"
                      class="truncate text-sm font-medium text-highlighted"
                      data-testid="adt-cta-image-name"
                    >{{ buttonImage.name }}</span>
                    <span
                      v-if="buttonImage"
                      class="text-xs text-muted"
                      data-testid="adt-cta-image-size"
                    >{{ buttonImageSize }}</span>
                    <div class="flex flex-wrap gap-2">
                      <UButton
                        :label="buttonImage ? 'เปลี่ยนรูป' : 'เลือกรูปจากคลัง'"
                        icon="i-lucide-images"
                        color="neutral"
                        variant="outline"
                        size="xs"
                        class="w-fit"
                        :disabled="submitting"
                        data-testid="adt-cta-image-pick"
                        @click="buttonImagePickerOpen = true"
                      />
                      <UButton
                        v-if="buttonImage"
                        label="เอาออก"
                        icon="i-lucide-x"
                        color="neutral"
                        variant="ghost"
                        size="xs"
                        class="w-fit"
                        :disabled="submitting"
                        data-testid="adt-cta-image-remove"
                        @click="removeButtonImage"
                      />
                    </div>
                  </div>
                </div>

                <!-- non-blocking — ±10 % off `recommended['call-action']`, never a hard-coded 686×88 -->
                <UBadge
                  v-if="buttonImageRatioWarning"
                  color="warning"
                  variant="subtle"
                  size="sm"
                  icon="i-lucide-triangle-alert"
                  class="w-fit"
                  data-testid="adt-cta-image-ratio-warn"
                >
                  {{ buttonImageRatioWarning }}
                </UBadge>

                <!-- the id is not a `UFormField`: the client issue and the API's 400 on `buttonImageId` land here -->
                <p
                  v-if="buttonImageError"
                  class="text-sm break-words text-error"
                  role="alert"
                  data-testid="adt-cta-image-error"
                >
                  {{ buttonImageError }}
                </p>
              </div>

              <!-- the blob as a whole was refused (a path one level deeper than `buttonImageId`, kept defensively) -->
              <p
                v-if="buttonImageSectionError"
                class="text-sm break-words text-error xl:col-span-2"
                role="alert"
                data-testid="adt-cta-image-section-error"
              >
                {{ buttonImageSectionError }}
              </p>

              <UFormField
                label="Landing page URL"
                name="config.destination.page.url"
                required
                help="Where the button sends the viewer. https:// only."
                :error="serverErrors['config.destination.page.url']"
              >
                <UInput
                  v-model="state.config.destination.page.url"
                  type="text"
                  inputmode="url"
                  placeholder="https://shop.example/promo"
                  class="w-full"
                  :disabled="submitting"
                  data-testid="adt-page-url"
                />
              </UFormField>

              <!-- its own two columns at `sm` already → it spans both columns of the section grid -->
              <div class="grid gap-4 sm:grid-cols-2 xl:col-span-2">
                <UFormField
                  label="Tone"
                  name="config.destination.page.tone"
                  required
                  :error="serverErrors['config.destination.page.tone']"
                >
                  <USelect
                    v-model="state.config.destination.page.tone"
                    :items="options.instantPageTone"
                    value-key="value"
                    class="w-full"
                    :disabled="submitting"
                    data-testid="adt-page-tone"
                  />
                </UFormField>

                <UFormField
                  label="Language"
                  name="config.destination.page.language"
                  required
                  :error="serverErrors['config.destination.page.language']"
                >
                  <USelect
                    v-model="state.config.destination.page.language"
                    :items="options.instantPageLanguage"
                    value-key="value"
                    class="w-full"
                    :disabled="submitting"
                    data-testid="adt-page-language"
                  />
                </UFormField>
              </div>

              <UFormField
                name="config.destination.page.showHandCursor"
                :error="serverErrors['config.destination.page.showHandCursor']"
              >
                <UCheckbox
                  v-model="state.config.destination.page.showHandCursor"
                  label="Show hand cursor"
                  description="The animated hand pointing at the button."
                  :disabled="submitting"
                  data-testid="adt-page-hand-cursor"
                />
              </UFormField>
            </template>

            <!-- the consent sentence from `/options` is long → full width on a wide screen -->
            <UFormField
              label="TikTok platforms consent"
              name="config.allowOnTiktokPlatforms"
              required
              class="xl:col-span-2"
              :error="serverErrors['config.allowOnTiktokPlatforms']"
            >
              <URadioGroup
                v-model="state.config.allowOnTiktokPlatforms"
                :items="options.triState"
                value-key="value"
                orientation="horizontal"
                :ui="{ fieldset: 'flex-wrap' }"
                :disabled="submitting"
                data-testid="adt-form-consent"
              />
              <template #help>
                <span data-testid="adt-form-consent-label">{{ options.allowOnTiktokPlatformsLabel }}</span>
              </template>
            </UFormField>
          </div>
        </section>

        <!-- FEAT-104 — Website URL: no ad-texts section (decision 14), one short explanation instead -->
        <section v-if="isUrl" class="space-y-2 border-t border-default pt-4">
          <p
            class="rounded-md border border-default bg-elevated/50 px-3 py-2 text-sm text-muted"
            data-testid="adt-adtexts-hidden-note"
          >
            {{ URL_TEXT.adTextsHidden }}
          </p>
          <p
            v-if="state.config.adTexts.length > 0"
            class="text-xs text-warning"
            data-testid="adt-adtexts-cleared-note"
          >
            {{ URL_TEXT.adTextsCleared(state.config.adTexts.length) }}
          </p>
          <!-- the API's 400 at `config.adTexts` (the field itself is not rendered for `url`) -->
          <p
            v-if="serverErrors['config.adTexts']"
            class="text-sm break-words text-error"
            role="alert"
            data-testid="adt-adtexts-error"
          >
            {{ serverErrors['config.adTexts'] }}
          </p>
        </section>

        <!--
          FEAT-108 — Sales Website: no ad-texts section either (decision W12), one short explanation instead. The
          texts a template carried are sent as `[]` (the note says so); the API's 400 at `config.adTexts` shows here.
        -->
        <section v-else-if="isWebsiteUrl" class="space-y-2 border-t border-default pt-4">
          <p
            class="rounded-md border border-default bg-elevated/50 px-3 py-2 text-sm text-muted"
            data-testid="adt-website-adtexts-note"
          >
            {{ WEBSITE_TEXT.adTextsNote }}
          </p>
          <p
            v-if="state.config.adTexts.length > 0"
            class="text-xs text-warning"
            data-testid="adt-website-adtexts-cleared-note"
          >
            {{ WEBSITE_TEXT.adTextsCleared(state.config.adTexts.length) }}
          </p>
          <p
            v-if="serverErrors['config.adTexts']"
            class="text-sm break-words text-error"
            role="alert"
            data-testid="adt-website-adtexts-error"
          >
            {{ serverErrors['config.adTexts'] }}
          </p>
        </section>

        <!-- 5. FEAT-061 — ad texts of the Smart+ ad page ("ข้อความ (n/5)") -->
        <section v-else class="border-t border-default pt-4">
          <h3 class="text-sm font-semibold text-highlighted">
            <button
              type="button"
              class="flex w-full cursor-pointer items-center gap-2 py-1 text-left"
              :aria-expanded="expanded.adtexts"
              aria-controls="adt-sec-adtexts"
              data-testid="adt-sec-adtexts-toggle"
              @click="toggleSection('adtexts')"
            >
              <UIcon
                :name="expanded.adtexts ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                class="size-4 shrink-0 text-muted"
              />
              <span>ข้อความโฆษณา</span>
              <UBadge
                v-if="sectionIsDefault.adtexts"
                color="neutral"
                variant="subtle"
                size="sm"
                data-testid="adt-sec-adtexts-default"
              >
                Default
              </UBadge>
              <span
                v-if="!expanded.adtexts && sectionSummary.adtexts"
                class="min-w-0 flex-1 truncate text-xs font-normal text-muted"
                data-testid="adt-sec-adtexts-summary"
              >{{ sectionSummary.adtexts }}</span>
            </button>
          </h3>

          <div
            v-show="expanded.adtexts"
            id="adt-sec-adtexts"
            class="mt-4 grid gap-4 xl:grid-cols-2"
            data-testid="adt-sec-adtexts"
          >
            <!-- a tag input of whole sentences → full width on a wide screen -->
            <UFormField
              label="Ad texts"
              name="config.adTexts"
              required
              class="xl:col-span-2"
              :help="`อย่างน้อย 1 · สูงสุด ${limits.adTextsMax} ข้อความ · ไม่เกิน ${limits.textMaxLength} ตัวต่อข้อความ`"
              :error="serverErrors['config.adTexts'] ?? adTextsError ?? undefined"
            >
              <!-- the test id lands on the inner `<input data-slot="input">` (UInputTags has
                   inheritAttrs: false); the tags are `[data-slot="item"]` of its parent `[data-slot="root"]` -->
              <UInputTags
                :model-value="state.config.adTexts"
                :duplicate="true"
                placeholder="พิมพ์ข้อความแล้วกด Enter"
                class="w-full"
                :disabled="submitting"
                data-testid="adt-ad-texts"
                @update:model-value="(v: string[]) => onAdTextsUpdate(v)"
              />
            </UFormField>
          </div>
        </section>

        <!-- 6. call to action -->
        <section class="border-t border-default pt-4">
          <h3 class="text-sm font-semibold text-highlighted">
            <button
              type="button"
              class="flex w-full cursor-pointer items-center gap-2 py-1 text-left"
              :aria-expanded="expanded.cta"
              aria-controls="adt-sec-cta"
              data-testid="adt-sec-cta-toggle"
              @click="toggleSection('cta')"
            >
              <UIcon
                :name="expanded.cta ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                class="size-4 shrink-0 text-muted"
              />
              <span>Call to action</span>
              <UBadge
                v-if="sectionIsDefault.cta"
                color="neutral"
                variant="subtle"
                size="sm"
                data-testid="adt-sec-cta-default"
              >
                Default
              </UBadge>
              <span
                v-if="!expanded.cta && sectionSummary.cta"
                class="min-w-0 flex-1 truncate text-xs font-normal text-muted"
                data-testid="adt-sec-cta-summary"
              >{{ sectionSummary.cta }}</span>
            </button>
          </h3>

          <div
            v-show="expanded.cta"
            id="adt-sec-cta"
            class="mt-4 grid gap-4 xl:grid-cols-2"
            data-testid="adt-sec-cta"
          >
            <!-- a multi-select that can hold every CTA at once → full width on a wide screen -->
            <UFormField
              label="Call to action"
              name="config.cta.values"
              required
              class="xl:col-span-2"
              :error="serverErrors['config.cta.values']"
            >
              <USelectMenu
                v-model="state.config.cta.values"
                multiple
                :items="ctaItems"
                value-key="value"
                placeholder="Select call to action"
                class="w-full"
                :disabled="submitting"
                data-testid="adt-form-cta"
              >
                <!-- FEAT-061 — the values the Smart+ ad page does not offer are marked in the list -->
                <template #item-label="{ item }">
                  <span class="flex items-center gap-2">
                    <span>{{ item.label }}</span>
                    <UBadge
                      v-if="!isSmartPlusCta(item.value)"
                      color="warning"
                      variant="subtle"
                      size="sm"
                      class="whitespace-nowrap"
                      data-testid="adt-cta-not-smart"
                    >
                      {{ SMART_PLUS_CTA_BADGE }}
                    </UBadge>
                  </span>
                </template>
              </USelectMenu>
              <template #hint>
                <UButton
                  :label="ctaAllSelected ? 'ยกเลิกทั้งหมด' : 'เลือกทั้งหมด'"
                  color="neutral"
                  variant="link"
                  size="xs"
                  class="p-0"
                  :disabled="submitting || ctaItems.length === 0"
                  :aria-pressed="ctaAllSelected"
                  data-testid="adt-form-cta-all"
                  @click="toggleCtaAll"
                />
              </template>
            </UFormField>

            <!-- FEAT-104 (AC-26) — which values the switch to Website URL took out of the selection -->
            <p
              v-if="isUrl && ctaRemovedForUrl.length"
              class="rounded-md border border-default bg-elevated/50 px-3 py-2 text-sm text-muted xl:col-span-2"
              data-testid="adt-cta-url-removed-note"
            >
              {{ URL_CTA_REMOVED_NOTE }}: {{ ctaRemovedForUrl.map(value => labelOf(options.ctaValue, value)).join(' · ') }}
            </p>

            <!-- FEAT-061 — non-blocking: the template saves, the build fails at `checking` -->
            <UAlert
              v-if="nonSmartPlusSelected.length"
              color="warning"
              variant="subtle"
              icon="i-lucide-triangle-alert"
              class="xl:col-span-2"
              :title="SMART_PLUS_CTA_WARNING"
              :description="nonSmartPlusSelected.map(value => labelOf(options.ctaValue, value)).join(' · ')"
              data-testid="adt-cta-smart-warning"
            />
          </div>
        </section>

        <!--
          FEAT-104 — Website URL: no Add-On section (decision 6), one short explanation instead. A template that
          still carries a display card cannot be saved: the reason + "remove" (and the API's 400 text) render here.
        -->
        <section v-if="isUrl" class="space-y-2 border-t border-default pt-4">
          <p
            class="rounded-md border border-default bg-elevated/50 px-3 py-2 text-sm text-muted"
            data-testid="adt-addon-hidden-note"
          >
            {{ URL_TEXT.addOnHidden }}
          </p>
          <UAlert
            v-if="state.config.addOn.enabled || addOnSectionError"
            color="error"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            :title="state.config.addOn.enabled ? URL_TEXT.addOnConflict : (addOnSectionError ?? '')"
            :description="state.config.addOn.enabled ? (addOnSectionError ?? URL_MESSAGES.addOn) : undefined"
            role="alert"
            data-testid="adt-addon-url-conflict"
          >
            <template v-if="state.config.addOn.enabled" #actions>
              <UButton
                :label="URL_TEXT.addOnRemove"
                icon="i-lucide-x"
                color="error"
                variant="outline"
                size="xs"
                :disabled="submitting"
                data-testid="adt-addon-remove"
                @click="removeAddOnForUrl"
              />
            </template>
          </UAlert>
        </section>

        <!-- FEAT-108 — Sales Website: no Add-On section; a stored display card is sent as `addOn: null` -->
        <section v-else-if="isWebsiteUrl" class="space-y-2 border-t border-default pt-4">
          <p
            class="rounded-md border border-default bg-elevated/50 px-3 py-2 text-sm text-muted"
            data-testid="adt-website-addon-note"
          >
            {{ WEBSITE_TEXT.addOnNote }}
          </p>
          <p
            v-if="state.config.addOn.enabled"
            class="text-xs text-warning"
            data-testid="adt-website-addon-cleared-note"
          >
            {{ WEBSITE_TEXT.addOnCleared }}
          </p>
          <p
            v-if="addOnSectionError"
            class="text-sm break-words text-error"
            role="alert"
            data-testid="adt-website-addon-error"
          >
            {{ addOnSectionError }}
          </p>
        </section>

        <!--
          7. FEAT-050 — the interactive add-on (display card). Collapsible like TikTok's four sections: collapsed
          with the `Default` badge while there is no add-on, auto-expanded by `expandSectionsOf` on a 400.
        -->
        <section v-else class="border-t border-default pt-4">
          <h3 class="text-sm font-semibold text-highlighted">
            <button
              type="button"
              class="flex w-full cursor-pointer items-center gap-2 py-1 text-left"
              :aria-expanded="expanded.addon"
              aria-controls="adt-sec-addon"
              data-testid="adt-sec-addon-toggle"
              @click="toggleSection('addon')"
            >
              <UIcon
                :name="expanded.addon ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                class="size-4 shrink-0 text-muted"
              />
              <span>Add-On เชิงโต้ตอบ</span>
              <UBadge
                v-if="sectionIsDefault.addon"
                color="neutral"
                variant="subtle"
                size="sm"
                data-testid="adt-sec-addon-default"
              >
                Default
              </UBadge>
              <span
                v-if="!expanded.addon && sectionSummary.addon"
                class="min-w-0 flex-1 truncate text-xs font-normal text-muted"
                data-testid="adt-sec-addon-summary"
              >{{ sectionSummary.addon }}</span>
            </button>
          </h3>

          <div
            v-show="expanded.addon"
            id="adt-sec-addon"
            class="mt-4 grid gap-4 xl:grid-cols-2"
            data-testid="adt-sec-addon"
          >
            <USwitch
              v-model="state.config.addOn.enabled"
              label="เพิ่ม Add-On บัตรดิสเพลย์"
              class="xl:col-span-2"
              :disabled="submitting"
              data-testid="adt-addon-enabled"
            />

            <!--
              `v-show`, like every other section body: the values stay mounted while the switch is off. The card
              (thumbnail + the two numbers) keeps its own grid, so it spans both columns of the section grid.
            -->
            <div v-show="state.config.addOn.enabled" class="space-y-4 xl:col-span-2">
              <div class="flex flex-wrap items-start gap-3">
                <!-- the thumbnail of the picked / stored image; `max-h-24` = the 96 px of the spec -->
                <img
                  v-if="addOnImageSrc"
                  :src="addOnImageSrc"
                  :alt="addOnImage?.name ?? ''"
                  class="max-h-24 w-auto max-w-32 rounded-md border border-default object-contain"
                  data-testid="adt-addon-image"
                >
                <div
                  v-else
                  class="flex size-16 shrink-0 items-center justify-center rounded-md border border-dashed border-default text-muted"
                  data-testid="adt-addon-image-empty"
                >
                  <UIcon name="i-lucide-image" class="size-5" />
                </div>

                <div class="flex min-w-0 flex-1 flex-col gap-1">
                  <span
                    v-if="addOnImage"
                    class="truncate text-sm font-medium text-highlighted"
                    data-testid="adt-addon-image-name"
                  >{{ addOnImage.name }}</span>
                  <span
                    v-if="addOnImage"
                    class="text-xs text-muted"
                    data-testid="adt-addon-image-size"
                  >{{ addOnImageSize }}</span>
                  <UButton
                    label="เลือกรูปจากคลัง"
                    icon="i-lucide-images"
                    color="neutral"
                    variant="outline"
                    size="xs"
                    class="w-fit"
                    :disabled="submitting"
                    data-testid="adt-addon-pick"
                    @click="addOnPickerOpen = true"
                  />
                </div>
              </div>

              <!-- the id is not a `UFormField`: the client issue and the API's 400 on `imageId` land here -->
              <p
                v-if="addOnImageError"
                class="text-sm break-words text-error"
                role="alert"
                data-testid="adt-addon-image-error"
              >
                {{ addOnImageError }}
              </p>

              <div class="grid gap-4 sm:grid-cols-2">
                <UFormField
                  label="จำนวนครั้งที่ซูม"
                  name="config.addOn.zoomClicks"
                  required
                  :help="`+ ซูมเข้า · − ซูมออก · 0 ไม่ซูม (${AD_ADD_ON_ZOOM_MIN} ถึง ${AD_ADD_ON_ZOOM_MAX})`"
                  :error="serverErrors['config.addOn.zoomClicks']"
                >
                  <UInputNumber
                    v-model="state.config.addOn.zoomClicks"
                    :min="AD_ADD_ON_ZOOM_MIN"
                    :max="AD_ADD_ON_ZOOM_MAX"
                    :step="1"
                    class="w-full"
                    :disabled="submitting"
                    data-testid="adt-addon-zoom"
                  />
                </UFormField>

                <UFormField
                  label="แสดงนาน (วินาที)"
                  name="config.addOn.displaySeconds"
                  required
                  :help="`${AD_ADD_ON_SECONDS_MIN} ถึง ${AD_ADD_ON_SECONDS_MAX} วินาที`"
                  :error="serverErrors['config.addOn.displaySeconds']"
                >
                  <UInputNumber
                    v-model="state.config.addOn.displaySeconds"
                    :min="AD_ADD_ON_SECONDS_MIN"
                    :max="AD_ADD_ON_SECONDS_MAX"
                    :step="1"
                    class="w-full"
                    :disabled="submitting"
                    data-testid="adt-addon-seconds"
                  />
                </UFormField>
              </div>
            </div>

            <!-- the blob as a whole was refused (400 `config.addOn` or a path under it that is not a field) -->
            <p
              v-if="addOnSectionError"
              class="text-sm break-words text-error xl:col-span-2"
              role="alert"
              data-testid="adt-addon-error"
            >
              {{ addOnSectionError }}
            </p>
          </div>
        </section>

        <!--
          FEAT-104 — Website URL only, always open (decision 12): clear the texts TikTok fills in after the URL,
          and the admin's own list (add / remove one at a time, counter, limits from `options.limits`)
        -->
        <section
          v-if="isProductDetails"
          class="grid gap-4 border-t border-default pt-4 xl:grid-cols-2"
          data-testid="adt-sec-product-details"
        >
          <h3 class="text-sm font-semibold text-highlighted xl:col-span-2">
            {{ URL_TEXT.pdHeading }}
          </h3>

          <UFormField
            name="config.productDetails.clearSuggested"
            class="xl:col-span-2"
            :error="serverErrors['config.productDetails.clearSuggested']"
          >
            <USwitch
              v-model="state.config.productDetails.clearSuggested"
              :label="URL_TEXT.pdClear"
              :disabled="submitting"
              data-testid="adt-pd-clear"
            />
          </UFormField>

          <UFormField
            :label="URL_TEXT.pdLabel"
            name="config.productDetails.items"
            class="xl:col-span-2"
            :help="pdError ? undefined : (state.config.productDetails.clearSuggested ? URL_TEXT.pdHintClear : URL_TEXT.pdHintKeep(limits.productDetailsMaxItems))"
            :error="serverErrors['config.productDetails.items'] ?? pdError ?? undefined"
          >
            <template #hint>
              <span data-testid="adt-pd-count">{{ URL_TEXT.pdCount(state.config.productDetails.items.length, limits.productDetailsMaxItems, limits.productDetailMaxLength) }}</span>
            </template>
            <div class="space-y-2">
              <ul v-if="state.config.productDetails.items.length" class="flex flex-wrap gap-1.5" data-testid="adt-pd-list">
                <li
                  v-for="(item, i) in state.config.productDetails.items"
                  :key="`${i}-${item}`"
                  class="inline-flex max-w-full items-center gap-1 rounded-md border border-default bg-elevated/50 py-0.5 ps-2 text-sm"
                  data-testid="adt-pd-item"
                >
                  <span class="min-w-0 break-all">{{ item }}</span>
                  <UButton
                    icon="i-lucide-x"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    :aria-label="URL_TEXT.pdRemove"
                    :disabled="submitting"
                    data-testid="adt-pd-remove"
                    @click="removeProductDetail(i)"
                  />
                </li>
              </ul>
              <div class="flex flex-wrap gap-2">
                <UInput
                  :model-value="pdDraft"
                  :placeholder="URL_TEXT.pdPlaceholder"
                  class="min-w-0 flex-1 basis-56"
                  :disabled="submitting || pdFull"
                  data-testid="adt-pd-input"
                  @update:model-value="(v: string | number) => onPdDraft(String(v ?? ''))"
                  @keydown.enter.prevent="addProductDetail"
                />
                <UButton
                  :label="URL_TEXT.pdAdd"
                  icon="i-lucide-plus"
                  color="neutral"
                  variant="outline"
                  :disabled="submitting || pdFull"
                  data-testid="adt-pd-add"
                  @click="addProductDetail"
                />
              </div>
            </div>
          </UFormField>
        </section>

        <!--
          FEAT-108 v1.5 (W22) — Sales Website only: which of TikTok's automatic optimisations the system turns ON on the
          ad page (everything unticked is turned off). Default all unticked; not sent with `url` / `instantPage`.
        -->
        <section
          v-if="isWebsiteUrl"
          class="space-y-4 border-t border-default pt-4"
          data-testid="adt-sec-optimizations"
        >
          <h3 class="text-sm font-semibold text-highlighted">
            {{ OPTIMIZATION_TEXT.heading }}
          </h3>
          <p class="text-xs text-muted" data-testid="adt-optimizations-help">
            {{ OPTIMIZATION_TEXT.help }}
          </p>
          <div class="grid gap-4 md:grid-cols-2">
            <UFormField
              name="config.creativeOptimizations"
              :error="serverErrors['config.creativeOptimizations']"
            >
              <fieldset class="min-w-0 space-y-2" data-testid="adt-optimizations-creative">
                <legend class="mb-2 text-sm font-medium text-highlighted">
                  {{ OPTIMIZATION_TEXT.creativeGroup }}
                </legend>
                <UCheckbox
                  v-for="item in creativeOptimizationItems"
                  :key="item.key"
                  v-model="state.config.creativeOptimizations[item.key]"
                  :label="item.label"
                  :disabled="submitting"
                  :data-testid="`adt-form-creative-opt-${item.key}`"
                />
              </fieldset>
            </UFormField>
            <UFormField
              name="config.addOnOptimizations"
              :error="serverErrors['config.addOnOptimizations']"
            >
              <fieldset class="min-w-0 space-y-2" data-testid="adt-optimizations-addon">
                <legend class="mb-2 text-sm font-medium text-highlighted">
                  {{ OPTIMIZATION_TEXT.addOnGroup }}
                </legend>
                <UCheckbox
                  v-for="item in addOnOptimizationItems"
                  :key="item.key"
                  v-model="state.config.addOnOptimizations[item.key]"
                  :label="item.label"
                  :disabled="submitting"
                  :data-testid="`adt-form-addon-opt-${item.key}`"
                />
              </fieldset>
            </UFormField>
          </div>
        </section>

        <!-- 8. third-party tracking -->
        <section class="border-t border-default pt-4">
          <h3 class="text-sm font-semibold text-highlighted">
            <button
              type="button"
              class="flex w-full cursor-pointer items-center gap-2 py-1 text-left"
              :aria-expanded="expanded.tracking"
              aria-controls="adt-sec-tracking"
              data-testid="adt-sec-tracking-toggle"
              @click="toggleSection('tracking')"
            >
              <UIcon
                :name="expanded.tracking ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                class="size-4 shrink-0 text-muted"
              />
              <span>การตั้งค่าการติดตามของบริษัทอื่น</span>
              <UBadge
                v-if="sectionIsDefault.tracking"
                color="neutral"
                variant="subtle"
                size="sm"
                data-testid="adt-sec-tracking-default"
              >
                Default
              </UBadge>
              <span
                v-if="!expanded.tracking && sectionSummary.tracking"
                class="min-w-0 flex-1 truncate text-xs font-normal text-muted"
                data-testid="adt-sec-tracking-summary"
              >{{ sectionSummary.tracking }}</span>
            </button>
          </h3>

          <div
            v-show="expanded.tracking"
            id="adt-sec-tracking"
            class="mt-4 grid gap-4 xl:grid-cols-2"
            data-testid="adt-sec-tracking"
          >
            <UFormField
              label="Impression tracking URL"
              name="config.tracking.impressionUrl"
              hint="Optional"
              :error="serverErrors['config.tracking.impressionUrl']"
            >
              <UInput
                v-model="state.config.tracking.impressionUrl"
                type="text"
                inputmode="url"
                placeholder="https://tracker.example/impression"
                class="w-full"
                :disabled="submitting"
                data-testid="adt-form-impression-url"
              />
            </UFormField>

            <UFormField
              label="Click tracking URL"
              name="config.tracking.clickUrl"
              hint="Optional"
              :error="serverErrors['config.tracking.clickUrl']"
            >
              <UInput
                v-model="state.config.tracking.clickUrl"
                type="text"
                inputmode="url"
                placeholder="https://tracker.example/click"
                class="w-full"
                :disabled="submitting"
                data-testid="adt-form-click-url"
              />
            </UFormField>
          </div>
        </section>

        <UAlert
          v-if="submitError"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="submitError.title"
          :description="submitError.description"
          role="alert"
          data-testid="adt-form-error"
        />
      </UForm>

      <!--
        FEAT-049's picker, reused as it is (list + search + upload): a modal on top of this one. It is mounted
        outside the `<UForm>` so its own buttons can never submit this form, and it is closed together with it.
      -->
      <MediaPicker
        v-model:open="addOnPickerOpen"
        :selected-id="state.config.addOn.imageId || null"
        @select="onAddOnImage"
      />

      <!-- FEAT-054 — a second instance, pinned to the `call-action` type; same modal-on-top-of-modal rule -->
      <MediaPicker
        v-model:open="buttonImagePickerOpen"
        asset-type="call-action"
        :selected-id="state.config.destination.page.buttonImageId || null"
        @select="onButtonImagePick"
      />
    </template>

    <!-- actions in the footer so they stay reachable while the 6 sections scroll (390x844) -->
    <template #footer>
      <div class="flex w-full flex-wrap items-center justify-end gap-2">
        <UButton
          label="Reset to TikTok defaults"
          icon="i-lucide-rotate-ccw"
          color="neutral"
          variant="outline"
          class="me-auto"
          :disabled="submitting"
          data-testid="adt-form-reset"
          @click="resetToDefaults"
        />
        <UButton
          label="Cancel"
          color="neutral"
          variant="subtle"
          :disabled="submitting"
          data-testid="adt-form-cancel"
          @click="open = false"
        />
        <UButton
          :label="isEdit ? 'Save' : 'Create'"
          :icon="isEdit ? 'i-lucide-check' : 'i-lucide-plus'"
          color="primary"
          variant="solid"
          :loading="submitting"
          data-testid="adt-form-submit"
          @click="formRef?.submit()"
        />
      </div>
    </template>
  </UModal>
</template>
