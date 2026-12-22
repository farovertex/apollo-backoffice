/**
 * FEAT-110 (spec "UI behaviour → Nav", AC-30) — the one shared copy of "show the Voluum nav item".
 *
 * The item is for GOD / Admin and only while the 4alink tracking switch is on (`VoluumAccountView.trackingEnabled`;
 * same "hidden until unlocked" rule as FEAT-109 Addition C). `useVoluumNavShown(allowed)` is what the layout calls:
 *   - reads `GET /voluum-account` **once per signed-in admin** (client only) — a Payment-only admin (`allowed` false)
 *     never causes the request;
 *   - a failed or unanswered read = hidden, no toast, no console error;
 *   - `/voluum` reports every account view it reads through `set()`, and a confirmed change of the switch in
 *     Settings → Tracking domains (`useTrackingTabSwitch().set()`, which bumps its `version`) is followed without a reload.
 * A read that was started before a `set()` never overwrites it (`version`).
 */
import type { VoluumAccountView } from '#shared/types/voluum'

export function useVoluumNav() {
  const enabled = useState<boolean>('voluum-nav:enabled', () => false)
  const version = useState<number>('voluum-nav:version', () => 0)
  /** the admin id the one read was made for (`null` = none yet) */
  const readFor = useState<string | null>('voluum-nav:read-for', () => null)

  /** record what the API just confirmed (a `VoluumAccountView` read by `/voluum`, or the Settings switch) */
  function set(value: boolean) {
    version.value++
    enabled.value = value === true
  }

  /** the one read per admin; `allowed` = GOD or Admin */
  async function ensure(adminId: string | null, allowed: boolean) {
    if (!import.meta.client) return
    if (!adminId || !allowed) {
      readFor.value = null
      enabled.value = false
      return
    }
    if (readFor.value === adminId) return
    readFor.value = adminId
    const started = version.value
    const api = useApi()
    const value = await api<VoluumAccountView>('/voluum-account', { retry: 0 })
      .then(res => res?.trackingEnabled === true)
      .catch(() => false)
    if (version.value !== started || readFor.value !== adminId) return
    enabled.value = value
  }

  return { enabled, set, ensure }
}

/** layout helper: whether the "Voluum" item is shown (`allowed` = the GOD / Admin nav gate) */
export function useVoluumNavShown(allowed: () => boolean) {
  const auth = useAuth()
  const nav = useVoluumNav()
  const trackingSwitch = useTrackingTabSwitch()

  watch(() => [auth.admin.value?.id ?? null, allowed()] as const, ([adminId, ok]) => {
    void nav.ensure(adminId, ok)
  }, { immediate: true })

  // Settings → Tracking domains confirmed a new switch value (its `set()` bumps `version`)
  watch(trackingSwitch.version, () => {
    nav.set(trackingSwitch.enabled.value)
  })

  return computed(() => allowed() && nav.enabled.value)
}
