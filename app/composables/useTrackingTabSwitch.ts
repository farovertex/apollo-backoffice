import type { FouralinkTrackingSettingView } from '#shared/types/tracking-domains'

/**
 * FEAT-109 Addition C — the one shared copy of the 4alink tracking switch that the Settings tab bar follows.
 * `settings.vue` calls `refresh()` (GOD only: an Admin never causes the 403 request); `settings/tracking-domains.vue`
 * calls `set()` after every successful read / write of the switch, so the tab appears / disappears without a reload.
 * A failed or unanswered read is off (no tab, no toast, no console error). A read that was started before a `set()`
 * never overwrites it (`version`, bumped by every `set()`; exposed read-only for followers of the confirmed value).
 */
export function useTrackingTabSwitch() {
  const enabled = useState<boolean>('fouralink-tracking-tab:enabled', () => false)
  const version = useState<number>('fouralink-tracking-tab:version', () => 0)

  /** record the value the API just confirmed (a GET or a successful PUT) */
  function set(value: boolean) {
    version.value++
    enabled.value = value === true
  }

  /** read `GET /settings/fouralink-tracking`; any failure = off */
  async function refresh() {
    const api = useApi()
    const started = version.value
    const value = await api<FouralinkTrackingSettingView>('/settings/fouralink-tracking', { retry: 0 })
      .then(res => res?.enabled === true)
      .catch(() => false)
    if (version.value !== started) return
    enabled.value = value
  }

  // FEAT-110 T20: `version` is exposed read-only so a follower (the Voluum nav item, `useVoluumNavShown`) watches the
  // confirmed changes without declaring this state key a second time
  return { enabled, version: readonly(version), set, refresh }
}
