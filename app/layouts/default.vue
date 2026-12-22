<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

const toast = useToast()
const auth = useAuth()

const open = ref(false)

/**
 * FEAT-095 — the shared notifications state (bell, slideover, toasts, sound). Started once when an admin is known
 * and stopped on logout. Client-only: `EventSource` and the timers do not exist during SSR.
 */
const notifications = useNotifications()
// string template ref → this setup ref (the composable's audio handle), so `play()` has a real element
const ntAudio = notifications.audioRef
watch(() => auth.admin.value?.id ?? null, (adminId) => {
  if (!import.meta.client) return
  if (adminId) notifications.start()
  else notifications.stop()
}, { immediate: true })

/**
 * FEAT-008 — display-only role filter for the nav (the API is the authority; a Payment-only admin that
 * types the URL still gets the 403 state on the page). Items without a role rule are always visible.
 */
const isTemplateManager = computed(() => {
  const roles = auth.admin.value?.roles ?? []
  return roles.includes('GOD') || roles.includes('Admin')
})

/**
 * FEAT-021 — the Cashier group (Top-ups) is for GOD / Payment / Admin (spec D9, D17, D18). Same display-only
 * rule as above: the API is the authority and `/topups` renders `tp-forbidden` for anybody else.
 */
const canSeeCashier = computed(() => {
  const roles = auth.admin.value?.roles ?? []
  return roles.includes('GOD') || roles.includes('Payment') || roles.includes('Admin')
})

/**
 * FEAT-009 — same display-only filter for the GOD-only Admin Management item; `middleware/god-only.ts` and the
 * API's `@Roles('GOD')` are what actually protect the page. (BUG-026: dropped by the FEAT-009 merge, restored.)
 */
const isGod = computed(() => (auth.admin.value?.roles ?? []).includes('GOD'))

/**
 * FEAT-110 — "Voluum" under "4alink Links": GOD / Admin, only while the 4alink tracking switch is on. One
 * `GET /voluum-account` per signed-in GOD / Admin (never for Payment); a failed read keeps the item hidden.
 */
const voluumNavShown = useVoluumNavShown(() => isTemplateManager.value)

/**
 * FEAT-076 (spec "UI behaviour", A6) — `Settings` is shown to GOD **and Admin**: an Admin lands on the read-only
 * `/settings/prefixes`. Payment stays without it. Display only — `prefixes-access` / `god-only` guard the pages.
 */
const canSeeSettings = computed(() => {
  const roles = auth.admin.value?.roles ?? []
  return roles.includes('GOD') || roles.includes('Admin')
})

/**
 * FEAT-049 — Media library (`/media-library`, functions 5.1/5.2/5.4) is a **public** library: the API guards it
 * with `AuthGuard` only, so every role sees the item (spec F9). Built once and spliced into whichever spot
 * applies: directly after "Ad templates" for a template manager (GOD/Admin), directly after "TikTok accounts"
 * for a Payment-only admin, who has no template group at all.
 */
function mediaLibraryLink() {
  return {
    label: 'Media library',
    icon: 'i-lucide-images',
    to: '/media-library',
    onSelect: () => {
      open.value = false
    }
  }
}

