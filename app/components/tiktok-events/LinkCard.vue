<script setup lang="ts">
/**
 * FEAT-111 card 1 "1 · ลิงก์ที่จะตรวจ" (spec "UI behaviour" 1, AC-20, AC-21, AC-25, AC-29, AC-30).
 *
 * Mode choice (full default · click-only · trace), the link field (client rule = the API's, `tteUrlProblem`), the full-run
 * warning and the optional pixel select (`GET /bc-pixels`, read once when the select is first opened, superseded pixels
 * left out), the start button (locked while `runOpen`) and the confirmation of a full run. Sends exactly one
 * `POST /tiktok-events-test/runs` per start; 400 → under the field, 409 `fullRunToday` → red line + "open that run",
 * other 409 → the API's text, 404 → "ไม่พบ pixel". Trace mode shows only the mode choice: it sends nothing.
 */
import type { ModalProps } from '@nuxt/ui'
import type { PixelListResponse, PixelSummary } from '#shared/types/bc-pixels'
import type { TteDriver, TtePageMode, TteRunCreateBody, TteRunResponse, TteRunView } from '#shared/types/tiktok-events-test'

const props = defineProps<{
  /** the API's configured driver (`GET …/runs` → `driver`); `null` = not known yet */
  driver: TteDriver | null
  /** the open run is `queued` / `running` */
  runOpen: boolean
  /** trace mode (where to look in the flow) is offered to GOD only (v1.3) */
  traceAllowed?: boolean
}>()

const mode = defineModel<TtePageMode>('mode', { required: true })

const emit = defineEmits<{
  created: [run: TteRunView]
  openRun: [id: string]
}>()

const api = useApi()

const url = ref('')
const triedSubmit = ref(false)
const fieldError = ref<string | null>(null)
const generalError = ref<string | null>(null)
const fullRunToday = ref<{ firstRunAt: string | null, runId: string | null } | null>(null)
const submitting = ref(false)
const confirmOpen = ref(false)

const modeOptions = computed(() => tteModeOptions(props.traceAllowed !== false))
const isFull = computed(() => mode.value === 'full')
const isTrace = computed(() => mode.value === 'trace')
const busy = computed(() => submitting.value || props.runOpen)

// ── mode choice: a plain radiogroup of three cards (each option is one ≥ 44 px button carrying its own test id) ─────
const modeRefs = new Map<TtePageMode, HTMLElement>()
function setModeRef(value: TtePageMode, el: unknown) {
  if (el instanceof HTMLElement) modeRefs.set(value, el)
  else modeRefs.delete(value)
}
/** arrow keys move the choice, as a native radio group does */
function onModeKey(e: KeyboardEvent) {
  const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
  if (!step) return
  e.preventDefault()
  const values = modeOptions.value.map(o => o.value)
  const next = values[(values.indexOf(mode.value) + step + values.length) % values.length]!
  mode.value = next
  void nextTick(() => modeRefs.get(next)?.focus())
}

// ── pixels (read once, on first open of the select) ─────────────────────────────────────────────────────────────────
const pixels = ref<PixelSummary[]>([])
const pixelsPending = ref(false)
const pixelsLoaded = ref(false)
const pixelsError = ref<string | null>(null)
const pixelId = ref<string>(TTE_NO_PIXEL)

async function loadPixels() {
  if (pixelsPending.value) return
  pixelsPending.value = true
  pixelsError.value = null
  try {
    const res = await api<PixelListResponse>('/bc-pixels', { retry: 0, query: { page: 1, limit: TTE_PIXEL_LIMIT } })
    pixels.value = (res.pixels ?? []).filter(p => !p.superseded)
    pixelsLoaded.value = true
  } catch (e) {
    pixelsError.value = bcPixelFailure(e, TTE_TEXT.pixelLoadFailed).message
  } finally {
    pixelsPending.value = false
  }
}

function onPixelOpen(open: boolean) {
  if (open && !pixelsLoaded.value) void loadPixels()
}

const pixelItems = computed(() => [
  { label: TTE_TEXT.pixelNone, value: TTE_NO_PIXEL },
  ...pixels.value.map(p => ({ label: `${p.name} · …${bcPixelTail(p.pixelCode)}`, value: p.id }))
])
const chosenPixel = computed(() => pixels.value.find(p => p.id === pixelId.value) ?? null)

// ── errors ───────────────────────────────────────────────────────────────────────────────────────────────────────────
function clearApiErrors() {
  generalError.value = null
  fullRunToday.value = null
}

watch(url, () => {
  clearApiErrors()
  fieldError.value = triedSubmit.value ? tteUrlProblem(url.value) : null
})
watch(mode, () => {
  clearApiErrors()
  confirmOpen.value = false
})
watch(pixelId, () => clearApiErrors())

