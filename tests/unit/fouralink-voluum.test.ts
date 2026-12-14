/**
 * FEAT-109 — pure rules added to `app/utils/fouralink.ts` (api-contract.md v1 §1, §4, §6; spec "UI behaviour"):
 * counted length C and the 8,192 write limit, Click URL, the create step count, the restore plan / labels, the Voluum
 * state → line texts, `/click` counts, the editor's Voluum warning, the preselected domain, history lines and the new
 * error / reason texts.
 */
import { describe, expect, it } from 'vitest'
import type { FouralinkJobView, FouralinkLinkView, FouralinkSnapshot } from '../../shared/types/fouralink'
import {
  FOURALINK_CUSTOM_JS_WRITE_MAX,
  FOURALINK_ERROR_FALLBACK,
  fouralinkCanRestore,
  fouralinkClickButtons,
  fouralinkClickButtonsText,
  fouralinkClickUrl,
  fouralinkCreateStep,
  fouralinkCreateStepText,
  fouralinkCreateStepTotal,
  fouralinkCustomJsCounted,
  fouralinkCustomJsOverLimit,
  fouralinkCustomJsSaveBlock,
  fouralinkErrorText,
  fouralinkEventText,
  fouralinkFailure,
  fouralinkIsCreating,
  fouralinkMissingVoluumLoader,
  fouralinkPickDomain,
  fouralinkRestoreKind,
  fouralinkRestoreLabel,
  fouralinkRestorePanelLabel,
  fouralinkRestorePlan,
  fouralinkRowClickUrl,
  fouralinkScriptPieceText,
  fouralinkVoluumPanelText,
  fouralinkVoluumRowText,
  fouralinkVoluumState
} from '../../app/utils/fouralink'

const D = 'dinallylimirect.com'
const AT = '2026-12-11T10:00:00.000Z'

function snap(over: Partial<FouralinkSnapshot> = {}): FouralinkSnapshot {
  return {
    readAt: AT,
    scriptPresent: true,
    scriptOnPublicPage: true,
    otherCustomJs: false,
    buttons: [],
    pixelsIds: [],
    pixelCodesLast4: [],
    scripts: [],
    voluumScript: { state: 'placed', domain: D },
    clickButtons: 0,
    ...over
  }
}

function job(status: FouralinkJobView['status'], step: string | null = null, type = 'fouralinkLinkCreate'): FouralinkJobView {
  return { id: 'j1', type, status, step, queuedAt: AT, finishedAt: null }
}

function link(over: Partial<FouralinkLinkView> = {}): FouralinkLinkView {
  return {
    id: 'l1',
    workspaceId: 'w1',
    workspaceName: 'Team A',
    createdBy: null,
    linkId: '561',
    alias: 'r5k88',
    previousAlias: null,
    requestedAlias: null,
    url: 'https://4alink.info/r5k88',
    editUrl: 'https://4alink.info/link/561',
    state: 'ready',
    snapshot: snap(),
    job: null,
    lastError: null,
    events: [],
    createdAt: AT,
    updatedAt: AT,
    trackingDomain: D,
    clickUrl: `https://${D}/click`,
    requestedButtonText: null,
    firstButtonFailed: false,
    ...over
  }
}

/** a FEAT-107 row: no domain, snapshot without the FEAT-109 keys */
function legacy(over: Partial<FouralinkLinkView> = {}): FouralinkLinkView {
  return link({ trackingDomain: null, clickUrl: null, snapshot: snap({ voluumScript: null, clickButtons: null }), ...over })
}

