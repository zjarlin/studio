<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '../../host/i18n'
import {
  WORD_SIZES,
  addExact64,
  addressSpaceBytes,
  bytesToUnit,
  capacityPlan,
  compare64,
  createIdGenerator,
  requiredBits,
  subtractExact64
} from './word-size.mjs'

const { t } = useI18n()

const left = ref('9223372036854775806')
const right = ref('1')
const overflowSample = ref('9223372036854775807')

const sum = computed(() => {
  try {
    return { value: addExact64(left.value, right.value).toString(), error: '' }
  } catch (cause) {
    return { value: '', error: cause instanceof Error ? cause.message : String(cause) }
  }
})

const difference = computed(() => {
  try {
    return { value: subtractExact64(left.value, right.value).toString(), error: '' }
  } catch (cause) {
    return { value: '', error: cause instanceof Error ? cause.message : String(cause) }
  }
})

const overflowCheck = computed(() => {
  try {
    addExact64(overflowSample.value, '1')
    return { overflow: false, message: '' }
  } catch (cause) {
    return { overflow: true, message: cause instanceof Error ? cause.message : String(cause) }
  }
})

const compareResult = computed(() => {
  try {
    const result = compare64(left.value, right.value)
    return result < 0 ? '<' : result > 0 ? '>' : '='
  } catch (cause) {
    return cause instanceof Error ? cause.message : String(cause)
  }
})

const bits = computed(() => {
  try {
    return requiredBits(left.value)
  } catch {
    return null
  }
})

// 64 位标识生成：连续生成若干标识并展示其分解。
const generator = createIdGenerator({ nodeId: 7 })
const generated = ref<string[]>([])
let baseTime = 1700000000000
function generate() {
  const id = generator.next(baseTime)
  baseTime += 1
  const parts = generator.decompose(id)
  generated.value.unshift(`${id.toString()} → t=${parts.millis} node=${parts.node} seq=${parts.sequence}`)
}

const addressBits = ref(48)
const addressSpace = computed(() => {
  try {
    const bytes = addressSpaceBytes(addressBits.value)
    return { bytes: bytes.toString(), tb: bytesToUnit(bytes, 'TB').toFixed(0), error: '' }
  } catch (cause) {
    return { bytes: '', tb: '', error: cause instanceof Error ? cause.message : String(cause) }
  }
})

const plan = computed(() => capacityPlan({ bytesPerIndex: 64, memoryBytes: addressSpaceBytes(addressBits.value) }))
</script>

<template>
  <div class="word-size">
    <div class="panel">
      <div class="panel-head">{{ t('scada.wordRange') }}</div>
      <el-table :data="Object.entries(WORD_SIZES).map(([name, spec]) => ({ name, bits: spec.bits, signed: spec.signed, min: spec.min.toString(), max: spec.max.toString() }))" size="small">
        <el-table-column prop="name" :label="t('scada.wordType')" width="100" />
        <el-table-column prop="bits" :label="t('scada.wordBits')" width="70" />
        <el-table-column :label="t('scada.wordSigned')" width="90">
          <template #default="{ row }">{{ row.signed ? t('scada.addressYes') : t('scada.addressNo') }}</template>
        </el-table-column>
        <el-table-column prop="min" :label="t('scada.wordMin')" />
        <el-table-column prop="max" :label="t('scada.wordMax')" />
      </el-table>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.wordArithmetic') }}</div>
      <div class="field"><span>{{ t('scada.wordLeft') }}</span><el-input v-model="left" size="small" class="mono" /></div>
      <div class="field"><span>{{ t('scada.wordRight') }}</span><el-input v-model="right" size="small" class="mono" /></div>
      <div class="stat">
        <span>{{ t('scada.wordSum') }}：<b class="mono">{{ sum.error || sum.value }}</b></span>
        <span>{{ t('scada.wordDiff') }}：<b class="mono">{{ difference.error || difference.value }}</b></span>
        <span>{{ t('scada.wordCompare') }}：<b class="mono">{{ compareResult }}</b></span>
        <span>{{ t('scada.wordRequired') }}：<b>{{ bits ?? '—' }}</b></span>
      </div>
      <div class="field"><span>{{ t('scada.wordOverflowSample') }}</span><el-input v-model="overflowSample" size="small" class="mono" /></div>
      <el-alert
        :title="overflowCheck.overflow ? `${t('scada.wordOverflow')}：${overflowCheck.message}` : t('scada.wordNoOverflow')"
        :type="overflowCheck.overflow ? 'error' : 'success'"
        :closable="false"
        show-icon
      />
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.wordId') }}</div>
      <el-button size="small" type="primary" @click="generate">{{ t('scada.wordGenerate') }}</el-button>
      <div class="list mono">
        <div v-for="(item, index) in generated" :key="index">{{ item }}</div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.wordAddress') }}</div>
      <div class="field"><span>{{ t('scada.wordAddressBits') }}</span><el-input-number v-model="addressBits" :min="1" :max="64" size="small" /></div>
      <el-alert v-if="addressSpace.error" :title="addressSpace.error" type="error" :closable="false" show-icon />
      <div v-else class="stat">
        <span>{{ t('scada.wordBytes') }}：<b class="mono">{{ addressSpace.bytes }}</b></span>
        <span>{{ t('scada.wordTb') }}：<b>{{ addressSpace.tb }}</b></span>
      </div>
      <div class="stat">
        <span>{{ t('scada.wordMaxIndex') }}：<b class="mono">{{ plan.maxIndexablePoints }}</b></span>
        <span>{{ t('scada.wordIndex32') }}：{{ plan.indexFits32Bit ? t('scada.addressYes') : t('scada.addressNo') }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.word-size {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}
.panel {
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  padding: 12px;
}
.panel-head {
  font-weight: 600;
  margin-bottom: 8px;
}
.field {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}
.field > span {
  min-width: 110px;
  color: var(--el-text-color-secondary);
}
.stat {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  margin-bottom: 8px;
}
.list {
  max-height: 160px;
  overflow: auto;
  font-size: 12px;
  margin-top: 8px;
}
.mono {
  font-family: monospace;
}
</style>
