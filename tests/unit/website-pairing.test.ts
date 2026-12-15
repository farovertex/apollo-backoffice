import { describe, expect, it } from 'vitest'
import {
  ADD_ON_OPTIMIZATION_FALLBACK_LABELS,
  ADD_ON_OPTIMIZATION_KEYS,
  CREATIVE_OPTIMIZATION_FALLBACK_LABELS,
  CREATIVE_OPTIMIZATION_KEYS,
  PAIRING_REASON,
  addOnOptimizationsForBody,
  creativeOptimizationsForBody,
  defaultAddOnOptimizations,
  defaultCreativeOptimizations,
  isOptimizationsMode,
  normalizeAddOnOptimizations,
  normalizeCreativeOptimizations,
  optimizationLabel,
  optimizationsOn,
  storedAddOnOptimizations,
  storedCreativeOptimizations,
  adtPairingReason,
  agtPairingReason,
  destinationForTemplate,
  defaultProductDetails,
  destinationOfConfig,
  isProductDetailsMode,
  isWebsitePlacement,
  productDetailsForBody,
  storedProductDetails,
  websiteUrlOfConfig
} from '../../app/utils/objective'

// FEAT-108 (api-contract v1 §3) — the pairing table of the launch page, as the BO applies it

const lead = { config: { campaign: { objective: 'leadGeneration' } } } as never
const salesInstant = { config: { campaign: {}, placement: 'instantPage' } } as never
const salesWebsite = { config: { campaign: {}, placement: 'website', pixelName: 'OHM T' } } as never
// the view's own `objective` wins over the config, as `objectiveOfTemplate()` reads it
const salesWebsiteView = { objective: 'sales', config: { campaign: { objective: 'sales' }, placement: 'website' } } as never

const adtInstant = { config: { destination: { mode: 'instantPage', page: {} } } } as never
const adtUrl = { config: { destination: { mode: 'url' } } } as never
const adtWebsite = { config: { destination: { mode: 'websiteUrl', url: ' https://shop.example.com/a ' } } } as never

describe('destination mode of a config (FEAT-108)', () => {
  it('reads the three modes, anything else is the instant page', () => {
    expect(destinationOfConfig(adtInstant.config)).toBe('instantPage')
    expect(destinationOfConfig(adtUrl.config)).toBe('url')
    expect(destinationOfConfig(adtWebsite.config)).toBe('websiteUrl')
    expect(destinationOfConfig(undefined)).toBe('instantPage')
    expect(destinationOfConfig({} as never)).toBe('instantPage')
  })

  it('websiteUrlOfConfig is the trimmed url of the new mode only', () => {
    expect(websiteUrlOfConfig(adtWebsite.config)).toBe('https://shop.example.com/a')
    expect(websiteUrlOfConfig(adtUrl.config)).toBeNull()
    expect(websiteUrlOfConfig(adtInstant.config)).toBeNull()
    expect(websiteUrlOfConfig({ destination: { mode: 'websiteUrl', url: '   ' } } as never)).toBeNull()
    expect(websiteUrlOfConfig(null)).toBeNull()
  })
})

describe('Sales Website placement (FEAT-108)', () => {
  it('only a Sales ad group with placement website', () => {
    expect(isWebsitePlacement(salesWebsite.config)).toBe(true)
    expect(isWebsitePlacement(salesWebsiteView.config)).toBe(true)
    expect(isWebsitePlacement(salesInstant.config)).toBe(false)
    // a Lead config never has the key, and a stale one must not turn a Lead into a Website row
    expect(isWebsitePlacement({ campaign: { objective: 'leadGeneration' }, placement: 'website' } as never)).toBe(false)
    expect(isWebsitePlacement(undefined)).toBe(false)
  })

  it('destinationForTemplate: Lead url · Sales website websiteUrl · other Sales instantPage', () => {
    expect(destinationForTemplate(lead)).toBe('url')
    expect(destinationForTemplate(salesWebsite)).toBe('websiteUrl')
    expect(destinationForTemplate(salesInstant)).toBe('instantPage')
    expect(destinationForTemplate(null)).toBe('instantPage')
  })
})

