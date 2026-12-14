/**
 * FEAT-104 — Lead generation template and order (api-contract v1 §1.1, §2.1, §3).
 *
 * The one place the BO decides "is this a Sales or a Lead generation thing?" for an ad group template, an ad
 * template, an order and a launch advertiser. The API owns every label of a config value (`/options`); the texts
 * here are page chrome (badges, reasons, the campaign line that used to be the hard-coded "Sales cashback").
 */
import type { AdGroupConfig, AdGroupObjective, AdGroupTemplate } from '#shared/types/ad-group-templates'
import type {
  AdAddOnOptimizations,
  AdConfig,
  AdCreativeOptimizations,
  AdDestinationMode,
  AdProductDetails,
  AdTemplate
} from '#shared/types/ad-templates'
import type { CampaignPreset, LaunchPixel } from '#shared/types/campaign-orders'

export const OBJECTIVE_SALES = 'sales'
export const OBJECTIVE_LEAD = 'leadGeneration'
export const DESTINATION_INSTANT_PAGE = 'instantPage'
export const DESTINATION_URL = 'url'
/** FEAT-108 — the Sales Website destination (api-contract v1 §2): a URL of its own, no ad text / add-on / product details */
export const DESTINATION_WEBSITE_URL = 'websiteUrl'
/** FEAT-108 — `config.placement` of a Sales ad group template that builds on the website path */
export const PLACEMENT_WEBSITE = 'website'

/**
 * The contract's `objectiveOf(config)`: `leadGeneration` when `config.campaign.objective === 'leadGeneration'`,
 * `sales` for everything else (missing key, missing block, an old row).
 */
export function objectiveOfConfig(config: Partial<AdGroupConfig> | null | undefined): AdGroupObjective {
  return config?.campaign?.objective === OBJECTIVE_LEAD ? OBJECTIVE_LEAD : OBJECTIVE_SALES
}

/** the view's own `objective` when the API serves it, else derived from the config (an older API) */
export function objectiveOfTemplate(template: Pick<AdGroupTemplate, 'objective' | 'config'> | null | undefined): AdGroupObjective {
  if (!template) return OBJECTIVE_SALES
  if (template.objective === OBJECTIVE_LEAD || template.objective === OBJECTIVE_SALES) return template.objective
  return objectiveOfConfig(template.config)
}

/** `config.destination.mode` of an ad template; anything but `url` / `websiteUrl` reads as `instantPage` */
export function destinationOfConfig(config: Partial<AdConfig> | null | undefined): AdDestinationMode {
  const mode = config?.destination?.mode
  if (mode === DESTINATION_URL || mode === DESTINATION_WEBSITE_URL) return mode
  return DESTINATION_INSTANT_PAGE
}

/** FEAT-108 — the destination URL of a `websiteUrl` ad config (trimmed); `null` for every other mode / a missing url */
export function websiteUrlOfConfig(config: Partial<AdConfig> | null | undefined): string | null {
  const destination = config?.destination
  if (destination?.mode !== DESTINATION_WEBSITE_URL) return null
  const url = typeof destination.url === 'string' ? destination.url.trim() : ''
  return url === '' ? null : url
}

/** FEAT-108 — is this ad group config a Sales ad group with the Website placement (the one that needs a `websiteUrl` ad template)? */
export function isWebsitePlacement(config: Partial<AdGroupConfig> | null | undefined): boolean {
  return objectiveOfConfig(config) === OBJECTIVE_SALES && config?.placement === PLACEMENT_WEBSITE
}

/**
 * FEAT-108 api-contract v1.4 (owner decision W20) — the modes that carry `config.productDetails`: the Lead `url` and,
 * since v1.4, the Sales `websiteUrl`. Instant Page never does (the API refuses the key there).
 */
export function isProductDetailsMode(mode: string | null | undefined): boolean {
  return mode === DESTINATION_URL || mode === DESTINATION_WEBSITE_URL
}

/** the API's default block: nothing cleared, no items = the block on the ad page is not touched */
export function defaultProductDetails(): AdProductDetails {
  return { clearSuggested: false, items: [] }
}

/**
 * What the form sends under `config.productDetails` for the selected mode: the block (items trimmed) on `url` and
 * `websiteUrl`, `undefined` on Instant Page (the key is then not in the body at all).
 */
export function productDetailsForBody(
  mode: string | null | undefined,
  block: AdProductDetails
): AdProductDetails | undefined {
  if (!isProductDetailsMode(mode)) return undefined
  return { clearSuggested: block.clearSuggested, items: block.items.map(item => item.trim()) }
}

