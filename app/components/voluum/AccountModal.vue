<script setup lang="ts">
/**
 * FEAT-110 (spec "UI behaviour → Account strip", AC-31; contract §3 `PUT /voluum-account`) — GOD only.
 * One field: the Voluum workspace every entity is created in (default `Initial (default)`; trimmed, 1..80, no control
 * characters). One `PUT` per click (`retry: 0`); the first save creates the dedicated central browser profile on the
 * API side (synchronously, 502 `profileProvisionFailed` when that fails). The 200 view goes to the page. No e-mail /
 * password in this round.
 */
import * as z from 'zod'
import type { Form, FormSubmitEvent, ModalProps } from '@nuxt/ui'
import type { VoluumAccountBody, VoluumAccountView } from '#shared/types/voluum'

const props = defineProps<{
  account: VoluumAccountView | null
}>()

const emit = defineEmits<{
  saved: [view: VoluumAccountView]
  /** 409: something moved on (a job runs) — the page re-reads the account */
  stale: []
}>()

const open = defineModel<boolean>('open', { default: false })
const modalContent = { 'data-testid': 'vl-account-modal' } as ModalProps['content']

const api = useApi()

const schema = z.object({
  voluumWorkspace: z.string().superRefine((v, ctx) => {
    const message = voluumWorkspaceError(v)
    if (message) ctx.addIssue({ code: 'custom', message })
  })
})
type Schema = z.output<typeof schema>

const state = reactive({ voluumWorkspace: VOLUUM_DEFAULT_WORKSPACE })
const form = useTemplateRef<Form<Schema>>('form')
const saving = ref(false)
const formError = ref<string | null>(null)
const formErrorCode = ref('')
const serverError = ref<string | undefined>(undefined)

const configured = computed(() => !!props.account?.configured)

watch(() => state.voluumWorkspace, () => {
  serverError.value = undefined
})

watch(open, (isOpen) => {
  if (!isOpen) return
  state.voluumWorkspace = props.account?.voluumWorkspace || VOLUUM_DEFAULT_WORKSPACE
  saving.value = false
  formError.value = null
  formErrorCode.value = ''
  serverError.value = undefined
  form.value?.clear()
})

async function onSubmit(event: FormSubmitEvent<Schema>) {
  if (saving.value) return
  const body: VoluumAccountBody = { voluumWorkspace: event.data.voluumWorkspace.trim() }
  saving.value = true
  formError.value = null
  formErrorCode.value = ''
  serverError.value = undefined
  try {
    const view = await api<VoluumAccountView>('/voluum-account', { method: 'PUT', body, retry: 0 })
    emit('saved', view)
    open.value = false
  } catch (e) {
    const failure = voluumFailure(e, 'บันทึกบัญชี Voluum ไม่สำเร็จ')
    formErrorCode.value = failure.code
    if (failure.status === 400 && failure.body?.issues?.length) {
      const own = failure.body.issues.find(i => i.path === 'voluumWorkspace')
      if (own) serverError.value = voluumWorkspaceError(state.voluumWorkspace) ?? own.message
      else formError.value = failure.message
    } else {
      formError.value = failure.message
    }
    if (failure.status === 409) emit('stale')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="VOLUUM_TEXT.setup"
    description="บัญชีกลางเดียวที่เบราว์เซอร์กลางใช้สร้าง traffic source และ lander ทั้งหมด"
    :dismissible="!saving"
    :close="!saving"
    :ui="{ content: 'max-w-md', title: 'wrap-anywhere', description: 'wrap-anywhere' }"
    :content="modalContent"
  >
    <template #body>
      <UForm
        ref="form"
        :schema="schema"
        :state="state"
        :validate-on="['input']"
        class="flex flex-col gap-4"
        @submit="onSubmit"
      >
        <UFormField
          label="Workspace ใน Voluum"
          name="voluumWorkspace"
          required
          eager-validation
          :error="serverError"
        >
          <UInput
            v-model="state.voluumWorkspace"
            class="w-full"
            size="lg"
            autocomplete="off"
            spellcheck="false"
            :placeholder="VOLUUM_DEFAULT_WORKSPACE"
            :disabled="saving"
            data-testid="vl-account-workspace"
          />
          <p class="mt-2 text-xs text-muted">
            ชื่อเต็มตามที่ Voluum แสดงในช่องเลือก workspace (ค่าเริ่มต้น {{ VOLUUM_DEFAULT_WORKSPACE }}) ชุดที่สร้างแล้วไม่ย้ายตาม
          </p>
        </UFormField>

        <UAlert
          v-if="formError"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="formError"
          role="alert"
          data-testid="vl-account-error"
          :data-code="formErrorCode"
        />

        <p class="flex items-start gap-1.5 text-xs text-muted">
          <UIcon name="i-lucide-app-window" class="mt-0.5 size-3.5 shrink-0" />
          <template v-if="configured">
            เบราว์เซอร์กลาง {{ account?.browserProfile?.name ?? '' }} ยังเป็นตัวเดิม
          </template>
          <template v-else>
            บันทึกครั้งแรก Apollo จะสร้างเบราว์เซอร์กลางของ Voluum ให้ จากนั้นให้คนเปิดโปรไฟล์นั้นใน AdsPower ของตัวเอง เข้าสู่ระบบ Voluum แล้วกด “ตรวจ session”
          </template>
        </p>

        <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <UButton
            :label="VOLUUM_TEXT.cancel"
            color="neutral"
            variant="outline"
            class="justify-center"
            :disabled="saving"
            data-testid="vl-account-cancel"
            @click="open = false"
          />
          <UButton
            type="submit"
            label="บันทึก"
            class="justify-center"
            :loading="saving"
            data-testid="vl-account-save"
          />
        </div>
      </UForm>
    </template>
  </UModal>
</template>
