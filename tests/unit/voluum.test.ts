/**
 * FEAT-110 — pure rules of `/voluum` (`app/utils/voluum.ts`): account statuses and lines, name rule (contract §4),
 * progress badge / entities / verify / next step (spec "Table"), readiness of a link, reason / job-code texts
 * (contract §4 table, §7), request failures, events, polling predicates.
 */
import { describe, expect, it } from 'vitest'
import type { TrackingSetView, VoluumAccountView, VoluumErrorCode, VoluumJobView } from '../../shared/types/voluum'
import {
  VOLUUM_CHECK_FAILED_TEXT,
  VOLUUM_CHECK_OUTCOME_WAIT_MS,
  VOLUUM_ERROR_FALLBACK,
  VOLUUM_ERROR_TEXT,
  VOLUUM_NAME_TEXT,
  voluumAccountActions,
  voluumAccountLine,
  voluumAccountNeedsPoll,
  voluumAccountShownError,
  voluumAccountStage,
  voluumAccountStatusColor,
  voluumAccountStatusText,
  voluumAccountWentBack,
  voluumCheckAwaitsOutcome,
  voluumCheckBasisNext,
  voluumCheckEnd,
  voluumCheckErrorIsNew,
  voluumCheckOutcomeWait,
  voluumCheckOwnError,
  voluumClickUrl,
  voluumCreateBlockedReason,
  voluumEntitiesLine,
  voluumErrorText,
  voluumEventText,
  voluumEventsNewestFirst,
  voluumFailure,
  voluumIdLast4,
  voluumJobIsOpen,
  voluumKeepEvents,
  voluumLanderName,
  voluumLinkDisplay,
  voluumLinkReadiness,
  voluumNameError,
  voluumNextStep,
  voluumNormalizeName,
  voluumNumberedReads,
  voluumProgressBadge,
  voluumReadinessText,
  voluumReasonText,
  voluumRequestOrder,
  voluumScriptText,
  voluumSetAnswerApplies,
  voluumSetAwaitsOutcome,
  voluumSetNeedsPoll,
  voluumSetOutcomeWait,
  voluumSetStage,
  voluumSetWentBack,
  voluumUsableLinkLabel,
  voluumVerifyState,
  voluumWorkspaceError
} from '../../app/utils/voluum'

function job(status: VoluumJobView['status'], step: string | null = null, type = 'voluumSetCreate'): VoluumJobView {
  return { id: 'j1', type, status, step, queuedAt: '2026-12-15T10:00:00.000Z', finishedAt: null }
}

function account(over: Partial<VoluumAccountView> = {}): VoluumAccountView {
  return {
    configured: true,
    status: 'connected',
    trackingEnabled: true,
    voluumWorkspace: 'Initial (default)',
    browserProfile: { id: 'p1', name: 'voluum-central-x7k2', runState: 'closed' },
    sessionCheckedAt: '2026-12-15T10:00:00.000Z',
    job: null,
    lastError: null,
    checkError: null,
    updatedAt: '2026-12-15T10:00:00.000Z',
    ...over
  }
}

function set(over: Partial<TrackingSetView> = {}): TrackingSetView {
  return {
    id: 's1',
    workspaceId: 'w1',
    workspaceName: 'Team A',
    createdBy: { id: 'a1', name: 'mint' },
    name: 'Winter 03',
    state: 'creating',
    link: { id: 'l1', alias: 'w8qz3', url: 'https://4alink.info/w8qz3', state: 'ready' },
    trackingDomain: 'dinallylimirect.com',
    clickUrl: 'https://dinallylimirect.com/click',
    voluumWorkspace: 'Initial (default)',
    trafficSource: { state: 'pending', voluumId: null, name: 'Winter 03', saveSentAt: null, createdAt: null },
    lander: { state: 'pending', voluumId: null, name: null, url: null, verify: { state: 'notRun', at: null }, scriptMatches: null, saveSentAt: null, createdAt: null },
    progress: { done: 0, total: 2 },
    canDelete: false,
    job: job('pending', 'queued'),
    lastError: null,
    events: [],
    createdAt: '2026-12-15T10:00:00.000Z',
    updatedAt: '2026-12-15T10:00:00.000Z',
    ...over
  }
}

function fetchError(status: number, data: unknown) {
  return { response: { status }, statusCode: status, data } as unknown
}

describe('account strip (spec table, AC-31)', () => {
  it('badge texts and colours of the five statuses', () => {
    expect(voluumAccountStatusText('notConfigured')).toBe('ยังไม่ได้ตั้งค่า')
    expect(voluumAccountStatusText('needsLogin')).toBe('ต้องเข้าสู่ระบบ')
    expect(voluumAccountStatusText('checking')).toBe('กำลังตรวจ')
    expect(voluumAccountStatusText('connected')).toBe('เชื่อมต่ออยู่')
    expect(voluumAccountStatusText('error')).toBe('ตรวจไม่สำเร็จ')
    expect(voluumAccountStatusColor('notConfigured')).toBe('neutral')
    expect(voluumAccountStatusColor('needsLogin')).toBe('warning')
    expect(voluumAccountStatusColor('checking')).toBe('info')
    expect(voluumAccountStatusColor('connected')).toBe('success')
    expect(voluumAccountStatusColor('error')).toBe('error')
    expect(voluumAccountStatusColor('somethingNew')).toBe('neutral')
  })

  it('lines per status', () => {
    expect(voluumAccountLine(account({ status: 'notConfigured', configured: false }))).toBe('ยังไม่มีเบราว์เซอร์กลางของ Voluum')
    expect(voluumAccountLine(account({ status: 'needsLogin' })))
      .toBe('เปิดโปรไฟล์ voluum-central-x7k2 ใน AdsPower ของคุณ แล้วเข้าสู่ระบบ panel.voluum.com จากนั้นปิดโปรไฟล์และกด “ตรวจ session”')
    expect(voluumAccountLine(account({ status: 'checking', job: job('active', 'checkingSession', 'voluumSessionCheck') }))).toBe('กำลังตรวจ session')
    expect(voluumAccountLine(account({ status: 'checking', job: job('pending', 'queued', 'voluumSessionCheck') }))).toBe('รอคิว')
    expect(voluumAccountLine(account())).toMatch(/^บัญชีกลาง Voluum · workspace Initial \(default\) · ตรวจล่าสุด /)
    expect(voluumAccountLine(account({ status: 'error', lastError: { code: 'voluumPageChanged', message: 'session gate: x', at: 'x' } })))
      .toBe('หน้า Voluum ไม่ตรงกับที่ระบบรู้จัก (session gate: x)')
  })

  it('GOD actions: setup only when not configured, none while checking', () => {
    expect(voluumAccountActions('notConfigured')).toEqual(['setup'])
    expect(voluumAccountActions('needsLogin')).toEqual(['check', 'edit'])
    expect(voluumAccountActions('connected')).toEqual(['check', 'edit'])
    expect(voluumAccountActions('error')).toEqual(['check', 'edit'])
    expect(voluumAccountActions('checking')).toEqual([])
  })

  it('create is blocked unless connected; an unread account does not block', () => {
    expect(voluumCreateBlockedReason(null)).toBeNull()
    expect(voluumCreateBlockedReason({ status: 'connected' })).toBeNull()
    expect(voluumCreateBlockedReason({ status: 'needsLogin' })).toBe('บัญชี Voluum ยังไม่พร้อม — ต้องเข้าสู่ระบบ')
    expect(voluumCreateBlockedReason({ status: 'notConfigured' })).toBe('บัญชี Voluum ยังไม่พร้อม — ยังไม่ได้ตั้งค่า')
  })

  it('account poll while checking or the job is open', () => {
    expect(voluumAccountNeedsPoll({ status: 'checking', job: null })).toBe(true)
    expect(voluumAccountNeedsPoll({ status: 'connected', job: job('active', null, 'voluumSessionCheck') })).toBe(true)
    expect(voluumAccountNeedsPoll({ status: 'connected', job: job('completed', 'done', 'voluumSessionCheck') })).toBe(false)
  })
})

