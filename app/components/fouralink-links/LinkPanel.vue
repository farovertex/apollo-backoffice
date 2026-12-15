<script setup lang="ts">
/**
 * FEAT-107 (spec "UI behaviour → Link panel", AC-16, AC-19, AC-26) — the slideover of one link (`fl-panel`, full width
 * on mobile), opened from the link name. It renders the page's latest view of the link (the page owns the list, the
 * 2 s poll and every POST, so the row and the panel never disagree) and emits `refresh` / `restore`.
 *
 * Header: URL, "id · workspace · สร้างโดย · อ่านล่าสุด", รีเฟรช, close; "แก้ไขใน 4alink" (`editUrl`) and
 * "เปิดหน้าสาธารณะ" (`url`) open a new tab. Cards: 1 · สคริปต์ ClickButton (badge, sentence from the snapshot,
 * "คัดลอกสคริปต์" = the `script` of `GET /fouralink-links/script`, read once per panel, "วางสคริปต์กลับ" enabled only
 * when the API would accept it) · 2 · ปุ่มบนหน้า · 3 · Pixel (`…last4` only; the create button is disabled and sends
 * nothing — block B) · ประวัติ (events newest first). The draft's pixel name, "Active" badge and event count are block B
 * data and are not shown.
 *
 * Addition A2 (contract v1.3 §9, AC-38): inside card 1, "สคริปต์ในช่อง Custom JS" — the pieces of `snapshot.scripts`, the
 * full text read-only (`fl-customjs-code`: monospace, scrolls inside its own box, never widens the panel) with "อ่านเมื่อ …",
 * "อ่านค่าใหม่" (= refresh) and "แก้ไข Custom JS" (`fouralinkCanEditCustomJs`; the page opens the editor modal). The list
 * answer never carries the text, so the page reads `GET /fouralink-links/:id` when the panel opens (`detailState`).
 * Unknown text → the refresh hint, too long → its own text; neither offers the edit button.
 *
 * FEAT-109 (spec "UI behaviour → Link panel", AC-29; contract v1 §1.1, §4.1, §4.5): the script list names a `voluum`
 * piece "Voluum Tracking Script · <domain>"; `fl-panel-voluum-state[data-state]` says placed / removed / other domain
 * (naming it) / incomplete; the restore button says what it will put back (`fouralinkRestorePanelLabel`, `data-restore`)
 * and is disabled when nothing would be written. Buttons card: "ผ่าน Voluum" / "ไม่ผ่าน Voluum" per button
 * (`data-via-voluum`), the Click URL + "คัดลอก" (`fl-panel-click-url`, `fl-panel-click-copy`), and the first-button-failed
 * line (`fl-panel-first-button-failed`). Rows without a tracking domain show none of these. The pixel button stays disabled.
 */
import type { FouralinkAccountView, FouralinkLinkView, FouralinkRowAction, FouralinkScriptResponse } from '#shared/types/fouralink'

const props = defineProps<{
  link: FouralinkLinkView | null
  nowMs: number
  /** the action whose POST is in flight for this link */
  requesting: FouralinkRowAction | null
  pollTimedOut: boolean
  /** the central account (edit is hidden while it is unusable) */
  account: FouralinkAccountView | null
  /** the page's read of `GET /fouralink-links/:id` for this panel: `loading` / `error`, `null` = done */
  detailState: 'loading' | 'error' | null
}>()

const emit = defineEmits<{
  refresh: [row: FouralinkLinkView]
  restore: [row: FouralinkLinkView]
  editCustomJs: [row: FouralinkLinkView]
  reloadDetail: [id: string]
}>()

const open = defineModel<boolean>('open', { default: false })
const slideoverContent = computed(() => ({
  'data-testid': 'fl-panel',
  'data-state': props.link?.state ?? '',
  'data-link-id': props.link?.id ?? ''
}) as Record<string, unknown>)

const api = useApi()
const toast = useToast()
const { copy } = useClipboard({ legacy: true })

const script = ref<string | null>(null)
const copying = ref(false)
const copied = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | null = null

