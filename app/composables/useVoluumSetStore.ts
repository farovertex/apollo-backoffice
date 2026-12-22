/**
 * FEAT-110 T20 / T22 / T24 — the views of `/voluum`'s tracking sets, one map by id, shared by every reader of a set:
 * the list (`GET /tracking-sets`), the poll (`GET /tracking-sets/:id` per open job), the panel's detail read, the re-read
 * after a 409, the create / resume answers.
 *
 * **One end per open period, whichever reader saw it first.** A set is "open" while `voluumSetNeedsPoll` (job
 * `pending|waiting|active`, or the job is over and its outcome is not written yet). When a stored view of a set that was
 * seen open is no longer open, `onEnd` fires **once** with that view — from `upsert` / `replaceWith` / `acted` (any
 * reader) or from `pollEnded` (the poll engine's own end). Before T20 only the poll's end fired it: a list / detail /
 * 409 re-read that saw the end first made the page's `track()` stop the loop without its `onEnd` — no end toast, no
 * account re-read (after `voluumSessionExpired` the strip stayed `connected` and create stayed enabled).
 *
 * **An older answer never overwrites a newer one — by the BO's own request order** (contract v1.3 R10,
 * `voluumRequestOrder`; T22). Every read carries the number it took when it was **sent**; an answer numbered below the
 * row's floor (the highest number applied to it, or the number at the user's last accepted action on it) is ignored,
 * and so is one that shows the stored view's own job at an earlier stage (`voluumSetWentBack`: open again, or its
 * written outcome missing again). No `updatedAt` is compared: it is stamped by different hosts (T20 ordered by it —
 * with 2–3 s of skew a newer view was dropped: the row stayed `creating`, or a quick "ทำต่อ" was ignored). `upsert`
 * returns `false` for an ignored answer.
 *
 * **The user's accepted action** (`acted`: the 202 of create / resume) is always stored, opens a period and moves the
 * row's floor to "now": every answer to a request sent before the 202 arrived is stale for that row, whatever it shows.
 *
 * **A removed set** (`drop`: DELETE accepted, 404) stays removed for answers to requests sent before the removal: a
 * list asked earlier that still carries the row does not bring it back.
 *
 * **A set created here stays in the table** (contract v1.4 R16, T24 — the mirror of the rule above): a list answer to a
 * request sent before the create's 202 arrived may not know the new row; taken as it is, it removed the row the page
 * had just put on top (and its count) while the set's job ran. `created` remembers the number at the 202; a list
 * answer numbered below it keeps the row on top and counts it, a list asked afterwards decides again (it was served
 * after the insert, with the page's filter).
 *
 * **The table** (`rowIds`, `total`) is kept here for that reason: the rows of the last list answer, plus / minus what
 * the person did since that list was requested. Only `replaceWith`, `created` and `drop` change `rowIds`.
 *
 * **Sets with an open job stay in the map** when a list answer no longer contains them (filter / search / page change),
 * so their loop and their end (account re-read) go on; the table shows only the list's own rows.
 */
import { computed, ref } from 'vue'
import type { TrackingSetView } from '#shared/types/voluum'
import { voluumKeepEvents, voluumRequestOrder, voluumSetAnswerApplies, voluumSetNeedsPoll } from '../utils/voluum'
import type { VoluumRequestOrder } from '../utils/voluum'

export interface VoluumSetStoreOptions {
  /** a set that was seen open is now over (job ended and its outcome written) — exactly once per open period */
  onEnd: (view: TrackingSetView) => void
  /** the page's request order (shared with the account); its own when not given */
  order?: VoluumRequestOrder
}