describe('counted length C (contract §1) and the 8,192 write limit', () => {
  it('counts every line end as 2, after normalisation', () => {
    expect(fouralinkCustomJsCounted('')).toBe(0)
    expect(fouralinkCustomJsCounted('abc')).toBe(3)
    expect(fouralinkCustomJsCounted('a\nb')).toBe(4)
    expect(fouralinkCustomJsCounted('a\r\nb')).toBe(4) // CRLF → LF first
    expect(fouralinkCustomJsCounted('\n\n a\nb \n\n')).toBe(4) // trimmed first
    expect(fouralinkCustomJsCounted('a\n\nb')).toBe(6)
  })
  it('AC-21: 8,192 is accepted, 8,193 refused; 8,000 chars with 193 line breaks refused, on one line accepted', () => {
    expect(fouralinkCustomJsOverLimit('x'.repeat(8192))).toBe(false)
    expect(fouralinkCustomJsOverLimit('x'.repeat(8193))).toBe(true)
    const lines = Array.from({ length: 194 }, () => 'x'.repeat(40)).join('\n') // 7,760 + 193 = 7,953 chars
    const text = lines + 'y'.repeat(8000 - lines.length)
    expect(text.length).toBe(8000)
    expect(fouralinkCustomJsCounted(text)).toBe(8193)
    expect(fouralinkCustomJsOverLimit(text)).toBe(true)
    expect(fouralinkCustomJsOverLimit(text.replace(/\n/g, ' '))).toBe(false)
  })
  it('the limit follows customJsMax when given', () => {
    expect(FOURALINK_CUSTOM_JS_WRITE_MAX).toBe(8192)
    expect(fouralinkCustomJsOverLimit('abcd', 3)).toBe(true)
    expect(fouralinkCustomJsSaveBlock('a\nb', 'x', false, 3)).toBe('overLimit')
    expect(fouralinkCustomJsSaveBlock('a\nb', 'x', false, 4)).toBeNull()
  })
})

describe('Click URL', () => {
  it('builds https://<domain>/click', () => {
    expect(fouralinkClickUrl(D)).toBe(`https://${D}/click`)
    expect(fouralinkClickUrl(null)).toBeNull()
    expect(fouralinkClickUrl('')).toBeNull()
  })
  it('prefers the view key, falls back to the domain, null for a FEAT-107 row', () => {
    expect(fouralinkRowClickUrl({ clickUrl: 'https://x.com/click', trackingDomain: D })).toBe('https://x.com/click')
    expect(fouralinkRowClickUrl({ clickUrl: null, trackingDomain: D })).toBe(`https://${D}/click`)
    expect(fouralinkRowClickUrl({ clickUrl: null, trackingDomain: null })).toBeNull()
  })
})

describe('create steps (n/2 or n/3)', () => {
  it('three steps only with a domain and a button name', () => {
    expect(fouralinkCreateStepTotal({ trackingDomain: D, requestedButtonText: 'สมัครเลย' })).toBe(3)
    expect(fouralinkCreateStepTotal({ trackingDomain: D, requestedButtonText: null })).toBe(2)
    expect(fouralinkCreateStepTotal({ trackingDomain: null, requestedButtonText: 'x' })).toBe(2)
    expect(fouralinkCreateStepTotal({})).toBe(2)
  })
  it('texts', () => {
    expect(fouralinkCreateStepText(1)).toBe('ขั้น 1/2 · กำลังสร้างลิงก์')
    expect(fouralinkCreateStepText(2)).toBe('ขั้น 2/2 · กำลังวางสคริปต์')
    expect(fouralinkCreateStepText(1, 3)).toBe('ขั้น 1/3 · กำลังสร้างลิงก์')
    expect(fouralinkCreateStepText(2, 3)).toBe('ขั้น 2/3 · กำลังวางสคริปต์')
    expect(fouralinkCreateStepText(3, 3)).toBe('ขั้น 3/3 · กำลังสร้างปุ่มแรก')
  })
  it('step from state and job.step', () => {
    const b = { requestedButtonText: 'สมัครเลย' }
    expect(fouralinkCreateStep(link({ ...b, state: 'creating', job: job('active', 'creatingLink') }))).toBe(1)
    expect(fouralinkCreateStep(link({ ...b, state: 'creating', job: job('active', 'placingScript') }))).toBe(2)
    expect(fouralinkCreateStep(link({ ...b, state: 'scriptPending', job: job('active', 'placingScript') }))).toBe(2)
    expect(fouralinkCreateStep(link({ ...b, state: 'ready', job: job('active', 'creatingButton') }))).toBe(3)
    // ready (step 2 proven) while the 3-step job still runs → 3, also when the worker reports the final read
    expect(fouralinkCreateStep(link({ ...b, state: 'ready', job: job('active', 'reading') }))).toBe(3)
    // without a button the ready row is step 2 of 2
    expect(fouralinkCreateStep(link({ state: 'ready', job: job('active', 'reading') }))).toBe(2)
  })
  it('a ready row with its create job open still shows the create badge', () => {
    expect(fouralinkIsCreating(link({ requestedButtonText: 'x', state: 'ready', job: job('active', 'creatingButton') }))).toBe(true)
    expect(fouralinkIsCreating(link({ state: 'ready', job: job('completed', 'done') }))).toBe(false)
    expect(fouralinkIsCreating(link({ state: 'ready', job: job('active', 'reading', 'fouralinkRead') }))).toBe(false)
  })
})

