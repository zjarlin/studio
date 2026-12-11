<!--
  组件页 = 这台产品/设备的**能力来源**，现在只有一种来源：组件。

  三层职责（`docs/features/iot-asset-ux-review/README.md` 的专题二）：
    - 组件库持有物模型与协议种类（`ComponentDefinition` = 协议 + 物模型，不含寄存器地址）；
    - 产品只绑定组件（成套清单：勾选 + 数量）；
    - 设备只对组件带过来的物模型做点位绑定（在「接入」页按实例完成，寄存器地址也在那里）。

  所以本页**不选本体模型、不配本体协议、不定义私有能力** —— 那三个入口已经收归组件库。
  存量装配里还留着这三段时，`LegacyCapabilitiesMigration` 给一条显式转换路径，
  不静默丢数据（后端仍按它们算有效物模型并集、拦空装配）。

  「有效物模型」是这一页的结论（组件并集），只读；要看 JSON 或导出才点开。

  ## 为什么清单要能「看得见地加、看得见地删」

  以前只有行首一个没有表头文字的复选框：未装配行只显示「—」，已装配行没有删除按钮，
  数量输入框 `min=1` 又把「减到 0」堵死 —— 用户的原话是「清单怎么删不了也加不了」。
  现在三条路径并存且都可见：勾选框、未装配行的「加入清单」、已装配行的「移除」；
  数量下限是 0，减到 0 / 取消勾选 / 从清单移除，以及装配明细按台删除，
  共用同一条确认判据（`confirmDoomed`）。
-->
<template>
    <div v-if="config" class="assembly">
        <ComponentLibraryToolbar
            v-model:query="query"
            :title="title"
            :summary="summary"
            :hint="t('iotSetup.assemblyHint')"
            @open-library="libraryVisible = true"
        />
        <!-- 旧产品把连接和点位直接存在产品上，先转成「只有协议种类」才能勾选组件。 -->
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
        <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon />
        <ProductTemplatePicker v-if="context.kind === 'device'" :context="context" />
        <section v-if="context.kind === 'device'" class="copy-bar">
            <el-button :icon="CopyDocument" plain @click="copyVisible = true">{{
                t('iotAssembly.copyButton')
            }}</el-button>
            <span class="copy-hint">{{ t('iotAssembly.copyIntro') }}</span>
        </section>
        <ComponentCatalogTable
            :title="title"
            :unit-label="unitLabel"
            :entries="rows"
            :count-of="countOf"
            :bound-of="boundOf"
            :loading="loading"
            :empty-text="t('iotSetup.emptyLibrary')"
            :protocol-title="protocolTitle"
            :model-title="modelTitle"
            :property-count="propertyCount"
            @select="toggle"
            @count="changeCount"
            @remove="removeEntry"
        />
        <LegacyComponentsNotice
            v-if="legacyComponents.length"
            :entries="legacyComponents"
            @remove="removeInstance"
        />
        <ComponentInstances
            v-if="context.kind === 'device' && boundComponents.length"
            :components="boundComponents"
            :connections="config.connections"
            @remove="removeInstance"
        />
        <!-- 存量迁移：只有装配里还留着本体模型 / 本体协议 / 私有能力时才出现。
             能力现在只能来自组件，这三段要显式转掉，而不是被悄悄丢掉。 -->
        <LegacyCapabilitiesMigration v-if="hasLegacyCapabilities" :context="context" />
        <EffectiveModelPanel :context="context" />
        <!-- 拷贝结果只进草稿：顶部「保存配置」才是唯一落库入口（乐观锁按本设备比）。 -->
        <CopyFromDevice v-if="copyVisible" :context="context" @close="copyVisible = false" />
        <ComponentLibraryDrawer v-model="libraryVisible" />
    </div>
</template>
<script setup lang="ts">
import { CopyDocument } from '@element-plus/icons-vue'
import { ElMessageBox } from 'element-plus'
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type {
    AssemblyConfiguration,
    ComponentDefinition,
    ComponentInstance
} from '../shared/types.ts'
import type { AssemblyContext } from '../shared/useAssembly.ts'
import ComponentCatalogTable from './ComponentCatalogTable.vue'
import ComponentLibraryDrawer from '../authoring/ComponentLibraryDrawer.vue'
import CopyFromDevice from './CopyFromDevice.vue'
import LegacyCapabilitiesMigration from './LegacyCapabilitiesMigration.vue'
import ComponentInstances from './ComponentInstances.vue'
import ComponentLibraryToolbar from './ComponentLibraryToolbar.vue'
import EffectiveModelPanel from './EffectiveModelPanel.vue'
import LegacyComponentsNotice from './LegacyComponentsNotice.vue'
import LegacyProductSetup from './LegacyProductSetup.vue'
import ProductTemplatePicker from './ProductTemplatePicker.vue'
import { hasCapabilities, sectionsOf } from '../../../../../shared/private-model.ts'
import { nextInstanceKey } from './componentKeys.mjs'
import { propertyCountOf } from '../shared/modelProperties'
const props = defineProps<{ context: AssemblyContext }>()
const { t } = useI18n()
const config = computed(() => props.context.configuration.value)
const title = computed(() =>
    t(props.context.kind === 'product' ? 'iotSetup.billOfMaterials' : 'iotSetup.assembly')
)
/**
 * 计数标签：产品描述的是型号（成套清单），说「已装配」会让人以为现场已经装好；
 * 设备才是真的装配。同一张表，两边用各自的词。
 */