async function copyScript() {
  if (copying.value) return
  copying.value = true
  try {
    if (script.value === null) {
      const res = await api<FouralinkScriptResponse>('/fouralink-links/script', { retry: 0 })
      script.value = res.script
    }
    await copy(script.value)
    copied.value = true
    if (copiedTimer) clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => {
      copied.value = false
    }, 2000)
    toast.add({ title: 'คัดลอกสคริปต์แล้ว', description: 'วางในช่อง Custom JS ของ 4alink ได้เลย', color: 'success' })
  } catch (e) {
    toast.add({ title: 'คัดลอกสคริปต์ไม่สำเร็จ', description: fouralinkFailure(e, 'โหลดสคริปต์ไม่สำเร็จ').message, color: 'error' })
  } finally {
    copying.value = false
  }
}

onUnmounted(() => {
  if (copiedTimer) clearTimeout(copiedTimer)
})

const link = computed(() => props.link)
const snapshot = computed(() => props.link?.snapshot ?? null)
const scriptState = computed(() => (props.link ? fouralinkScriptState(props.link) : 'pending'))
const jobOpen = computed(() => fouralinkJobIsOpen(props.link?.job))
/** R4: the job failed, the API has not written the outcome yet */
const awaitingOutcome = computed(() => !!props.link && fouralinkLinkAwaitsOutcome(props.link))
const busy = computed(() => jobOpen.value || !!props.requesting)
const refreshing = computed(() => props.requesting === 'refresh' || (jobOpen.value && props.link?.job?.type === 'fouralinkRead'))
const restoring = computed(() => props.requesting === 'restore' || (jobOpen.value && props.link?.job?.type === 'fouralinkScriptRestore'))
const canRefresh = computed(() => !!props.link && fouralinkCanRefresh(props.link) && !props.requesting)
const canRestore = computed(() => !!props.link && fouralinkCanRestore(props.link) && !props.requesting)
const restoreKind = computed(() => (props.link ? fouralinkRestoreKind(fouralinkRestorePlan(props.link)) : 'none'))
const restoreTitle = computed(() => {
  if (!props.link || canRestore.value) return undefined
  if (busy.value) return 'มีงานของลิงก์นี้กำลังทำอยู่'
  const vs = voluumState.value
  if (scriptState.value === 'present' && (vs === 'otherDomain' || vs === 'partial')) return V.restoreNotFixable
  if (scriptState.value === 'present') return props.link.trackingDomain ? V.restoreNothing : 'สคริปต์ยังอยู่ในลิงก์นี้'
  return 'วางสคริปต์ได้เฉพาะลิงก์ที่มีอยู่ใน 4alink'
})

// ── FEAT-109: Voluum state, Click URL, first button ──
const V = FOURALINK_VOLUUM_TEXT
const hasDomain = computed(() => !!props.link?.trackingDomain)
const voluumState = computed(() => (props.link ? fouralinkVoluumState(props.link) : null))
const voluumText = computed(() => (props.link ? fouralinkVoluumPanelText(props.link) : null))
const clickUrl = computed(() => (props.link ? fouralinkRowClickUrl(props.link) : null))
const clickCopied = ref(false)
let clickCopiedTimer: ReturnType<typeof setTimeout> | null = null
async function copyClickUrl() {
  if (!clickUrl.value) return
  try {
    await copy(clickUrl.value)
    clickCopied.value = true
    if (clickCopiedTimer) clearTimeout(clickCopiedTimer)
    clickCopiedTimer = setTimeout(() => {
      clickCopied.value = false
    }, 2000)
    toast.add({ title: V.copiedToast, description: clickUrl.value, color: 'success' })
  } catch {
    toast.add({ title: V.copyFailed, color: 'error' })
  }
}
onUnmounted(() => {
  if (clickCopiedTimer) clearTimeout(clickCopiedTimer)
})

const meta = computed(() => {
  const l = props.link
  if (!l) return ''
  const parts: string[] = []
  if (l.linkId) parts.push(`id ${l.linkId}`)
  if (l.workspaceName) parts.push(l.workspaceName)
  if (l.createdBy?.name) parts.push(`สร้างโดย ${l.createdBy.name}`)
  parts.push(`อ่านล่าสุด ${l.snapshot?.readAt ? fouralinkAgo(l.snapshot.readAt, props.nowMs) : '—'}`)
  return parts.join(' · ')
})

const events = computed(() => fouralinkEventsNewestFirst(props.link?.events))
const buttons = computed(() => snapshot.value?.buttons ?? [])
const pixels = computed(() => snapshot.value?.pixelCodesLast4 ?? [])