describe('agtPairingReason — an ad group card next to the picked ad template', () => {
  it('nothing picked: every card can be picked', () => {
    for (const agt of [lead, salesInstant, salesWebsite]) expect(agtPairingReason(agt, null)).toBeNull()
  })

  it('the pairs that pass', () => {
    expect(agtPairingReason(lead, 'url')).toBeNull()
    expect(agtPairingReason(salesInstant, 'instantPage')).toBeNull()
    expect(agtPairingReason(salesWebsite, 'websiteUrl')).toBeNull()
  })

  it('FEAT-104 pairs keep their texts', () => {
    expect(agtPairingReason(lead, 'instantPage')).toBe(PAIRING_REASON.agtNeedsSales)
    expect(agtPairingReason(salesInstant, 'url')).toBe(PAIRING_REASON.agtNeedsLead)
  })

  it('FEAT-108 pairs', () => {
    expect(agtPairingReason(salesWebsite, 'instantPage')).toBe(PAIRING_REASON.agtWebsiteNeedsWebsiteUrl)
    expect(agtPairingReason(salesWebsite, 'url')).toBe(PAIRING_REASON.agtWebsiteNeedsWebsiteUrl)
    expect(agtPairingReason(salesInstant, 'websiteUrl')).toBe(PAIRING_REASON.agtSalesNeedsWebsite)
    expect(agtPairingReason(lead, 'websiteUrl')).toBe(PAIRING_REASON.agtLeadNeedsUrl)
  })
})

describe('adtPairingReason — an ad template card next to the picked ad group template', () => {
  it('nothing picked: every card can be picked', () => {
    for (const adt of [adtInstant, adtUrl, adtWebsite]) expect(adtPairingReason(adt, null)).toBeNull()
  })

  it('the pairs that pass', () => {
    expect(adtPairingReason(adtUrl, lead)).toBeNull()
    expect(adtPairingReason(adtInstant, salesInstant)).toBeNull()
    expect(adtPairingReason(adtWebsite, salesWebsite)).toBeNull()
  })

  it('FEAT-104 pairs keep their texts', () => {
    expect(adtPairingReason(adtInstant, lead)).toBe(PAIRING_REASON.adtNeedsUrl)
    expect(adtPairingReason(adtUrl, salesInstant)).toBe(PAIRING_REASON.adtNeedsInstantPage)
  })

  it('FEAT-108 pairs', () => {
    expect(adtPairingReason(adtInstant, salesWebsite)).toBe(PAIRING_REASON.adtNeedsWebsiteUrl)
    expect(adtPairingReason(adtUrl, salesWebsite)).toBe(PAIRING_REASON.adtNeedsWebsiteUrl)
    // a Lead ad group says "url", a Sales instant page one says "instant page" — the new mode is neither
    expect(adtPairingReason(adtWebsite, lead)).toBe(PAIRING_REASON.adtNeedsUrl)
    expect(adtPairingReason(adtWebsite, salesInstant)).toBe(PAIRING_REASON.adtNeedsInstantPage)
  })
})

// FEAT-108 api-contract v1.4 (owner decision W20) — product details on the website path "like Lead"