const unitLabel = computed(() =>
    t(props.context.kind === 'product' ? 'iotSetup.selectedUnits' : 'iotSetup.assembled')
)
const library = ref<ComponentDefinition[]>([])
const query = ref('')
const loading = ref(false)
const error = ref('')
const copyVisible = ref(false)
const libraryVisible = ref(false)
const instances = computed(() => config.value?.components ?? [])
/** 没有组件库 id 的旧条目：仍然有效、仍然采集，只是不在勾选表里。 */
const legacyComponents = computed(() => instances.value.filter((component) => !component.catalogId))
/** 装配明细只列组件库里勾出来的实例；旧条目在上面单独提示，不重复一遍。 */
const boundComponents = computed(() => instances.value.filter((component) => component.catalogId))
/**
 * 每行的实例数 / 已接线数。
 *
 * 一次遍历按 catalogId 分组，而不是在模板里对每行各 `filter()` 一遍：
 * 组件库几百条时那是 O(行数 × 实例数) 的重复扫描，每次输入框变化都要重算。
 */
const counts = computed(() => {
    const byId = new Map<string, { units: number; bound: number }>()
    for (const component of instances.value) {
        const id = component.catalogId
        if (!id) continue
        const slot = byId.get(id) ?? { units: 0, bound: 0 }
        slot.units += 1
        if (component.connectionId) slot.bound += 1
        byId.set(id, slot)
    }
    return byId
})
const countOf = (catalogId: string) => counts.value.get(catalogId)?.units ?? 0
const boundOf = (catalogId: string) => counts.value.get(catalogId)?.bound ?? 0
/** 顶部摘要：几种组件、共几台（含旧条目 —— 用户看到的就是这些台）。 */
const summary = computed(() => {
    const units = instances.value.length
    if (!units) return ''
    const kinds = new Set(
        instances.value.map(
            (component) => component.catalogId ?? `${component.key}.${component.instanceKey}`
        )
    ).size
    return t('iotSetup.assemblySummary', { kinds, units })
})
/**
 * 装配里是否还留着「本体模型 / 本体协议 / 私有能力」。
 *
 * 判据与后端读侧一致：`modelId` 与 `protocol` 看是否非空，`privateModel` 看三段是否有内容
 * （`hasCapabilities`，与 `assembly-plan` 的空装配校验同一个函数）。命中才渲染迁移提示，
 * 新装配与已迁移的装配都不会看到它。
 */
const hasLegacyCapabilities = computed(() => {
    const value = config.value
    if (!value) return false
    if (value.modelId) return true
    if (value.protocol) return true
    return hasCapabilities(sectionsOf(value.privateModel ?? null))
})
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
    const driver = props.context.drivers.value.find(
        (item) => item.driverId === entry.protocol?.driverId
    )
    return driver?.name || entry.protocol?.protocolCode || '—'
}
/** 组件带了几个属性：数物模型文档，不再数恒为空的 `protocol.properties`。 */
function propertyCount(entry: ComponentDefinition) {
    return propertyCountOf(props.context.models.value, entry.modelId)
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
    // 取消勾选等于把数量降到 0：与数量列共用同一条确认判据。
    if (!(await confirmBoundRemoval(entry, 0))) return
    setCount(entry, 0)
}
/** 行内「移除」：与取消勾选同义，只是把入口写在用户会找的地方。 */
async function removeEntry(entry: ComponentDefinition) {
    if (!(await confirmBoundRemoval(entry, 0))) return
    setCount(entry, 0)
}
/**
 * 数量列的入口：减少前必须确认。
 *
 * 与取消勾选是同一件事的两条路径 —— 勾选框走 `toggle()`（有确认），数量列原先直接
 * `setCount()`，把已绑现场连接的实例连同 `properties` / `actions` / `events` 一起删掉且零提示。
 * 这里把两条路径收敛到同一个 `confirmBoundRemoval()`。
 */
async function changeCount(entry: ComponentDefinition, count: number) {
    if (!(await confirmBoundRemoval(entry, count))) return
    setCount(entry, count)
}

/**
 * 删除前的确认判据：**只在真的会丢东西时问一句**。
 *
 * 三种情形：
 *   1. 只是把数量从 6 减到 5，被删的那台还没接线 —— 不问，直接减；
 *   2. 被删的那台已经绑了现场连接 —— 问，因为会解除绑定；
 *   3. 数量减到 0 / 取消勾选 / 点「从清单移除」—— 问，因为整组实例连点位映射一起走。
 *
 * 只看**真正会被删掉的那几台**（从后往前保留前 N 个），不是「这个组件的全部实例」——
 * 否则把 6 改成 5 也会因为「还有别的实例绑着」而弹确认，那是在问一句废话。
 */
