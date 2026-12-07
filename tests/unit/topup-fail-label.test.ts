/**
 * BUG-140 — N-7: Thai label of a card fail code (exact codes only, never blank) · N-10: the "ยืนยัน was already clicked" marker.
 */
import { describe, expect, it } from 'vitest'
import { CARD_FAIL_LABEL, cardFailLabel, failureShotErrorText, topupErrorText, topupSaysConfirmClicked } from '../../app/utils/topup'

const ALL_CODES = [
  'cancelled', 'approvalExpired', 'notApproved', 'currencyMismatch', 'savedCardMissing', 'cvvRequired', 'cardExpired', 'cardMissing',
  'channelDisabled', 'rejected', 'advertiserSuspended', 'amountMismatch', 'billUnverified', 'payNotClicked', 'unknown'
]

describe('cardFailLabel', () => {
  it('has a Thai label for every CardFailReason', () => {
    for (const code of ALL_CODES) expect(cardFailLabel(code)).toBe(CARD_FAIL_LABEL[code])
    expect(Object.keys(CARD_FAIL_LABEL).sort()).toEqual([...ALL_CODES].sort())
  })
  it('the three BUG-136 codes', () => {
    expect(cardFailLabel('amountMismatch')).toBe('ยอดของบิลไม่ตรงกับรอบนี้ — ไม่กดจ่าย')
    expect(cardFailLabel('billUnverified')).toBe('ตรวจยอดของบิลก่อนจ่ายไม่ได้ — ไม่กดจ่าย')
    expect(cardFailLabel('payNotClicked')).toBe('ยังไม่ได้กดปุ่มชำระเงิน (ปุ่มกดไม่ได้หรือไม่พบ) — บัตรไม่ถูกตัดเงิน')
  })
  it('anything that is not an exact code comes back unchanged', () => {
    expect(cardFailLabel('TikTok ปฏิเสธการชำระเงิน บัตรถูกปฏิเสธ')).toBe('TikTok ปฏิเสธการชำระเงิน บัตรถูกปฏิเสธ')
    expect(cardFailLabel('notLoggedIn')).toBe('notLoggedIn')
    expect(cardFailLabel('payNotClicked · cardPay')).toBe('payNotClicked · cardPay')
    expect(cardFailLabel('toString')).toBe('toString')
    expect(cardFailLabel('constructor')).toBe('constructor')
    expect(cardFailLabel('')).toBe('')
    expect(cardFailLabel(null)).toBe(null)
    expect(cardFailLabel(undefined)).toBe(undefined)
  })
})

describe('topupSaysConfirmClicked', () => {
  const clicked = 'ปุ่มชำระเงินไม่พบ — แต่กดยืนยันไปแล้วหนึ่งครั้ง (บิลอาจถูกสร้างแล้ว ตรวจที่หน้า TikTok ก่อนเริ่มรอบใหม่ อย่ากดซ้ำ)'
  it('the three API wordings on a stopped round → true', () => {
    expect(topupSaysConfirmClicked({ status: 'cardFailed', error: clicked })).toBe(true)
    expect(topupSaysConfirmClicked({ status: 'qrFailed', error: clicked })).toBe(true)
    expect(topupSaysConfirmClicked({ status: 'qrFailed', error: 'ระบบไม่ส่ง QR นี้ให้จ่าย — กดยืนยันและกดขอ QR ไปแล้วหนึ่งครั้ง (บิลนี้ถูกสร้างแล้ว อย่าจ่าย)' })).toBe(true)
    expect(topupSaysConfirmClicked({ status: 'qrFailed', error: 'ขอ QR ไม่สำเร็จ — และอาจกดยืนยันไปแล้ว (บิลอาจถูกสร้างแล้ว ตรวจที่หน้า TikTok ก่อนเริ่มรอบใหม่ อย่ากดซ้ำ)' })).toBe(true)
  })
  it('other errors, other statuses, no round → false', () => {
    expect(topupSaysConfirmClicked({ status: 'qrFailed', error: 'ไม่พบปุ่มเติมเงิน' })).toBe(false)
    expect(topupSaysConfirmClicked({ status: 'cardFailed', error: 'payNotClicked' })).toBe(false)
    expect(topupSaysConfirmClicked({ status: 'qrFailed', error: null })).toBe(false)
    expect(topupSaysConfirmClicked({ status: 'verifying', error: clicked })).toBe(false)
    expect(topupSaysConfirmClicked(null)).toBe(false)
    expect(topupSaysConfirmClicked(undefined)).toBe(false)
  })
})

describe('failureShotErrorText (F-1: the card map only for top-up jobs)', () => {
  it('login / discover codes are shown exactly as stored', () => {
    expect(failureShotErrorText('login', 'unknown')).toBe('unknown')
    expect(failureShotErrorText('login', 'badCredentials')).toBe('badCredentials')
    expect(failureShotErrorText('discover', 'unknown')).toBe('unknown')
    expect(failureShotErrorText('discover', 'notLoggedIn')).toBe('notLoggedIn')
    // even a code that is also a card code stays raw on a non-top-up job
    expect(failureShotErrorText('login', 'cancelled')).toBe('cancelled')
  })
  it('top-up jobs get the label', () => {
    expect(failureShotErrorText('topup', 'unknown')).toBe('จ่ายด้วยบัตรไม่สำเร็จ')
    expect(failureShotErrorText('topup', 'payNotClicked')).toBe(CARD_FAIL_LABEL.payNotClicked)
    expect(failureShotErrorText('topup', 'notLoggedIn')).toBe('notLoggedIn')
    expect(failureShotErrorText('topup', 'TikTok ปฏิเสธการชำระเงิน — บัตรถูกปฏิเสธ')).toBe('TikTok ปฏิเสธการชำระเงิน — บัตรถูกปฏิเสธ')
  })
  it('an unknown / missing job type is not mapped', () => {
    expect(failureShotErrorText(undefined, 'unknown')).toBe('unknown')
    expect(failureShotErrorText(null, 'unknown')).toBe('unknown')
  })
})

describe('topupErrorText (tp-row-error: only a cardFailed round carries a bare card code)', () => {
  it('cardFailed → label', () => {
    expect(topupErrorText({ status: 'cardFailed', error: 'amountMismatch' })).toBe(CARD_FAIL_LABEL.amountMismatch)
    expect(topupErrorText({ status: 'cardFailed', error: 'unknown' })).toBe('จ่ายด้วยบัตรไม่สำเร็จ')
  })
  it('qrFailed and everything else → as stored', () => {
    expect(topupErrorText({ status: 'qrFailed', error: 'unknown' })).toBe('unknown')
    expect(topupErrorText({ status: 'qrFailed', error: 'ทำรายการไม่สำเร็จ' })).toBe('ทำรายการไม่สำเร็จ')
    expect(topupErrorText({ status: 'cardFailed', error: null })).toBe(null)
  })
})
