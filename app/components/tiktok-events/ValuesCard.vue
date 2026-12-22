<script setup lang="ts">
/**
 * FEAT-111 card 3 "3 · ค่าที่ใส่เข้าไป และที่ควรเห็นปลายสาย" (spec "UI behaviour" 3, AC-24). The draft's table plus the
 * column "ถึง lander" (`landerSeen`: ✓ / หาย / ไม่ตรง, "–" for station-5 values). Per-run values from the view
 * (`injected`, `events`, `cid`, `runner`); "ผ่าน Voluum เป็น" / "ช่องใน TikTok" / static "ควรเห็น" are the draft's text
 * (`TTE_VALUE_ROWS`). Phone and names are never in the view: "สุ่มต่อรอบ · ไม่เก็บ". The table scrolls inside its box.
 */
import type { TteEvent, TteRunView } from '#shared/types/tiktok-events-test'
import type { TteValueKey } from '~/utils/tiktok-events-test'

const props = defineProps<{ run: TteRunView }>()

const isFull = computed(() => props.run.mode === 'full')
const registered = computed<TteEvent | null>(() => props.run.events.find(e => e.type === 'Registered') ?? null)
const deposited = computed<TteEvent | null>(() => props.run.events.find(e => e.type === 'Deposited') ?? null)

interface Cell {
  value: string
  /** shown under the value, smaller */
  note?: string
  mono?: boolean
}

const cells = computed<Record<TteValueKey, { value: Cell, expect: string }>>(() => {
  const inj = props.run.injected
  const dash = '–'
  const notSent = isFull.value ? dash : TTE_VALUES_TEXT.clickOnly
  const sentAt = registered.value?.sentAt ?? deposited.value?.sentAt ?? null
  const txids = [registered.value?.txid, deposited.value?.txid].filter(Boolean).join(' / ')
  return {
    // ~346 characters: shown whole in a small scrolling box (CopyValue `boxed`), copied whole
    ttclid: { value: { value: inj?.ttclid ?? dash, mono: true, note: inj ? `${inj.ttclid.length} ตัวอักษร` : undefined }, expect: 'ค่าเดิมทุกตัวอักษร' },
    adId: { value: { value: inj?.adId ?? dash, mono: true }, expect: inj?.adId ?? dash },
    adsetId: { value: { value: inj?.adsetId ?? dash, mono: true }, expect: inj?.adsetId ?? dash },
    campaignId: { value: { value: inj?.campaignId ?? dash, mono: true }, expect: inj?.campaignId ?? dash },
    type: { value: { value: isFull.value ? 'et=Registered / Deposited' : notSent, mono: isFull.value }, expect: 'CompleteRegistration / Purchase' },
    txid: { value: { value: txids || notSent, mono: !!txids }, expect: 'ค่าเดิม' },
    amount: { value: { value: isFull.value ? TTE_VALUES_TEXT.amount : notSent }, expect: '1 · THB (เฉพาะ Purchase)' },
    member: { value: { value: isFull.value && inj ? `param2=${inj.memberId}` : (isFull.value ? dash : notSent), mono: isFull.value && !!inj }, expect: 'มีค่า (แฮชแล้ว)' },
    phone: { value: { value: isFull.value ? TTE_VALUES_TEXT.randomNotStored : notSent, note: isFull.value ? TTE_VALUES_TEXT.phoneRange : undefined }, expect: 'มีค่า (แฮชแล้ว)' },
    name: { value: { value: isFull.value ? TTE_VALUES_TEXT.randomNotStored : notSent }, expect: 'มีค่า (แฮชแล้ว)' },
    ipUa: { value: { value: TTE_VALUES_TEXT.runnerValue, note: props.run.runner ? `เครื่อง ${props.run.runner.node}` : undefined }, expect: 'ตรงกับของตัวรัน' },
    time: { value: { value: isFull.value ? TTE_VALUES_TEXT.timeValue : notSent }, expect: isFull.value ? (tteAboutTime(sentAt) ?? dash) : dash }
  }
})

const LANDER_CLASS = { ok: 'text-success', missing: 'text-error font-semibold', mismatch: 'text-error font-semibold' } as const

function httpText(e: TteEvent | null): string {
  if (!e) return ''
  return e.httpStatus === null ? 'Voluum ไม่ตอบ' : `Voluum ตอบ ${e.httpStatus}`
}
</script>

