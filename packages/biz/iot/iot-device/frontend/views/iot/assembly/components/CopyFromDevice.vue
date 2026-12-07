<!--
  从别的设备拷贝：把这台设备的组件装配 + 点位绑定整份抄过来。

  为什么要这个入口：组件库是租户级共享的（组件 = 协议 + 物模型），现场地址是设备级的。
  两台表接同一个网关、地址表完全一样时，用户不该手抄几十行寄存器；但地址也绝不能
  写回组件定义 —— 那会让「改一台表」变成「改所有引用者」。

  落在草稿、不直接保存：拷贝结果仍走顶部「保存配置」那条路径（乐观锁、整图重建、
  接入页校验都是同一份）。所以这里的确认按钮只说「应用到草稿」。
-->
<template>
    <el-dialog :model-value="visible" :title="t('iotAssembly.copyTitle')" width="min(880px, 96vw)" append-to-body
        :close-on-click-modal="false" @close="close">
        <div class="copy-body">
            <el-alert type="info" :closable="false" :title="t('iotAssembly.copyIntro')" />
            <el-form label-position="top">
                <el-form-item :label="t('iotAssembly.copySource')">
                    <!-- 远程搜索：设备表可能有几百台，整表灌进下拉既慢又难挑。 -->
                    <el-select v-model="sourceId" filterable remote :remote-method="searchDevices" :loading="loading"
                        class="source-select" :placeholder="t('iotAssembly.copySourcePlaceholder')"
                        @change="loadSource">
                        <el-option v-for="item in devices" :key="item.id" :value="item.id" :label="deviceLabel(item)" />
                    </el-select>
                </el-form-item>
                <el-form-item :label="t('iotAssembly.copyMode')">
                    <el-radio-group v-model="mode">
                        <el-radio-button value="append">{{ t('iotAssembly.copyModeAppend') }}</el-radio-button>
                        <el-radio-button value="replace">{{ t('iotAssembly.copyModeReplace') }}</el-radio-button>
                    </el-radio-group>
                </el-form-item>
            </el-form>
            <el-alert v-if="mode === 'replace'" type="warning" :closable="false"
                :title="t('iotAssembly.copyReplaceHint')" />
            <!-- 本设备已启用采集、而拷过来的点位都会落在停用的新副本连接上：保存那一刻
                 后端会以「启用采集前请配置至少一个可读点位和启用的连接」拒绝（权威判据在
                 `assembly-write-service.ts`，这里只是提前说一声，免得白填一次表单）。 -->
            <el-alert v-if="blockedEnable" type="warning" :closable="false"
                :title="t('iotAssembly.copyBlockedEnable')" />
            <el-alert v-if="error" type="error" :closable="false" :title="error" />

            <template v-if="preview">
                <!-- 组件实例数 = 新建的 + 沿用的空实例：用户关心的是「这次会有几台表被接上」，
                     只报新建数会让「清单里已有、这次只是填满」看起来像什么都没拷。 -->
                <el-descriptions :column="4" border size="small" class="summary">
                    <el-descriptions-item :label="t('iotAssembly.copyComponents')">{{
                        preview.summary.components + preview.summary.reused.length
                    }}</el-descriptions-item>
                    <el-descriptions-item :label="t('iotAssembly.copyPoints')">{{ preview.summary.properties
                    }}</el-descriptions-item>
                    <el-descriptions-item :label="t('iotAssembly.copyActions')">{{ preview.summary.actions
                    }}</el-descriptions-item>
                    <el-descriptions-item :label="t('iotAssembly.copyEvents')">{{ preview.summary.events
                    }}</el-descriptions-item>
                </el-descriptions>
                <!-- 重名实例被重新编号：点位键跟着换前缀，不说明清楚会被当成「键怎么变了」。 -->
                <el-alert v-if="preview.summary.renumbered.length" type="info" :closable="false"
                    :title="t('iotAssembly.copyRenumbered', { count: preview.summary.renumbered.length })">
                    <div v-for="item in preview.summary.renumbered" :key="item.from" class="line">
                        <code>{{ item.from }}</code> → <code>{{ item.to }}</code>
                    </div>
                </el-alert>
                <!-- 沿用本设备已有的空实例（产品模板套出来的清单）：不是「没拷」，而是「填进去了」。 -->
                <el-alert v-if="preview.summary.reused.length" type="info" :closable="false"
                    :title="t('iotAssembly.copyReusedInstances', { count: preview.summary.reused.length })">
                    <div v-for="slot in preview.summary.reused" :key="slot" class="line"><code>{{ slot }}</code></div>
                </el-alert>
                <el-alert v-if="preview.summary.core === 'skipped'" type="warning" :closable="false"
                    :title="t('iotAssembly.copyCoreSkipped', { count: preview.summary.corePoints })" />
                <el-alert v-if="preview.summary.core === 'merged'" type="info" :closable="false"
                    :title="t('iotAssembly.copyCoreMerged', {
                        points: preview.summary.properties,
                        actions: preview.summary.actions,
                        events: preview.summary.events
                    })" />
                <el-alert v-if="preview.summary.core === 'copied'" type="info" :closable="false"
                    :title="t('iotAssembly.copyCoreCopied')" />
                <el-alert v-if="preview.summary.duplicates.properties || preview.summary.duplicates.actions || preview.summary.duplicates.events"
                    type="warning" :closable="false"
                    :title="t('iotAssembly.copyDuplicates', { points: preview.summary.duplicates.properties, actions: preview.summary.duplicates.actions, events: preview.summary.duplicates.events })" />
                <el-alert v-if="preview.summary.dropped.properties || preview.summary.dropped.actions || preview.summary.dropped.events"
                    type="warning" :closable="false"
                    :title="t('iotAssembly.copyDropped', { points: preview.summary.dropped.properties, actions: preview.summary.dropped.actions, events: preview.summary.dropped.events })" />
                <!-- 本设备这一台用的模型版本里没有这些项（组件后来发过新版）：
                     不挂上去，因为挂了既看不见、又会在保存期整体回滚。 -->
                <el-alert v-if="preview.summary.missing.properties || preview.summary.missing.actions || preview.summary.missing.events"
                    type="warning" :closable="false"
                    :title="t('iotAssembly.copyMissing', { points: preview.summary.missing.properties, actions: preview.summary.missing.actions, events: preview.summary.missing.events })">
                    <div v-for="key in preview.summary.missingKeys" :key="key" class="line">
                        <code>{{ key }}</code>
                    </div>
                </el-alert>

                <!-- 端点（IP / 端口 / 从站 / 凭据）是现场事实，不能假设两台设备一样：
                     默认只复用「端点完全相同」或「唯一同协议」的连接，其余建副本让用户核。 -->
                <section v-if="sourceConnections.length" class="connections">
                    <header>
                        <strong>{{ t('iotAssembly.copyConnections') }}</strong>
                        <span class="hint">{{ t('iotAssembly.copyConnectionsHint') }}</span>
                    </header>
                    <!-- 按「唯一同协议」复用的连接，端点与来源不同：这是常见情形
                         （同一张地址表、另一台表），但必须说出来，否则用户会以为地址被抄到了
                         来源的 IP 上。 -->
                    <el-alert v-if="reusedElsewhere.length" type="info" :closable="false"
                        :title="t('iotAssembly.copyReusedDifferentEndpoint', { count: reusedElsewhere.length })" />
                    <!-- 用户把映射改成「新建副本」，而本设备其实已经有一条同端点连接：
                         尊重选择（他要改端点），但要说清「会多出一条一模一样地址的连接」，
                         采集 worker 会把同一批寄存器读两遍。 -->
                    <el-alert v-if="preview.summary.duplicateCopies.length" type="warning" :closable="false"
                        :title="t('iotAssembly.copyDuplicateConnections', {
                            existing: duplicateCopyKinds.existing,
                            copy: duplicateCopyKinds.copy
                        })">
                        <div v-for="item in preview.summary.duplicateCopies" :key="item.sourceId" class="line">
                            <code>{{ item.sourceName }}</code> →
                            {{ item.kind === 'existing'
                                ? t('iotAssembly.copyDuplicateExisting', { target: targetNameOf(item.targetId) })
                                : t('iotAssembly.copyDuplicateCopy', { target: targetNameOf(item.targetId) }) }}
                        </div>
                    </el-alert>
                    <el-table :data="sourceConnections" size="small" border>
                        <el-table-column :label="t('iotAssembly.copySourceConnection')" min-width="150">
                            <template #default="{ row }">
                                <strong>{{ row.name }}</strong>
                                <div class="tech">{{ row.protocolCode }}</div>
                            </template>
                        </el-table-column>
                        <el-table-column :label="t('iotAssembly.copySourceAddress')" min-width="220">
                            <template #default="{ row }"><code>{{ row.connectionString }}</code></template>
                        </el-table-column>
                        <el-table-column :label="t('iotAssembly.copyTargetConnection')" min-width="220">
                            <template #default="{ row }">
                                <el-select :model-value="mapping[row.id]" @update:model-value="setMapping(row.id, $event)">
                                    <el-option :value="COPY_CONNECTION" :label="t('iotAssembly.copyCreateConnection')" />
                                    <el-option v-for="target in compatibleTargets(row)" :key="target.id"
                                        :value="String(target.id)" :label="targetLabel(target, row)" />
                                </el-select>
                            </template>
                        </el-table-column>
                        <!-- 副本连接落地时是停用的：不说清楚，本设备已启用采集的用户会以为
                             点位立刻在读了，实际要等他在接入页核对端点后再勾启用。 -->
                        <el-table-column :label="t('iotAssembly.copyConnectionState')" width="130">
                            <template #default="{ row }">
                                <el-tag v-if="landedAction(row) === 'copy'" type="warning" size="small">
                                    {{ t('iotAssembly.copyConnectionDisabled') }}
                                </el-tag>
                                <span v-else class="tech">{{ t('iotAssembly.copyConnectionUntouched') }}</span>
                            </template>
                        </el-table-column>
                    </el-table>
                </section>
            </template>
            <el-empty v-else-if="sourceId && !loading" :description="t('iotAssembly.copyEmptySource')" />
        </div>
        <template #footer>
            <el-button @click="close">{{ t('iotAssembly.cancel') }}</el-button>
            <!-- 判据是「有没有新增内容」：全部沿用本设备的空实例时 components 为 0，
                 但那一次照样把连接与点位填了进去，不能被禁用。 -->
            <el-button type="primary" :disabled="!preview || !hasChanges" @click="apply">
                {{ t('iotAssembly.copyApply') }}
            </el-button>
        </template>
    </el-dialog>