/**
 * The stored `productDetails` as the form would send it back (the PATCH diff base): a stored `url` / `websiteUrl`
 * row without the key reads as the default (a Lead row before FEAT-104, a website row before v1.4); an Instant Page
 * row has none.
 */
export function storedProductDetails(config: Partial<AdConfig> | null | undefined): AdProductDetails | undefined {
  if (!isProductDetailsMode(config?.destination?.mode)) return config?.productDetails
  return config?.productDetails ?? defaultProductDetails()
}

// ── FEAT-108 api-contract v1.5 (owner decision W22) — optimisation checkboxes, `websiteUrl` only ─────────────────────
export const CREATIVE_OPTIMIZATION_KEYS = ['imageQuality', 'resize'] as const
export const ADD_ON_OPTIMIZATION_KEYS = ['productOverlay', 'ctaOptimization', 'adCard'] as const
export type CreativeOptimizationKey = typeof CREATIVE_OPTIMIZATION_KEYS[number]
export type AddOnOptimizationKey = typeof ADD_ON_OPTIMIZATION_KEYS[number]

/** the contract's texts (v1.5 #2) — used while `/ad-templates/options` serves no label for a key */
export const CREATIVE_OPTIMIZATION_FALLBACK_LABELS: Readonly<Record<CreativeOptimizationKey, string>> = {
  imageQuality: 'คุณภาพของภาพ',
  resize: 'ปรับขนาด'
}
export const ADD_ON_OPTIMIZATION_FALLBACK_LABELS: Readonly<Record<AddOnOptimizationKey, string>> = {
  productOverlay: 'ข้อมูลสินค้าแบบซ้อนทับ',
  ctaOptimization: 'การปรับแต่ง CTA',
  adCard: 'สร้างการ์ดโฆษณา'
}

/** only the Sales `websiteUrl` mode carries the two objects (the API answers 400 at the key with `url` / `instantPage`) */
export function isOptimizationsMode(mode: string | null | undefined): boolean {
  return mode === DESTINATION_WEBSITE_URL
}

/** the contract's default: nothing ticked = the system turns every item off in TikTok */
export function defaultCreativeOptimizations(): AdCreativeOptimizations {
  return { imageQuality: false, resize: false }
}
export function defaultAddOnOptimizations(): AdAddOnOptimizations {
  return { productOverlay: false, ctaOptimization: false, adCard: false }
}

/** a stored object as a complete block: a missing object / member (an old row) reads as `false` */
export function normalizeCreativeOptimizations(value: Partial<AdCreativeOptimizations> | null | undefined): AdCreativeOptimizations {
  return { imageQuality: value?.imageQuality === true, resize: value?.resize === true }
}
export function normalizeAddOnOptimizations(value: Partial<AdAddOnOptimizations> | null | undefined): AdAddOnOptimizations {
  return {
    productOverlay: value?.productOverlay === true,
    ctaOptimization: value?.ctaOptimization === true,
    adCard: value?.adCard === true
  }
}

/** what the form sends under `config.creativeOptimizations`: all members on `websiteUrl`, `undefined` (no key) elsewhere */
export function creativeOptimizationsForBody(
  mode: string | null | undefined,
  block: Partial<AdCreativeOptimizations> | null | undefined
): AdCreativeOptimizations | undefined {
  return isOptimizationsMode(mode) ? normalizeCreativeOptimizations(block) : undefined
}
export function addOnOptimizationsForBody(
  mode: string | null | undefined,
  block: Partial<AdAddOnOptimizations> | null | undefined
): AdAddOnOptimizations | undefined {
  return isOptimizationsMode(mode) ? normalizeAddOnOptimizations(block) : undefined
}

/**
 * The stored objects as the form would send them back (the PATCH diff base): a stored `websiteUrl` row without
 * the keys reads as the default (so a rename-only save sends nothing); every other mode has none.
 */
export function storedCreativeOptimizations(config: Partial<AdConfig> | null | undefined): AdCreativeOptimizations | undefined {
  if (!isOptimizationsMode(config?.destination?.mode)) return undefined
  return normalizeCreativeOptimizations(config?.creativeOptimizations)
}
export function storedAddOnOptimizations(config: Partial<AdConfig> | null | undefined): AdAddOnOptimizations | undefined {
  if (!isOptimizationsMode(config?.destination?.mode)) return undefined
  return normalizeAddOnOptimizations(config?.addOnOptimizations)
}

/**
 * The label of one checkbox: the API's own text from `/ad-templates/options` when it serves a list with that `value`,
 * else the contract's fallback text.
 */
export function optimizationLabel(
  served: ReadonlyArray<{ value: string, label: string }> | null | undefined,
  key: string,
  fallback: Readonly<Record<string, string>>
): string {
  const hit = Array.isArray(served) ? served.find(item => item?.value === key) : undefined
  const text = typeof hit?.label === 'string' ? hit.label.trim() : ''
  return text !== '' ? text : (fallback[key] ?? key)
}