describe('product details per destination mode (v1.4)', () => {
  const block = { clearSuggested: true, items: ['  สินค้าลดราคา  ', 'ส่งฟรี'] }

  it('url and websiteUrl carry the block, instantPage does not', () => {
    expect(isProductDetailsMode('url')).toBe(true)
    expect(isProductDetailsMode('websiteUrl')).toBe(true)
    expect(isProductDetailsMode('instantPage')).toBe(false)
    expect(isProductDetailsMode('')).toBe(false)
    expect(isProductDetailsMode(undefined)).toBe(false)
  })

  it('the body carries the same trimmed block for url and websiteUrl', () => {
    const expected = { clearSuggested: true, items: ['สินค้าลดราคา', 'ส่งฟรี'] }
    expect(productDetailsForBody('url', block)).toEqual(expected)
    expect(productDetailsForBody('websiteUrl', block)).toEqual(expected)
  })

  it('the body has no key for instantPage (switching to it drops the block)', () => {
    expect(productDetailsForBody('instantPage', block)).toBeUndefined()
  })

  it('the default block is sent as it is: clearSuggested false, no items', () => {
    expect(productDetailsForBody('websiteUrl', defaultProductDetails())).toEqual({ clearSuggested: false, items: [] })
  })

  it('does not alias or mutate the form state', () => {
    const out = productDetailsForBody('websiteUrl', block)!
    expect(out.items).not.toBe(block.items)
    expect(block.items[0]).toBe('  สินค้าลดราคา  ')
  })

  it('a stored websiteUrl row without the key reads as the default (no PATCH diff for an unrelated save)', () => {
    expect(storedProductDetails({ destination: { mode: 'websiteUrl', url: 'https://a.example' } } as never))
      .toEqual({ clearSuggested: false, items: [] })
    expect(storedProductDetails({ destination: { mode: 'url' } } as never)).toEqual({ clearSuggested: false, items: [] })
  })

  it('a stored websiteUrl row with the key reads back as stored', () => {
    const config = { destination: { mode: 'websiteUrl', url: 'https://a.example' }, productDetails: block } as never
    expect(storedProductDetails(config)).toEqual(block)
  })

  it('an instantPage row has none (switching to websiteUrl then sends the default)', () => {
    expect(storedProductDetails({ destination: { mode: 'instantPage', page: {} } } as never)).toBeUndefined()
    expect(storedProductDetails(undefined)).toBeUndefined()
  })

  it('url -> websiteUrl keeps the block: the body equals the stored one, so the diff sends nothing', () => {
    const stored = storedProductDetails({ destination: { mode: 'url' }, productDetails: block } as never)
    expect(productDetailsForBody('websiteUrl', stored!)).toEqual(productDetailsForBody('url', stored!))
  })
})

// FEAT-108 api-contract v1.5 (owner decision W22) — optimisation checkboxes, `websiteUrl` only