describe('set name (contract §4)', () => {
  it('normalises: trim + single inner spaces', () => {
    expect(voluumNormalizeName('  Winter   03  ')).toBe('Winter 03')
    expect(voluumNormalizeName(null)).toBe('')
  })
  it('accepts letters, digits, Thai, space and _ . ( ) -', () => {
    expect(voluumNameError('Winter 03')).toBeNull()
    expect(voluumNameError('ชุด ทดสอบ_1.(a)-b')).toBeNull()
    expect(voluumNameError('a'.repeat(60))).toBeNull()
    expect(voluumNameError(`  ${'a'.repeat(60)}  `)).toBeNull()
  })
  it('refuses empty, too long, other characters and a leading / trailing dash', () => {
    expect(voluumNameError('')).toBe(VOLUUM_NAME_TEXT.required)
    expect(voluumNameError('   ')).toBe(VOLUUM_NAME_TEXT.required)
    expect(voluumNameError('a'.repeat(61))).toBe(VOLUUM_NAME_TEXT.tooLong)
    expect(voluumNameError('Winter/03')).toBe(VOLUUM_NAME_TEXT.chars)
    expect(voluumNameError('Winter, 03')).toBe(VOLUUM_NAME_TEXT.chars)
    expect(voluumNameError('emoji 🙂')).toBe(VOLUUM_NAME_TEXT.chars)
    expect(voluumNameError('tab\there')).toBe(VOLUUM_NAME_TEXT.chars)
    expect(voluumNameError('-Winter')).toBe(VOLUUM_NAME_TEXT.dash)
    expect(voluumNameError('Winter -')).toBe(VOLUUM_NAME_TEXT.dash)
  })
  it('lander full name', () => {
    expect(voluumLanderName('Winter 03')).toBe('Global - Winter 03')
  })
  it('account workspace rule (1..80, no control characters)', () => {
    expect(voluumWorkspaceError('Initial (default)')).toBeNull()
    expect(voluumWorkspaceError('  ')).not.toBeNull()
    expect(voluumWorkspaceError('a'.repeat(81))).not.toBeNull()
    expect(voluumWorkspaceError('a\u0007b')).not.toBeNull()
  })
})

describe('table column "สร้างใน Voluum" and friends (spec "Table", AC-34)', () => {
  it('landerReady → ครบ 2 / 2 green, source · lander', () => {
    const s = set({
      state: 'landerReady',
      progress: { done: 2, total: 2 },
      trafficSource: { state: 'created', voluumId: '0b7c5612', name: 'Winter 03', saveSentAt: 'x', createdAt: 'x' },
      lander: { state: 'created', voluumId: '9a1f6bb3', name: 'Global - Winter 03', url: 'u', verify: { state: 'passed', at: 'x' }, scriptMatches: true, saveSentAt: 'x', createdAt: 'x' },
      job: job('completed', 'done')
    })
    expect(voluumProgressBadge(s)).toMatchObject({ kind: 'done', color: 'success', text: 'ครบ 2 / 2' })
    expect(voluumEntitiesLine(s)).toBe('source · lander')
    expect(voluumVerifyState(s)).toBe('passed')
    expect(voluumNextStep(s.state)).toBe('waitF3')
  })

  it('creating → amber "ขั้น n / 2 · <step>"', () => {
    expect(voluumProgressBadge(set({ job: job('pending', 'queued') })).text).toBe('ขั้น 1 / 2 · รอคิว')
    expect(voluumProgressBadge(set({ job: job('active', 'creatingTrafficSource') })).text).toBe('ขั้น 1 / 2 · สร้าง traffic source')
    expect(voluumProgressBadge(set({ job: job('active', 'verifyingLander') })).text).toBe('ขั้น 2 / 2 · Verify lander')
    const tsDone = set({ job: job('active', 'checkingSession'), trafficSource: { state: 'created', voluumId: 'x', name: 'n', saveSentAt: 'x', createdAt: 'x' }, progress: { done: 1, total: 2 } })
    expect(voluumProgressBadge(tsDone)).toMatchObject({ kind: 'running', color: 'warning', text: 'ขั้น 2 / 2 · กำลังตรวจ session' })
    expect(voluumEntitiesLine(tsDone)).toBe('source มีแล้ว')
    expect(voluumNextStep('creating')).toBe('none')
  })

  it('failed → red "ค้างที่ขั้น n / 2", resume', () => {
    expect(voluumProgressBadge(set({ state: 'failed', job: job('failed', 'creatingTrafficSource') }))).toMatchObject({ kind: 'stopped', color: 'error', text: 'ค้างที่ขั้น 1 / 2' })
    const landerStop = set({
      state: 'failed',
      job: job('failed', 'verifyingLander'),
      trafficSource: { state: 'created', voluumId: 'x', name: 'n', saveSentAt: 'x', createdAt: 'x' },
      lander: { state: 'pending', voluumId: null, name: null, url: null, verify: { state: 'failed', at: 'x' }, scriptMatches: true, saveSentAt: null, createdAt: null }
    })
    expect(voluumProgressBadge(landerStop).text).toBe('ค้างที่ขั้น 2 / 2')
    expect(voluumVerifyState(landerStop)).toBe('failed')
    expect(voluumNextStep('failed')).toBe('resume')
    expect(voluumEntitiesLine(set({ state: 'failed' }))).toBe('ยังไม่มีใน Voluum')
    expect(voluumEntitiesLine(set({ trafficSource: { state: 'mismatch', voluumId: 'x', name: 'n', saveSentAt: 'x', createdAt: 'x' } }))).toBe('source (ค่าไม่ตรง) มีแล้ว')
  })

  it('verify / script / id texts', () => {
    expect(voluumVerifyState(set())).toBe('notRun')
    expect(voluumScriptText(true)).toBe('ตรงกับแม่แบบ')
    expect(voluumScriptText(false)).toBe('ไม่ตรง')
    expect(voluumScriptText(null)).toBe('–')
    expect(voluumIdLast4('0b7c55555612')).toBe('…5612')
    expect(voluumIdLast4(null)).toBe('—')
  })

  it('link display and click URL', () => {
    expect(voluumLinkDisplay({ url: 'https://4alink.info/w8qz3', alias: 'w8qz3' })).toBe('4alink.info/w8qz3')
    expect(voluumLinkDisplay({ url: null, alias: 'abc' })).toBe('4alink.info/abc')
    expect(voluumLinkDisplay(null)).toBe('—')
    expect(voluumClickUrl({ clickUrl: null, trackingDomain: 'a.example.com' })).toBe('https://a.example.com/click')
    expect(voluumClickUrl({ clickUrl: 'https://b.example.com/click', trackingDomain: 'a.example.com' })).toBe('https://b.example.com/click')
    expect(voluumUsableLinkLabel({ url: 'https://4alink.info/w8qz3', alias: 'w8qz3', workspaceName: 'Team B', workspaceId: 'w2' })).toBe('4alink.info/w8qz3 · Team B')
  })
})

