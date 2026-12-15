<script setup lang="ts">
/**
 * FEAT-107 (spec "UI behaviour → Session strip", AC-3, AC-4, AC-6, AC-7) — the central 4alink account in one line:
 * status badge, "บัญชีกลาง 4alink · <masked email> · เบราว์เซอร์กลางล็อกอินล่าสุด <time> · session หมดราว <date>",
 * the job progress while a login runs, the Thai text of `lastError`, and the login budget when a submit failed in
 * the last hour (with `nextAttemptAt` once exhausted). GOD only: "ตั้งค่าบัญชีกลาง" and "เข้าสู่ระบบใหม่"; an Admin
 * sees the strip without them. The page owns the requests; this component only renders and emits.
 */
import type { FouralinkAccountView } from '#shared/types/fouralink'

const props = defineProps<{
  account: FouralinkAccountView | null
  /** first read in flight */
  loading: boolean
  /** the last read failed (Thai text) */
  error: string | null
  isGod: boolean
  /** `POST /fouralink-account/login` in flight */
  requestingLogin: boolean
  /** the 15 min follow-up of the login job (or the R4 wait for its outcome) gave up */
  pollTimedOut: boolean
}>()

const emit = defineEmits<{
  configure: []
  login: []
  retry: []
}>()

const status = computed(() => props.account?.status ?? '')
const configured = computed(() => !!props.account && props.account.status !== 'notConfigured')
const jobOpen = computed(() => fouralinkJobIsOpen(props.account?.job))
/** R4: the login job failed, the API has not written the outcome yet (the badge may still say "กำลังเข้าสู่ระบบ") */
const awaitingOutcome = computed(() => !!props.account && fouralinkAccountAwaitsOutcome(props.account))

/** the error sentence: only for the statuses that carry one */
const errorText = computed(() => {
  const acc = props.account
  if (!acc) return null
  if (acc.status === 'badCredentials') return fouralinkErrorText(acc.lastError?.code ?? 'fouralinkBadCredentials')
  if (acc.status === 'blocked') return fouralinkErrorText(acc.lastError?.code ?? 'fouralinkLoginBlocked')
  if (acc.status === 'error') return fouralinkErrorText(acc.lastError?.code)
  return null
})

const budget = computed(() => props.account?.loginBudget ?? null)
const budgetExhausted = computed(() => !!budget.value?.nextAttemptAt)
/** shown once a submit failed within the hour */
const showBudget = computed(() => !!budget.value && (budget.value.failedLastHour > 0 || budgetExhausted.value))

const loginDisabledReason = computed(() => {
  if (jobOpen.value) return 'กำลังเข้าสู่ระบบอยู่ รอให้เสร็จก่อน'
  return undefined
})
</script>

<template>
  <section
    aria-label="สถานะบัญชีกลาง 4alink"
    class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-default bg-default px-4 py-3"
    data-testid="fl-strip"
    :data-status="status"
    :data-job-status="account?.job?.status ?? ''"
    :data-awaiting-outcome="awaitingOutcome ? 'true' : 'false'"
  >
    <template v-if="loading && !account">
      <USkeleton class="h-6 w-24 rounded-full" />
      <USkeleton class="h-4 min-w-0 flex-1 basis-60" />
    </template>

    <template v-else-if="!account">
      <UIcon name="i-lucide-triangle-alert" class="size-4 shrink-0 text-error" />
      <span class="min-w-0 flex-1 basis-60 text-sm text-error" data-testid="fl-strip-load-error">
        {{ error ?? FOURALINK_TEXT.accountLoadFailed }}
      </span>
      <UButton
        label="ลองใหม่"
        icon="i-lucide-refresh-cw"
        color="neutral"
        variant="outline"
        size="sm"
        :loading="loading"
        data-testid="fl-strip-retry"
        @click="emit('retry')"
      />
    </template>

    <template v-else>
      <UBadge
        :color="fouralinkAccountStatusColor(account.status)"
        variant="subtle"
        class="whitespace-nowrap"
        data-testid="fl-strip-badge"
        :data-status="account.status"
      >
        <UIcon v-if="account.status === 'loggingIn'" name="i-lucide-loader-circle" class="size-3.5 animate-spin" />
        {{ fouralinkAccountStatusText(account.status) }}
      </UBadge>

      <div class="flex min-w-0 flex-1 basis-72 flex-col gap-0.5 text-sm">
        <p class="break-words text-toned" data-testid="fl-strip-text">
          <span>บัญชีกลาง 4alink</span>
          <template v-if="configured">
            <span v-if="account.emailMasked"> · <span
              class="break-all"
              data-testid="fl-strip-email"
            >{{ account.emailMasked }}</span></span>
            <span v-if="account.loggedInAt" data-testid="fl-strip-logged-in"> · เบราว์เซอร์กลางล็อกอินล่าสุด {{ fouralinkDateTime(account.loggedInAt) }}</span>
            <span v-if="account.sessionExpiresAt" data-testid="fl-strip-expiry"> · session หมดราว {{ fouralinkDate(account.sessionExpiresAt) }}</span>
          </template>
          <span v-else-if="isGod"> · ยังไม่ได้ตั้งค่า กด "ตั้งค่าบัญชีกลาง" เพื่อกรอกอีเมลและรหัสผ่าน</span>
          <span v-else> · ยังไม่ได้ตั้งค่า ให้ GOD ตั้งค่าบัญชีกลางก่อน</span>
        </p>
        <p
          v-if="jobOpen || awaitingOutcome"
          class="text-xs text-info"
          role="status"
          data-testid="fl-strip-progress"
        >
          {{ fouralinkJobProgressText(account.job) }}
        </p>
        <p v-if="(jobOpen || awaitingOutcome) && pollTimedOut" class="text-xs text-warning" data-testid="fl-strip-poll-timeout">
          {{ jobOpen ? FOURALINK_TEXT.pollTimeout : FOURALINK_TEXT.outcomeTimeout }}
        </p>
        <p
          v-if="errorText"
          class="text-xs break-words text-error"
          data-testid="fl-strip-error"
          :data-code="account.lastError?.code ?? ''"
        >
          {{ errorText }}
        </p>
        <p
          v-if="showBudget && budget"
          class="text-xs"
          :class="budgetExhausted ? 'text-error' : 'text-muted'"
          data-testid="fl-strip-budget"
          :data-exhausted="budgetExhausted ? 'true' : 'false'"
        >
          ล็อกอินพลาด {{ budget.failedLastHour }}/{{ budget.maxPerHour }} ครั้งในชั่วโมงที่ผ่านมา
          <template v-if="budget.nextAttemptAt">
            · ล็อกอินได้อีกครั้งหลัง {{ fouralinkDateTime(budget.nextAttemptAt) }}
          </template>
        </p>
      </div>

      <div v-if="isGod" class="flex flex-wrap gap-2">
        <UButton
          label="ตั้งค่าบัญชีกลาง"
          icon="i-lucide-key-round"
          color="neutral"
          variant="outline"
          :disabled="jobOpen"
          :title="jobOpen ? 'กำลังเข้าสู่ระบบอยู่ รอให้เสร็จก่อน' : undefined"
          data-testid="fl-strip-configure"
          @click="emit('configure')"
        />
        <UButton
          v-if="configured"
          label="เข้าสู่ระบบใหม่"
          icon="i-lucide-log-in"
          color="neutral"
          variant="outline"
          :loading="requestingLogin"
          :disabled="jobOpen || requestingLogin"
          :title="loginDisabledReason"
          data-testid="fl-strip-login"
          @click="emit('login')"
        />
      </div>
    </template>
  </section>
</template>
