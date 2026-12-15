/**
 * FEAT-107 Addition A2 — pure rules of the Custom JS viewer / editor in `app/utils/fouralink.ts` (contract v1.3 §9):
 * normalisation + count, marker detection, append, dirty / save block, text status of a snapshot, keeping the detail's
 * text across a list answer, the edit button's visibility, script-list lines and history lines.
 */
import { describe, expect, it } from 'vitest'
import type { FouralinkJobView, FouralinkLinkView, FouralinkSnapshot } from '../../shared/types/fouralink'
import {
  FOURALINK_CUSTOM_JS_WRITE_MAX,
  FOURALINK_MARKER,
  fouralinkAppendBlock,
  fouralinkCanEditCustomJs,
  fouralinkCustomJsCount,
  fouralinkCustomJsDirty,
  fouralinkCustomJsOverLimit,
  fouralinkCustomJsSaveBlock,
  fouralinkCustomJsStatus,
  fouralinkErrorText,
  fouralinkEventText,
  fouralinkHasMarker,
  fouralinkJobProgressText,
  fouralinkKeepCustomJs,
  fouralinkNormalizeCustomJs,
  fouralinkScriptPieceText,
  FOURALINK_CONFLICT_TEXT
} from '../../app/utils/fouralink'

const BLOCK = `<script>${FOURALINK_MARKER}\ndocument.addEventListener('click', function (e) {}, true);\n/* /apollo:clickbutton */</script>`
const HASH = 'a'.repeat(64)
const QUEUED = '2026-12-10T10:00:00.000Z'

function snap(over: Partial<FouralinkSnapshot> = {}): FouralinkSnapshot {
  return {
    readAt: '2026-12-10T09:00:00.000Z',
    scriptPresent: true,
    scriptOnPublicPage: true,
    otherCustomJs: false,
    buttons: [],
    pixelsIds: [],
    pixelCodesLast4: [],
    customJs: BLOCK,
    customJsHash: HASH,
    customJsTooLong: false,
    scripts: [{ kind: 'apollo', src: null, lines: 3 }],
    ...over
  }
}

function job(status: FouralinkJobView['status'], type: FouralinkJobView['type'] = 'fouralinkCustomJsSave'): FouralinkJobView {
  return { id: 'j1', type, status, step: 'placingScript', queuedAt: QUEUED, finishedAt: null }
}

function link(over: Partial<FouralinkLinkView> = {}): FouralinkLinkView {
  return {
    id: 'l1',
    workspaceId: 'w1',
    workspaceName: 'Team A',
    createdBy: { id: 'u1', name: 'mint' },
    linkId: '561',
    alias: 'r5k88',
    previousAlias: null,
    requestedAlias: null,
    url: 'https://4alink.info/r5k88',
    editUrl: 'https://4alink.info/link/561',
    state: 'ready',
    snapshot: snap(),
    job: { ...job('completed', 'fouralinkRead'), finishedAt: QUEUED },
    lastError: null,
    events: [],
    createdAt: QUEUED,
    updatedAt: QUEUED,
    ...over
  }
}

const CONNECTED = { status: 'connected' as const }

describe('normalised text and count (contract §9.1 N(text))', () => {
  it('turns CRLF into LF and trims both ends', () => {
    expect(fouralinkNormalizeCustomJs('  a\r\nb \r\n\n')).toBe('a\nb')
    expect(fouralinkNormalizeCustomJs(null)).toBe('')
  })
  it('counts the normalised text', () => {
    expect(fouralinkCustomJsCount('\r\n abc\r\ndef  \n')).toBe(7)
    expect(fouralinkCustomJsCount('')).toBe(0)
  })
  // FEAT-109 (H11) replaced the 100,000 write limit by 8,192 on the counted length C (fouralink-voluum.test.ts)
  it('the write limit is 8,192 on the counted length of the normalised text', () => {
    expect(fouralinkCustomJsOverLimit('x'.repeat(FOURALINK_CUSTOM_JS_WRITE_MAX))).toBe(false)
    expect(fouralinkCustomJsOverLimit(`  ${'x'.repeat(FOURALINK_CUSTOM_JS_WRITE_MAX)}\n\n`)).toBe(false)
    expect(fouralinkCustomJsOverLimit('x'.repeat(FOURALINK_CUSTOM_JS_WRITE_MAX + 1))).toBe(true)
  })
})

