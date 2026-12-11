<script setup lang="ts">
/**
 * FEAT-107 (spec "UI behaviour → Session strip", AC-3, AC-4; contract §3 `PUT /fouralink-account`) — GOD only.
 * Email + password of the one central 4alink account → `PUT /fouralink-account` (one request per click, `retry: 0`).
 * The 202 view (`status: loggingIn`, a `fouralinkLogin` job) goes to the page, which follows the job on the strip;
 * the modal closes at once — closing never cancels anything.
 *
 * The password lives only in this component's form state and is cleared the moment the request leaves (same rule as
 * `MssgPagesConnectModal`). Server messages are a component-owned `serverErrors` map bound to `UFormField :error`
 * (BUG-007), `validate-on` is `['input']` only (BUG-045).
 */
import * as z from 'zod'
import type { Form, FormSubmitEvent, ModalProps } from '@nuxt/ui'
import type { FouralinkAccountBody, FouralinkAccountView } from '#shared/types/fouralink'

const props = defineProps<{
  /** the current view, for the masked email shown as a reminder */
  account: FouralinkAccountView | null
}>()

const emit = defineEmits<{
  saved: [view: FouralinkAccountView]
}>()

const open = defineModel<boolean>('open', { default: false })
const modalContent = { 'data-testid': 'fl-account-modal' } as ModalProps['content']

const api = useApi()

const schema = z.object({
  email: z.string({ error: 'กรอกอีเมลบัญชีกลาง 4alink' })
    .trim()
    .toLowerCase()
    .min(1, 'กรอกอีเมลบัญชีกลาง 4alink')
    .max(254, 'อีเมลยาวได้ไม่เกิน 254 ตัวอักษร')
    .pipe(z.email('กรอกอีเมลให้ถูกต้อง')),
  password: z.string({ error: 'กรอกรหัสผ่าน' })
    .min(1, 'กรอกรหัสผ่าน')
    .max(200, 'รหัสผ่านยาวได้ไม่เกิน 200 ตัวอักษร')
})
type Schema = z.output<typeof schema>

const state = reactive({ email: '', password: '' })
const form = useTemplateRef<Form<Schema>>('form')
const saving = ref(false)
const showPassword = ref(false)
const formError = ref<string | null>(null)
const serverErrors = ref<Record<string, string>>({})

watch(() => [state.email, state.password], () => {
  serverErrors.value = {}
})

function reset() {
  state.email = ''
  state.password = ''
  saving.value = false
  showPassword.value = false
  formError.value = null
  serverErrors.value = {}
  form.value?.clear()
}

// open → a clean form; close → the same, so the password never outlives the modal
watch(open, () => reset())

async function onSubmit(event: FormSubmitEvent<Schema>) {
  if (saving.value) return
  const body: FouralinkAccountBody = { email: event.data.email, password: event.data.password }
  state.password = ''
  showPassword.value = false
  saving.value = true
  formError.value = null
  serverErrors.value = {}
  try {
    const view = await api<FouralinkAccountView>('/fouralink-account', { method: 'PUT', body, retry: 0 })
    emit('saved', view)
    open.value = false
  } catch (e) {
    const failure = fouralinkFailure(e, 'บันทึกบัญชีกลางไม่สำเร็จ')
    if (failure.status === 400 && failure.body?.issues?.length) {
      const next: Record<string, string> = {}
      const other: string[] = []
      for (const issue of failure.body.issues) {
        if (issue.path === 'email' || issue.path === 'password') next[issue.path] = issue.message
        else other.push(issue.path ? `${issue.path}: ${issue.message}` : issue.message)
      }
      serverErrors.value = next
      if (other.length) formError.value = other.join(' · ')
    } else {
      formError.value = failure.message
    }
  } finally {
    saving.value = false
    body.password = ''
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="ตั้งค่าบัญชีกลาง 4alink"
    description="บัญชีเดียวที่เบราว์เซอร์กลางใช้สร้างและอ่านลิงก์ทั้งหมด"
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
        <p v-if="props.account?.emailMasked" class="text-sm text-muted" data-testid="fl-account-current">
          บัญชีปัจจุบัน: <span class="break-all">{{ props.account.emailMasked }}</span>
        </p>
        <UFormField
          label="อีเมล"
          name="email"
          required
          :error="serverErrors['email']"
        >
          <UInput
            v-model="state.email"
            type="email"
            autocomplete="off"
            placeholder="name@example.com"
            class="w-full"
            size="lg"
            :disabled="saving"
            data-testid="fl-account-email"
          />
        </UFormField>
        <UFormField
          label="รหัสผ่าน"
          name="password"
          required
          :error="serverErrors['password']"
        >
          <UInput
            v-model="state.password"
            :type="showPassword ? 'text' : 'password'"
            autocomplete="new-password"
            class="w-full"
            size="lg"
            :ui="{ trailing: 'pe-1' }"
            :disabled="saving"
            data-testid="fl-account-password"
          >
            <template #trailing>
              <UButton
                color="neutral"
                variant="link"
                size="sm"
                :label="showPassword ? 'ซ่อน' : 'แสดง'"
                :aria-label="showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'"
                :aria-pressed="showPassword"
                data-testid="fl-account-password-toggle"
                @click="showPassword = !showPassword"
              />
            </template>
          </UInput>
        </UFormField>

        <UAlert
          v-if="formError"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="formError"
          role="alert"
          data-testid="fl-account-error"
        />

        <p class="flex items-start gap-1.5 text-xs text-muted">
          <UIcon name="i-lucide-lock" class="mt-0.5 size-3.5 shrink-0" />
          รหัสผ่านถูกเข้ารหัสก่อนเก็บ ใช้เฉพาะตอนเบราว์เซอร์กลางล็อกอิน 4alink และไม่แสดงซ้ำ · บันทึกแล้วระบบจะเริ่มล็อกอินให้ทันที
        </p>

        <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <UButton
            label="ยกเลิก"
            color="neutral"
            variant="outline"
            class="justify-center"
            :disabled="saving"
            data-testid="fl-account-cancel"
            @click="open = false"
          />
          <UButton
            type="submit"
            label="บันทึกและเข้าสู่ระบบ"
            class="justify-center"
            :loading="saving"
            data-testid="fl-account-submit"
          />
        </div>
      </UForm>
    </template>
  </UModal>
</template>
