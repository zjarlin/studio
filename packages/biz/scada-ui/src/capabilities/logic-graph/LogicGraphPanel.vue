<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Refresh, VideoPlay } from '@element-plus/icons-vue'
import request from '../../host/request'
import { useI18n } from '../../host/i18n'
import { evaluateGraph, NODE_TYPES, validateGraph } from './logic-graph.mjs'

const props = defineProps<{ deviceId: string; refreshToken: string | number }>()
const { t } = useI18n()

interface Node {
  id: string
  type: string
  key?: string
  level?: string
  function?: string
  operator?: string
  value?: unknown
  target?: string
  style?: string
}

const OPERATORS = ['GT', 'GE', 'LT', 'LE', 'EQ', 'NE']
const AGGREGATORS = ['SUM', 'AVG', 'MAX', 'MIN', 'COUNT', 'LAST']
const LEVELS = ['NORMAL', 'SERIOUS']

// 默认示例图：取实时值 → 求平均 → 与阈值比较 → 触发表格样式变换。
const nodes = ref<Node[]>([
  { id: 'src', type: NODE_TYPES.REALTIME_QUERY, key: '' },
  { id: 'agg', type: NODE_TYPES.STATISTIC, function: 'AVG' },
  { id: 'cmp', type: NODE_TYPES.COMPARE, operator: 'GT', value: 0 },
  { id: 'style', type: NODE_TYPES.TABLE_RESTYLE, target: 'table1', style: 'danger' }
])
const links = ref<{ from: string; to: string }[]>([
  { from: 'src', to: 'agg' },
  { from: 'agg', to: 'cmp' },
  { from: 'cmp', to: 'style' }
])

const observations = ref<{ sample: { key: string; value: unknown } }[]>([])
const loading = ref(false)
const error = ref('')
const result = ref<{ outputs: Record<string, unknown[]>; actions: unknown[] } | null>(null)

const keys = computed(() => [
  ...new Set(observations.value.map((item) => item.sample?.key).filter(Boolean))
])
// 取数节点当前选中的属性（用于加载上下文样本）。
const sourceKey = computed(
  () => nodes.value.find((node) => node.type === NODE_TYPES.REALTIME_QUERY)?.key ?? ''
)
const graphErrors = computed(() => validateGraph({ nodes: nodes.value, links: links.value }))

async function load() {
  if (!props.deviceId) return
  loading.value = true
  error.value = ''
  try {
    const list = await request.get<
      { sample: { key: string; value: unknown; quality?: string }; sampledAt: string }[]
    >({
      url: `/iot/device/assembly/history?id=${encodeURIComponent(props.deviceId)}&limit=200`
    })
    observations.value = Array.isArray(list) ? list : []
    if (!nodes.value[0].key && keys.value.length) {
      nodes.value[0].key = keys.value[0]
    }
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure)
    observations.value = []
  } finally {
    loading.value = false
  }
}

// 用真实历史样本作为逻辑图数据源求值。
function evaluate() {
  const key = sourceKey.value
  const samples = observations.value
    .filter((item) => item.sample?.key === key)
    .map((item) => item.sample.value)
  result.value = evaluateGraph(
    { nodes: nodes.value, links: links.value },
    { samples: key ? { [key]: samples } : {}, alarms: [] }
  )
}

watch(() => [props.deviceId, props.refreshToken], load, { immediate: true })
watch(
  [nodes, links],
  () => {
    if (!graphErrors.value.length) evaluate()
  },
  { deep: true }
)
</script>