describe('link readiness in the create modal (AC-32)', () => {
  const base = { voluumScriptState: 'placed', clickButtons: 1, usable: true, reason: null }
  it('ready', () => {
    expect(voluumLinkReadiness(base)).toBe('ready')
    expect(voluumReadinessText('ready')).toBe('ปุ่มและสคริปต์พร้อมแล้ว')
  })
  it('script not placed first, then no /click button (API order)', () => {
    expect(voluumLinkReadiness({ ...base, voluumScriptState: 'absent', clickButtons: 0 })).toBe('voluumScriptNotPlaced')
    expect(voluumLinkReadiness({ ...base, clickButtons: 0 })).toBe('noClickButton')
    expect(voluumLinkReadiness({ ...base, clickButtons: null })).toBe('noClickButton')
    expect(voluumReadinessText('noClickButton')).toBe('ลิงก์นี้ยังไม่มีปุ่มที่วิ่งผ่าน /click — เพิ่มปุ่มใน 4alink แล้วกดอ่านลิงก์ใหม่')
    expect(voluumReadinessText('voluumScriptNotPlaced')).toBe('สคริปต์ Voluum ของลิงก์นี้ไม่อยู่ในสถานะวางแล้ว')
  })
  it('the API\'s usable: false wins over a snapshot that looks fine', () => {
    expect(voluumLinkReadiness({ ...base, usable: false, reason: 'noClickButton' })).toBe('noClickButton')
    expect(voluumLinkReadiness({ ...base, usable: false, reason: 'voluumScriptNotPlaced' })).toBe('voluumScriptNotPlaced')
  })
})

describe('refusal texts (contract §4 table, AC-33)', () => {
  it('every reason of the table', () => {
    expect(voluumReasonText('trackingDisabled')).toBe('ยังไม่ได้เปิดใช้ tracking domain ใน Settings')
    expect(voluumReasonText('accountNotReady', { status: 'needsLogin' })).toBe('บัญชี Voluum ยังไม่พร้อม — ต้องเข้าสู่ระบบ')
    expect(voluumReasonText('notConfigured')).toBe('ยังไม่ได้ตั้งค่าบัญชี Voluum')
    expect(voluumReasonText('profileMissing')).toBe('ไม่พบเบราว์เซอร์กลางของ Voluum — ให้ GOD ตั้งค่าบัญชี Voluum ใหม่')
    expect(voluumReasonText('profileProvisionFailed')).toBe('สร้างเบราว์เซอร์กลางของ Voluum ไม่สำเร็จ')
    expect(voluumReasonText('voluumTemplateMissing')).toBe('ยังไม่ได้บันทึกสคริปต์ Voluum ใน Settings')
    expect(voluumReasonText('linkNotReady')).toBe('ลิงก์ 4alink นี้ยังไม่พร้อมใช้งาน')
    expect(voluumReasonText('noTrackingDomain')).toBe('ลิงก์นี้ไม่มี tracking domain (ลิงก์รุ่นเก่า)')
    expect(voluumReasonText('voluumScriptNotPlaced')).toBe('สคริปต์ Voluum ของลิงก์นี้ไม่อยู่ในสถานะวางแล้ว')
    expect(voluumReasonText('noClickButton')).toBe('ลิงก์นี้ยังไม่มีปุ่มที่วิ่งผ่าน /click — เพิ่มปุ่มใน 4alink แล้วกดอ่านลิงก์ใหม่')
    expect(voluumReasonText('linkHasSet')).toBe('ลิงก์นี้มีชุด Voluum อยู่แล้ว')
    expect(voluumReasonText('nameTaken')).toBe('มีชุดชื่อนี้อยู่แล้ว')
    expect(voluumReasonText('jobInProgress')).toBe('มีงานกำลังทำอยู่ รอให้เสร็จก่อน')
    expect(voluumReasonText('invalidState')).toBe('ทำรายการนี้ในสถานะปัจจุบันไม่ได้')
    expect(voluumReasonText('voluumEntitiesExist')).toBe('ชุดนี้มีของที่สร้างใน Voluum แล้ว ลบแถวไม่ได้ — กด “ทำต่อ” แทน')
  })

  it('voluumFailure: 409 reason, 502, 404, 400, fallback', () => {
    const conflict = voluumFailure(fetchError(409, { error: 'conflict', reason: 'accountNotReady', status: 'error' }), 'x')
    expect(conflict).toMatchObject({ status: 409, code: 'accountNotReady', message: 'บัญชี Voluum ยังไม่พร้อม — ตรวจไม่สำเร็จ' })
    expect(voluumFailure(fetchError(409, { error: 'conflict', reason: 'nameTaken' }), 'x').message).toBe('มีชุดชื่อนี้อยู่แล้ว')
    expect(voluumFailure(fetchError(502, { error: 'profileProvisionFailed' }), 'x')).toMatchObject({ code: 'profileProvisionFailed', message: 'สร้างเบราว์เซอร์กลางของ Voluum ไม่สำเร็จ' })
    expect(voluumFailure(fetchError(404, { error: 'notFound' }), 'x').status).toBe(404)
    expect(voluumFailure(fetchError(400, { error: 'validation', issues: [] }), 'x').code).toBe('validation')
    expect(voluumFailure(new Error('network'), 'fallback').message).toBe('fallback')
  })
})

describe('job error texts (contract §7)', () => {
  it('session expired names the profile; quota text', () => {
    expect(voluumErrorText({ code: 'voluumSessionExpired' }, { profileName: 'voluum-central-x7k2' }))
      .toBe('session ของ Voluum หมดอายุ — ให้คนเปิดโปรไฟล์ voluum-central-x7k2 แล้วเข้าสู่ระบบ Voluum จากนั้นกด “ตรวจ session” และ “ทำต่อ”')
    expect(voluumErrorText({ code: 'voluumQuotaExceeded' })).toBe('traffic source ของบัญชี Voluum เต็มโควตา (150) — ต้องให้เจ้าของบัญชีคืนโควตาก่อน')
  })
  it('placeholders and the other codes', () => {
    expect(voluumErrorText({ code: 'voluumWorkspaceNotAvailable' }, { voluumWorkspace: 'Initial (default)' })).toBe('ไม่พบ workspace Initial (default) ใน Voluum')
    expect(voluumErrorText({ code: 'voluumLanderVerifyFailed' })).toBe('Verify lander ไม่ผ่าน — หน้า 4alink ไม่มีปุ่มที่วิ่งผ่าน /click')
    expect(voluumErrorText({ code: 'voluumReadbackMismatch' })).toBe('ค่าที่ Voluum บันทึกไม่ตรงกับที่กรอก — ให้คนแก้ใน Voluum แล้วกด “ทำต่อ”')
    expect(voluumErrorText({ code: 'voluumEntityMissing' })).toBe('ไม่พบรายการนี้ใน Voluum แล้ว กด "ทำต่อ" เพื่อสร้างใหม่ หรือลบชุดนี้')
    expect(voluumErrorText({ code: 'workerLost' })).toBe('งานถูกหยุดกลางทาง กด "ทำต่อ" เพื่อทำอีกครั้ง')
    expect(voluumErrorText({ code: 'cancelled' })).toBe('ยกเลิกแล้ว')
    expect(voluumErrorText({ code: 'somethingNew' })).toBe('ทำงานกับ Voluum ไม่สำเร็จ')
    expect(voluumErrorText(null)).toBe('ทำงานกับ Voluum ไม่สำเร็จ')
  })
})

/**
 * T20 — one test per code the API emits: `VOLUUM_ERROR_CODES` of `apollo-api/src/voluum/voluum-errors.ts` (copied
 * here, read-only reference) + `unknown` (`VoluumFlowError('unknown')`, outcome fallback) + `forceClose` (cancel reason
 * written as the job's `error`). Texts: contract §7, v1.2 R5.
 */
