<script setup lang="ts">
/**
 * Settings area (tab bar + `<NuxtPage/>` for `app/pages/settings/*`).
 *
 * BUG-037: the dashboard-template tabs (General / Members / Notifications / Security) and the Documentation
 * link were unimplemented sample content and are gone. The implemented screens are the GOD-only
 * `Auto top-up` tab from FEAT-030 (spec AS-13) and the GOD-only `UTM` tab from FEAT-038 (spec U3/AS-9) —
 * kept as a **computed** over the session so they only render for a GOD admin. The routes themselves stay
 * registered — `god-only` on each `app/pages/settings/*.vue` is the guard, and the API (`@Roles('GOD')`) is
 * the authority.
 * FEAT-080 — GOD-only `อัตราแลกเปลี่ยน` tab (`/settings/fx`, exchange rates; an Admin does not see it).
 * FEAT-076 — third tab `Prefixes` (`/settings/prefixes`, GOD + Admin; an Admin sees only that tab).
 * FEAT-077 — fourth tab `Telegram` (`/settings/telegram`, GOD only, after `Prefixes`).
 * FEAT-086 — tab `กฎปิด ad group` (`/settings/ad-group-guard`, GOD + Admin like `Prefixes`, right after it).
 * FEAT-090 — GOD-only tab `UTM keys` (`/settings/utm-keys`, one key = one owner) directly after `Prefixes`;
 * an Admin does not see it (`utm-keys-access` sends them back to `Prefixes`). Its table is as wide as the
 * prefixes one, so it shares the wide body.
 * FEAT-109 — GOD-only tab `Tracking domains` (`/settings/tracking-domains`, `god-only`) directly after `UTM keys`:
 * the Voluum tracking domains of 4alink links + the Voluum tracking script template; wide body for its table.
 * FEAT-109 Addition C — that tab is shown only while the 4alink tracking switch is on (`trackingTabShown`: a GOD and
 * `GET /settings/fouralink-tracking` → `enabled: true`; a failed read = off). The route and `god-only` are unchanged, so a
 * GOD typing the URL gets the page while off (the tab bar then has no active tab). The state is shared through
 * `useTrackingTabSwitch` — the page calls `set()` when the switch is read / changed there.
 */
import type { NavigationMenuItem } from '@nuxt/ui'

const { admin } = useAuth()
const route = useRoute()
// FEAT-076 — the Prefixes table has 7 columns; it gets a wider column than the form-style tabs
// FEAT-090 — the UTM-keys table has 9 columns; same wide body as the prefixes table
// FEAT-109 — the tracking-domains table + the template editor use the same wide body
const wide = computed(() => ['/settings/prefixes', '/settings/utm-keys', '/settings/tracking-domains'].some(p => route.path.startsWith(p)))

const isGod = computed(() => admin.value?.roles?.includes('GOD') === true)
const isAdmin = computed(() => admin.value?.roles?.includes('Admin') === true)

// the tab bar has no id scheme: a `data-*` key of a menu item lands on the link element
const TRACKING_TAB_ATTRS = { 'data-testid': 'st-tab-tracking-domains' }

// Addition C: read the switch only for a GOD (an Admin must not cause a 403 request); client only
const trackingSwitch = useTrackingTabSwitch()
const showTrackingTab = computed(() => trackingTabShown(isGod.value, trackingSwitch.enabled.value))
watch(isGod, (god) => {
  if (god && import.meta.client) void trackingSwitch.refresh()
}, { immediate: true })

// FEAT-076 — `Prefixes` (`prefixes-access`: GOD edits, Admin reads); an Admin sees only this tab
const links = computed<NavigationMenuItem[][]>(() => [[...(isGod.value
  ? [{
      label: 'Auto top-up',
      icon: 'i-lucide-zap',
      to: '/settings/auto-topup'
    }, {
      label: 'UTM',
      icon: 'i-lucide-link',
      to: '/settings/utm'
    }, {
      label: 'อัตราแลกเปลี่ยน',
      icon: 'i-lucide-badge-dollar-sign',
      to: '/settings/fx'
    }]
  : []), ...(isGod.value || isAdmin.value
  ? [{
      label: 'Prefixes',
      icon: 'i-lucide-tag',
      to: '/settings/prefixes'
    }]
  : []), ...(isGod.value
  ? [{
      // FEAT-090 — one UTM key = one owner admin; GOD moves a key here (`utm-keys-access`)
      label: 'UTM keys',
      icon: 'i-lucide-key-round',
      to: '/settings/utm-keys'
    }]
  : []), ...(showTrackingTab.value
  ? [{
      // FEAT-109 — Voluum tracking domains + tracking script template (GOD only, `god-only`), only while the switch is on.
      label: 'Tracking domains',
      icon: 'i-lucide-radar',
      to: '/settings/tracking-domains',
      ...TRACKING_TAB_ATTRS
    }]
  : []), ...(isGod.value || isAdmin.value
  ? [{
      // FEAT-086 — GOD (master switch + every workspace) and Admin (own workspace rules), `prefixes-access`
      label: 'กฎปิด ad group',
      icon: 'i-lucide-shield-alert',
      to: '/settings/ad-group-guard'
    }]
  : []), ...(isGod.value
  ? [{
      label: 'Telegram',
      icon: 'i-lucide-send',
      to: '/settings/telegram'
    }]
  : [])]])
</script>

<template>
  <UDashboardPanel id="settings" :ui="{ body: 'lg:py-12' }">
    <template #header>
      <UDashboardNavbar title="Settings">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
      </UDashboardNavbar>

      <UDashboardToolbar>
        <!-- NOTE: The `-mx-1` class is used to align with the `DashboardSidebarCollapse` button here. -->
        <!-- BUG-001: let the tab groups (root) and tabs (list) wrap on narrow viewports instead of overflowing the toolbar -->
        <UNavigationMenu
          :items="links"
          highlight
          class="-mx-1 flex-1"
          :ui="{ root: 'flex-wrap', list: 'flex-wrap' }"
        />
      </UDashboardToolbar>
    </template>

    <template #body>
      <div
        class="flex flex-col gap-4 sm:gap-6 lg:gap-12 w-full min-w-0 mx-auto"
        :class="wide ? 'lg:max-w-5xl' : 'lg:max-w-2xl'"
      >
        <NuxtPage />
      </div>
    </template>
  </UDashboardPanel>
</template>