const links = computed(() => [[{
  // TASK-dashboard-home — the FEAT-069 dashboard is the home page: first item, every role (the API 403s a Payment admin
  // inside the page, no nav rule here). Replaced the template's "Home".
  label: 'Dashboard',
  icon: 'i-lucide-layout-dashboard',
  to: '/',
  onSelect: () => {
    open.value = false
  }
}, {
  label: 'Browser profiles',
  icon: 'i-lucide-app-window',
  to: '/browser-profiles',
  onSelect: () => {
    open.value = false
  }
}, {
  label: 'TikTok accounts',
  icon: 'i-lucide-user-round',
  to: '/tiktok-accounts',
  onSelect: () => {
    open.value = false
  }
  // FEAT-049 — a Payment-only admin has no template group: Media library sits right under TikTok accounts
}, ...(isTemplateManager.value ? [] : [mediaLibraryLink()]), ...(isTemplateManager.value
  ? [{
      // FEAT-008 — ad group templates (function 6.8), directly under TikTok accounts, above Proxies;
      // hidden when the admin has neither GOD nor Admin (Payment-only)
      label: 'Ad group templates',
      icon: 'i-lucide-layout-template',
      to: '/ad-group-templates',
      onSelect: () => {
        open.value = false
      }
    }, {
      // FEAT-012 — ad templates (function 6.9), directly under Ad group templates; same role gate
      label: 'Ad templates',
      icon: 'i-lucide-clapperboard',
      to: '/ad-templates',
      onSelect: () => {
        open.value = false
      }
      // FEAT-049 — Media library, directly under Ad templates and above Launch ads (spec "UI behaviour")
    }, mediaLibraryLink(), {
      // FEAT-016 — launch ads (functions 6.2–6.4), directly under Media library; same role gate
      label: 'Launch ads',
      icon: 'i-lucide-rocket',
      to: '/launch-ads',
      onSelect: () => {
        open.value = false
      }
    }, {
      // FEAT-016 — campaign orders report (functions 6.5, 6.6); no badge here (no polling in the layout, A7)
      label: 'Orders',
      icon: 'i-lucide-list-checks',
      to: '/orders',
      onSelect: () => {
        open.value = false
      }
    }, {
      // FEAT-020 — ads report (api-contract §6.1), directly after Orders; same role gate, no badge
      label: 'Reports',
      icon: 'i-lucide-chart-no-axes-combined',
      to: '/reports',
      onSelect: () => {
        open.value = false
      }
    }, {
      // FEAT-056 — Ads monitor (3 tabs + On/off switch), directly after Report Banned accounts; GOD/Admin only
      label: 'Ads monitor',
      icon: 'i-lucide-toggle-left',
      to: '/ads-monitor',
      onSelect: () => {
        open.value = false
      }
    }, {
      // FEAT-035 — report summary grouped by TikTok account / advertiser / ads, directly after Reports
      label: 'Report summary',
      icon: 'i-lucide-sigma',
      to: '/reports/summary',
      onSelect: () => {
        open.value = false
      }
    }, {
      // FEAT-043 — advertisers TikTok has currently banned that still own ads, directly after Report summary
      label: 'Report Banned accounts',
      icon: 'i-lucide-ban',
      to: '/reports/banned',
      onSelect: () => {
        open.value = false
      }
    }, {
      // FEAT-040 — UTM report (register/deposit per UTM key vs. ad spend), directly after Ads monitor
      label: 'UTM',
      icon: 'i-lucide-link-2',
      to: '/reports/utm',
      onSelect: () => {
        open.value = false
      }
    }, {
      // FEAT-089 — post performance report, directly after Performance; same role gate (spec "UI behaviour")
      label: 'Posts',
      icon: 'i-lucide-clapperboard',
      to: '/reports/posts',
      onSelect: () => {
        open.value = false
      }
    }, {
      // FEAT-100 — mssg Pages, directly after Posts as in the design; same GOD/Admin gate (Payment: no item, the
      // page's `mssg-pages-access` middleware redirects, the API answers 403)
      label: 'mssg Pages',
      icon: 'i-lucide-message-circle',
      to: '/mssg-pages',
      onSelect: () => {
        open.value = false
      }
    }, {
      // FEAT-107 — 4alink Links (bio links with the ClickButton script), between mssg Pages and Pixel; same GOD/Admin
      // gate (Payment: no item, the page reuses `mssg-pages-access`, the API answers 403)
      label: '4alink Links',
      icon: 'i-lucide-link',
      to: '/fouralink-links',
      onSelect: () => {
        open.value = false
      }
    }, ...(voluumNavShown.value
      ? [{
          // FEAT-110 — Voluum tracking sets, directly under 4alink Links (see `voluumNavShown`)
          'label': 'Voluum',
          'icon': 'i-lucide-radar',
          'to': '/voluum',
          'data-testid': 'nav-voluum',
          'onSelect': () => {
            open.value = false
          }
        }]
      : []), {
      // FEAT-102 — Pixel (BC pixel + click event + link + activation), directly after mssg Pages; same GOD/Admin
      // gate (Payment: no item, the page reuses `mssg-pages-access`, the API answers 403)
      label: 'Pixel',
      icon: 'i-lucide-target',
      to: '/bc-pixels',
      onSelect: () => {
        open.value = false
      }
    }, {
      // FEAT-111 — TikTok Events test runner, directly after Pixel; same GOD/Admin gate (Payment: no item, the page
      // reuses `mssg-pages-access`, the API answers 403). Explicit `value` so the item never moves another group's key
      value: 'tiktok-events',
      label: 'TikTok Events',
      icon: 'i-lucide-radio-tower',
      to: '/tiktok-events',
      onSelect: () => {
        open.value = false
      }
    }, {
      // FEAT-094 — admin challenge page, directly after Posts; same role gate (spec "UI behaviour")
      label: 'Challenge',
      icon: 'i-lucide-trophy',
      to: '/reports/challenge',
      onSelect: () => {
        open.value = false
      }
    }]
  : []), ...(canSeeCashier.value
  ? [{
      // FEAT-021 — Cashier → Top-ups (AC-18); GOD / Payment / Admin, Admin read-only inside the page
      // BUG-154 — explicit `value`: UNavigationMenu keys a group's open state by `value`, else by its index, and reads
      // `defaultOpen` once at mount, so an item added above later (FEAT-110 "Voluum") left the open key on another index
      value: 'cashier',
      label: 'Cashier',
      icon: 'i-lucide-wallet',
      type: 'trigger' as const,
      defaultOpen: true,
      children: [{
        label: 'Top-ups',
        to: '/topups',
        onSelect: () => {
          open.value = false
        }
      }]
    }]
  : []), {
  // FEAT-006 — proxy list (function 2.9), directly under TikTok accounts; Settings stays last
  label: 'Proxies',
  icon: 'i-lucide-network',
  to: '/proxies',
  onSelect: () => {
    open.value = false
  }
}, ...(isGod.value
  ? [{
      // FEAT-009 — Admin Management (functions 0.2–0.5), after Proxies; Settings stays last
      label: 'Admin Management',
      icon: 'i-lucide-shield-check',
      to: '/admins',
      onSelect: () => {
        open.value = false
      }
    }]
  : []), ...(canSeeSettings.value
  ? [{
      // BUG-037 — Settings, last item. FEAT-076: GOD (Auto top-up · UTM · Prefixes) and Admin (Prefixes only)
      label: 'Settings',
      icon: 'i-lucide-settings',
      to: '/settings',
      onSelect: () => {
        open.value = false
      }
    }]
  : [])]] satisfies NavigationMenuItem[][])