/** read-only: the labels of the items that are ON (`[]` = none → the caller prints "–") */
export function optimizationsOn<K extends string>(
  keys: readonly K[],
  block: Partial<Record<K, boolean>> | null | undefined,
  labelOf: (key: K) => string
): string[] {
  return keys.filter(key => block?.[key] === true).map(labelOf)
}

export function destinationOfTemplate(template: Pick<AdTemplate, 'config'> | null | undefined): AdDestinationMode {
  return destinationOfConfig(template?.config)
}

/** the destination an ad group objective pairs with (decision 3: lead ↔ url, sales ↔ instantPage) */
export function destinationFor(objective: AdGroupObjective): AdDestinationMode {
  return objective === OBJECTIVE_LEAD ? DESTINATION_URL : DESTINATION_INSTANT_PAGE
}

/**
 * FEAT-108 (api-contract v1 §3) — the destination an ad group **template** pairs with: Lead ↔ `url`, Sales `website`
 * ↔ `websiteUrl`, every other Sales ↔ `instantPage`. `destinationFor(objective)` stays as it was (objective only).
 */
export function destinationForTemplate(template: Pick<AdGroupTemplate, 'objective' | 'config'> | null | undefined): AdDestinationMode {
  if (objectiveOfTemplate(template) === OBJECTIVE_LEAD) return DESTINATION_URL
  return isWebsitePlacement(template?.config) ? DESTINATION_WEBSITE_URL : DESTINATION_INSTANT_PAGE
}

// ── badges (page chrome — the long Thai labels of `/options` stay in the forms and filters) ─────────────────────
export const OBJECTIVE_BADGE: Readonly<Record<AdGroupObjective, string>> = {
  sales: 'Sales',
  leadGeneration: 'Lead generation'
}

export const DESTINATION_BADGE: Readonly<Record<AdDestinationMode, string>> = {
  instantPage: 'Instant Page',
  url: 'Website URL',
  websiteUrl: 'Website (Sales)'
}

export function objectiveBadgeColor(objective: AdGroupObjective): 'info' | 'success' {
  return objective === OBJECTIVE_LEAD ? 'success' : 'info'
}

export function destinationBadgeColor(mode: AdDestinationMode): 'info' | 'success' {
  // FEAT-108 — the Sales Website mode is a Sales thing: it keeps the Sales colour
  return mode === DESTINATION_URL ? 'success' : 'info'
}

/** the ad-templates list's "Destination" text of a `url` template (brief: "ลิงก์ของ pixel") */
export const URL_DESTINATION_TEXT = 'ลิงก์ของ pixel'

// ── launch pairing reasons (mock "ล้อ BO จริง", `agtWhy` / `adtWhy`) ──────────────────────────────────────────────
export const PAIRING_REASON = {
  /** an ad group card, when the selected ad template is of the other kind */
  agtNeedsSales: 'ad template ที่เลือกเป็นอินสแตนท์เพจ ใช้กับ Sales เท่านั้น',
  agtNeedsLead: 'ad template ที่เลือกเป็นเว็บไซต์ ใช้กับ Lead generation เท่านั้น',
  /** an ad template card, when the selected ad group template is of the other kind */
  adtNeedsUrl: 'ad group แบบ Lead generation ใช้ได้กับ ad template แบบเว็บไซต์เท่านั้น',
  adtNeedsInstantPage: 'ad group แบบ Sales ใช้ได้กับ ad template แบบอินสแตนท์เพจเท่านั้น',
  /**
   * FEAT-108 (contract §3) — the new `websiteUrl` ad template and the Sales **Website** ad group template pair only
   * with each other. An ad group card when the selected ad template is `websiteUrl` and the card is Lead / a Sales
   * Instant Page one; an ad group card of the Website kind when the selected ad template is another mode; an ad
   * template card when the selected ad group template is the Sales Website one.
   */
  agtLeadNeedsUrl: 'ad template ที่เลือกเป็นเว็บไซต์ (ยอดขาย) ใช้กับ Sales ตำแหน่ง "เว็บไซต์" เท่านั้น',
  agtSalesNeedsWebsite: 'ad template ที่เลือกเป็นเว็บไซต์ (ยอดขาย) ใช้กับ ad group แบบ Sales ตำแหน่ง "เว็บไซต์" เท่านั้น',
  agtWebsiteNeedsWebsiteUrl: 'ad group ตำแหน่ง "เว็บไซต์" ต้องใช้คู่กับ ad template ปลายทางเว็บไซต์ — ยอดขาย (ระบุ URL)',
  adtNeedsWebsiteUrl: 'ad group แบบ Sales ตำแหน่ง "เว็บไซต์" ใช้ได้กับ ad template ปลายทางเว็บไซต์ (ยอดขาย) เท่านั้น',
  /** a lead ad group card, when a selected advertiser has no linked pixel */
  noPixel: (names: string[]) =>
    `advertiser ${names.join(', ')} ยังไม่ได้ link กับ pixel ตัวไหนเลย — link ที่หน้า Pixel ก่อน หรือเอาบัญชีนั้นออก`
} as const