</template>
<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AssemblyView, ConnectionConfiguration, DeviceOptionView } from '../shared/types.ts'
import type { AssemblyContext } from '../shared/useAssembly.ts'
import { COPY_CONNECTION, defaultConnectionMapping, planAssemblyCopy } from './assemblyCopy.mjs'
const props = defineProps<{ context: AssemblyContext }>()
const emit = defineEmits<{ apply: []; close: [] }>()
const { t } = useI18n()
const visible = ref(true)
const devices = ref<DeviceOptionView[]>([])
const sourceId = ref('')
const mode = ref<'append' | 'replace'>('append')
const loading = ref(false)
const error = ref('')
const source = ref<AssemblyView>()
const mapping = ref<Record<string, string>>({})
const config = computed(() => props.context.configuration.value)
const sourceConnections = computed<ConnectionConfiguration[]>(() =>
    (source.value?.configuration.connections ?? []).filter((item) => Boolean(item.id))
)
/**
 * 本设备已有实例各自能接受哪些能力（槽位 → 属性/动作/事件三段的标识）。
 *
 * 为什么需要：组件是租户级共享的，发布过新版本之后，老设备仍指向旧版本模型 id。
 * 把新版本的属性硬挂到旧版本实例上，接入页按 affordance 渲染时那一行不会出现，
 * 保存期又以「属性不存在」整体回滚 —— 用户会以为拷贝成功。
 *
 * 判据直接取 `context.affordances`（有效能力清单），而不是自己再解析一遍模型文档：
 * 页面上看得见的那批标识，就是唯一能挂上去的那批。**按段分开**：属性与动作可以同名。
 */