const API_VOLUUM_ERROR_CODES = [
  'voluumSessionExpired', 'voluumPageChanged', 'voluumGuardBlocked', 'voluumLinkNotReady', 'voluumTemplateMissing',
  'voluumNameTaken', 'voluumDuplicateName', 'voluumWorkspaceNotAvailable', 'voluumFormMismatch', 'voluumQuotaExceeded',
  'voluumSaveFailed', 'voluumReadbackMismatch', 'voluumEntityMissing', 'voluumDomainNotAvailable', 'voluumClickUrlMismatch', 'voluumScriptMismatch',
  'voluumLanderVerifyFailed', 'voluumVerifyTimeout', 'voluumTimeout', 'voluumQueueTimeout', 'profileProvisionFailed',
  'workerLost', 'claimLost', 'browserUnreachable', 'profileBusy', 'cancelled'
] as const
const STOPPED = 'งานถูกหยุดกลางทาง กด "ทำต่อ" เพื่อทำอีกครั้ง'
const EXPECTED_ERROR_TEXT: Record<VoluumErrorCode, string> = {
  voluumSessionExpired: 'session ของ Voluum หมดอายุ — ให้คนเปิดโปรไฟล์ voluum-central-x7k2 แล้วเข้าสู่ระบบ Voluum จากนั้นกด “ตรวจ session” และ “ทำต่อ”',
  voluumPageChanged: 'หน้า Voluum ไม่ตรงกับที่ระบบรู้จัก (locator ts.form missing)',
  voluumGuardBlocked: 'ระบบหยุดเพราะหน้า Voluum พยายามทำสิ่งที่ไม่อนุญาต',
  voluumLinkNotReady: 'ลิงก์ 4alink ของชุดนี้ไม่พร้อม (สถานะ / โดเมนเปลี่ยน)',
  voluumTemplateMissing: 'ยังไม่ได้บันทึกสคริปต์ Voluum ใน Settings',
  voluumNameTaken: 'มีรายการชื่อนี้อยู่ใน Voluum แล้ว (ไม่ใช่ของชุดนี้)',
  voluumDuplicateName: 'พบรายการชื่อซ้ำใน Voluum มากกว่าหนึ่งตัว ต้องให้คนตรวจ',
  voluumWorkspaceNotAvailable: 'ไม่พบ workspace Initial (default) ใน Voluum',
  voluumFormMismatch: 'ค่าที่กรอกในฟอร์ม Voluum ไม่ตรงกับที่ตั้งใจ ยังไม่ได้บันทึก',
  voluumQuotaExceeded: 'traffic source ของบัญชี Voluum เต็มโควตา (150) — ต้องให้เจ้าของบัญชีคืนโควตาก่อน',
  voluumSaveFailed: 'บันทึกใน Voluum ไม่สำเร็จ — กด “ทำต่อ” เพื่อตรวจและทำต่อ',
  voluumReadbackMismatch: 'ค่าที่ Voluum บันทึกไม่ตรงกับที่กรอก — ให้คนแก้ใน Voluum แล้วกด “ทำต่อ”',
  voluumEntityMissing: 'ไม่พบรายการนี้ใน Voluum แล้ว กด "ทำต่อ" เพื่อสร้างใหม่ หรือลบชุดนี้',
  voluumDomainNotAvailable: 'tracking domain ของชุดเลือกไม่ได้ใน workspace นี้ของ Voluum',
  voluumClickUrlMismatch: 'Click URL ที่ Voluum แสดงไม่ตรงกับโดเมนของชุด',
  voluumScriptMismatch: 'สคริปต์ที่ Voluum แสดงไม่ตรงกับแม่แบบใน Settings',
  voluumLanderVerifyFailed: 'Verify lander ไม่ผ่าน — หน้า 4alink ไม่มีปุ่มที่วิ่งผ่าน /click',
  voluumVerifyTimeout: 'Verify lander ไม่ตอบภายในเวลา',
  voluumTimeout: 'งานใช้เวลานานเกินกำหนด',
  voluumQueueTimeout: 'รอคิวนานเกินกำหนด',
  profileProvisionFailed: 'สร้างเบราว์เซอร์กลางไม่สำเร็จ',
  workerLost: STOPPED,
  claimLost: STOPPED,
  browserUnreachable: 'เปิดเบราว์เซอร์ของโปรไฟล์กลางไม่ได้ ลองใหม่อีกครั้ง',
  profileBusy: 'โปรไฟล์กลางของ Voluum กำลังถูกใช้งานอยู่ รอสักครู่แล้วลองใหม่',
  cancelled: 'ยกเลิกแล้ว',
  forceClose: STOPPED,
  unknown: 'ทำงานกับ Voluum ไม่สำเร็จ'
}

describe('job error texts — every code the API emits (contract §7 + v1.2 R5, T20)', () => {
  const ctx = { profileName: 'voluum-central-x7k2', voluumWorkspace: 'Initial (default)' }
  it('the BO table covers exactly the API codes + unknown + forceClose', () => {
    expect(Object.keys(VOLUUM_ERROR_TEXT).sort()).toEqual([...API_VOLUUM_ERROR_CODES, 'unknown', 'forceClose'].sort())
    expect(Object.keys(EXPECTED_ERROR_TEXT).sort()).toEqual(Object.keys(VOLUUM_ERROR_TEXT).sort())
  })
  for (const code of [...API_VOLUUM_ERROR_CODES, 'forceClose', 'unknown'] as const) {
    it(`${code}`, () => {
      expect(voluumErrorText({ code, message: 'locator ts.form missing' }, ctx)).toBe(EXPECTED_ERROR_TEXT[code])
    })
  }
  it('R5 texts are not the fallback (except unknown)', () => {
    for (const code of ['profileBusy', 'browserUnreachable', 'claimLost', 'workerLost', 'forceClose'] as const) {
      expect(voluumErrorText({ code })).not.toBe(VOLUUM_ERROR_FALLBACK)
    }
    expect(voluumErrorText({ code: 'unknown' })).toBe(VOLUUM_ERROR_FALLBACK)
  })
  it('an event `failed` of each R5 code reads the same text', () => {
    expect(voluumEventText({ at: '2026-12-17T00:00:00.000Z', type: 'failed', detail: { code: 'profileBusy' } }))
      .toBe('งานไม่สำเร็จ: โปรไฟล์กลางของ Voluum กำลังถูกใช้งานอยู่ รอสักครู่แล้วลองใหม่')
    expect(voluumEventText({ at: '2026-12-17T00:00:00.000Z', type: 'failed', detail: { code: 'claimLost' } })).toBe(`งานไม่สำเร็จ: ${STOPPED}`)
  })
  it('a code the BO does not know keeps the §4 reason text, else the fallback', () => {
    expect(voluumErrorText({ code: 'trackingDisabled' })).toBe('ยังไม่ได้เปิดใช้ tracking domain ใน Settings')
    expect(voluumErrorText({ code: 'superseded' })).toBe(VOLUUM_ERROR_FALLBACK)
    expect(voluumErrorText({ code: 'toString' })).toBe(VOLUUM_ERROR_FALLBACK) // not Object.prototype
    expect(voluumReasonText('constructor')).toBe('ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง')
  })
})

describe('account strip and the two error fields (T22 item 2, T24 / contract v1.4 R13: the status alone picks the line)', () => {
  const busy = { code: 'profileBusy', message: 'x', at: '2026-12-17T10:00:05.000Z' }
  const gate = { code: 'voluumPageChanged', message: 'session gate', at: '2026-12-16T09:00:00.000Z' }
  it('`lastError` is shown only while the status is `error`', () => {
    expect(voluumAccountShownError(account({ status: 'error', lastError: busy }))).toEqual(busy)
    expect(voluumAccountShownError(account({ status: 'error', lastError: null }))).toBeNull()
    for (const status of ['connected', 'needsLogin', 'checking', 'notConfigured']) {
      expect(voluumAccountShownError(account({ status, lastError: busy })), status).toBeNull()
    }
    expect(voluumAccountShownError(null)).toBeNull()
  })
  it('R13: `checkError` is never the strip\'s error — a `connected` / `needsLogin` account keeps its own line, an `error` account keeps the reason of its `error`', () => {
    for (const status of ['connected', 'needsLogin', 'checking', 'notConfigured', 'error']) {
      expect(voluumAccountShownError(account({ status, checkError: busy })), status).toBeNull()
    }
    expect(voluumAccountLine(account({ checkError: busy }))).toBe(voluumAccountLine(account()))
    expect(voluumAccountLine(account({ checkError: busy }))).toMatch(/^บัญชีกลาง Voluum · workspace Initial \(default\) · ตรวจล่าสุด /)
    expect(voluumAccountLine(account({ status: 'needsLogin', checkError: busy }))).toBe(voluumAccountLine(account({ status: 'needsLogin' })))
    expect(voluumCreateBlockedReason(account({ checkError: busy })), 'create is decided by the status').toBeNull()
    // the review's case: an account already in `error`, then a check that never read the panel
    const standing = account({ status: 'error', lastError: gate, checkError: busy })
    expect(voluumAccountShownError(standing)).toEqual(gate)
    expect(voluumAccountLine(standing)).toBe('หน้า Voluum ไม่ตรงกับที่ระบบรู้จัก (session gate)')
  })
  it('a `connected` / `needsLogin` account that carries a `lastError` keeps its own line too (the status rule; v1.3 wrote one there)', () => {
    expect(voluumAccountLine(account({ lastError: busy }))).toBe(voluumAccountLine(account()))
    expect(voluumAccountLine(account({ status: 'needsLogin', lastError: busy }))).toBe(voluumAccountLine(account({ status: 'needsLogin' })))
    expect(voluumAccountStatusColor('connected')).toBe('success')
    expect(voluumCreateBlockedReason(account({ lastError: busy })), 'create is decided by the status').toBeNull()
    expect(voluumAccountLine(account({ status: 'error', lastError: busy }))).toBe('โปรไฟล์กลางของ Voluum กำลังถูกใช้งานอยู่ รอสักครู่แล้วลองใหม่')
  })
})