describe('marker and append', () => {
  it('detects the opening marker anywhere in the text', () => {
    expect(fouralinkHasMarker(BLOCK)).toBe(true)
    expect(fouralinkHasMarker(`<script>x()</script>\n${BLOCK}`)).toBe(true)
    expect(fouralinkHasMarker('<script>/* apollo:clickbutton*/</script>')).toBe(false)
    expect(fouralinkHasMarker('')).toBe(false)
    expect(fouralinkHasMarker('/* custom */', '/* custom */')).toBe(true)
  })
  it('appends after a newline when the text is not empty', () => {
    expect(fouralinkAppendBlock('<script>x()</script>', BLOCK)).toBe(`<script>x()</script>\n${BLOCK}`)
    expect(fouralinkAppendBlock('<script>x()</script>\n\n  ', BLOCK)).toBe(`<script>x()</script>\n${BLOCK}`)
  })
  it('an empty text becomes exactly the block', () => {
    expect(fouralinkAppendBlock('', BLOCK)).toBe(BLOCK)
    expect(fouralinkAppendBlock(' \n ', BLOCK)).toBe(BLOCK)
  })
  it('appends only once: nothing changes when the marker is present', () => {
    const once = fouralinkAppendBlock('a', BLOCK)
    expect(fouralinkAppendBlock(once, BLOCK)).toBe(once)
  })
})

describe('dirty check and save block', () => {
  it('compares normalised', () => {
    expect(fouralinkCustomJsDirty('a\r\nb\n', 'a\nb')).toBe(false)
    expect(fouralinkCustomJsDirty('a\nb ', 'a\nb')).toBe(false)
    expect(fouralinkCustomJsDirty('a\nc', 'a\nb')).toBe(true)
    expect(fouralinkCustomJsDirty('', 'a')).toBe(true)
  })
  it('save is disabled while submitting, over the limit, or unchanged', () => {
    expect(fouralinkCustomJsSaveBlock('b', 'a', true)).toBe('submitting')
    expect(fouralinkCustomJsSaveBlock('x'.repeat(FOURALINK_CUSTOM_JS_WRITE_MAX + 1), 'a', false)).toBe('overLimit')
    expect(fouralinkCustomJsSaveBlock('a ', 'a', false)).toBe('unchanged')
    expect(fouralinkCustomJsSaveBlock('b', 'a', false)).toBeNull()
    expect(fouralinkCustomJsSaveBlock('', 'a', false)).toBeNull() // clearing the field is allowed
  })
})

describe('fouralinkCustomJsStatus', () => {
  it('text / empty', () => {
    expect(fouralinkCustomJsStatus(snap())).toBe('text')
    expect(fouralinkCustomJsStatus(snap({ customJs: '', scripts: [] }))).toBe('empty')
  })
  it('too long wins over everything', () => {
    expect(fouralinkCustomJsStatus(snap({ customJs: null, customJsTooLong: true }))).toBe('tooLong')
  })
  it('hash without text = a list answer, not loaded yet', () => {
    expect(fouralinkCustomJsStatus(snap({ customJs: null }))).toBe('notLoaded')
  })
  it('unknown: no snapshot, a pre-v1.3 snapshot, or an API without the keys', () => {
    expect(fouralinkCustomJsStatus(null)).toBe('unknown')
    expect(fouralinkCustomJsStatus(snap({ customJs: null, customJsHash: null, scripts: [] }))).toBe('unknown')
    const old: Partial<FouralinkSnapshot> = { ...snap() }
    delete old.customJs
    delete old.customJsHash
    delete old.customJsTooLong
    delete old.scripts
    expect(fouralinkCustomJsStatus(old)).toBe('unknown')
  })
})