/**
 * 本体（无前缀命名空间）能接受的三段标识。
 *
 * 只在本设备**已经有自己的本体**（模型 / 协议 / 私有能力）时才给：本设备还是空白时
 * 来源的模型就是它的模型，绑定无须过滤（`planAssemblyCopy` 按 `core === 'copied'` 整段搬）。
 *
 * 不给的后果与组件实例那一路一样：来源的无前缀点位被整段跳过，而用户看到的只是
 * 「跳过了 N 个」——最典型的场景（两台同型号设备照抄地址表）等于没有这个功能。
 */
const coreIdentifiers = computed(() => {
    const current = config.value
    if (!current) return undefined
    // 只有「真的有一份能力清单」时才能按标识逐条判：本体模型或私有能力至少要有一个。
    // 只定了协议（`protocol` 非空、模型还没选）时，本体的 affordance 恰好是 0 条，
    // 给空清单会把来源的每条点位都判成「切模型版本就好」，而真正的原因是本设备
    // 还没选物模型 —— 那种情况交给 `core === 'skipped'` 的提示更诚实。
    if (!current.modelId && !current.privateModel) return undefined
    const sections = { properties: [] as string[], actions: [] as string[], events: [] as string[] }
    for (const item of props.context.affordances.value) {
        const section =
            item.kind === 'PROPERTY' ? sections.properties
                : item.kind === 'ACTION' ? sections.actions
                    : sections.events
        section.push(item.key)
    }
    return sections
})
const instanceIdentifiers = computed(() => {
    const result: Record<
        string,
        { properties: string[]; actions: string[]; events: string[] }
    > = {}
    for (const component of config.value?.components ?? []) {
        const prefix = `${component.key}.${component.instanceKey}.`
        const sections = { properties: [] as string[], actions: [] as string[], events: [] as string[] }
        for (const item of props.context.affordances.value) {
            if (!item.key.startsWith(prefix)) continue
            const section =
                item.kind === 'PROPERTY' ? sections.properties
                    : item.kind === 'ACTION' ? sections.actions
                        : sections.events
            section.push(item.key.slice(prefix.length))
        }
        result[`${component.key}.${component.instanceKey}`] = sections
    }
    return result
})
/** 预览就是真正要应用的那份结果：摘要、编号冲突、跳过项都来自同一个纯函数。 */
const preview = computed(() => {
    if (!source.value || !config.value) return undefined
    try {
        return planAssemblyCopy(source.value.configuration, config.value, {
            mode: mode.value,
            connections: mapping.value,
            instanceIdentifiers: instanceIdentifiers.value,
            coreIdentifiers: coreIdentifiers.value
        })
    } catch {
        return undefined
    }
})
/**
 * 应用后「启用采集」会立刻被后端拒绝的情形：本设备当前是启用状态，而结果里
 * 没有任何点位挂在本设备**已启用**的连接上（副本连接一律落成停用）。
 *
 * 判据只做提示用；拒绝与否仍由保存侧的 `assembly-write-service.ts` 决定 ——
 * 这里提前说，是因为等到点保存才报错会让人以为是拷贝出了错。
 */