// ── Custom JS (A2) ──
const CJ = FOURALINK_CUSTOM_JS_TEXT
const customJsStatus = computed(() => fouralinkCustomJsStatus(snapshot.value))
const customJs = computed(() => snapshot.value?.customJs ?? '')
const scripts = computed(() => {
  const list = snapshot.value?.scripts
  return Array.isArray(list) ? list : []
})
const customJsLines = computed(() => (customJs.value ? customJs.value.split('\n').length : 0))
const canEditCustomJs = computed(() => !!props.link && fouralinkCanEditCustomJs(props.link, props.account, !!props.requesting))
const savingCustomJs = computed(() => props.link?.job?.type === 'fouralinkCustomJsSave' && (jobOpen.value || awaitingOutcome.value))
const customJsReadAt = computed(() => {
  const s = snapshot.value
  if (!s?.readAt) return ''
  const parts = [`อ่านเมื่อ ${fouralinkDateTime(s.readAt)}`]
  if (customJsStatus.value === 'text') parts.push(`${fouralinkNumber(customJs.value.length)} ตัวอักษร`, `${fouralinkNumber(customJsLines.value)} บรรทัด`)
  return parts.join(' · ')
})
const SCRIPT_ICON: Record<string, string> = {
  apollo: 'i-lucide-mouse-pointer-click',
  voluum: 'i-lucide-radar',
  external: 'i-lucide-globe',
  inline: 'i-lucide-code',
  other: 'i-lucide-file-text'
}

const statusAlert = computed<{ color: 'info' | 'error' | 'warning', title: string, description?: string, code: string } | null>(() => {
  const l = props.link
  if (!l) return null
  if (fouralinkIsCreating(l)) return { color: 'info', title: fouralinkCreateStepText(fouralinkCreateStep(l), fouralinkCreateStepTotal(l)), description: fouralinkJobProgressText(l.job), code: '' }
  if (l.state === 'failed') return { color: 'error', title: FOURALINK_TEXT.createFailed, description: fouralinkErrorText(l.lastError?.code), code: l.lastError?.code ?? '' }
  if (l.state === 'gone') return { color: 'error', title: FOURALINK_TEXT.gone, description: 'ค่าด้านล่างเป็นค่าล่าสุดที่อ่านได้ก่อนลิงก์หายไป', code: l.lastError?.code ?? '' }
  if (awaitingOutcome.value) return { color: 'info', title: FOURALINK_TEXT.awaitingOutcome, code: '' }
  if (l.lastError) {
    const saveFailed = l.job?.type === 'fouralinkCustomJsSave' && !!fouralinkJobError(l)
    return { color: 'warning', title: saveFailed ? CJ.failed : 'งานล่าสุดไม่สำเร็จ', description: fouralinkErrorText(l.lastError.code), code: l.lastError.code }
  }
  if (jobOpen.value) return { color: 'info', title: fouralinkJobTypeText(l.job?.type), description: fouralinkJobProgressText(l.job), code: '' }
  return null
})

const CARD = 'flex flex-col gap-2 rounded-lg border border-default p-4'
</script>