describe('fouralinkKeepCustomJs (list answers have no text)', () => {
  const detail = link()
  const listView = link({ snapshot: snap({ customJs: null }) })
  it('keeps the detail text when the hash is the same', () => {
    expect(fouralinkKeepCustomJs(listView, detail).snapshot?.customJs).toBe(BLOCK)
  })
  it('drops it when the hash changed', () => {
    const other = link({ snapshot: snap({ customJs: null, customJsHash: 'b'.repeat(64) }) })
    expect(fouralinkKeepCustomJs(other, detail).snapshot?.customJs).toBeNull()
  })
  it('a view with its own text, a too-long one, or no previous view is returned as is', () => {
    const fresh = link({ snapshot: snap({ customJs: 'new' }) })
    expect(fouralinkKeepCustomJs(fresh, detail)).toBe(fresh)
    const long = link({ snapshot: snap({ customJs: null, customJsTooLong: true }) })
    expect(fouralinkKeepCustomJs(long, detail)).toBe(long)
    expect(fouralinkKeepCustomJs(listView, undefined)).toBe(listView)
  })
})

describe('fouralinkCanEditCustomJs (AC-38)', () => {
  it('ready and scriptPending with a known text (also empty), connected or loggingIn account', () => {
    expect(fouralinkCanEditCustomJs(link(), CONNECTED)).toBe(true)
    expect(fouralinkCanEditCustomJs(link({ state: 'scriptPending' }), { status: 'loggingIn' })).toBe(true)
    expect(fouralinkCanEditCustomJs(link({ snapshot: snap({ customJs: '', scripts: [] }) }), CONNECTED)).toBe(true)
    expect(fouralinkCanEditCustomJs(link(), null)).toBe(true) // account not read: the API decides
  })
  it('never for creating / failed / gone or without a linkId', () => {
    for (const state of ['creating', 'failed', 'gone'] as const) expect(fouralinkCanEditCustomJs(link({ state }), CONNECTED)).toBe(false)
    expect(fouralinkCanEditCustomJs(link({ linkId: null }), CONNECTED)).toBe(false)
  })
  it('not while a job is open, a failed job waits for its outcome, or a request is in flight', () => {
    for (const status of ['pending', 'waiting', 'active'] as const) expect(fouralinkCanEditCustomJs(link({ job: job(status) }), CONNECTED)).toBe(false)
    expect(fouralinkCanEditCustomJs(link({ job: job('failed'), lastError: null }), CONNECTED)).toBe(false)
    expect(fouralinkCanEditCustomJs(link({ job: job('failed'), lastError: { code: 'fouralinkCustomJsConflict', message: 'x', at: '2026-12-10T10:01:00.000Z' } }), CONNECTED)).toBe(true)
    expect(fouralinkCanEditCustomJs(link(), CONNECTED, true)).toBe(false)
  })
  it('not while the account is unusable', () => {
    for (const status of ['notConfigured', 'badCredentials', 'blocked'] as const) expect(fouralinkCanEditCustomJs(link(), { status })).toBe(false)
    expect(fouralinkCanEditCustomJs(link(), { status: 'error' })).toBe(true)
  })
  it('not for unknown, too long or not-loaded text, nor without a hash', () => {
    expect(fouralinkCanEditCustomJs(link({ snapshot: snap({ customJs: null, customJsHash: null }) }), CONNECTED)).toBe(false)
    expect(fouralinkCanEditCustomJs(link({ snapshot: snap({ customJs: null, customJsTooLong: true }) }), CONNECTED)).toBe(false)
    expect(fouralinkCanEditCustomJs(link({ snapshot: snap({ customJs: null }) }), CONNECTED)).toBe(false)
    expect(fouralinkCanEditCustomJs(link({ snapshot: snap({ customJsHash: null }) }), CONNECTED)).toBe(false)
    expect(fouralinkCanEditCustomJs(link({ snapshot: null }), CONNECTED)).toBe(false)
  })
})