const blockedEnable = computed(() => {
    const plan = preview.value?.configuration
    if (!plan || plan.enabled !== true) return false
    const enabledConnections = new Set(
        plan.connections.filter((item) => item.enabled === true).map((item) => String(item.id))
    )
    return !plan.properties.some(
        (point) =>
            enabledConnections.has(String(point.connectionId)) &&
            typeof point.readAddress === 'string' &&
            point.readAddress.trim().length > 0
    )
})
/**
 * 有内容可应用：由纯函数按「结果与拷贝前的草稿是否真的不同」判定。
 *
 * 曾经这里写的是 `components + reused.length > 0`，把「新装了组件实例」当成唯一的
 * 改动形态。来源只有本体模型 + 本体点位时（改造前建立的设备、一台 PLC 直连的简单
 * 设备，`components` 为空）那个表达式恒为 0，按钮永远是灰的 —— 点位、连接与模型明明
 * 都能落地。判据只留一份，在 `planAssemblyCopy` 里，界面不再自己数。
 */
const hasChanges = computed(() => Boolean(preview.value?.summary.changed))
const deviceLabel = (item: DeviceOptionView) =>
    item.serialNumber ? `${item.name} · ${item.serialNumber}` : item.name
/** 只列协议一致的连接：把 S7 的连接挂到 Modbus 点位上，保存期必然以「协议不一致」失败。 */
const compatibleTargets = (row: ConnectionConfiguration) =>
    (config.value?.connections ?? []).filter(
        (item) =>
            Boolean(item.id) &&
            item.driverId === row.driverId &&
            item.protocolCode === row.protocolCode
    )
const targetLabel = (item: ConnectionConfiguration, row: ConnectionConfiguration) =>
    item.connectionString === row.connectionString
        ? `${item.name} · ${t('iotAssembly.copySameEndpoint')}`
        : `${item.name} · ${t('iotAssembly.copyDifferentEndpoint')}`
