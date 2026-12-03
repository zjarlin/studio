<!--
  组件页 = 这台产品/设备的能力来源，按「从哪儿来的」分三块：
    1. 组件库：勾选即装配（产品是成套清单，设备是装配 + 逐个实例绑现场连接）；
    2. 本体模型 + 本体协议：资产自己就是一台设备时，选它的物模型与协议模板；
       私有能力：只属于这一台的属性/动作/事件，不发布进模型库。
    3. 有效物模型：上面几块的并集（只读，用来核对最终会采到什么）。

  「模型」曾经是独立页签，但它真正回答的问题只有「这台设备的能力从哪来」，
  与组件是同一件事 —— 每个来源一段，用户不必在页签之间来回确认自己配的是同一台。
  组件本身（协议 + 物模型）仍在独立的「组件库」入口维护，这里不提供第二份新建入口。
-->
<template>
    <div v-if="config" class="assembly">
        <ComponentLibraryToolbar v-model:query="query" :title="title" :hint="hint" />
        <!-- 旧产品把连接和点位直接存在产品上，先迁移成协议模板才能勾选组件。 -->
        <LegacyProductSetup v-if="
            context.kind === 'product' &&
            (config.connections.length ||
                config.properties.length ||
                config.actions.length ||
                config.events.length)
        " :model-value="config" @update:model-value="applyTemplate" />
        <el-alert v-if="error" :title="error" type="error" :closable="false" />
        <ProductTemplatePicker v-if="context.kind === 'device'" :context="context" />
        <ComponentCatalogTable :title="title" :entries="rows" :count-of="countOf" :loading="loading"
            :empty-text="t('iotSetup.emptyLibrary')" :protocol-title="protocolTitle" :model-title="modelTitle"
            @select="toggle" @count="setCount" />
        <LegacyComponentsNotice v-if="legacyComponents.length" :entries="legacyComponents" @remove="remove" />
        <ComponentInstances v-if="context.kind === 'device' && boundComponents.length" :components="boundComponents"
            :connections="config.connections" @remove="remove" />
        <!-- 本体：资产自己接什么协议、用哪份物模型。放在组件之后是因为它只在
             「这台设备本身就是一台表」时才用得上；有子设备时用户先勾组件。 -->
        <div class="core-model">
            <div class="heading">
                <strong>{{ t('iotSetup.coreModel') }}</strong>
                <span class="hint">{{ t('iotSetup.coreModelHint') }}</span>
            </div>
            <AssemblyModels ref="coreModelRef" :context="context" />
        </div>
        <PrivateAffordancesPanel ref="privateRef" :context="context" />
        <EffectiveModelPanel :context="context" />
    </div>
</template>
<script setup lang="ts">
import { ElMessageBox } from 'element-plus'
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AssemblyConfiguration, ComponentDefinition, ComponentInstance } from '../shared/types.ts'
import type { AssemblyContext } from '../shared/useAssembly.ts'
import AssemblyModels from '../thing-model/AssemblyModels.vue'
import PrivateAffordancesPanel from './PrivateAffordancesPanel.vue'
import ComponentCatalogTable from './ComponentCatalogTable.vue'
import ComponentInstances from './ComponentInstances.vue'
import ComponentLibraryToolbar from './ComponentLibraryToolbar.vue'
import EffectiveModelPanel from './EffectiveModelPanel.vue'
import LegacyComponentsNotice from './LegacyComponentsNotice.vue'
import LegacyProductSetup from './LegacyProductSetup.vue'
import ProductTemplatePicker from './ProductTemplatePicker.vue'
import { nextInstanceKey } from './componentKeys.mjs'
const props = defineProps<{ context: AssemblyContext }>()
const { t } = useI18n()
// 本体模型面板与私有能力面板各有内部编辑状态（正在编辑的单元格、未提交的草稿）：
// 装配工作台的「保存配置」必须先把它们提交掉，否则用户刚敲的名称不会被写进文档。
const coreModelRef = ref<{
    beforeLeave: () => Promise<boolean>
    load: () => Promise<void>
    validate: () => boolean
}>()
const privateRef = ref<{
    beforeLeave: () => Promise<boolean>
    load: () => Promise<void>
    validate: () => boolean
}>()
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
defineExpose({
    /** 两张内嵌编辑面板都要过：任一处标红都不许保存。 */
    validate: () => (coreModelRef.value?.validate() ?? true) && (privateRef.value?.validate() ?? true),
    beforeLeave: async () => {
        if ((await coreModelRef.value?.beforeLeave?.()) === false) return false
        return (await privateRef.value?.beforeLeave?.()) !== false
    },
    load: async () => {
        await load()
        await coreModelRef.value?.load?.()
        await privateRef.value?.load?.()
    },
})
</script>
<style scoped>
.assembly {
    display: grid;
    gap: 12px;
}

/* 本体模型 + 协议：与私有能力、有效物模型同一视觉层级（各自一块卡片），
   不再用页签分隔 —— 它们回答的是同一个问题「这台设备有哪些能力」。 */
.core-model {
    display: grid;
    gap: 10px;
    padding: 16px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 8px;
}

.core-model > .heading {
    display: flex;
    align-items: baseline;
    gap: 12px;
    flex-wrap: wrap;
}

.core-model > .heading .hint {
    font-size: 12px;
    color: var(--el-text-color-secondary);
}

/* `AssemblyModels` 原本占据整个页签，自带 `height: 100%` + 纵向滚动。
   嵌进本页后它的高度必须由内容决定，否则会把整页撑成两屏高的滚动区、
   并且与外层滚动条打架（实测症状是「有效物模型被挤到看不见」）。 */
.core-model :deep(.model-page) {
    height: auto;
    min-height: 0;
    overflow: visible;
}
</style>
