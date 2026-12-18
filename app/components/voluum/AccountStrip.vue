<script setup lang="ts">
/**
 * FEAT-110 (spec "UI behaviour → Account strip", AC-31) — the central Voluum account in one line: status badge
 * (`vl-account-status[data-status]`), one line (`vl-account-line`) and the actions. GOD only: "ตั้งค่าบัญชี Voluum"
 * (`notConfigured`), "ตรวจ session" + "แก้ไข" (`needsLogin` / `connected` / `error`), nothing while `checking`. An Admin
 * sees "ให้ GOD ตั้งค่า" instead of the buttons. There is no login button and no e-mail / password field in this round.
 * The page owns the requests; this component only renders and emits.
 *
 * The status alone picks the badge and the line. `lastError` is shown only while the status is `error`
 * (`voluumAccountShownError`) — it is the reason of that status. A session check that failed before it read the panel
 * leaves the status and `lastError` and writes `checkError` (contract v1.4 R13), which is never shown here: the strip
 * stays as it was, the check's end toast says why.
 */
import type { VoluumAccountView } from '#shared/types/voluum'

const props = defineProps<{
  account: VoluumAccountView | null
  /** first read in flight */
  loading: boolean
  /** the last read failed (Thai text) */
  error: string | null
  isGod: boolean
  /** `POST /voluum-account/check` in flight */
  requestingCheck: boolean
  /** the 15 min follow-up of the check job gave up */
  pollTimedOut: boolean
}>()

const emit = defineEmits<{
  setup: []
  edit: []
  check: []
  retry: []
}>()

const status = computed(() => props.account?.status ?? '')
const actions = computed(() => voluumAccountActions(status.value))
const line = computed(() => (props.account ? voluumAccountLine(props.account) : ''))
/** the error the strip speaks of — `null` unless the status is `error` */
const shownError = computed(() => voluumAccountShownError(props.account))
</script>

<template>
  <section
    aria-label="สถานะบัญชี Voluum"
    class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-default bg-default px-4 py-3"
    data-testid="vl-account"
    :data-status="status"
    :data-job-status="account?.job?.status ?? ''"
  >
    <template v-if="loading && !account">
      <USkeleton class="h-6 w-24 rounded-full" />
      <USkeleton class="h-4 min-w-0 flex-1 basis-60" />
    </template>

    <template v-else-if="!account">
      <UIcon name="i-lucide-triangle-alert" class="size-4 shrink-0 text-error" />
      <span class="min-w-0 flex-1 basis-60 text-sm text-error" data-testid="vl-account-load-error">
        {{ error ?? VOLUUM_TEXT.accountLoadFailed }}
      </span>
      <UButton
        :label="VOLUUM_TEXT.retry"
        icon="i-lucide-refresh-cw"
        color="neutral"
        variant="outline"
        size="sm"
        :loading="loading"
        data-testid="vl-account-retry"
        @click="emit('retry')"
      />
    </template>

    <template v-else>
      <UBadge
        :color="voluumAccountStatusColor(account.status)"
        variant="subtle"
        class="whitespace-nowrap"
        data-testid="vl-account-status"
        :data-status="account.status"
      >
        <UIcon v-if="account.status === 'checking'" name="i-lucide-loader-circle" class="size-3.5 animate-spin" />
        {{ voluumAccountStatusText(account.status) }}
      </UBadge>

      <div class="flex min-w-0 flex-1 basis-72 flex-col gap-0.5 text-sm">
        <p
          class="break-words"
          :class="account.status === 'error' ? 'text-error' : 'text-toned'"
          :role="account.status === 'checking' ? 'status' : undefined"
          data-testid="vl-account-line"
          :data-code="shownError?.code ?? ''"
        >
          {{ line }}
        </p>
        <p v-if="account.status === 'checking' && pollTimedOut" class="text-xs text-warning" data-testid="vl-account-poll-timeout">
          {{ VOLUUM_TEXT.pollTimeout }}
        </p>
      </div>

      <div v-if="isGod && actions.length" class="flex flex-wrap gap-2">
        <UButton
          v-if="actions.includes('setup')"
          :label="VOLUUM_TEXT.setup"
          icon="i-lucide-settings-2"
          data-testid="vl-account-setup"
          @click="emit('setup')"
        />
        <UButton
          v-if="actions.includes('check')"
          :label="VOLUUM_TEXT.check"
          icon="i-lucide-shield-check"
          color="neutral"
          variant="outline"
          :loading="requestingCheck"
          :disabled="requestingCheck"
          data-testid="vl-account-check"
          @click="emit('check')"
        />
        <UButton
          v-if="actions.includes('edit')"
          :label="VOLUUM_TEXT.edit"
          icon="i-lucide-pencil"
          color="neutral"
          variant="outline"
          :disabled="requestingCheck"
          data-testid="vl-account-edit"
          @click="emit('edit')"
        />
      </div>
      <p
        v-else-if="!isGod && actions.length"
        class="text-sm text-muted"
        data-testid="vl-account-admin-note"
      >
        {{ VOLUUM_TEXT.adminNote }}
      </p>
    </template>
  </section>
</template>
