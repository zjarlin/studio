<template>
  <div v-if="config" class="points-panel">
    <div class="heading"
      ><strong>属性点位</strong
      ><span class="hint"
        >物模型定义含义；读写地址按实际设备填写，按 y = a·x² + k·x + b 做工程值换算。</span
      ></div
    >
    <template v-if="unmapped.length">
      <el-alert
        title="模型或组件标识已改变：请把原点位映射到新属性以延续历史，或移除该绑定。"
        type="warning"
        :closable="false"
      />
      <el-table :data="unmapped" border>
        <el-table-column prop="key" label="原属性标识" />
        <el-table-column label="映射为"
          ><template #default="{ row }"
            ><el-select :model-value="undefined" filterable @change="row.key = $event"
              ><el-option
                v-for="property in properties.filter((p) => !binding(p.key))"
                :key="property.key"
                :value="property.key"
                :label="property.key" /></el-select></template
        ></el-table-column>
        <el-table-column label="操作" width="120"
          ><template #default="{ row }"
            ><el-button
              link
              type="danger"
              @click="config.properties = config.properties.filter((p) => p !== row)"
              >移除绑定</el-button
            ></template
          ></el-table-column
        >
      </el-table>
    </template>
    <el-table :data="properties" border>
      <el-table-column label="属性" min-width="180"
        ><template #default="{ row }"
          ><div>{{ row.title }}</div
          ><small>{{ row.key }}</small></template
        ></el-table-column
      >
      <el-table-column label="连接" min-width="170"
        ><template #default="{ row }"
          ><el-select
            :model-value="binding(row.key)?.connectionId"
            clearable
            @update:model-value="bind(row.key, $event)"
            ><el-option
              v-for="c in config.connections"
              :key="c.id"
              :label="c.name"
              :value="c.id!" /></el-select></template
      ></el-table-column>
      <el-table-column label="读地址" min-width="240"
        ><template #default="{ row }"
          ><ProtocolAddressInput
            v-if="binding(row.key)"
            v-model="binding(row.key)!.readAddress"
            :connection="pointConnection(row.key)"
            :disabled="row.schema.writeOnly"
            :placeholder="pointExample(row.key)"
            :property-title="row.title"
            :schema="row.schema"
            label="读地址" /></template
      ></el-table-column>
      <el-table-column label="写地址" min-width="240"
        ><template #default="{ row }"
          ><ProtocolAddressInput
            v-if="binding(row.key)"
            v-model="binding(row.key)!.writeAddress"
            :connection="pointConnection(row.key)"
            :disabled="row.schema.readOnly"
            :placeholder="row.schema.readOnly ? '只读属性' : '留空不开放写入'"
            :property-title="row.title"
            :schema="row.schema"
            label="写地址"
            writable /></template
      ></el-table-column>
      <el-table-column label="二次项 a" width="125"
        ><template #default="{ row }"
          ><el-input-number
            v-if="binding(row.key)"
            v-model="binding(row.key)!.quadratic"
            :controls="false"
            :disabled="!!binding(row.key)!.writeAddress"
            style="width: 95px" /></template
      ></el-table-column>
      <el-table-column label="斜率 k" width="125"
        ><template #default="{ row }"
          ><el-input-number
            v-if="binding(row.key)"
            v-model="binding(row.key)!.scale"
            :controls="false"
            style="width: 95px" /></template
      ></el-table-column>
      <el-table-column label="截距 b" width="125"
        ><template #default="{ row }"
          ><el-input-number
            v-if="binding(row.key)"
            v-model="binding(row.key)!.offset"
            :controls="false"
            style="width: 95px" /></template
      ></el-table-column>
      <el-table-column label="历史精度 %" width="140"
        ><template #default="{ row }"
          ><el-input-number
            v-if="binding(row.key)"
            v-model="binding(row.key)!.historyPrecision"
            :controls="false"
            :min="0"
            :max="100"
            :step="0.1"
            :precision="2"
            placeholder="留空不压缩"
            style="width: 110px" /></template
      ></el-table-column>
      <el-table-column :label="t('iotAssembly.dictionary')" width="150">
        <template #default="{ row }">
          <el-tooltip v-if="binding(row.key)" :content="t('iotAssembly.dictionaryHint')">
            <el-select
              :model-value="dictTypeOf(row.key)"
              clearable
              filterable
              allow-create
              :placeholder="t('iotAssembly.dictionaryType')"
              style="width: 130px"
              @update:model-value="setDictType(row.key, $event)"
            >
              <el-option v-for="type in dictTypes" :key="type" :label="type" :value="type" />
            </el-select>
          </el-tooltip>
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useDictStore } from '@/store/modules/dict'
import type { AssemblyContext } from './useAssembly'
import type { ConnectionConfiguration } from './types'
import ProtocolAddressInput from './ProtocolAddressInput.vue'
const props = defineProps<{ context: AssemblyContext }>()
const { t } = useI18n()
const config = computed(() => props.context.configuration.value!)
const properties = computed(() =>
  props.context.affordances.value.filter((p) => p.kind === 'PROPERTY')
)
const unmapped = computed(() =>
  config.value.properties.filter((p) => !properties.value.some((model) => model.key === p.key))
)
const driver = (connection: ConnectionConfiguration) =>
  props.context.drivers.value.find((d) => d.driverId === connection.driverId)
const binding = (key: string) => config.value.properties.find((p) => p.key === key)
// 字典绑定存在点位的 parameters 里（白皮书 §5.7.7 的自定义点参数），不新增字段。
const dictTypeOf = (key: string) => {
  const parameters = binding(key)?.parameters
  return typeof parameters?.dictType === 'string' ? parameters.dictType : ''
}
function setDictType(key: string, value: unknown) {
  const target = binding(key)
  if (!target) return
  const parameters = { ...(target.parameters || {}) }
  const text = typeof value === 'string' ? value.trim() : ''
  if (text) {
    parameters.dictType = text
  } else {
    // 清空引用后，内联取值仍然有效；两者都空则移除参数键，保持存储形态干净。
    delete parameters.dictType
  }
  target.parameters = Object.keys(parameters).length ? parameters : {}
}
const dictTypes = computed(() => Object.keys(useDictStore().getDictMap || {}).sort())
const pointConnection = (key: string) =>
  config.value.connections.find((c) => c.id === binding(key)?.connectionId)
const pointExample = (key: string) => {
  const connection = pointConnection(key)
  return connection ? driver(connection)?.addressExample : ''
}

function bind(key: string, connectionId: string) {
  const existing = binding(key)
  if (!connectionId) {
    config.value.properties = config.value.properties.filter((p) => p.key !== key)
    return
  }
  if (existing) existing.connectionId = connectionId
  else
    config.value.properties.push({
      id: props.context.view.value?.interactions.find((i) => i.kind === 'PROPERTY' && i.key === key)
        ?.id,
      key,
      connectionId,
      scale: 1,
      offset: 0,
      quadratic: 0
    })
}
</script>
<style scoped>
.points-panel {
  display: grid;
  gap: 16px;
  min-width: 0;
}
.heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.hint,
small {
  color: var(--el-text-color-secondary);
}
</style>