// ── start ────────────────────────────────────────────────────────────────────────────────────────────────────────────
function onStart() {
  if (busy.value || isTrace.value) return
  triedSubmit.value = true
  clearApiErrors()
  fieldError.value = tteUrlProblem(url.value)
  if (fieldError.value) return
  if (isFull.value) {
    confirmOpen.value = true
    return
  }
  void send()
}

async function send() {
  if (submitting.value || isTrace.value) return
  const body: TteRunCreateBody = { mode: isFull.value ? 'full' : 'clickOnly', url: url.value.trim() }
  if (isFull.value && pixelId.value !== TTE_NO_PIXEL) body.pixelId = pixelId.value
  submitting.value = true
  clearApiErrors()
  try {
    // retry: 0 — exactly one POST per start
    const res = await api<TteRunResponse>('/tiktok-events-test/runs', { method: 'POST', body, retry: 0 })
    confirmOpen.value = false
    emit('created', res.run)
  } catch (e) {
    confirmOpen.value = false
    const f = tteStartFailure(e)
    if (f.kind === 'validation') {
      fieldError.value = f.field
      generalError.value = f.general
    } else if (f.kind === 'fullRunToday') {
      fullRunToday.value = { firstRunAt: f.firstRunAt, runId: f.runId }
    } else if (f.kind === 'pixelNotFound') {
      generalError.value = TTE_TEXT.pixelNotFound
    } else {
      generalError.value = f.message
    }
  } finally {
    submitting.value = false
  }
}

const confirmContent = { 'data-testid': 'tev-confirm' } as ModalProps['content']
const inputUi = { base: 'min-h-11 font-mono' }
</script>