<template>
  <section
    aria-labelledby="tev-h-values"
    class="flex min-w-0 flex-col gap-3 rounded-lg border border-default bg-default p-4 sm:p-5"
    data-testid="tev-values"
  >
    <div class="flex flex-col gap-1">
      <h2 id="tev-h-values" class="text-base font-bold text-highlighted">
        {{ TTE_VALUES_TEXT.title }}
      </h2>
      <p class="text-sm text-muted">
        {{ TTE_VALUES_TEXT.intro }}
      </p>
    </div>

    <div class="overflow-x-auto rounded-lg border border-default" data-testid="tev-values-scroll">
      <table class="w-full min-w-232 border-collapse text-left text-sm">
        <thead>
          <tr class="bg-elevated/50 text-xs text-muted">
            <th scope="col" class="w-[12%] px-3 py-2 font-semibold">
              ค่า
            </th>
            <th scope="col" class="w-[7%] px-3 py-2 font-semibold">
              ใส่ที่
            </th>
            <th scope="col" class="w-[20%] px-3 py-2 font-semibold">
              ค่าที่ใส่
            </th>
            <th scope="col" class="w-[10%] px-3 py-2 font-semibold">
              ถึง lander
            </th>
            <th scope="col" class="w-[18%] px-3 py-2 font-semibold">
              ผ่าน Voluum เป็น
            </th>
            <th scope="col" class="w-[16%] px-3 py-2 font-semibold">
              ช่องใน TikTok
            </th>
            <th scope="col" class="w-[17%] px-3 py-2 font-semibold">
              ควรเห็น
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in TTE_VALUE_ROWS"
            :key="row.key"
            class="border-t border-default align-top"
            :data-testid="`tev-val-${row.key}`"
          >
            <th scope="row" class="px-3 py-2 font-semibold text-highlighted">
              {{ row.label }}
            </th>
            <td class="px-3 py-2 whitespace-nowrap">
              {{ row.at }}
            </td>
            <td class="px-3 py-2">
              <span :data-testid="`tev-cell-value-${row.key}`">
                <TiktokEventsCopyValue
                  v-if="row.key === 'ttclid' && run.injected"
                  :value="run.injected.ttclid"
                  label="ttclid"
                  testid="tev-ttclid"
                  copy-testid="tev-ttclid-copy"
                  boxed
                />
                <span
                  v-else
                  class="break-all"
                  :class="cells[row.key].value.mono ? 'font-mono text-xs' : ''"
                >{{ cells[row.key].value.value }}</span>
              </span>
              <span v-if="cells[row.key].value.note" class="block text-xs text-muted">{{ cells[row.key].value.note }}</span>
            </td>
            <td class="px-3 py-2" :data-testid="`tev-cell-lander-${row.key}`">
              <template v-if="!row.lander.length || !run.landerSeen">
                –
              </template>
              <span v-else class="flex flex-col gap-0.5">
                <span
                  v-for="k in row.lander"
                  :key="k"
                  class="whitespace-nowrap"
                  :class="LANDER_CLASS[run.landerSeen[k]]"
                  :data-testid="`tev-lander-${k}`"
                  :data-state="run.landerSeen[k]"
                >
                  {{ row.lander.length > 1 ? `${TTE_LANDER_PARAM[k]} ${TTE_LANDER_TEXT[run.landerSeen[k]]}` : TTE_LANDER_TEXT[run.landerSeen[k]] }}
                </span>
              </span>
            </td>
            <td class="px-3 py-2 font-mono text-xs break-words">
              {{ row.voluum }}
            </td>
            <td class="px-3 py-2 font-mono text-xs break-words">
              {{ row.tiktok }}
            </td>
            <td class="px-3 py-2 break-words" :data-testid="`tev-cell-expect-${row.key}`">
              {{ cells[row.key].expect }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="flex flex-col gap-2 text-sm" data-testid="tev-ids">
      <div v-if="registered" class="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span class="w-32 shrink-0 text-muted">txid · Registered</span>
        <TiktokEventsCopyValue
          :value="registered.txid"
          label="txid Registered"
          testid="tev-txid-Registered"
          copy-testid="tev-txid-copy-Registered"
        />
        <span class="text-xs text-muted" data-testid="tev-http-Registered">{{ httpText(registered) }}</span>
      </div>
      <div v-if="deposited" class="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span class="w-32 shrink-0 text-muted">txid · Deposited</span>
        <TiktokEventsCopyValue
          :value="deposited.txid"
          label="txid Deposited"
          testid="tev-txid-Deposited"
          copy-testid="tev-txid-copy-Deposited"
        />
        <span class="text-xs text-muted" data-testid="tev-http-Deposited">{{ httpText(deposited) }}</span>
      </div>
      <div v-if="run.cid" class="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span class="w-32 shrink-0 text-muted">cid (Voluum)</span>
        <TiktokEventsCopyValue
          :value="run.cid"
          label="cid"
          testid="tev-cid"
          copy-testid="tev-cid-copy"
        />
      </div>
      <p class="flex flex-wrap items-center gap-x-2 text-muted" data-testid="tev-runner-note">
        <UIcon name="i-lucide-server" class="size-4 shrink-0" />
        <span>{{ TTE_TEXT.runnerNote }}</span>
      </p>
      <p v-if="run.runner" class="ps-6 text-xs break-words text-muted" data-testid="tev-runner">
        ตัวรัน {{ run.runner.node }} · {{ run.runner.userAgent }}
      </p>
    </div>

    <p class="rounded-md bg-warning/10 px-3 py-2 text-sm text-warning" data-testid="tev-include-params-note">
      {{ TTE_VALUES_TEXT.includeParams }}
    </p>
  </section>
</template>