describe('script list lines (spec A2 "UI")', () => {
  it('one text per kind', () => {
    expect(fouralinkScriptPieceText({ kind: 'apollo', src: null, lines: 7 })).toBe('ClickButton ของ Apollo')
    expect(fouralinkScriptPieceText({ kind: 'external', src: 'cdn.example.com/a.js', lines: 1 })).toBe('สคริปต์ภายนอก · cdn.example.com/a.js')
    expect(fouralinkScriptPieceText({ kind: 'inline', src: null, lines: 12 })).toBe('สคริปต์ในหน้า · 12 บรรทัด')
    expect(fouralinkScriptPieceText({ kind: 'other', src: null, lines: 2 })).toBe('โค้ดอื่น · 2 บรรทัด')
  })
  it('an unknown kind falls back to "โค้ดอื่น"', () => {
    expect(fouralinkScriptPieceText({ kind: 'style', src: null, lines: 3 })).toBe('โค้ดอื่น · 3 บรรทัด')
  })
})

describe('history lines (A2) and the fallback', () => {
  const at = '2026-12-10T10:00:00.000Z'
  it('customJsEdited with and without a marker change', () => {
    const by = { id: 'u1', name: 'mint' }
    expect(fouralinkEventText({ at, type: 'customJsEdited', detail: { by, charsBefore: 10, charsAfter: 20, scriptPresentBefore: true, scriptPresentAfter: true } }))
      .toBe('แก้ Custom JS โดย mint')
    expect(fouralinkEventText({ at, type: 'customJsEdited', detail: { by, scriptPresentBefore: true, scriptPresentAfter: false } }))
      .toBe('แก้ Custom JS โดย mint · เอาสคริปต์ ClickButton ออก')
    expect(fouralinkEventText({ at, type: 'customJsEdited', detail: { by, scriptPresentBefore: false, scriptPresentAfter: true } }))
      .toBe('แก้ Custom JS โดย mint · ใส่สคริปต์ ClickButton')
    expect(fouralinkEventText({ at, type: 'customJsEdited', detail: null })).toBe('แก้ Custom JS')
  })
  it('customJsChanged', () => {
    expect(fouralinkEventText({ at, type: 'customJsChanged', detail: { charsBefore: null, charsAfter: 5 } })).toBe('Custom JS ถูกแก้ใน 4alink')
  })
  it('an unknown type still prints the generic line', () => {
    expect(fouralinkEventText({ at, type: 'somethingNew', detail: {} })).toBe('มีการเปลี่ยนแปลง')
  })
})

describe('texts of the new codes', () => {
  it('conflict outcome, 409 reasons and the save job steps', () => {
    expect(fouralinkErrorText('fouralinkCustomJsConflict')).toBe('มีคนแก้ Custom JS ใน 4alink ระหว่างนั้น ระบบไม่ได้เขียนทับ และอ่านค่าล่าสุดมาให้แล้ว')
    expect(FOURALINK_CONFLICT_TEXT.staleSnapshot).toBe('โค้ดในระบบเปลี่ยนไปแล้ว กด \'อ่านค่าใหม่\' แล้วแก้อีกครั้ง')
    expect(FOURALINK_CONFLICT_TEXT.customJsUnavailable).toBeTruthy()
    expect(fouralinkJobProgressText(job('active'))).toBe('กำลังบันทึกลงช่อง Custom JS ใน 4alink')
    expect(fouralinkJobProgressText(job('active', 'fouralinkScriptRestore'))).toBe('กำลังวางสคริปต์')
  })
})