describe('restore plan, row rule and panel label (contract §4.5 / §6)', () => {
  it('ClickButton missing only', () => {
    const v = link({ snapshot: snap({ scriptPresent: false }) })
    expect(fouralinkRestorePlan(v)).toEqual({ clickButton: true, voluum: false })
    expect(fouralinkRestoreKind(fouralinkRestorePlan(v))).toBe('clickButton')
    expect(fouralinkCanRestore(v)).toBe(true)
    expect(fouralinkRestorePanelLabel(v)).toBe('วางสคริปต์กลับ')
    expect(fouralinkRestoreLabel(v)).toBe('วางสคริปต์กลับ')
  })
  it('Voluum absent only', () => {
    const v = link({ snapshot: snap({ voluumScript: { state: 'absent', domain: null } }) })
    expect(fouralinkRestoreKind(fouralinkRestorePlan(v))).toBe('voluum')
    expect(fouralinkCanRestore(v)).toBe(true)
    expect(fouralinkRestorePanelLabel(v)).toBe('วาง Voluum Tracking Script กลับ')
  })
  it('both removed', () => {
    const v = link({ snapshot: snap({ scriptPresent: false, voluumScript: { state: 'absent', domain: null } }) })
    expect(fouralinkRestoreKind(fouralinkRestorePlan(v))).toBe('both')
    expect(fouralinkRestorePanelLabel(v)).toBe('วางสคริปต์ทั้งสองกลับ')
  })
  it('otherDomain / partial alone are never restored (AC-20)', () => {
    for (const state of ['otherDomain', 'partial', 'placed']) {
      const v = link({ snapshot: snap({ voluumScript: { state, domain: state === 'otherDomain' ? 'codingdrills.com' : null } }) })
      expect(fouralinkRestoreKind(fouralinkRestorePlan(v))).toBe('none')
      expect(fouralinkCanRestore(v)).toBe(false)
    }
  })
  it('ClickButton missing + otherDomain → ClickButton only', () => {
    const v = link({ snapshot: snap({ scriptPresent: false, voluumScript: { state: 'otherDomain', domain: 'x.com' } }) })
    expect(fouralinkRestoreKind(fouralinkRestorePlan(v))).toBe('clickButton')
    expect(fouralinkRestorePanelLabel(v)).toBe('วางสคริปต์กลับ')
  })
  it('a FEAT-107 row never plans a Voluum write', () => {
    expect(fouralinkRestorePlan(legacy({ snapshot: snap({ scriptPresent: false, voluumScript: null }) }))).toEqual({ clickButton: true, voluum: false })
    expect(fouralinkCanRestore(legacy())).toBe(false)
  })
  it('scriptPending is always allowed and keeps "วางสคริปต์อีกครั้ง"; an open job blocks', () => {
    const v = link({ state: 'scriptPending', snapshot: null })
    expect(fouralinkCanRestore(v)).toBe(true)
    expect(fouralinkRestorePanelLabel(v)).toBe('วางสคริปต์อีกครั้ง')
    expect(fouralinkRestoreLabel(v)).toBe('วางสคริปต์อีกครั้ง')
    expect(fouralinkCanRestore(link({ snapshot: snap({ scriptPresent: false }), job: job('active', 'reading', 'fouralinkRead') }))).toBe(false)
  })
  it('gone / failed never restore', () => {
    expect(fouralinkCanRestore(link({ state: 'gone', snapshot: snap({ scriptPresent: false }) }))).toBe(false)
    expect(fouralinkCanRestore(link({ state: 'failed', snapshot: null }))).toBe(false)
  })
})