<template>
  <div class="logic-panel">
    <div class="logic-toolbar">
      <span class="logic-hint">{{ t('scada.logicHint') }}</span>
      <ElButton :icon="Refresh" size="small" :loading="loading" @click="load">
        {{ t('scada.refresh') }}
      </ElButton>
      <ElButton
        :icon="VideoPlay"
        size="small"
        type="primary"
        :disabled="graphErrors.length > 0"
        @click="evaluate"
      >
        {{ t('scada.logicRun') }}
      </ElButton>
    </div>

    <ElAlert
      v-if="graphErrors.length"
      :title="graphErrors.join('；')"
      type="warning"
      :closable="false"
      show-icon
    />
    <ElAlert v-if="error" :title="error" type="error" :closable="false" show-icon />

    <ElTable :data="nodes" size="small" class="logic-nodes">
      <ElTableColumn prop="id" :label="t('scada.logicNodeId')" width="90" />
      <ElTableColumn :label="t('scada.logicNodeType')" width="150">
        <template #default="{ row }">
          <ElSelect v-model="row.type" size="small">
            <ElOption
              v-for="(value, name) in NODE_TYPES"
              :key="value"
              :label="name"
              :value="value"
            />
          </ElSelect>
        </template>
      </ElTableColumn>
      <ElTableColumn :label="t('scada.logicNodeConfig')" min-width="220">
        <template #default="{ row }">
          <ElSelect
            v-if="row.type === NODE_TYPES.REALTIME_QUERY || row.type === NODE_TYPES.HISTORY_QUERY"
            v-model="row.key"
            size="small"
            :placeholder="t('scada.logicPickPoint')"
          >
            <ElOption v-for="key in keys" :key="key" :label="key" :value="key" />
          </ElSelect>
          <ElSelect
            v-else-if="row.type === NODE_TYPES.STATISTIC"
            v-model="row.function"
            size="small"
          >
            <ElOption v-for="fn in AGGREGATORS" :key="fn" :label="fn" :value="fn" />
          </ElSelect>
          <template v-else-if="row.type === NODE_TYPES.COMPARE">
            <ElSelect v-model="row.operator" size="small" class="logic-op">
              <ElOption v-for="op in OPERATORS" :key="op" :label="op" :value="op" />
            </ElSelect>
            <ElInput v-model="row.value" size="small" class="logic-value" />
          </template>
          <template v-else-if="row.type === NODE_TYPES.ALARM_QUERY">
            <ElSelect
              v-model="row.level"
              size="small"
              clearable
              :placeholder="t('scada.alarmLevel')"
            >
              <ElOption v-for="lv in LEVELS" :key="lv" :label="lv" :value="lv" />
            </ElSelect>
          </template>
          <template v-else-if="row.type === NODE_TYPES.TABLE_RESTYLE">
            <ElInput v-model="row.target" size="small" class="logic-value" placeholder="target" />
            <ElInput v-model="row.style" size="small" class="logic-value" placeholder="style" />
          </template>
          <template v-else-if="row.type === NODE_TYPES.SET_VISIBILITY">
            <ElInput v-model="row.target" size="small" class="logic-value" placeholder="target" />
          </template>
        </template>
      </ElTableColumn>
      <ElTableColumn :label="t('scada.logicNodeOutput')" min-width="150">
        <template #default="{ row }">
          <span class="mono">{{ result ? JSON.stringify(result.outputs[row.id]) : '—' }}</span>
        </template>
      </ElTableColumn>
    </ElTable>

    <div class="logic-links mono">
      <span v-for="(link, index) in links" :key="index" class="logic-link">
        {{ link.from }} → {{ link.to }}
      </span>
    </div>

    <div class="logic-actions">
      <strong>{{ t('scada.logicActions') }}</strong>
      <span v-if="result?.actions.length" class="mono">
        {{ result.actions.map((a) => JSON.stringify(a)).join('  ') }}
      </span>
      <span v-else>{{ t('scada.logicNoActions') }}</span>
    </div>
  </div>
</template>

<style scoped>
.logic-panel {
  display: grid;
  gap: 10px;
}

.logic-toolbar,
.logic-actions,
.logic-links {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.logic-hint {
  flex: 1;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.logic-op {
  width: 90px;
}

.logic-value {
  width: 120px;
}

.logic-link {
  padding: 1px 8px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 3px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.logic-actions {
  gap: 10px;
  font-size: 12px;
}

.mono {
  font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
}
</style>