<template>
  <USlideover
    v-model:open="open"
    :content="slideoverContent"
    :ui="{ content: 'w-full max-w-full sm:max-w-xl' }"
  >
    <template #header>
      <div class="flex w-full min-w-0 items-start gap-2">
        <div class="min-w-0 flex-1 space-y-1">
          <h2 class="text-base font-semibold break-all text-highlighted" data-testid="fl-panel-title">
            {{ link ? fouralinkDisplayUrl(link) : '4alink' }}
          </h2>
          <p class="text-xs break-words text-muted" data-testid="fl-panel-meta">
            {{ meta }}
          </p>
        </div>
        <UButton
          v-if="link && link.state !== 'creating' && link.state !== 'failed'"
          label="รีเฟรช"
          icon="i-lucide-refresh-cw"
          color="neutral"
          variant="outline"
          size="sm"
          :ui="{ label: 'hidden sm:inline' }"
          aria-label="รีเฟรช"
          :loading="refreshing"
          :disabled="!canRefresh"
          data-testid="fl-panel-refresh"
          @click="link && emit('refresh', link)"
        />
        <UButton
          icon="i-lucide-x"
          color="neutral"
          variant="ghost"
          size="sm"
          aria-label="ปิด"
          data-testid="fl-panel-close"
          @click="open = false"
        />
      </div>
    </template>

    <template #body>
      <div v-if="!link" class="flex flex-col items-center gap-3 py-10 text-center" data-testid="fl-panel-missing">
        <UIcon name="i-lucide-link-2-off" class="size-8 text-dimmed" />
        <p class="text-sm text-muted">
          ไม่พบลิงก์นี้ในรายการแล้ว
        </p>
      </div>

      <div v-else class="flex flex-col gap-3">
        <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <UButton
            label="แก้ไขใน 4alink"
            icon="i-lucide-pencil"
            color="neutral"
            variant="outline"
            class="justify-center"
            :to="fouralinkSafeHref(link.editUrl)"
            :disabled="!fouralinkSafeHref(link.editUrl)"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="fl-panel-edit"
          />
          <UButton
            label="เปิดหน้าสาธารณะ"
            icon="i-lucide-external-link"
            color="neutral"
            variant="outline"
            class="justify-center"
            :to="fouralinkSafeHref(link.url)"
            :disabled="!fouralinkSafeHref(link.url)"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="fl-panel-public"
          />
        </div>

        <UAlert
          v-if="statusAlert"
          :color="statusAlert.color"
          variant="subtle"
          :icon="statusAlert.color === 'info' ? 'i-lucide-loader-circle' : 'i-lucide-triangle-alert'"
          :ui="{ icon: statusAlert.color === 'info' ? 'animate-spin' : '' }"
          :title="statusAlert.title"
          :description="statusAlert.description"
          data-testid="fl-panel-status"
          :data-code="statusAlert.code"
        />
        <p v-if="(jobOpen || awaitingOutcome) && pollTimedOut" class="text-xs text-warning" data-testid="fl-panel-poll-timeout">
          {{ jobOpen ? FOURALINK_TEXT.pollTimeout : FOURALINK_TEXT.outcomeTimeout }}
        </p>

        <!-- 1 · script -->
        <section :class="CARD" data-testid="fl-card-script" :data-script="scriptState">
          <div class="flex items-center gap-2">
            <h3 class="flex-1 text-sm font-semibold text-highlighted">
              1 · สคริปต์ ClickButton
            </h3>
            <UBadge
              :color="FOURALINK_SCRIPT_COLOR[scriptState]"
              variant="subtle"
              data-testid="fl-card-script-badge"
              :data-script="scriptState"
            >
              {{ FOURALINK_SCRIPT_TEXT[scriptState] }}
            </UBadge>
          </div>
          <p class="text-sm text-muted" data-testid="fl-card-script-text">
            {{ fouralinkScriptSentence(link) }}
          </p>
          <p
            v-if="voluumState && voluumText"
            class="flex items-start gap-1.5 text-sm break-words"
            :class="voluumState === 'placed' ? 'text-success' : voluumState === 'absent' ? 'text-warning' : 'text-error'"
            data-testid="fl-panel-voluum-state"
            :data-state="voluumState"
          >
            <UIcon
              :name="voluumState === 'placed' ? 'i-lucide-circle-check' : 'i-lucide-triangle-alert'"
              class="mt-0.5 size-4 shrink-0"
            />
            <span class="min-w-0">{{ voluumText }}</span>
          </p>
          <div class="flex flex-wrap gap-2">
            <UButton
              :label="copied ? 'คัดลอกแล้ว' : 'คัดลอกสคริปต์'"
              :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'"
              color="neutral"
              variant="outline"
              size="sm"
              :loading="copying"
              data-testid="fl-card-script-copy"
              @click="copyScript"
            />
            <UButton
              :label="fouralinkRestorePanelLabel(link)"
              icon="i-lucide-clipboard-paste"
              :color="canRestore || restoring ? 'primary' : 'neutral'"
              variant="outline"
              size="sm"
              :loading="restoring"
              :disabled="!canRestore"
              :title="restoreTitle"
              data-testid="fl-card-script-restore"
              :data-restore="restoreKind"
              @click="emit('restore', link)"
            />
          </div>

          <!-- Custom JS: script list + full code + edit (A2) -->
          <div
            class="flex min-w-0 flex-col gap-2 border-t border-default pt-3"
            data-testid="fl-customjs"
            :data-status="customJsStatus"
            :data-saving="savingCustomJs ? 'true' : 'false'"
          >
            <div class="flex flex-wrap items-center gap-2">
              <h4 class="min-w-0 flex-1 basis-40 text-sm font-medium text-highlighted">
                {{ CJ.listTitle }}
              </h4>
              <UButton
                v-if="link.state === 'ready' || link.state === 'scriptPending' || link.state === 'gone'"
                :label="CJ.refresh"
                icon="i-lucide-refresh-cw"
                color="neutral"
                variant="outline"
                size="xs"
                :loading="refreshing"
                :disabled="!canRefresh"
                data-testid="fl-customjs-refresh"
                @click="emit('refresh', link)"
              />
              <UButton
                v-if="canEditCustomJs"
                :label="CJ.edit"
                icon="i-lucide-square-pen"
                color="primary"
                variant="soft"
                size="xs"
                data-testid="fl-customjs-edit"
                @click="emit('editCustomJs', link)"
              />
            </div>

            <p v-if="customJsStatus === 'unknown'" class="text-sm text-muted" data-testid="fl-customjs-unknown">
              {{ CJ.unknown }}
            </p>

            <template v-else-if="customJsStatus === 'notLoaded'">
              <div v-if="detailState === 'error'" class="flex flex-wrap items-center gap-2 text-sm text-error" data-testid="fl-customjs-load-error">
                <span>{{ CJ.loadFailed }}</span>
                <UButton
                  label="ลองใหม่"
                  icon="i-lucide-rotate-ccw"
                  color="neutral"
                  variant="outline"
                  size="xs"
                  data-testid="fl-customjs-load-retry"
                  @click="emit('reloadDetail', link.id)"
                />
              </div>
              <p v-else class="flex items-center gap-1.5 text-sm text-muted" data-testid="fl-customjs-loading">
                <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
                {{ CJ.loading }}
              </p>
            </template>

            <template v-else>
              <p v-if="customJsReadAt" class="text-xs text-muted" data-testid="fl-customjs-read-at">
                {{ customJsReadAt }}
              </p>
              <ul v-if="scripts.length" class="flex flex-col gap-1" data-testid="fl-customjs-scripts">
                <li
                  v-for="(piece, i) in scripts"
                  :key="i"
                  class="flex min-w-0 items-start gap-1.5 text-sm text-toned"
                  data-testid="fl-customjs-script"
                  :data-kind="piece.kind"
                  :data-src="piece.src ?? ''"
                  :data-lines="piece.lines"
                >
                  <UIcon :name="SCRIPT_ICON[piece.kind] ?? SCRIPT_ICON.other!" class="mt-0.5 size-4 shrink-0 text-muted" />
                  <span class="min-w-0 break-all">{{ fouralinkScriptPieceText(piece) }}</span>
                </li>
              </ul>
              <p v-if="scripts.length >= 50" class="text-xs text-muted">
                {{ CJ.listCapped }}
              </p>
              <p v-if="customJsStatus === 'empty'" class="text-sm text-muted" data-testid="fl-customjs-empty">
                {{ CJ.empty }}
              </p>
              <p v-else-if="customJsStatus === 'tooLong'" class="text-sm text-warning" data-testid="fl-customjs-too-long">
                {{ CJ.tooLong }}
              </p>
              <pre
                v-else-if="customJsStatus === 'text'"
                class="max-h-80 max-w-full min-w-0 overflow-auto rounded-md border border-default bg-elevated/50 p-3 font-mono text-xs leading-5 whitespace-pre text-default"
                tabindex="0"
                aria-label="โค้ดในช่อง Custom JS"
                data-testid="fl-customjs-code"
              >{{ customJs }}</pre>
            </template>
          </div>
        </section>

        <!-- 2 · buttons -->
        <section :class="CARD" data-testid="fl-card-buttons">
          <div class="flex items-center gap-2">
            <h3 class="flex-1 text-sm font-semibold text-highlighted">
              2 · ปุ่มบนหน้า
            </h3>
            <UBadge color="neutral" variant="subtle" data-testid="fl-card-buttons-count">
              {{ snapshot ? `${buttons.length} ปุ่ม` : '—' }}
            </UBadge>
          </div>
          <ul v-if="buttons.length" class="flex flex-col">
            <li
              v-for="b in buttons"
              :key="b.blockId"
              class="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-default py-2"
              data-testid="fl-card-button"
              :data-block-id="b.blockId"
              :data-via-voluum="hasDomain ? (b.viaVoluum === true ? 'true' : 'false') : undefined"
            >
              <span class="min-w-0 flex-1 basis-40 font-medium break-words text-highlighted">{{ b.text || '(ไม่มีชื่อ)' }}</span>
              <span class="max-w-full truncate text-xs text-muted" :title="b.href">{{ fouralinkHrefText(b.href) }}</span>
              <UBadge
                v-if="hasDomain"
                :color="b.viaVoluum === true ? 'success' : 'neutral'"
                variant="subtle"
                size="sm"
                class="shrink-0 whitespace-nowrap"
                data-testid="fl-card-button-voluum"
              >
                {{ b.viaVoluum === true ? V.viaVoluum : V.notViaVoluum }}
              </UBadge>
            </li>
          </ul>
          <p v-else class="border-t border-default pt-2 text-sm text-muted" data-testid="fl-card-buttons-empty">
            {{ snapshot ? 'ยังไม่มีปุ่มบนหน้า' : 'ยังไม่ได้อ่านค่าจาก 4alink' }}
          </p>
          <p
            v-if="link.firstButtonFailed"
            class="flex items-start gap-1.5 text-sm text-warning"
            data-testid="fl-panel-first-button-failed"
          >
            <UIcon name="i-lucide-triangle-alert" class="mt-0.5 size-4 shrink-0" />
            {{ V.firstButtonFailed }}
          </p>
          <p class="text-xs text-muted">
            {{ FOURALINK_TEXT.buttonsNote }}
          </p>
          <div
            v-if="clickUrl"
            class="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-default bg-elevated/40 px-3 py-2 text-sm"
          >
            <span class="text-muted">{{ V.clickUrlLabel }}</span>
            <code
              class="min-w-0 flex-1 basis-48 font-mono text-xs break-all text-highlighted"
              data-testid="fl-panel-click-url"
            >{{ clickUrl }}</code>
            <UButton
              :label="clickCopied ? V.copied : V.copy"
              :icon="clickCopied ? 'i-lucide-check' : 'i-lucide-copy'"
              color="neutral"
              variant="outline"
              size="xs"
              data-testid="fl-panel-click-copy"
              @click="copyClickUrl"
            />
          </div>
        </section>

        <!-- 3 · pixel -->
        <section :class="CARD" data-testid="fl-card-pixels">
          <div class="flex items-center gap-2">
            <h3 class="flex-1 text-sm font-semibold text-highlighted">
              3 · Pixel
            </h3>
          </div>
          <div v-if="pixels.length" class="flex flex-wrap gap-1.5 border-t border-default pt-2">
            <UBadge
              v-for="code in pixels"
              :key="code"
              color="success"
              variant="subtle"
              class="font-mono"
              data-testid="fl-card-pixel"
              :data-code="code"
            >
              …{{ code }}
            </UBadge>
          </div>
          <p v-else class="border-t border-default pt-2 text-sm text-muted" data-testid="fl-card-pixels-empty">
            ยังไม่มี pixel บนลิงก์นี้
          </p>
          <p class="text-xs text-muted">
            {{ FOURALINK_TEXT.pixelNote }}
          </p>
          <UButton
            :label="FOURALINK_TEXT.pixelCreatePending"
            icon="i-lucide-target"
            color="neutral"
            variant="outline"
            size="sm"
            class="self-start"
            disabled
            data-testid="fl-card-pixels-create"
          />
        </section>

        <!-- history -->
        <section :class="CARD" data-testid="fl-card-history">
          <h3 class="text-sm font-semibold text-highlighted">
            ประวัติ
          </h3>
          <ol v-if="events.length" class="flex flex-col gap-1.5">
            <li
              v-for="(ev, i) in events"
              :key="`${ev.at}-${ev.type}-${i}`"
              class="flex flex-wrap gap-x-3 gap-y-0.5 text-sm"
              data-testid="fl-history-item"
              :data-type="ev.type"
              :data-at="ev.at"
            >
              <span class="w-28 shrink-0 text-xs leading-5 whitespace-nowrap text-muted">{{ fouralinkDateTime(ev.at) }}</span>
              <span class="min-w-0 flex-1 basis-48 break-words text-toned">{{ fouralinkEventText(ev) }}</span>
            </li>
          </ol>
          <p v-else class="text-sm text-muted" data-testid="fl-history-empty">
            ยังไม่มีประวัติ
          </p>
        </section>
      </div>
    </template>

    <template #footer>
      <p class="w-full text-right text-[11px] text-dimmed">
        ค่าทั้งหมดมาจากการอ่านหน้า 4alink ล่าสุด · อัปเดตทุก 2 วิ ขณะมีงานทำอยู่
      </p>
    </template>
  </USlideover>
</template>