describe('optimisation checkboxes per destination mode (v1.5)', () => {
  const creative = { imageQuality: true, resize: false }
  const addOn = { productOverlay: false, ctaOptimization: true, adCard: true }

  it('only websiteUrl carries the two objects', () => {
    expect(isOptimizationsMode('websiteUrl')).toBe(true)
    expect(isOptimizationsMode('url')).toBe(false)
    expect(isOptimizationsMode('instantPage')).toBe(false)
    expect(isOptimizationsMode('')).toBe(false)
    expect(isOptimizationsMode(undefined)).toBe(false)
  })

  it('the default is all five unticked', () => {
    expect(defaultCreativeOptimizations()).toEqual({ imageQuality: false, resize: false })
    expect(defaultAddOnOptimizations()).toEqual({ productOverlay: false, ctaOptimization: false, adCard: false })
  })

  it('websiteUrl sends both objects with every member', () => {
    expect(creativeOptimizationsForBody('websiteUrl', creative)).toEqual(creative)
    expect(addOnOptimizationsForBody('websiteUrl', addOn)).toEqual(addOn)
    expect(creativeOptimizationsForBody('websiteUrl', defaultCreativeOptimizations())).toEqual({ imageQuality: false, resize: false })
    expect(Object.keys(addOnOptimizationsForBody('websiteUrl', defaultAddOnOptimizations())!)).toEqual([...ADD_ON_OPTIMIZATION_KEYS])
  })

  it('url and instantPage send no key at all (switching away drops them)', () => {
    for (const mode of ['url', 'instantPage', '', undefined]) {
      expect(creativeOptimizationsForBody(mode, creative)).toBeUndefined()
      expect(addOnOptimizationsForBody(mode, addOn)).toBeUndefined()
    }
  })

  it('a partial / missing stored object is completed with false, never with undefined', () => {
    expect(normalizeCreativeOptimizations(undefined)).toEqual({ imageQuality: false, resize: false })
    expect(normalizeCreativeOptimizations({ resize: true })).toEqual({ imageQuality: false, resize: true })
    expect(normalizeAddOnOptimizations({ adCard: true })).toEqual({ productOverlay: false, ctaOptimization: false, adCard: true })
  })

  it('does not alias the stored object', () => {
    const out = creativeOptimizationsForBody('websiteUrl', creative)!
    expect(out).not.toBe(creative)
  })

  it('an old websiteUrl row without the keys reads as all false (a rename-only save sends nothing)', () => {
    const old = { destination: { mode: 'websiteUrl', url: 'https://a.example' } } as never
    expect(storedCreativeOptimizations(old)).toEqual(defaultCreativeOptimizations())
    expect(storedAddOnOptimizations(old)).toEqual(defaultAddOnOptimizations())
    // the form's own default equals that base, so deepEqual finds no difference
    expect(creativeOptimizationsForBody('websiteUrl', defaultCreativeOptimizations())).toEqual(storedCreativeOptimizations(old))
    expect(addOnOptimizationsForBody('websiteUrl', defaultAddOnOptimizations())).toEqual(storedAddOnOptimizations(old))
  })

  it('a stored websiteUrl row with the keys reads back as stored', () => {
    const config = { destination: { mode: 'websiteUrl', url: 'https://a.example' }, creativeOptimizations: creative, addOnOptimizations: addOn } as never
    expect(storedCreativeOptimizations(config)).toEqual(creative)
    expect(storedAddOnOptimizations(config)).toEqual(addOn)
  })

  it('url and instantPage rows have no stored value: switching to websiteUrl sends the default', () => {
    expect(storedCreativeOptimizations({ destination: { mode: 'url' } } as never)).toBeUndefined()
    expect(storedAddOnOptimizations({ destination: { mode: 'instantPage', page: {} } } as never)).toBeUndefined()
    expect(storedCreativeOptimizations(undefined)).toBeUndefined()
    // the body of the new mode (the default) differs from "nothing stored", so the PATCH carries it
    expect(creativeOptimizationsForBody('websiteUrl', defaultCreativeOptimizations())).not.toEqual(storedCreativeOptimizations({ destination: { mode: 'url' } } as never))
  })

  it('labels: the served text wins per key, the contract text fills the gaps', () => {
    const served = [{ value: 'imageQuality', label: ' Image quality ' }, { value: 'other', label: 'x' }]
    expect(optimizationLabel(served, 'imageQuality', CREATIVE_OPTIMIZATION_FALLBACK_LABELS)).toBe('Image quality')
    expect(optimizationLabel(served, 'resize', CREATIVE_OPTIMIZATION_FALLBACK_LABELS)).toBe('ปรับขนาด')
    expect(optimizationLabel(undefined, 'adCard', ADD_ON_OPTIMIZATION_FALLBACK_LABELS)).toBe('สร้างการ์ดโฆษณา')
    expect(optimizationLabel(null, 'productOverlay', ADD_ON_OPTIMIZATION_FALLBACK_LABELS)).toBe('ข้อมูลสินค้าแบบซ้อนทับ')
    expect(optimizationLabel('nope' as never, 'ctaOptimization', ADD_ON_OPTIMIZATION_FALLBACK_LABELS)).toBe('การปรับแต่ง CTA')
    expect(optimizationLabel([{ value: 'resize', label: '  ' }], 'resize', CREATIVE_OPTIMIZATION_FALLBACK_LABELS)).toBe('ปรับขนาด')
  })

  it('the fallback texts are the five of the contract', () => {
    expect(CREATIVE_OPTIMIZATION_KEYS.map(k => CREATIVE_OPTIMIZATION_FALLBACK_LABELS[k])).toEqual(['คุณภาพของภาพ', 'ปรับขนาด'])
    expect(ADD_ON_OPTIMIZATION_KEYS.map(k => ADD_ON_OPTIMIZATION_FALLBACK_LABELS[k]))
      .toEqual(['ข้อมูลสินค้าแบบซ้อนทับ', 'การปรับแต่ง CTA', 'สร้างการ์ดโฆษณา'])
  })

  it('read-only list: the labels of the ticked items in order, empty when none', () => {
    const label = (k: keyof typeof CREATIVE_OPTIMIZATION_FALLBACK_LABELS) => CREATIVE_OPTIMIZATION_FALLBACK_LABELS[k]
    expect(optimizationsOn(CREATIVE_OPTIMIZATION_KEYS, { imageQuality: true, resize: true }, label)).toEqual(['คุณภาพของภาพ', 'ปรับขนาด'])
    expect(optimizationsOn(CREATIVE_OPTIMIZATION_KEYS, { imageQuality: false, resize: false }, label)).toEqual([])
    expect(optimizationsOn(CREATIVE_OPTIMIZATION_KEYS, undefined, label)).toEqual([])
  })
})
