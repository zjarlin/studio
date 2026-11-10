<!-- 组件装配：勾选组件库里的条目就是装配。产品上是「成套清单」，设备上是「装配」并逐个实例绑定现场连接。
     组件本身（协议 + 物模型）在独立的「组件库」入口维护，这里只选择，不提供第二份新建/编辑入口。 -->
<template>
  <div v-if="config" class="assembly">
    <ComponentLibraryToolbar v-model:query="query" :title="title" :hint="hint" />
    <!-- 旧产品把连接和点位直接存在产品上，先迁移成协议模板才能勾选组件。 -->
    <LegacyProductSetup
      v-if="
        context.kind === 'product' &&
        (config.connections.length ||
          config.properties.length ||
          config.actions.length ||
          config.events.length)
      "
      :model-value="config"
      @update:model-value="applyTemplate"
    />
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <ProductTemplatePicker v-if="context.kind === 'device'" :context="context" />
    <ComponentCatalogTable
      :title="title"
      :entries="rows"
      :count-of="countOf"
      :loading="loading"
      :empty-text="t('iotSetup.emptyLibrary')"
      :protocol-title="protocolTitle"
      :model-title="modelTitle"
      @select="toggle"
      @count="setCount"
    />
    <LegacyComponentsNotice
      v-if="legacyComponents.length"
      :entries="legacyComponents"
      @remove="remove"
    />
    <ComponentInstances
      v-if="context.kind === 'device' && boundComponents.length"
      :components="boundComponents"
      :connections="config.connections"
      @bind="bind"
      @remove="remove"
    />
    <EffectiveModelPanel :context="context" />
  </div>
</template>
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessageBox } from 'element-plus'
import { useI18n } from 'vue-i18n'
import type { AssemblyContext } from './useAssembly'
import type { AssemblyConfiguration, ComponentDefinition, ComponentInstance } from './types'
import ComponentCatalogTable from './ComponentCatalogTable.vue'
import ComponentLibraryToolbar from './ComponentLibraryToolbar.vue'
import ComponentInstances from './ComponentInstances.vue'
import LegacyComponentsNotice from './LegacyComponentsNotice.vue'
import LegacyProductSetup from './LegacyProductSetup.vue'
import ProductTemplatePicker from './ProductTemplatePicker.vue'
import EffectiveModelPanel from './EffectiveModelPanel.vue'
import { nextInstanceKey } from './componentKeys.mjs'
const props = defineProps<{ context: AssemblyContext }>()
const { t } = useI18n()
const config = computed(() => props.context.configuration.value)
const title = computed(() =>
  t(props.context.kind === 'product' ? 'iotSetup.billOfMaterials' : 'iotSetup.assembly')
)
const hint = computed(() =>
  t(props.context.kind === 'product' ? 'iotSetup.billOfMaterialsHint' : 'iotSetup.assemblyHint')
)
const library = ref<ComponentDefinition[]>([])
const query = ref('')
const loading = ref(false)
const error = ref('')
const instances = computed(() => config.value?.components ?? [])
/** 没有组件库 id 的旧条目：仍然有效、仍然采集，只是不在勾选表里。 */
const legacyComponents = computed(() =>
  instances.value.filter((component) => !component.catalogId)
)
/** 装配明细只列组件库里勾出来的实例；旧条目在上面单独提示，不重复一遍。 */
const boundComponents = computed(() =>
  instances.value.filter((component) => component.catalogId)
)
const countOf = (catalogId: string) =>
  instances.value.filter((component) => component.catalogId === catalogId).length
const rows = computed(() => {
  const keyword = query.value.trim().toLowerCase()
  return keyword
    ? library.value.filter((entry) =>
        [entry.title, entry.key].join(' ').toLowerCase().includes(keyword)
      )
    : library.value
})
function modelTitle(id: string) {
  const model = props.context.models.value.find((item) => item.id === id)
  return model ? `${model.title} · v${model.version}` : id
}
function protocolTitle(entry: ComponentDefinition) {
  const driver = props.context.drivers.value.find((item) => item.driverId === entry.protocol?.driverId)
  return driver?.name || entry.protocol?.protocolCode || '—'
}
function applyTemplate(value: AssemblyConfiguration) {
  props.context.configuration.value = value
}
/** 勾选即装配一台；取消勾选移除该组件的全部实例及其点位映射。 */
async function toggle(entry: ComponentDefinition, checked: boolean) {
  if (checked) {
    setCount(entry, countOf(entry.id) + 1)
    return
  }
  const bound = instances.value.filter(
    (component) => component.catalogId === entry.id && component.connectionId
  ).length
  if (bound) {
    try {
      await ElMessageBox.confirm(
        t('iotSetup.removeComponentConfirmBound', { title: entry.title, bound }),
        t('iotSetup.removeComponent'),
        { type: 'warning' }
      )
    } catch {
      return
    }
  }
  setCount(entry, 0)
}
/** 数量增减：只增删实例引用，键/标题/物模型/协议模板全部由服务端按组件库回填。 */
function setCount(entry: ComponentDefinition, count: number) {
  const value = config.value
  if (!value) return
  const bound = value.components.filter((component) => component.catalogId === entry.id)
  if (count > bound.length) {
    const used = value.components.map((component) => `${component.key}.${component.instanceKey}`)
    for (let index = bound.length; index < count; index++) {
      const instanceKey = nextInstanceKey(entry.key, used)
      used.push(`${entry.key}.${instanceKey}`)
      value.components.push({
        catalogId: entry.id,
        key: entry.key,
        instanceKey,
        title: entry.title,
        modelId: entry.modelId,
        protocol: entry.protocol
      })
    }
    return
  }
  // 从后往前删，保留前 N 个实例的标识，历史点位前缀不变。
  bound
    .slice(count)
    .reverse()
    .forEach(remove)
}
function bind(target: ComponentInstance, connectionId: string | undefined) {
  const instance = config.value?.components.find(
    (component) =>
      component.key === target.key && component.instanceKey === target.instanceKey
  )
  if (instance) instance.connectionId = connectionId ?? null
}
function remove(instance: ComponentInstance) {
  const value = config.value
  if (!value) return
  const prefix = `${instance.key}.${instance.instanceKey}.`
  const index = value.components.findIndex(
    (component) => component.key === instance.key && component.instanceKey === instance.instanceKey
  )
  if (index < 0) return
  value.components.splice(index, 1)
  value.properties = value.properties.filter((point) => !point.key.startsWith(prefix))
  value.actions = value.actions.filter((action) => !action.key.startsWith(prefix))
  value.events = value.events.filter((event) => !event.key.startsWith(prefix))
}
async function load() {
  loading.value = true
  error.value = ''
  try {
    library.value = await props.context.listComponents(query.value.trim() || undefined)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    loading.value = false
  }
}
onMounted(load)
defineExpose({ validate: () => true })
</script>
<style scoped>
.assembly {
  display: grid;
  gap: 12px;
}
</style>
