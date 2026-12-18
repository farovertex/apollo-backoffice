/**
 * FEAT-110 BUG-153 — `VoluumSetPanel` resets its delete state (confirmation, refusal text) only when the panel opens /
 * closes or shows another set. The page replaces the `set` object on every poll and on the re-read after a 409
 * (`upsert` → new object, same id). The old watcher (`() => [open, set?.id]`, a new array on every run) fired on each
 * replacement and wiped the refusal text ~3 ms after it appeared. The scenario below is the panel's: `byId` map on the
 * page, `panelSet` computed over it, the panel's local refs.
 */
import { computed, nextTick, ref, watch } from 'vue'
import { describe, expect, it } from 'vitest'
import { mssgWatchFormReset } from '../../app/utils/mssg-form-reset'

interface SetLike { id: string, state: string, rev: number }

function setup(mode: 'old' | 'fixed') {
  const byId = ref<Record<string, SetLike>>({ a: { id: 'a', state: 'failed', rev: 0 }, b: { id: 'b', state: 'failed', rev: 0 } })
  const panelId = ref<string | null>('a')
  const open = ref(true)
  const set = computed(() => (panelId.value ? byId.value[panelId.value] ?? null : null))

  const confirmDelete = ref(false)
  const deleteError = ref<string | null>(null)
  const reset = () => {
    confirmDelete.value = false
    deleteError.value = null
  }
  if (mode === 'old') watch(() => [open.value, set.value?.id], reset)
  else mssgWatchFormReset([() => open.value, () => set.value?.id ?? null], reset)

  /** the page's `upsert`: a new map and a new object for the same id (poll tick or re-read) */
  const replace = (id: string) => {
    const cur = byId.value[id]!
    byId.value = { ...byId.value, [id]: { ...cur, rev: cur.rev + 1 } }
  }
  return { byId, panelId, open, confirmDelete, deleteError, replace }
}

describe('VoluumSetPanel delete-state reset (BUG-153)', () => {
  it('reproduces the bug with the old single-array getter', async () => {
    const t = setup('old')
    await nextTick()
    t.deleteError.value = 'ชุดนี้มีของที่สร้างใน Voluum แล้ว ลบแถวไม่ได้ — กด “ทำต่อ” แทน'
    t.replace('a') // the re-read after the 409
    await nextTick()
    expect(t.deleteError.value).toBeNull()
  })

  it('keeps the 409 refusal text when the set object is replaced by the re-read and by polls', async () => {
    const t = setup('fixed')
    await nextTick()
    t.deleteError.value = 'ชุดนี้มีของที่สร้างใน Voluum แล้ว ลบแถวไม่ได้ — กด “ทำต่อ” แทน'
    t.replace('a')
    await nextTick()
    t.replace('a')
    await nextTick()
    expect(t.deleteError.value).toBe('ชุดนี้มีของที่สร้างใน Voluum แล้ว ลบแถวไม่ได้ — กด “ทำต่อ” แทน')
  })

  it('keeps an open delete confirmation across polls of the same set', async () => {
    const t = setup('fixed')
    await nextTick()
    t.confirmDelete.value = true
    for (let i = 0; i < 5; i++) {
      t.replace('a')
      await nextTick()
    }
    expect(t.confirmDelete.value).toBe(true)
  })

  it('a poll of another set changes nothing', async () => {
    const t = setup('fixed')
    await nextTick()
    t.confirmDelete.value = true
    t.replace('b')
    await nextTick()
    expect(t.confirmDelete.value).toBe(true)
  })

  it('resets when the panel closes, reopens or shows another set', async () => {
    const t = setup('fixed')
    await nextTick()
    t.deleteError.value = 'x'
    t.confirmDelete.value = true
    t.open.value = false
    await nextTick()
    expect([t.deleteError.value, t.confirmDelete.value]).toEqual([null, false])

    t.open.value = true
    await nextTick()
    t.deleteError.value = 'x'
    t.panelId.value = 'b'
    await nextTick()
    expect(t.deleteError.value).toBeNull()

    t.deleteError.value = 'x'
    t.byId.value = { a: t.byId.value.a! } // set b dropped (404 re-read) → the panel shows "missing"
    await nextTick()
    expect(t.deleteError.value).toBeNull()
  })
})