/**
 * 复用到的连接里，端点跟来源不一样的那些。
 *
 * 判据取「当前映射指向的那条连接」，不是「唯一的同协议连接」—— 用户在表格里
 * 手动改过映射之后，提示要跟着改，否则它会说一句已经不再成立的话。
 */
const reusedElsewhere = computed(() =>
    sourceConnections.value.filter((row) => {
        // 来源连接没有 id 时不属于可映射的行，`sourceConnections` 已过滤掉它；
        // 这里显式窄化一次，避免把 `undefined` 当成索引去查映射。
        const sourceId = row.id
        if (sourceId === undefined) return false
        const chosen = config.value?.connections.find((item) => String(item.id) === mapping.value[sourceId])
        return Boolean(chosen) && chosen!.connectionString !== row.connectionString
    })
)
/**
 * 「重复副本」按两类分开计数：已有连接（用户本来可以复用）与本次新副本（来源自己重复）。
 * 文案里两个数分开说，否则「有 2 条重复」会让人以为是同一种情况。
 */
const duplicateCopyKinds = computed(() => {
    const rows = preview.value?.summary.duplicateCopies ?? []
    return {
        existing: rows.filter((item) => item.kind === 'existing').length,
        copy: rows.filter((item) => item.kind === 'copy').length
    }
})
/** 目标连接名：`draft:copy:n` 还没有落库，用「新建副本」占位而不是露出内部 id。 */
function targetNameOf(id: string) {
    const found = config.value?.connections.find((item) => String(item.id) === id)
    return found?.name ?? t('iotAssembly.copyCreateConnection')
}
/** 这一行最终落到哪种方式：`copy` 会新建停用的副本，`reuse` 不动本设备的连接。 */
function landedAction(row: ConnectionConfiguration) {
    const decision = row.id === undefined ? undefined : mapping.value[row.id]
    if (decision === undefined) return 'copy'
    return decision === COPY_CONNECTION ? 'copy' : 'reuse'
}
function setMapping(id: string, value: string) {
    mapping.value = { ...mapping.value, [id]: value }
}
async function loadSource(id: string) {
    if (!id) return
    loading.value = true
    error.value = ''
    source.value = undefined
    try {
        const view = await props.context.sourceAssembly(id)
        source.value = view
        mapping.value = defaultConnectionMapping(
            view.configuration,
            config.value ?? { connections: [] }
        )
    } catch (cause) {
        error.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
        loading.value = false
    }
}
/**
 * 关窗只有这一条路：`visible` 先落 false 让对话框收起来，再通知父组件卸载。
 *
 * 之前 `apply()` 直接 `emit('close')`，而 `el-dialog` 的 `model-value` 是硬编码的 `true`
 * —— 父组件还没卸载它，对话框就停在那儿不动，用户会以为「应用没生效」而再点一次。
 */
function close() {
    visible.value = false
    emit('close')
}
function apply() {
    const plan = preview.value
    if (!plan || !source.value) return
    props.context.adopt(plan.configuration, source.value.models)
    ElMessage.success(t('iotAssembly.copyApplied'))
    emit('apply')
    close()
}
/** 当前设备不能作为来源：抄自己等于什么都没做，还会撞满实例键。 */
const keep = (list: DeviceOptionView[]) =>
    list.filter((item) => item.id !== String(props.context.target.id))
let searchToken = 0
async function searchDevices(keyword = '') {
    const token = ++searchToken
    loading.value = true
    error.value = ''
    try {
        const found = keep(await props.context.deviceOptions(keyword))
        // 只认最后一次响应：慢的那次不能覆盖用户刚敲进去的新关键词。
        if (token === searchToken) devices.value = found
    } catch (cause) {
        if (token === searchToken) error.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
        if (token === searchToken) loading.value = false
    }
}
onMounted(() => searchDevices())
defineExpose({ visible })
</script>
<style scoped>
.copy-body {
    display: grid;
    gap: 12px;
}

.source-select {
    width: 360px;
    max-width: 100%;
}

.summary {
    margin: 0;
}

.line {
    font-size: 12px;
}

.tech,
.hint {
    color: var(--el-text-color-secondary);
    font-size: 12px;
}

.connections {
    display: grid;
    gap: 8px;
}

.connections header {
    display: flex;
    align-items: baseline;
    gap: 12px;
    flex-wrap: wrap;
}

code {
    overflow-wrap: anywhere;
}
</style>