<template>
  <section
    aria-labelledby="tev-h-link"
    class="flex flex-col gap-4 rounded-lg border border-default bg-default p-4 sm:p-5"
    data-testid="tev-link-card"
    :data-mode="mode"
  >
    <h2 id="tev-h-link" class="text-base font-bold text-highlighted">
      {{ TTE_TEXT.linkCardTitle }}
    </h2>

    <p
      v-if="driver === 'fake'"
      class="flex items-start gap-2 rounded-md bg-info/10 px-3 py-2 text-sm text-info"
      data-testid="tev-fake-banner"
    >
      <UIcon name="i-lucide-info" class="mt-0.5 size-4 shrink-0" />
      <span>{{ TTE_TEXT.fakeDriver }}</span>
    </p>

    <p class="text-sm text-toned">
      {{ TTE_TEXT.linkCardIntro }}
    </p>

    <div class="flex flex-col gap-2">
      <p id="tev-mode-legend" class="text-sm font-semibold text-highlighted">
        {{ TTE_TEXT.modeLegend }}
      </p>
      <div
        role="radiogroup"
        aria-labelledby="tev-mode-legend"
        :class="modeOptions.length > 2 ? 'md:grid-cols-3' : 'md:grid-cols-2'"
        class="grid grid-cols-1 gap-2"
        data-testid="tev-mode"
        @keydown="onModeKey"
      >
        <button
          v-for="o in modeOptions"
          :key="o.value"
          :ref="(el) => setModeRef(o.value, el)"
          type="button"
          role="radio"
          :aria-checked="mode === o.value ? 'true' : 'false'"
          :tabindex="mode === o.value ? 0 : -1"
          class="flex min-h-11 items-start gap-2.5 rounded-lg border p-3 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          :class="mode === o.value ? 'border-primary bg-primary/10' : 'border-default hover:bg-elevated/50'"
          :data-testid="`tev-mode-${o.value}`"
          :data-state="mode === o.value ? 'checked' : 'unchecked'"
          @click="mode = o.value"
        >
          <span
            class="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border"
            :class="mode === o.value ? 'border-primary bg-primary' : 'border-accented'"
            aria-hidden="true"
          >
            <span v-if="mode === o.value" class="size-1.5 rounded-full bg-white" />
          </span>
          <span class="min-w-0">
            <span class="block font-semibold text-highlighted">{{ o.label }}</span>
            <span class="block text-muted">{{ o.description }}</span>
          </span>
        </button>
      </div>
    </div>

    <template v-if="!isTrace">
      <UFormField
        name="url"
        :error="fieldError ?? undefined"
        :ui="{ label: 'font-semibold' }"
      >
        <template #label>
          {{ TTE_TEXT.linkLabel }} <span class="font-normal text-muted">{{ TTE_TEXT.linkHint }}</span>
        </template>
        <UInput
          v-model="url"
          type="url"
          inputmode="url"
          autocomplete="off"
          spellcheck="false"
          size="xl"
          class="w-full"
          :placeholder="TTE_TEXT.linkPlaceholder"
          :ui="inputUi"
          :disabled="submitting"
          data-testid="tev-link"
          @keydown.enter.prevent="onStart"
        />
        <template #error="{ error }">
          <span v-if="error" data-testid="tev-link-error">{{ error }}</span>
        </template>
      </UFormField>

      <template v-if="isFull">
        <div
          class="flex items-start gap-2 rounded-md bg-warning/10 px-3 py-3 text-sm text-warning"
          role="note"
          data-testid="tev-warning"
        >
          <UIcon name="i-lucide-triangle-alert" class="mt-0.5 size-4 shrink-0" />
          <span>{{ TTE_TEXT.fullWarning }}</span>
        </div>

        <UFormField
          name="pixelId"
          :label="TTE_TEXT.pixelLabel"
          :error="pixelsError ?? undefined"
          :ui="{ label: 'font-semibold' }"
        >
          <template #help>
            <span data-testid="tev-pixel-helper">{{ TTE_TEXT.pixelHelp }}</span>
          </template>
          <USelect
            v-model="pixelId"
            :items="pixelItems"
            :loading="pixelsPending"
            :disabled="submitting"
            size="xl"
            icon="i-lucide-target"
            class="w-full sm:max-w-md"
            :ui="{ base: 'min-h-11' }"
            data-testid="tev-pixel"
            @update:open="onPixelOpen"
          />
        </UFormField>
      </template>

      <div class="flex flex-wrap items-center gap-3">
        <UButton
          :label="TTE_TEXT.start"
          icon="i-lucide-play"
          size="xl"
          class="min-h-11"
          :loading="busy"
          :disabled="busy"
          data-testid="tev-start"
          :data-busy="busy ? 'true' : 'false'"
          @click="onStart"
        />
        <span class="text-sm text-muted" data-testid="tev-form-note">{{ TTE_TEXT.formNote }}</span>
      </div>

      <p
        v-if="fullRunToday"
        class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-error/10 px-3 py-2 text-sm text-error"
        role="alert"
        data-testid="tev-today-line"
        :data-run-id="fullRunToday.runId ?? ''"
      >
        <span>{{ tteFullRunTodayText(fullRunToday.firstRunAt) }}</span>
        <UButton
          v-if="fullRunToday.runId"
          :label="TTE_TEXT.fullRunTodayOpen"
          color="error"
          variant="link"
          class="min-h-11 px-0"
          trailing-icon="i-lucide-arrow-down"
          data-testid="tev-today-open"
          @click="emit('openRun', fullRunToday.runId)"
        />
      </p>

      <p
        v-if="generalError"
        class="rounded-md bg-error/10 px-3 py-2 text-sm break-words text-error"
        role="alert"
        data-testid="tev-api-error"
      >
        {{ generalError }}
      </p>
    </template>

    <UModal
      v-model:open="confirmOpen"
      :title="TTE_TEXT.confirmTitle"
      :dismissible="!submitting"
      :content="confirmContent"
      :ui="{ content: 'max-w-lg' }"
    >
      <template #body>
        <div class="flex flex-col gap-3 text-sm">
          <p class="rounded-md bg-warning/10 px-3 py-3 text-warning" data-testid="tev-confirm-warning">
            {{ TTE_TEXT.fullWarning }}
          </p>
          <div>
            <p class="font-semibold text-highlighted">
              {{ TTE_TEXT.confirmLink }}
            </p>
            <p class="font-mono text-xs break-all" data-testid="tev-confirm-link">
              {{ url.trim() }}
            </p>
          </div>
          <div>
            <p class="font-semibold text-highlighted">
              {{ TTE_TEXT.confirmPixel }}
            </p>
            <p data-testid="tev-confirm-pixel">
              <template v-if="chosenPixel">
                {{ chosenPixel.name }} <span class="font-mono text-xs text-muted">…{{ bcPixelTail(chosenPixel.pixelCode) }}</span>
              </template>
              <template v-else>
                {{ TTE_TEXT.confirmNoPixel }}
              </template>
            </p>
          </div>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full flex-wrap justify-end gap-2">
          <UButton
            :label="TTE_TEXT.confirmCancel"
            color="neutral"
            variant="outline"
            class="min-h-11"
            :disabled="submitting"
            data-testid="tev-confirm-cancel"
            @click="confirmOpen = false"
          />
          <UButton
            :label="TTE_TEXT.confirmOk"
            color="primary"
            class="min-h-11"
            :loading="submitting"
            data-testid="tev-confirm-ok"
            @click="send"
          />
        </div>
      </template>
    </UModal>
  </section>
</template>