async function confirmBoundRemoval(entry: ComponentDefinition, count: number): Promise<boolean> {
    const doomed = instances.value
        .filter((component) => component.catalogId === entry.id)
        .slice(Math.max(count, 0))
    return confirmDoomed(doomed)
}

/**
 * 一处判据，四个删除入口共用：勾选表的三条（取消勾选 / 减到 0 / 从清单移除）
 * 与装配明细、旧条目表的行内删除。
 *
 * **只在真的会丢东西时问一句**：被删实例已绑现场连接，或挂着点位 / 动作 / 事件映射才弹确认。
 */
async function confirmDoomed(doomed: ComponentInstance[]): Promise<boolean> {
    if (doomed.length === 0) return true
    const bound = doomed.filter((component) => Boolean(component.connectionId)).length
    // 没有接线、也没有任何点位 / 动作 / 事件引用：删掉不丢东西，不必拦一道确认。
    if (!bound && !doomed.some(hasBindings)) return true
    const title = doomed[0].title
    try {
        await ElMessageBox.confirm(
            bound
                ? t('iotSetup.removeFromAssemblyConfirmBound', {
                      title,
                      units: doomed.length,
                      bound
                  })
                : t('iotSetup.removeFromAssemblyConfirm', {
                      title,
                      units: doomed.length
                  }),
            t('iotSetup.removeFromAssembly'),
            { type: 'warning', confirmButtonText: t('iotSetup.remove') }
        )
        return true
    } catch {
        return false
    }
}

/**
 * 装配明细 / 旧条目表的行内删除：删的是**这一台**，不是整个组件。
 *
 * 以前这里直接 `remove(instance)`，已绑现场连接与点位映射会被静默丢掉 ——
 * 两个面板都在同一页，用户没有理由认为它们的删除比勾选表更「轻」。
 */
async function removeInstance(instance: ComponentInstance) {
    if (!(await confirmDoomed([instance]))) return
    remove(instance)
}

/** 这台实例下有没有点位 / 动作 / 事件绑定：决定删除时要不要提示「映射会一起走」。 */
function hasBindings(instance: ComponentInstance) {
    const value = config.value
    if (!value) return false
    const prefix = `${instance.key}.${instance.instanceKey}.`
    return (
        value.properties.some((point) => point.key.startsWith(prefix)) ||
        value.actions.some((action) => action.key.startsWith(prefix)) ||
        value.events.some((event) => event.key.startsWith(prefix))
    )
}

/** 数量增减：只增删实例引用，键/标题/物模型/协议全部由服务端按组件库回填。 */
function setCount(entry: ComponentDefinition, count: number) {
    const value = config.value
    if (!value) return
    const bound = value.components.filter((component) => component.catalogId === entry.id)
    if (count > bound.length) {
        const used = value.components.map(
            (component) => `${component.key}.${component.instanceKey}`
        )
        for (let index = bound.length; index < count; index++) {
            const instanceKey = nextInstanceKey(entry.key, used)
            used.push(`${entry.key}.${instanceKey}`)
            value.components.push({
                catalogId: entry.id,
                key: entry.key,
                instanceKey,
                title: entry.title,
                modelId: entry.modelId,
                // 服务端仍会再归一一次；这里先只取协议种类，免得草稿里短暂出现
                // 组件库留下的存量模板地址、让人误以为它会被带进设备。
                protocol: {
                    driverId: entry.protocol.driverId,
                    protocolCode: entry.protocol.protocolCode,
                    properties: []
                }
            })
        }
        return
    }
    // 从后往前删，保留前 N 个实例的标识，历史点位前缀不变。
    bound.slice(count).reverse().forEach(remove)
}
function remove(instance: ComponentInstance) {
    const value = config.value
    if (!value) return
    const prefix = `${instance.key}.${instance.instanceKey}.`
    const index = value.components.findIndex(
        (component) =>
            component.key === instance.key && component.instanceKey === instance.instanceKey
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
// 组件库抽屉里新建/改过的组件，关闭抽屉后立刻回到这张表里，不用刷新整页。
watch(libraryVisible, (visible) => {
    if (!visible) void load()
})
defineExpose({
    // 本页不再内嵌编辑面板（本体模型 / 私有能力已收归组件库），没有需要提交或拦保存的内部草稿。
    beforeLeave: async () => true,
    load
})
</script>
<style scoped>
.assembly {
    display: grid;
    gap: 12px;
}

/* 与上下两张卡片同一节奏：裸按钮行夹在卡片中间会显得像漏了一层容器。 */
.copy-bar {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
    padding: 12px 16px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 12px;
    background: var(--el-bg-color);
}

.copy-hint {
    font-size: 12px;
    line-height: 1.6;
    color: var(--el-text-color-secondary);
}
</style>