describe('session check end toast (v1.4 R13 `checkError` / R5 texts — the job says how it ended, no time is compared; T22, T24)', () => {
  const Q = '2026-12-17T10:00:00.000Z'
  const J = (status: VoluumJobView['status']) => ({ ...job(status, 'done', 'voluumSessionCheck'), id: 'c1', queuedAt: Q })
  const open = account({ status: 'checking', job: J('active') })
  /** the check began on an account without a `lastError`; the API cleared `checkError` when it accepted the check */
  const basis = voluumCheckBasisNext(null, open)
  const BUSY = 'โปรไฟล์กลางของ Voluum กำลังถูกใช้งานอยู่ รอสักครู่แล้วลองใหม่'
  const gate = { code: 'voluumPageChanged', message: 'gate', at: '2026-12-16T09:00:00.000Z' }

  it('job completed + connected → success', () => {
    expect(voluumCheckEnd(account({ job: J('completed') }), basis)).toEqual({ ok: true, title: 'เชื่อมต่อ Voluum แล้ว', description: 'workspace Initial (default)' })
  })
  it('R13: job failed without a verdict, status left `connected` → error with the text of `checkError.code` (R5); `lastError` stays null', () => {
    const end = voluumCheckEnd(account({ job: J('failed'), checkError: { code: 'profileBusy', message: 'x', at: '2026-12-17T10:00:05.000Z' } }), basis)
    expect(end).toEqual({ ok: false, title: 'ตรวจ session ไม่ผ่าน', description: BUSY })
  })
  it('R13 (the review\'s case): the account was already `error` — the toast says the check\'s `checkError`, not the standing `lastError`', () => {
    const began = voluumCheckBasisNext(null, account({ status: 'checking', job: J('active'), lastError: gate }))
    const view = account({ status: 'error', job: J('failed'), lastError: gate, checkError: { code: 'profileBusy', message: 'x', at: Q } })
    expect(voluumCheckEnd(view, began).description).toBe(BUSY)
    expect(voluumAccountShownError(view), 'the strip keeps the reason of the standing status').toEqual(gate)
  })
  it('… whatever `checkError.at` says against `job.queuedAt` (two hosts): before it, equal, after it, unparsable', () => {
    for (const at of ['2026-12-17T09:59:57.000Z', Q, '2026-12-17T10:00:03.000Z', 'x']) {
      const end = voluumCheckEnd(account({ job: J('failed'), checkError: { code: 'profileBusy', message: 'x', at } }), basis)
      expect(end.description, at).toBe(BUSY)
    }
  })
  it('every code of a check that never read the panel has its own text; `unknown` → the fallback; nothing written → the generic line', () => {
    const text = (code: string) => voluumCheckEnd(account({ job: J('failed'), checkError: { code, message: 'x', at: Q } }), basis).description
    expect(text('browserUnreachable')).toBe('เปิดเบราว์เซอร์ของโปรไฟล์กลางไม่ได้ ลองใหม่อีกครั้ง')
    expect(text('workerLost')).toBe('งานถูกหยุดกลางทาง กด "ทำต่อ" เพื่อทำอีกครั้ง')
    expect(text('claimLost')).toBe('งานถูกหยุดกลางทาง กด "ทำต่อ" เพื่อทำอีกครั้ง')
    expect(text('forceClose')).toBe('งานถูกหยุดกลางทาง กด "ทำต่อ" เพื่อทำอีกครั้ง')
    expect(text('voluumQueueTimeout')).toBe('รอคิวนานเกินกำหนด')
    expect(text('voluumTimeout')).toBe('งานใช้เวลานานเกินกำหนด')
    expect(text('unknown')).toBe(VOLUUM_ERROR_FALLBACK)
    expect(voluumCheckEnd(account({ job: J('failed') }), basis).description).toBe(VOLUUM_CHECK_FAILED_TEXT)
    expect(VOLUUM_CHECK_FAILED_TEXT).toBe('ตรวจ session ไม่สำเร็จ ลองใหม่อีกครั้ง')
  })
  it('T30: a failed check job with a `checkError` in the view is this check\'s whatever its code or `at` (the API clears the field in the update that binds the job: no earlier check\'s can be there)', () => {
    for (const at of ['2026-12-16T10:00:00.000Z', Q, '2026-12-18T10:00:00.000Z']) {
      expect(voluumCheckEnd(account({ job: J('failed'), checkError: { code: 'browserUnreachable', message: 'x', at } }), basis).description).toBe('เปิดเบราว์เซอร์ของโปรไฟล์กลางไม่ได้ ลองใหม่อีกครั้ง')
    }
  })
  it('job failed and the check was never seen open here (no basis): a `checkError` that is there is this check\'s (the API cleared it at the accept); generic without any error', () => {
    expect(voluumCheckEnd(account({ job: J('failed'), checkError: { code: 'profileBusy', message: 'x', at: Q } })).description).toBe(BUSY)
    expect(voluumCheckEnd(account({ job: J('failed') }), null).description).toBe(VOLUUM_CHECK_FAILED_TEXT)
  })
  it('a check that ended WITH a verdict writes no `checkError`: the `lastError` it wrote with the status says why', () => {
    const expired = voluumCheckEnd(account({ status: 'needsLogin', job: J('failed'), lastError: { code: 'voluumSessionExpired', message: 'x', at: Q } }), basis)
    expect(expired.description).toContain('ให้คนเปิดโปรไฟล์ voluum-central-x7k2 แล้วเข้าสู่ระบบ Voluum')
    expect(voluumCheckEnd(account({ status: 'error', job: J('failed'), lastError: gate }), basis).description).toBe('หน้า Voluum ไม่ตรงกับที่ระบบรู้จัก (gate)')
    // the same verdict again on an account that already carried it: rewritten by this check (another `at`)
    const began = voluumCheckBasisNext(null, account({ status: 'checking', job: J('active'), lastError: gate }))
    expect(voluumCheckEnd(account({ status: 'error', job: J('failed'), lastError: { ...gate, at: '2026-12-17T10:00:09.000Z' } }), began).description)
      .toBe('หน้า Voluum ไม่ตรงกับที่ระบบรู้จัก (gate)')
    // nothing of this check in the view (neither field moved): the generic line, never the standing error
    expect(voluumCheckEnd(account({ status: 'error', job: J('failed'), lastError: gate }), began))
      .toEqual({ ok: false, title: 'ตรวจ session ไม่ผ่าน', description: VOLUUM_CHECK_FAILED_TEXT })
    // never seen open: nothing tells this check's `lastError` from a standing one → the generic line (T30)
    expect(voluumCheckEnd(account({ status: 'error', job: J('failed'), lastError: gate })).description).toBe(VOLUUM_CHECK_FAILED_TEXT)
  })
  it('T30: a `lastError` another job (a set on the same profile) wrote while the check was still open is not the check\'s reason', () => {
    const began = voluumCheckBasisNext(null, account({ status: 'checking', job: J('active'), lastError: gate }))
    const setsError = { code: 'voluumSessionExpired', message: 'set', at: '2026-12-17T10:00:03.000Z' }
    // a later stored view still shows the check open, with the set job's write → the baseline moves
    const queued = voluumCheckBasisNext(began, account({ status: 'checking', job: J('active'), lastError: setsError }))
    expect(voluumCheckEnd(account({ status: 'needsLogin', job: J('failed'), lastError: setsError }), queued).description).toBe(VOLUUM_CHECK_FAILED_TEXT)
    expect(voluumCheckEnd(account({ status: 'needsLogin', job: J('failed'), lastError: setsError, checkError: { code: 'profileBusy', message: 'x', at: Q } }), queued).description).toBe(BUSY)
    // a write after the check's last open view (its own verdict) is still said
    expect(voluumCheckEnd(account({ status: 'error', job: J('failed'), lastError: gate }), queued).description).toBe('หน้า Voluum ไม่ตรงกับที่ระบบรู้จัก (gate)')
  })
  it('an API without `checkError` (v1.3: the check\'s reason written into `lastError`) still gets its reason said', () => {
    const legacy = (o: Partial<VoluumAccountView>) => ({ ...account(o), checkError: undefined }) as unknown as VoluumAccountView
    const began = voluumCheckBasisNext(null, legacy({ status: 'checking', job: J('active') }))
    expect(began).toEqual({ jobId: 'c1', lastError: '' })
    expect(voluumCheckEnd(legacy({ job: J('failed'), lastError: { code: 'profileBusy', message: 'x', at: Q } }), began).description).toBe(BUSY)
  })
  it('a cancelled check writes nothing → the generic line, also when the view carries an earlier error in either field', () => {
    expect(voluumCheckEnd(account({ job: J('cancelled') }), basis).description).toBe(VOLUUM_CHECK_FAILED_TEXT)
    expect(voluumCheckEnd(account({ status: 'error', job: J('cancelled'), lastError: gate }), basis).description).toBe(VOLUUM_CHECK_FAILED_TEXT)
    expect(voluumCheckEnd(account({ job: J('cancelled'), checkError: { code: 'profileBusy', message: 'x', at: Q } }), basis).description).toBe(VOLUUM_CHECK_FAILED_TEXT)
    expect(voluumCheckEnd(account({ job: J('cancelled'), checkError: { code: 'profileBusy', message: 'x', at: Q } })).description).toBe(VOLUUM_CHECK_FAILED_TEXT)
  })
  it('a completed check goes by the status (v1 paths unchanged)', () => {
    expect(voluumCheckEnd(account({ status: 'needsLogin', job: J('completed') })).description).toContain('เปิดโปรไฟล์ voluum-central-x7k2 ใน AdsPower')
    const err = voluumCheckEnd(account({ status: 'error', job: J('completed'), lastError: { code: 'voluumPageChanged', message: 'gate', at: '2026-12-17T10:00:02.000Z' } }))
    expect(err).toEqual({ ok: false, title: 'ตรวจ session ไม่ผ่าน', description: 'หน้า Voluum ไม่ตรงกับที่ระบบรู้จัก (gate)' })
  })
})