describe('Voluum state → texts', () => {
  it('null for a FEAT-107 row, no snapshot, or an old snapshot', () => {
    expect(fouralinkVoluumState(legacy())).toBeNull()
    expect(fouralinkVoluumState(link({ snapshot: null }))).toBeNull()
    expect(fouralinkVoluumState(link({ snapshot: snap({ voluumScript: undefined }) }))).toBeNull()
    expect(fouralinkVoluumPanelText(legacy())).toBeNull()
  })
  it('table lines', () => {
    expect(fouralinkVoluumRowText('placed')).toBe('Voluum Tracking · วางแล้ว')
    expect(fouralinkVoluumRowText('absent')).toBe('Voluum Tracking · ถูกลบออก')
    expect(fouralinkVoluumRowText('otherDomain')).toBe('Voluum Tracking · โดเมนไม่ตรง')
    expect(fouralinkVoluumRowText('partial')).toBe('Voluum Tracking · ไม่ครบ')
  })
  it('panel lines', () => {
    expect(fouralinkVoluumPanelText(link({ snapshot: snap({ voluumScript: { state: 'absent', domain: null } }) }))).toBe('Voluum Tracking Script ถูกลบออก')
    expect(fouralinkVoluumPanelText(link({ snapshot: snap({ voluumScript: { state: 'otherDomain', domain: 'codingdrills.com' } }) })))
      .toBe('Voluum Tracking Script เป็นของ codingdrills.com ไม่ตรงกับลิงก์นี้ — แก้ที่ แก้ไข Custom JS')
    expect(fouralinkVoluumPanelText(link({ snapshot: snap({ voluumScript: { state: 'partial', domain: null } }) }))).toBe('Voluum Tracking Script ไม่ครบ — แก้ที่ แก้ไข Custom JS')
    expect(fouralinkVoluumPanelText(link())).toBe(`Voluum Tracking Script ของ ${D} วางแล้ว`)
  })
  it('script list names the Voluum piece', () => {
    expect(fouralinkScriptPieceText({ kind: 'voluum', src: D, lines: 8 })).toBe(`Voluum Tracking Script · ${D}`)
  })
})

describe('/click buttons', () => {
  it('count only for rows with a domain and a known count', () => {
    expect(fouralinkClickButtons(link({ snapshot: snap({ clickButtons: 2 }) }))).toBe(2)
    expect(fouralinkClickButtons(link({ snapshot: snap({ clickButtons: 0 }) }))).toBe(0)
    expect(fouralinkClickButtons(link({ snapshot: null }))).toBeNull()
    expect(fouralinkClickButtons(legacy())).toBeNull()
    expect(fouralinkClickButtonsText(0)).toBe('/click 0 ปุ่ม')
  })
})

describe('editor Voluum warning', () => {
  it('shows while the loader of the row\'s domain is missing; never without a domain', () => {
    expect(fouralinkMissingVoluumLoader('<script>x()</script>', D)).toBe(true)
    expect(fouralinkMissingVoluumLoader(`<script src="https://${D}/g/.js"></script>`, D)).toBe(false)
    expect(fouralinkMissingVoluumLoader('https://other.com/g/.js', D)).toBe(true)
    expect(fouralinkMissingVoluumLoader('', null)).toBe(false)
  })
})

describe('preselected domain (A8)', () => {
  const offered = ['a.com', 'b.com', 'c.com']
  it('current choice, else the last one still offered, else the first', () => {
    expect(fouralinkPickDomain(offered, 'c.com', 'b.com')).toBe('c.com')
    expect(fouralinkPickDomain(offered, '', 'b.com')).toBe('b.com')
    expect(fouralinkPickDomain(offered, 'gone.com', 'hidden.com')).toBe('a.com')
    expect(fouralinkPickDomain([], '', 'b.com')).toBe('')
  })
})