// BUG-004 — the template's second group ("Code" → "View page source" on github.com/nuxt-ui-templates/dashboard)
// is removed: the search palette only offers this app's own routes, and nothing in the BO links to a third party.
const groups = computed(() => [{
  id: 'links',
  label: 'Go to',
  items: links.value.flat()
}])

/**
 * FEAT-009 — one-shot flash messages (`app/utils/flash.ts`). A middleware that redirects during the **server**
 * render leaves its message in the `bo-flash` cookie; it is shown once here and cleared. On the client the
 * middleware toasts directly, so nothing is left in the cookie there.
 * BUG-009: consumed on mount (direct URL load → SSR redirect → fresh page) and in `router.afterEach`, which —
 * unlike a `route.fullPath` watcher — also fires when a guard redirects back to the route the user is already on.
 */
function showFlash() {
  const flash = takeFlash()
  if (!flash) return
  toast.add({ title: flash.title, description: flash.description, color: flash.color ?? 'info' })
}

const stopFlashHook = useRouter().afterEach(() => showFlash())
onUnmounted(stopFlashHook)

onMounted(async () => {
  showFlash()

  const cookie = useCookie('cookie-consent')
  if (cookie.value === 'accepted') {
    return
  }

  toast.add({
    title: 'We use first-party cookies to enhance your experience on our website.',
    duration: 0,
    close: false,
    actions: [{
      label: 'Accept',
      color: 'neutral',
      variant: 'outline',
      onClick: () => {
        cookie.value = 'accepted'
      }
    }, {
      label: 'Opt out',
      color: 'neutral',
      variant: 'ghost'
    }]
  })
})
</script>

<template>
  <UDashboardGroup unit="rem">
    <UDashboardSidebar
      id="default"
      v-model:open="open"
      collapsible
      resizable
      class="bg-elevated/25"
      :ui="{ footer: 'lg:border-t lg:border-default' }"
    >
      <template #header="{ collapsed }">
        <TeamsMenu :collapsed="collapsed" />
      </template>

      <template #default="{ collapsed }">
        <NotificationsBell :collapsed="collapsed" />

        <UDashboardSearchButton :collapsed="collapsed" class="bg-transparent ring-default" />

        <UNavigationMenu
          :collapsed="collapsed"
          :items="links[0]"
          orientation="vertical"
          tooltip
          popover
        />
      </template>

      <template #footer="{ collapsed }">
        <UserMenu :collapsed="collapsed" />
      </template>
    </UDashboardSidebar>

    <UDashboardSearch :groups="groups" />

    <slot />

    <NotificationsSlideover />

    <!-- FEAT-095 — the single hidden audio + the QA observation point for the live/toast/sound mechanism -->
    <span
      data-testid="nt-root"
      class="sr-only"
      aria-hidden="true"
      :data-nt-stream="notifications.streamState.value"
      :data-nt-events="notifications.events.value"
      :data-nt-toasts="notifications.toasts.value"
      :data-nt-sound-played="notifications.soundPlayed.value"
      :data-nt-sound-blocked="notifications.soundBlocked.value ? '1' : '0'"
      :data-nt-prefs="notifications.prefs.loaded ? 'ready' : 'loading'"
    >
      <audio
        ref="ntAudio"
        data-testid="nt-audio"
        :src="NT_SOUND_SRC"
        preload="auto"
      />
    </span>
  </UDashboardGroup>
</template>
