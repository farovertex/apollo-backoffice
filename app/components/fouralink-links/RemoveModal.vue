<script setup lang="ts">
/**
 * FEAT-107 (AC-19, AC-27; contract §4 `DELETE /fouralink-links/:id`) — confirm "ลบออกจากรายการ" of a `failed` or `gone`
 * row. One `DELETE` per click (`retry: 0`); 200 `{ ok: true }` → `removed`; a 404 means it is gone already (also
 * `removed`); 409 `jobInProgress` / `linkExists` and every other failure stay in here as `fl-remove-error`.
 * Apollo's row only — nothing is sent to 4alink.
 */
import type { ModalProps } from '@nuxt/ui'
import type { FouralinkLinkView, FouralinkRemovedBody } from '#shared/types/fouralink'

const props = defineProps<{
  link: FouralinkLinkView | null
}>()

const emit = defineEmits<{
  removed: [id: string]
  /** 409: the row moved on — the page re-reads it */
  stale: [id: string]
}>()

const open = defineModel<boolean>('open', { default: false })
const modalContent = { 'data-testid': 'fl-remove-modal' } as ModalProps['content']

const api = useApi()
const toast = useToast()

const deleting = ref(false)
const error = ref<string | null>(null)

watch(open, (isOpen) => {
  if (!isOpen) return
  deleting.value = false
  error.value = null
})

const name = computed(() => {
  const l = props.link
  if (!l) return ''
  if (l.state === 'failed') return l.requestedAlias ? `ชื่อที่ขอ: ${l.requestedAlias}` : 'ลิงก์ที่สร้างไม่สำเร็จ'
  return fouralinkDisplayUrl(l)
})

async function onConfirm() {
  const l = props.link
  if (!l || deleting.value) return
  deleting.value = true
  error.value = null
  try {
    await api<FouralinkRemovedBody>(`/fouralink-links/${encodeURIComponent(l.id)}`, { method: 'DELETE', retry: 0 })
    emit('removed', l.id)
    toast.add({ title: 'ลบออกจากรายการแล้ว', description: name.value, color: 'success' })
    open.value = false
  } catch (e) {
    const failure = fouralinkFailure(e, 'ลบออกจากรายการไม่สำเร็จ')
    if (failure.status === 404) {
      emit('removed', l.id)
      open.value = false
      return
    }
    if (failure.status === 409) emit('stale', l.id)
    error.value = failure.message
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="ลบออกจากรายการ?"
    :dismissible="!deleting"
    :close="!deleting"
    :ui="{ content: 'max-w-md', title: 'wrap-anywhere' }"
    :content="modalContent"
  >
    <template #body>
      <div class="flex flex-col gap-4">
        <p class="text-sm break-words text-toned">
          <span class="font-semibold text-highlighted">{{ name }}</span>
          <template v-if="link?.workspaceName">
            · {{ link.workspaceName }}
          </template>
        </p>
        <p class="text-sm text-muted">
          <template v-if="link?.state === 'gone'">
            ลิงก์นี้ไม่มีอยู่ใน 4alink แล้ว
          </template>
          <template v-else>
            ลิงก์นี้สร้างไม่สำเร็จ ไม่มีอะไรอยู่ใน 4alink
          </template>
          การลบนี้เอาแถวออกจาก Apollo เท่านั้น ไม่ส่งคำสั่งใดไปที่ 4alink และย้อนกลับไม่ได้
        </p>
        <UAlert
          v-if="error"
          color="error"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="error"
          role="alert"
          data-testid="fl-remove-error"
        />
        <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <UButton
            label="ยกเลิก"
            color="neutral"
            variant="outline"
            class="justify-center"
            :disabled="deleting"
            data-testid="fl-remove-cancel"
            @click="open = false"
          />
          <UButton
            label="ลบออกจากรายการ"
            color="error"
            class="justify-center"
            :loading="deleting"
            data-testid="fl-remove-confirm"
            @click="onConfirm"
          />
        </div>
      </div>
    </template>
  </UModal>
</template>