describe('session check outcome — "written since the check began", without clocks (T22; `checkError` T24, baseline T30)', () => {
  const J = (id: string, status: VoluumJobView['status']) => ({ ...job(status, 'done', 'voluumSessionCheck'), id })
  const old = { code: 'voluumPageChanged', message: 'old', at: '2026-12-16T10:00:00.000Z' }
  const fresh = { code: 'profileBusy', message: 'x', at: '2026-12-10T00:00:00.000Z' } // an "older" time than `old`: must not matter
  const tok = (e: { code: string, at: string }) => `${e.code}\n${e.at}`

  it('the basis is taken at a job\'s first open view and follows its `lastError` while the job is open; once it is over it is kept; another job (or none) drops it (T30)', () => {
    expect(voluumCheckBasisNext(null, account({ job: J('c1', 'failed') }))).toBeNull() // never seen open
    const b = voluumCheckBasisNext(null, account({ status: 'checking', job: J('c1', 'pending'), lastError: old }))
    expect(b).toEqual({ jobId: 'c1', lastError: tok(old) })
    expect(voluumCheckBasisNext(b, account({ status: 'checking', job: J('c1', 'active'), lastError: old })), 'nothing moved: the same object').toBe(b)
    expect(voluumCheckBasisNext(b, account({ status: 'checking', job: J('c1', 'active'), lastError: old, checkError: fresh })), '`checkError` is not part of the basis').toBe(b)
    const moved = voluumCheckBasisNext(b, account({ status: 'checking', job: J('c1', 'active'), lastError: fresh }))
    expect(moved, 'another job rewrote `lastError` while the check is open: that is the baseline now').toEqual({ jobId: 'c1', lastError: tok(fresh) })
    expect(voluumCheckBasisNext(moved, account({ status: 'checking', job: J('c1', 'waiting'), lastError: null })), 'cleared while open').toEqual({ jobId: 'c1', lastError: '' })
    expect(voluumCheckBasisNext(b, account({ job: J('c1', 'failed'), lastError: fresh })), 'job over: kept, a later write is the check\'s').toBe(b)
    expect(voluumCheckBasisNext(b, account({ job: J('c1', 'failed'), checkError: fresh }))).toBe(b)
    expect(voluumCheckBasisNext(b, account({ job: J('c1', 'cancelled'), lastError: fresh }))).toBe(b)
    expect(voluumCheckBasisNext(b, account({ job: J('c0', 'completed') }))).toBeNull()
    expect(voluumCheckBasisNext(b, account({ job: null }))).toBeNull()
    expect(voluumCheckBasisNext(b, account({ status: 'checking', job: J('c2', 'pending') }))).toEqual({ jobId: 'c2', lastError: '' })
  })

  it('`lastError` new = differs from the basis (inequality only): null → error, error → another write, error → cleared', () => {
    const none = voluumCheckBasisNext(null, account({ status: 'checking', job: J('c1', 'active') }))
    const had = voluumCheckBasisNext(null, account({ status: 'checking', job: J('c1', 'active'), lastError: old }))
    expect(voluumCheckErrorIsNew(account({ job: J('c1', 'failed') }), none)).toBe(false)
    expect(voluumCheckErrorIsNew(account({ job: J('c1', 'failed'), lastError: fresh }), none)).toBe(true)
    expect(voluumCheckErrorIsNew(account({ job: J('c1', 'failed'), lastError: old }), had)).toBe(false)
    expect(voluumCheckErrorIsNew(account({ job: J('c1', 'failed'), lastError: fresh }), had)).toBe(true)
    expect(voluumCheckErrorIsNew(account({ job: J('c1', 'failed'), lastError: { ...old, at: '2026-12-16T10:00:00.001Z' } }), had)).toBe(true)
    expect(voluumCheckErrorIsNew(account({ job: J('c1', 'completed'), lastError: null }), had)).toBe(true)
    expect(voluumCheckErrorIsNew(account({ job: J('c2', 'failed'), lastError: fresh }), had), 'another job: cannot tell').toBeNull()
    expect(voluumCheckErrorIsNew(account({ job: J('c1', 'failed') }), null)).toBeNull()
    expect(voluumCheckErrorIsNew(account({ job: null }), had)).toBeNull()
    expect(voluumCheckErrorIsNew(account({ job: J('c1', 'failed'), checkError: fresh }), none), 'R13: a `checkError` is not a `lastError`').toBe(false)
  })

  it('R13 — this check\'s `checkError`: set, and the job `failed` (the API clears it in the update that binds the job — T30: no basis needed)', () => {
    expect(voluumCheckOwnError(account({ job: J('c1', 'failed'), checkError: fresh }))).toEqual(fresh)
    expect(voluumCheckOwnError(account({ job: J('c1', 'failed'), checkError: old }))).toEqual(old)
    expect(voluumCheckOwnError(account({ job: J('c1', 'failed') }))).toBeNull()
    expect(voluumCheckOwnError(account({ job: J('c1', 'failed'), lastError: fresh })), 'a `lastError` is not a `checkError`').toBeNull()
    for (const status of ['pending', 'waiting', 'active', 'completed', 'cancelled'] as const) {
      expect(voluumCheckOwnError(account({ job: J('c1', status), checkError: fresh })), status).toBeNull()
    }
    expect(voluumCheckOwnError(account({ job: null, checkError: fresh }))).toBeNull()
  })

  it('only a FAILED check whose outcome (its `checkError`, or a new `lastError`) is missing waits — 10 s, then the loop ends with what it has', () => {
    const none = voluumCheckBasisNext(null, account({ status: 'checking', job: J('c1', 'active') }))
    expect(voluumCheckAwaitsOutcome(account({ job: J('c1', 'failed') }), none)).toBe(true)
    expect(voluumCheckOutcomeWait(account({ job: J('c1', 'failed') }), none)).toEqual({ maxMs: 10_000, onExpiry: 'end' })
    expect(VOLUUM_CHECK_OUTCOME_WAIT_MS).toBe(10_000)
    expect(voluumCheckOutcomeWait(account({ job: J('c1', 'failed'), checkError: fresh }), none), 'no verdict: `checkError` written').toBeNull()
    expect(voluumCheckOutcomeWait(account({ job: J('c1', 'failed'), lastError: fresh }), none), 'verdict: `lastError` written').toBeNull()
    // an `error` account checked again without a verdict: `lastError` never moves — the wait ends on `checkError`
    const had = voluumCheckBasisNext(null, account({ status: 'checking', job: J('c1', 'active'), lastError: old }))
    expect(voluumCheckAwaitsOutcome(account({ status: 'error', job: J('c1', 'failed'), lastError: old }), had)).toBe(true)
    expect(voluumCheckAwaitsOutcome(account({ status: 'error', job: J('c1', 'failed'), lastError: old, checkError: fresh }), had)).toBe(false)
    // T30: a `lastError` another job wrote while the check was open is in the baseline — it does not end the wait
    const queued = voluumCheckBasisNext(none, account({ status: 'checking', job: J('c1', 'waiting'), lastError: fresh }))
    expect(voluumCheckAwaitsOutcome(account({ status: 'needsLogin', job: J('c1', 'failed'), lastError: fresh }), queued)).toBe(true)
    expect(voluumCheckOutcomeWait(account({ status: 'needsLogin', job: J('c1', 'failed'), lastError: fresh }), queued)).toEqual({ maxMs: 10_000, onExpiry: 'end' })
    expect(voluumCheckAwaitsOutcome(account({ status: 'needsLogin', job: J('c1', 'failed'), lastError: fresh, checkError: old }), queued), 'its `checkError` ends it').toBe(false)
    expect(voluumCheckAwaitsOutcome(account({ status: 'error', job: J('c1', 'failed'), lastError: old }), queued), 'a write after the last open view ends it (verdict)').toBe(false)
    expect(voluumCheckOutcomeWait(account({ job: J('c1', 'cancelled') }), none), 'a cancelled check writes nothing').toBeNull()
    expect(voluumCheckOutcomeWait(account({ job: J('c1', 'completed') }), none), 'a completed check wrote the account before it completed').toBeNull()
    expect(voluumCheckOutcomeWait(account({ status: 'checking', job: J('c1', 'active') }), none)).toBeNull()
    expect(voluumCheckOutcomeWait(account({ job: J('c1', 'failed') }), null), 'never seen open: nothing to measure against, no wait').toBeNull()
    expect(voluumCheckOutcomeWait(account({ job: null }), none)).toBeNull()
  })

  it('stages of the account with one job: open 0 → failed without its outcome 1 → settled 2 (either field); going back = the older picture', () => {
    const none = voluumCheckBasisNext(null, account({ status: 'checking', job: J('c1', 'active') }))
    const running = account({ status: 'checking', job: J('c1', 'active') })
    const between = account({ job: J('c1', 'failed') })
    const settled = account({ job: J('c1', 'failed'), checkError: fresh })
    const verdict = account({ status: 'needsLogin', job: J('c1', 'failed'), lastError: fresh })
    expect([running, between, settled, verdict].map(v => voluumAccountStage(v, none))).toEqual([0, 1, 2, 2])
    expect(voluumAccountStage(account({ job: J('c1', 'cancelled') }), none)).toBe(2)
    expect(voluumAccountStage(account({ job: null }), none)).toBe(2)
    expect(voluumAccountWentBack(settled, between, none)).toBe(true)
    expect(voluumAccountWentBack(verdict, between, none)).toBe(true)
    expect(voluumAccountWentBack(settled, running, none)).toBe(true)
    expect(voluumAccountWentBack(between, running, none)).toBe(true)
    expect(voluumAccountWentBack(running, between, none)).toBe(false)
    expect(voluumAccountWentBack(between, settled, none)).toBe(false)
    expect(voluumAccountWentBack(settled, settled, none)).toBe(false)
    expect(voluumAccountWentBack(settled, account({ status: 'checking', job: J('c2', 'pending') }), none), 'a new check is a new job').toBe(false)
    expect(voluumAccountWentBack(null, running, none)).toBe(false)
  })
})

