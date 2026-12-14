import { describe, expect, it } from 'vitest'
import {
  PAIRING_REASON,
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