export function useVoluumSetStore(o: VoluumSetStoreOptions) {
  const order = o.order ?? voluumRequestOrder()
  const byId = ref<Record<string, TrackingSetView>>({})
  /** ids whose last stored view was open, or whose job the user just started (not reactive: only the end rule and `replaceWith` read it) */
  const open = new Set<string>()
  /** removed sets: id → the order's number at the removal (answers to requests sent before it do not bring the row back) */
  const gone = new Map<string, number>()
  /** R16 — sets created here and put in the table: id → the order's number at the 202 (a list asked before it does not remove the row); oldest first */
  const added = new Map<string, number>()
  /** the table: ids of the last list answer's rows, with the sets created here since on top and without those removed here */
  const rowIds = ref<string[]>([])
  /** the list's `total`, kept in step with `rowIds` (+1 per set created here that the answer did not know, −1 per row removed here) */
  const total = ref(0)

  function settle(view: TrackingSetView) {
    if (voluumSetNeedsPoll(view)) {
      open.add(view.id)
      return
    }
    if (open.delete(view.id)) o.onEnd(view)
  }

  /** `true` = the row was removed after request `seq` was sent; a later request that still shows it un-removes it */
  function removedSince(id: string, seq: number): boolean {
    const at = gone.get(id)
    if (at === undefined) return false
    if (seq < at) return true
    gone.delete(id)
    return false
  }

  /** one view from any reader, with the number its request took when it was sent; `false` = older than the stored view (or of a removed set), ignored */
  function upsert(view: TrackingSetView, seq: number): boolean {
    if (removedSince(view.id, seq)) return false
    const prev = byId.value[view.id]
    if (!voluumSetAnswerApplies(order, seq, prev, view)) return false
    byId.value = { ...byId.value, [view.id]: voluumKeepEvents(view, prev) }
    settle(view)
    return true
  }

  /**
   * R16 — the sets created here that the list answer of request `seq` does not carry although they belong to the
   * table: created (202 in hand) after that request was sent. Newest first. A request sent after the 202 was served
   * after the insert: its answer decides, and the set is forgotten here.
   */
  function addedSince(seq: number, answer: Set<string>): string[] {
    const ids: string[] = []
    for (const [id, at] of [...added]) {
      if (seq > at) added.delete(id)
      else if (!answer.has(id) && id in byId.value) ids.unshift(id)
    }
    return ids
  }

  /**
   * A list answer (one request number for all its rows; `answerTotal` = its `total`): the map keeps the answer's sets,
   * the `keep` ids (the open panel) and every set still open; each set of the answer is stored unless the answer is
   * older than the stored view. The table becomes the answer's rows — without those removed here after the list was
   * requested (`removedSince`), and with the sets created here after it on top (`addedSince`); `total` moves with both.
   */
  function replaceWith(sets: TrackingSetView[], seq: number, keep: string[] = [], answerTotal: number = sets.length): void {
    const listed = sets.filter(x => !removedSince(x.id, seq))
    const listedIds = listed.map(x => x.id)
    const kept = addedSince(seq, new Set(listedIds))
    const keepIds = new Set<string>([...listedIds, ...kept, ...keep, ...open])
    const next: Record<string, TrackingSetView> = {}
    for (const [id, v] of Object.entries(byId.value)) if (keepIds.has(id)) next[id] = v
    const applied: TrackingSetView[] = []
    for (const x of listed) {
      const prev = byId.value[x.id]
      if (!voluumSetAnswerApplies(order, seq, prev, x)) continue
      next[x.id] = voluumKeepEvents(x, prev)
      applied.push(x)
    }
    byId.value = next
    rowIds.value = [...kept, ...listedIds]
    total.value = Math.max(rowIds.value.length, answerTotal - (sets.length - listed.length) + kept.length)
    for (const x of applied) settle(x)
  }

  /**
   * The 202 of the user's own action on this set (create, "ทำต่อ"): **always stored** — it is the answer to what the
   * person just did, and no rule about older answers may hide it (T20 ignored a quick "ทำต่อ" whose `updatedAt` was
   * behind the failure's). The action started a job, so a period is open from here, and every request sent before this
   * moment is stale for the row. (Should a faster read have shown this job further on already, the next poll answer
   * shows that again — one read later, one end.)
   */
  function acted(view: TrackingSetView): number {
    const seq = order.acted(view.id)
    gone.delete(view.id)
    open.add(view.id)
    byId.value = { ...byId.value, [view.id]: voluumKeepEvents(view, byId.value[view.id]) }
    settle(view)
    return seq
  }

  /**
   * The 202 of `POST /tracking-sets`: `acted`, and — when the new set belongs to what the table shows (`inTable`: the
   * page's filter, search and page as they are now) — the row goes on top and is counted, unless a list answer already
   * brought it. R16: remembered with the number of this moment, so that a list answer asked before it (which may not
   * know the row) neither removes it nor its count (`addedSince`).
   */
  function created(view: TrackingSetView, inTable: boolean) {
    const seq = acted(view)
    if (!inTable) return
    added.set(view.id, seq)
    if (rowIds.value.includes(view.id)) return
    rowIds.value = [view.id, ...rowIds.value]
    total.value += 1
  }

  /**
   * The set is gone (404 / deleted): no end for it, and no answer asked before now brings it back. Returns `true` when
   * it was a row of the table (taken out, `total` one less).
   */
  function drop(id: string): boolean {
    open.delete(id)
    added.delete(id)
    gone.set(id, order.acted(id))
    const wasRow = rowIds.value.includes(id)
    if (wasRow) {
      rowIds.value = rowIds.value.filter(x => x !== id)
      total.value = Math.max(0, total.value - 1)
    }
    if (id in byId.value) byId.value = Object.fromEntries(Object.entries(byId.value).filter(([k]) => k !== id))
    return wasRow
  }

  /**
   * The poll engine ended a set's loop on an answer (its `onEnd`, right after its `onUpdate` = `upsert` of the same
   * answer). Normally the end was already handled by `upsert`; this covers an end the store has not seen yet.
   * Returns `true` when the stored view is still open: the engine ends only on a settled view (stage 2), and such a
   * view is refused by `upsert` only for its request number — the loop ended on an answer **asked before** something
   * newer (a resume accepted meanwhile, a later read answered first), so the caller follows the set again. The
   * followed loop's next read takes a new, higher number and cannot be refused for the same reason, so this does not
   * repeat by itself.
   */
  function pollEnded(view: TrackingSetView): boolean {
    const cur = byId.value[view.id]
    if (!cur) return false
    if (voluumSetNeedsPoll(cur)) return true
    if (open.delete(cur.id)) o.onEnd(cur)
    return false
  }

  /** ids the poll should follow (`useMssgPoll().track`) */
  const openIds = computed(() => Object.values(byId.value).filter(voluumSetNeedsPoll).map(v => v.id))

  return { byId, rowIds, total, sent: order.sent, upsert, replaceWith, acted, created, drop, pollEnded, openIds, isOpen: (id: string) => open.has(id) }
}
