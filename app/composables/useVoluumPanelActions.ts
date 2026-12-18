/**
 * FEAT-110 BUG-153 — the action state of the set panel (`VoluumSetPanel`): the delete confirmation, the DELETE in
 * flight and the **refusal text of each action** ("ลบแถวนี้" / "ทำต่อ"). Kept apart from the template so that every
 * transition is unit-tested with plain Vue reactivity (`tests/unit/voluum-panel-actions.test.ts`); the rules themselves
 * are the pure helpers of `utils/voluum.ts` (`voluumRefusalNext`, `voluumPanelSync`).
 *
 * The page replaces the `set` object on every poll tick, on the re-read after a 409 and on the panel's detail read,
 * and that view may change state under the panel (`failed` → `creating` → `failed` / `landerReady`, `canDelete`
 * true → false). The state model:
 *
 * | what | shown | cleared |
 * |---|---|---|
 * | delete refusal (`refusals.delete`) | a refused / failed DELETE, or an open confirmation withdrawn by the view | "ลบแถวนี้" / "ยืนยันลบแถวนี้" pressed again · panel closed · another set · its reason gone (`voluumRefusalNext`) |
 * | resume refusal (`refusals.resume`) | a refused / failed resume while the panel shows that set | "ทำต่อ" pressed again · panel closed · another set · its reason gone |
 * | confirmation (`confirmDelete`) | "ลบแถวนี้" pressed | cancel · "ทำต่อ" pressed · the DELETE answered · panel closed · another set · the view no longer allows the delete (→ a delete refusal says why) |
 *
 * Neither text depends on which buttons the current state offers, and a cleared text never comes back by itself.
 * An answer that arrives after the panel was closed or moved to another set is not shown there.
 */
import { ref, watch } from 'vue'
import type { TrackingSetView, VoluumAccountView } from '#shared/types/voluum'
import { mssgWatchFormReset } from '../utils/mssg-form-reset'
import { voluumDeleteBlockedRefusal, voluumFailure, voluumPanelRefusal, voluumPanelSync, voluumRefusalNext } from '../utils/voluum'
import type { VoluumFailure, VoluumPanelAction, VoluumPanelRefusal } from '../utils/voluum'

/** a refused `POST /tracking-sets/:id/resume`, handed down by the page (it owns the request); `basis` = the view the person pressed "ทำต่อ" on */
export interface VoluumResumeRefused {
  id: string
  failure: VoluumFailure
  basis: TrackingSetView
}

export interface VoluumPanelActionsOptions {
  open: () => boolean
  set: () => TrackingSetView | null
  account: () => VoluumAccountView | null
  /** a new object per refused resume */
  resumeRefused: () => VoluumResumeRefused | null
  /** one `DELETE /tracking-sets/:id` (rejects with the fetch error) */
  deleteSet: (id: string) => Promise<unknown>
  /** the row is gone: `deleted` = this DELETE removed it, else it was already gone (404) */
  onRemoved: (set: TrackingSetView, deleted: boolean) => void
  /** 409 on delete: the set moved on — the page re-reads it */
  onStale: (id: string) => void
  onResume: (set: TrackingSetView) => void
  close: () => void
}

export function useVoluumPanelActions(o: VoluumPanelActionsOptions) {
  const confirmDelete = ref(false)
  const deleting = ref(false)
  const refusals = ref<Record<VoluumPanelAction, VoluumPanelRefusal | null>>({ delete: null, resume: null })
  /** one "showing": panel open on one set; an answer of an earlier showing is not rendered */
  let showing = 0

  function setRefusal(action: VoluumPanelAction, refusal: VoluumPanelRefusal | null) {
    if (refusals.value[action] !== refusal) refusals.value = { ...refusals.value, [action]: refusal }
  }

  // Reset only when the panel opens / closes or shows another set — compared per source (`mssgWatchFormReset`): one
  // getter returning `[open, id]` is a new array on every run, so every replacement of the `set` object fired it.
  mssgWatchFormReset([o.open, () => o.set()?.id ?? null], () => {
    showing++
    confirmDelete.value = false
    refusals.value = { delete: null, resume: null }
  })

  // a new view of the same set, or of the account (another set / no set is the reset's business, whatever the order)
  watch([o.set, o.account], ([set, account], [before]) => {
    if (!set || !before || set.id !== before.id) return
    const next = voluumPanelSync({ confirmDelete: confirmDelete.value, deleting: deleting.value, refusals: refusals.value }, set, account)
    confirmDelete.value = next.confirmDelete
    refusals.value = next.refusals
  })

  watch(o.resumeRefused, (refused) => {
    const set = o.set()
    if (!refused || !o.open() || !set || set.id !== refused.id) return
    const refusal = voluumPanelRefusal('resume', 'request', refused.failure, refused.basis, o.account())
    setRefusal('resume', voluumRefusalNext(refusal, set, o.account()))
  })

  /** "ลบแถวนี้" */
  function askDelete() {
    if (!o.set()?.canDelete) return
    setRefusal('delete', null)
    confirmDelete.value = true
  }

  function cancelDelete() {
    confirmDelete.value = false
  }

  /** "ยืนยันลบแถวนี้": one DELETE */
  async function sendDelete() {
    const set = o.set()
    if (!set || deleting.value) return
    const mine = showing
    deleting.value = true
    setRefusal('delete', null)
    try {
      await o.deleteSet(set.id)
      o.onRemoved(set, true)
      if (mine === showing) o.close()
    } catch (e) {
      const failure = voluumFailure(e, 'ลบแถวไม่สำเร็จ')
      if (failure.status === 404) {
        o.onRemoved(set, false)
        if (mine === showing) o.close()
        return
      }
      if (failure.status === 409) o.onStale(set.id)
      if (mine !== showing) return
      confirmDelete.value = false
      // against the view of now, which may already be newer than the one the person confirmed on: the API's reason
      // while it holds there, else the reason that view itself gives (a failed request on a set that moved on)
      const now = o.set() ?? set
      const refusal = voluumRefusalNext(voluumPanelRefusal('delete', 'request', failure, set, o.account()), now, o.account())
      setRefusal('delete', refusal ?? voluumDeleteBlockedRefusal(now, o.account()))
    } finally {
      deleting.value = false
    }
  }

  /** "ทำต่อ": the person chose the other action — an open confirmation closes, the request is the page's */
  function resume() {
    const set = o.set()
    if (!set) return
    confirmDelete.value = false
    setRefusal('resume', null)
    o.onResume(set)
  }

  return { confirmDelete, deleting, refusals, askDelete, cancelDelete, sendDelete, resume }
}