describe('history lines (FEAT-109 events)', () => {
  const ev = (type: string, detail: Record<string, unknown> | null = null) => fouralinkEventText({ at: AT, type, detail })
  it('fixed texts of the spec', () => {
    expect(ev('voluumScriptPlaced', { domain: D })).toBe(`วาง Voluum Tracking Script ของ ${D}`)
    expect(ev('voluumScriptRestored', { domain: D })).toBe('วาง Voluum Tracking Script กลับ')
    expect(ev('firstButtonCreated', { text: 'สมัครเลย' })).toBe('สร้างปุ่ม สมัครเลย ปลายทาง /click')
    expect(ev('firstButtonFailed', {})).toBe('สร้างปุ่มแรกไม่สำเร็จ')
    expect(ev('voluumScriptRemoved', {})).toBe('Voluum Tracking Script ถูกลบออก')
    expect(ev('voluumScriptDomainChanged', { domain: 'codingdrills.com' })).toBe('Voluum Tracking Script ถูกเปลี่ยนเป็น codingdrills.com')
    expect(ev('voluumScriptPartial', {})).toBe('Voluum Tracking Script ไม่ครบ')
    expect(ev('clickButtonRemoved', { count: 0 })).toBe('ปุ่มผ่าน /click เหลือ 0 ปุ่ม')
    expect(ev('clickButtonAdded', { count: 2 })).toBe('ปุ่มผ่าน /click เพิ่มเป็น 2 ปุ่ม')
  })
  it('firstButtonFailed with a code names it', () => {
    expect(ev('firstButtonFailed', { code: 'fouralinkPageChanged' })).toBe(`สร้างปุ่มแรกไม่สำเร็จ: ${fouralinkErrorText('fouralinkPageChanged')}`)
  })
  it('customJsEdited mentions a Voluum state change', () => {
    expect(ev('customJsEdited', { voluumStateBefore: 'placed', voluumStateAfter: 'absent' })).toBe('แก้ Custom JS · Voluum Tracking Script ถูกลบออก')
    expect(ev('customJsEdited', { voluumStateBefore: 'absent', voluumStateAfter: 'placed' })).toBe('แก้ Custom JS · ใส่ Voluum Tracking Script')
    expect(ev('customJsEdited', { voluumStateBefore: null, voluumStateAfter: null })).toBe('แก้ Custom JS')
  })
})

describe('error codes and reasons', () => {
  it('every new lastError code has its own text; unknown codes keep the fallback', () => {
    const codes = [
      'fouralinkCustomJsTooLong',
      'fouralinkVoluumTemplateMissing',
      'fouralinkVoluumTemplateInvalid',
      'fouralinkVoluumScriptNotPublic',
      'fouralinkVoluumScriptOtherDomain',
      'fouralinkVoluumScriptPartial',
      'fouralinkButtonNotPublic'
    ]
    const texts = codes.map(fouralinkErrorText)
    for (const t of texts) expect(t).not.toBe(FOURALINK_ERROR_FALLBACK)
    expect(new Set(texts).size).toBe(codes.length)
    expect(fouralinkErrorText('somethingNew')).toBe(FOURALINK_ERROR_FALLBACK)
  })
  function fetchError(status: number, data: unknown) {
    return { response: { status }, statusCode: status, data }
  }
  it('409 noTrackingDomain / voluumTemplateMissing and 400 reasons map to Thai', () => {
    expect(fouralinkFailure(fetchError(409, { error: 'conflict', reason: 'noTrackingDomain' }), 'x').message).toContain('tracking domain')
    expect(fouralinkFailure(fetchError(409, { error: 'conflict', reason: 'voluumTemplateMissing' }), 'x').message).toContain('แม่แบบ')
    expect(fouralinkFailure(fetchError(400, { error: 'validation', reason: 'trackingDomainNotListed', issues: [{ path: 'trackingDomain', message: 'en' }] }), 'x').message)
      .toContain('ไม่อยู่ในรายการ')
    expect(fouralinkFailure(fetchError(400, { error: 'validation', reason: 'customJsTooLong', issues: [{ path: 'customJs', message: 'en' }] }), 'x').message)
      .toContain('8,192')
    // a 400 without a known reason keeps the API's first message
    expect(fouralinkFailure(fetchError(400, { error: 'validation', issues: [{ path: 'alias', message: 'bad alias' }] }), 'x').message).toBe('bad alias')
  })
})