describe('order of answers (contract v1.3 R10, T22) — the request order', () => {
  it('numbers rise with every request and every accepted action', () => {
    const o = voluumRequestOrder()
    expect([o.sent(), o.sent(), o.acted('a'), o.sent()]).toEqual([1, 2, 3, 4])
  })
  it('an answer is older when its number is below the highest one applied to that row (equal is not older); rows are independent', () => {
    const o = voluumRequestOrder()
    const r1 = o.sent()
    const r2 = o.sent()
    const r3 = o.sent()
    expect(o.accepts('a', r1)).toBe(true) // nothing applied yet
    o.applied('a', r2)
    expect(o.accepts('a', r1)).toBe(false)
    expect(o.accepts('a', r2)).toBe(true)
    expect(o.accepts('a', r3)).toBe(true)
    expect(o.accepts('b', r1), 'another row').toBe(true)
    o.applied('a', r1) // applying something lower never lowers the floor
    expect(o.accepts('a', r1)).toBe(false)
  })
  it('the user\'s accepted action: every request sent before that moment is older for that row — also one sent after the action\'s own request', () => {
    const o = voluumRequestOrder()
    const before = o.sent()
    const actionRequest = o.sent() // "ทำต่อ" leaves
    const duringAction = o.sent() // a poll leaves while it is in flight
    const accepted = o.acted('a') // the 202 arrives
    expect(accepted).toBeGreaterThan(duringAction)
    expect([before, actionRequest, duringAction].map(n => o.accepts('a', n))).toEqual([false, false, false])
    expect(o.accepts('a', o.sent())).toBe(true)
    expect(o.accepts('b', before), 'only that row').toBe(true)
  })
  it('numbered reads: the number is taken when the request is SENT and found again by the answer object', async () => {
    const o = voluumRequestOrder()
    const reads = voluumNumberedReads(o.sent)
    let release!: (v: { n: string }) => void
    const slow = reads.read(() => new Promise<{ n: string }>((resolve) => {
      release = resolve
    }))
    const fast = await reads.read(async () => ({ n: 'fast' })) // sent later, answered first
    release({ n: 'slow' })
    const slowView = await slow
    expect(reads.seq(slowView)).toBe(1)
    expect(reads.seq(fast)).toBe(2)
    expect(reads.seq({ n: 'not from a read' }), 'unknown = older than everything').toBe(0)
  })
  it('a failed read takes a number too (numbers are never reused)', async () => {
    const o = voluumRequestOrder()
    const reads = voluumNumberedReads(o.sent)
    await expect(reads.read(async () => {
      throw new Error('network')
    })).rejects.toThrow('network')
    expect(o.sent()).toBe(2)
  })
})