/**
 * Why an ad group template card cannot be picked next to the selected ad template (`null` = it can). `selected` is
 * the destination mode of the picked ad template, `null` while none is picked. FEAT-104 texts are unchanged; the
 * FEAT-108 pairs are in the table of api-contract §3.
 */
export function agtPairingReason(
  template: Pick<AdGroupTemplate, 'objective' | 'config'>,
  selected: AdDestinationMode | null
): string | null {
  if (selected === null) return null
  const needs = destinationForTemplate(template)
  if (needs === selected) return null
  if (needs === DESTINATION_WEBSITE_URL) return PAIRING_REASON.agtWebsiteNeedsWebsiteUrl
  if (selected === DESTINATION_WEBSITE_URL) {
    return needs === DESTINATION_URL ? PAIRING_REASON.agtLeadNeedsUrl : PAIRING_REASON.agtSalesNeedsWebsite
  }
  return needs === DESTINATION_URL ? PAIRING_REASON.agtNeedsSales : PAIRING_REASON.agtNeedsLead
}

/** Why an ad template card cannot be picked next to the selected ad group template (`null` = it can). */
export function adtPairingReason(
  template: Pick<AdTemplate, 'config'>,
  selected: Pick<AdGroupTemplate, 'objective' | 'config'> | null
): string | null {
  if (selected === null) return null
  const needs = destinationForTemplate(selected)
  if (needs === destinationOfTemplate(template)) return null
  if (needs === DESTINATION_URL) return PAIRING_REASON.adtNeedsUrl
  return needs === DESTINATION_WEBSITE_URL ? PAIRING_REASON.adtNeedsWebsiteUrl : PAIRING_REASON.adtNeedsInstantPage
}

// ── the campaign line (Summary / Review / orders) ────────────────────────────────────────────────────────────────
/** what used to be the hard-coded "Sales cashback → Website conversions" */
export const CAMPAIGN_LINE: Readonly<Record<AdGroupObjective, string>> = {
  sales: 'Sales cashback → Website conversions',
  leadGeneration: 'Lead generation → Website engagements'
}

/** the order's objective, from `campaignPreset.objective` (never from the config snapshot) */
export function objectiveOfPreset(preset: CampaignPreset | { objective?: string } | null | undefined): AdGroupObjective {
  return preset?.objective === OBJECTIVE_LEAD ? OBJECTIVE_LEAD : OBJECTIVE_SALES
}

export function campaignLineOfPreset(preset: CampaignPreset | { objective?: string } | null | undefined): string {
  return CAMPAIGN_LINE[objectiveOfPreset(preset)]
}

/** decision 18 — shown in Review before a Lead generation order is created */
export const LEAD_BUILD_WARNING
  = 'order แบบ Lead generation: จนกว่า worker ทาง Lead (FEAT-B) จะเสร็จ build จะจบทันทีด้วย "lead generation build is not supported yet" (สถานะ Failed) — สร้าง order ได้ตามปกติ'

// ── pixels ───────────────────────────────────────────────────────────────────────────────────────────────────────
/** `name …AB12` — never the full pixel code (the API does not serve it) */
export function pixelLabel(pixel: { name: string, pixelCodeLast4: string | null | undefined }): string {
  const last4 = pixel.pixelCodeLast4 ? ` …${pixel.pixelCodeLast4}` : ''
  return `${pixel.name}${last4}`
}

/** step 1's label per advertiser: none / the name / "n pixels"; `null` = the API served no list (older API) */
export function pixelCountLabel(pixels: LaunchPixel[] | undefined): string | null {
  if (!pixels) return null
  if (pixels.length === 0) return 'ยังไม่ link pixel'
  if (pixels.length === 1) return `pixel ${pixels[0]!.name}`
  return `${pixels.length} pixels`
}

/** the default pixel of an advertiser (`isDefault`, else the first — the list is already sorted by the API) */
export function defaultPixelOf(pixels: LaunchPixel[] | undefined): LaunchPixel | null {
  if (!pixels?.length) return null
  return pixels.find(pixel => pixel.isDefault) ?? pixels[0] ?? null
}