describe('order of answers — one set (voluumSetAnswerApplies: request order, then the job\'s stage; never `updatedAt`)', () => {
  const T0 = '2026-12-17T10:00:00.000Z'
  const T5 = '2026-12-17T10:00:05.000Z'
  it('no stored view → always applied', () => {
    const o = voluumRequestOrder()
    expect(voluumSetAnswerApplies(o, o.sent(), null, set())).toBe(true)
  })
  it('skewed `updatedAt` in both directions does not decide anything: a later request wins, an earlier one loses', () => {
    for (const [storedAt, nextAt] of [[T5, T0], [T0, T5], [T0, T0]] as const) {
      const o = voluumRequestOrder()
      const early = o.sent()
      const late = o.sent()
      const stored = set({ updatedAt: storedAt, job: job('active') })
      expect(voluumSetAnswerApplies(o, late, null, stored)).toBe(true)
      expect(voluumSetAnswerApplies(o, early, stored, set({ updatedAt: nextAt, state: 'failed', job: job('failed') })), `${storedAt} → ${nextAt}: asked earlier`).toBe(false)
      expect(voluumSetAnswerApplies(o, o.sent(), stored, set({ updatedAt: nextAt, state: 'failed', job: job('failed') })), `${storedAt} → ${nextAt}: asked later`).toBe(true)
    }
  })
  it('stages of a set with one job: open 0 → job over, row `creating` 1 → settled 2', () => {
    expect(voluumSetStage(set({ job: job('pending') }))).toBe(0)
    expect(voluumSetStage(set({ state: 'landerReady', job: job('active') })), 'the worker writes `landerReady` before it completes the job').toBe(0)
    expect(voluumSetStage(set({ job: job('failed') }))).toBe(1)
    expect(voluumSetStage(set({ job: null }))).toBe(1)
    expect(voluumSetStage(set({ state: 'failed', job: job('failed') }))).toBe(2)
    expect(voluumSetStage(set({ state: 'landerReady', job: job('completed') }))).toBe(2)
  })
  it('the same job at an earlier stage is older whatever its request number; another job id is the order\'s business', () => {
    const settled = set({ state: 'failed', job: job('failed') })
    const between = set({ job: job('failed') })
    const running = set({ job: job('active') })
    expect(voluumSetWentBack(settled, running)).toBe(true)
    expect(voluumSetWentBack(settled, between)).toBe(true)
    expect(voluumSetWentBack(between, running)).toBe(true)
    expect(voluumSetWentBack(running, between)).toBe(false)
    expect(voluumSetWentBack(running, settled)).toBe(false)
    expect(voluumSetWentBack(set({ job: job('pending') }), running), 'both open').toBe(false)
    expect(voluumSetWentBack(settled, set({ job: { ...job('pending'), id: 'j2' } })), 'a resume is a new job').toBe(false)
    expect(voluumSetWentBack(set({ state: 'failed', job: null }), set({ job: null })), 'no job id: nothing to compare').toBe(false)
    expect(voluumSetWentBack(null, running)).toBe(false)
    const o = voluumRequestOrder()
    expect(voluumSetAnswerApplies(o, o.sent(), settled, running), 'a later request number does not help').toBe(false)
    expect(o.accepts('s1', 1), 'an ignored answer does not move the floor').toBe(true)
  })
})

describe('polling predicates (spec "Polling")', () => {
  it('job open', () => {
    expect(voluumJobIsOpen(job('pending'))).toBe(true)
    expect(voluumJobIsOpen(job('waiting'))).toBe(true)
    expect(voluumJobIsOpen(job('active'))).toBe(true)
    expect(voluumJobIsOpen(job('completed'))).toBe(false)
    expect(voluumJobIsOpen(job('failed'))).toBe(false)
    expect(voluumJobIsOpen(null)).toBe(false)
  })
  it('a set is followed while its job is open; a creating row with a terminal job waits for its outcome (bounded)', () => {
    expect(voluumSetNeedsPoll(set({ job: job('active') }))).toBe(true)
    expect(voluumSetNeedsPoll(set({ state: 'landerReady', job: job('completed') }))).toBe(false)
    expect(voluumSetNeedsPoll(set({ state: 'failed', job: job('failed') }))).toBe(false)
    expect(voluumSetAwaitsOutcome(set({ state: 'creating', job: job('failed') }))).toBe(true)
    expect(voluumSetOutcomeWait(set({ state: 'creating', job: job('failed') }))).toEqual({ maxMs: 90_000, onExpiry: 'timeout' })
    expect(voluumSetOutcomeWait(set({ state: 'failed', job: job('failed') }))).toBeNull()
  })
})

describe('events (contract §2.3)', () => {
  it('texts', () => {
    expect(voluumEventText({ at: 'x', type: 'requested', detail: { by: { id: 'a', name: 'mint' } } })).toBe('สั่งสร้างชุดโดย mint')
    expect(voluumEventText({ at: 'x', type: 'trafficSourceCreated', detail: { voluumId: '0b7c0005612' } })).toBe('สร้าง traffic source ใน Voluum แล้ว (id …5612)')
    expect(voluumEventText({ at: 'x', type: 'landerVerifyFailed', detail: { missingClickUrls: 1 } })).toBe('Verify lander ไม่ผ่าน (ขาด Click URL 1)')
    expect(voluumEventText({ at: 'x', type: 'mismatch', detail: { entity: 'trafficSource', fields: ['currencyCode'] } })).toBe('traffic source ใน Voluum มีค่าไม่ตรงกับที่กรอก: currencyCode')
    expect(voluumEventText({ at: 'x', type: 'trafficSourceMissing' })).toBe('ไม่พบ traffic source ใน Voluum แล้ว กลับเป็นรอสร้าง')
    expect(voluumEventText({ at: 'x', type: 'landerMissing', detail: { entity: 'lander' } })).toBe('ไม่พบ lander ใน Voluum แล้ว กลับเป็นรอสร้าง')
    expect(voluumEventText({ at: 'x', type: 'failed', detail: { code: 'voluumEntityMissing' } })).toBe('งานไม่สำเร็จ: ไม่พบรายการนี้ใน Voluum แล้ว กด "ทำต่อ" เพื่อสร้างใหม่ หรือลบชุดนี้')
    expect(voluumEventText({ at: 'x', type: 'failed', detail: { code: 'voluumQuotaExceeded' } })).toContain('เต็มโควตา (150)')
    expect(voluumEventText({ at: 'x', type: 'brandNew' })).toBe('brandNew')
    expect(voluumEventText({ at: 'x', type: 'failed', detail: { code: 'voluumSessionExpired' } }, { profileName: 'voluum-central-x7k2' }))
      .toContain('เปิดโปรไฟล์ voluum-central-x7k2 แล้วเข้าสู่ระบบ Voluum')
  })
  it('newest first, list rows do not wipe the history', () => {
    const evs = [{ at: '1', type: 'requested' }, { at: '2', type: 'landerCreated' }]
    expect(voluumEventsNewestFirst(evs).map(e => e.at)).toEqual(['2', '1'])
    const withEvents = set({ events: evs })
    expect(voluumKeepEvents(set({ events: [] }), withEvents).events).toEqual(evs)
    expect(voluumKeepEvents(set({ events: [evs[0]!] }), withEvents).events).toEqual([evs[0]])
  })
})
