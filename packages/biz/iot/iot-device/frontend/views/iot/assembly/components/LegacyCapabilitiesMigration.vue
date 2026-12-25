<!--
  存量能力迁移：把「本体模型 + 本体协议 + 私有能力」转成组件。
  ## 为什么需要这一块
  新语义下物模型的**唯一**出处是组件（`ComponentDefinition` = 协议 + 物模型）。但库里还有
  存量装配写着 `configuration.modelId` / `protocol` / `privateModel` —— 入口去掉之后这些
  数据仍然被后端读取（`effective-model-service` 合并并集、`assembly-plan` 的空装配校验）。
  所以这里**不做静默丢弃**，只提供一条显式转换路径。
  ## 转换做了什么
  1. 物模型：本体模型原样复用（不重新发布，避免多一个版本）；私有能力合并成**一份新模型**
     发布进模型库（它原本没有 id，没法当组件的 `modelId`）。
  2. 组件：按「协议 + 模型」在组件库里新建一个；键与标题由服务端派生。
  3. 装配：新增一个组件实例，实例键取最小空闲序号；本体协议转成该实例的协议（只留协议种类，
     寄存器地址仍在设备「接入」页，不随迁移复制进组件）。
  4. 点位：原先**不带前缀**的点位 / 动作 / 事件改挂到 `组件键.实例键.` 前缀下 ——
     前缀是完整标识的一部分，不搬的话这些绑定会变成谁都不认的孤儿。
  转换只进草稿，用户仍要在顶部点「保存配置」才落库。
-->
<template>
    <section v-if="config" class="migration">
        <UiAlert type="warning" :closable="false" show-icon :title="t('iotSetup.migrationTitle')">
            <template #default>
                <p class="summary">{{ t('iotSetup.migrationSummary', summary) }}</p>
                <ul class="details">
                    <li v-if="coreTitle">{{ t('iotSetup.migrationCoreModel', { title: coreTitle }) }}</li>
                    <li v-if="privateCount.total">{{ t('iotSetup.migrationPrivate', privateCount) }}</li>
                    <li v-if="pointCount">{{ t('iotSetup.migrationPoints', { count: pointCount }) }}</li>
                    <li v-if="config.connectionId">{{ t('iotSetup.migrationConnection') }}</li>
                </ul>
            </template>
        </UiAlert>
        <div class="actions">
            <UiButton type="primary" plain :loading="converting" @click="convert">
                {{ t('iotSetup.migrationConvert') }}
            </UiButton>
        </div>
        <UiAlert v-if="error" :title="error" type="error" :closable="false" />
    </section>
</template>
<script setup lang="ts">
import { UiAlert, UiButton } from '@zjarlin/ui-overlay'
import { useMessage, useMessageBox } from '@zjarlin/ui-ports/host/message'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { IotComponentLibraryService } from '../../../../../shared/assembly.ts'
import { hasCapabilities, sectionsOf, serializeSections } from '../../../../../shared/private-model.ts'
import type { ComponentProtocol } from '../shared/types.ts'
import type { AssemblyContext } from '../shared/useAssembly.ts'
import { nextInstanceKey } from './componentKeys.mjs'
import {
    componentTitleOf,
    migrationConnectionId,
    migrationModelPlan,
    migrationModelTitle,
    rekeyCoreBindings
} from './capabilityMigration.ts'
const props = defineProps<{ context: AssemblyContext }>()
const { t } = useI18n()
const config = computed(() => props.context.configuration.value)
const library = useService(IotComponentLibraryService)
const libraryService = library as IotComponentLibraryService
const converting = ref(false)
const error = ref('')
const coreModel = computed(() =>
    props.context.models.value.find((model) => model.id === config.value?.modelId)
)
const privateSections = computed(() => sectionsOf(config.value?.privateModel))
/** 私有能力三段的条数；`total` 为 0 时这一块整段不展示。 */
const privateCount = computed(() => ({
    properties: Object.keys(privateSections.value.properties).length,
    actions: Object.keys(privateSections.value.actions).length,
    events: Object.keys(privateSections.value.events).length,
    total:
        Object.keys(privateSections.value.properties).length +
        Object.keys(privateSections.value.actions).length +
        Object.keys(privateSections.value.events).length
}))
/** 本体点位的键不带任何组件前缀 —— 与 `instanceScope.slotScope('')` 同一判据。 */
const coreScope = computed(() => {
    const prefixes = (config.value?.components ?? []).map(
        (component) => `${component.key}.${component.instanceKey}.`
    )
    return (key: string) => prefixes.every((prefix) => !String(key).startsWith(prefix))
})
const pointCount = computed(
    () => (config.value?.properties ?? []).filter((point) => coreScope.value(point.key)).length
)
const coreTitle = computed(() =>
    coreModel.value ? `${coreModel.value.title} · v${coreModel.value.version}` : ''
)
const summary = computed(() => ({
    core: coreTitle.value,
    privateCount: privateCount.value.total,
    points: pointCount.value
}))
/**
 * 执行转换。
 *
 * 顺序是「先发布模型 → 再建组件 → 最后改装配草稿」：草稿里的实例键与点位前缀
 * 都依赖服务端派生的组件键，必须先拿到它。模型发布与组件库保存是网络写入，
 * 失败时无法回滚 —— 最坏留下一个没有被任何装配引用的组件（以及它引用的模型版本），
 * 不会改动已落库的装配。草稿那一段是纯内存操作，失败时用户可以「重新加载」撤销。
 */
async function convert() {
    const value = config.value
    if (!value || converting.value) return
    const driver = props.context.drivers.value.find(
        (item) => item.driverId === value.protocol?.driverId
    )
    if (!value.protocol || !driver) {
        error.value = t('iotSetup.migrationNeedsProtocol')
        return
    }
    if (!coreModel.value && !hasCapabilities(privateSections.value)) {
        error.value = t('iotSetup.migrationNothing')
        return
    }
    try {
        await useMessageBox().confirm(
            t('iotSetup.migrationConfirm', summary.value),
            t('iotSetup.migrationConvert'),
            { type: 'warning' }
        )
    } catch {
        return
    }
    converting.value = true
    error.value = ''
    try {
        // ⓪ 先定新组件的现场连接：老数据可能只把连接写在点位/动作/事件上，
        //    `configuration.connectionId` 仍为空。两个来源去重后只能有一个；
        //    多于一个时必须在发布模型/组件之前停下，避免留下孤儿版本。
        const coreBindings = [
            ...value.properties.filter((point) => coreScope.value(point.key)),
            ...value.actions.filter((action) => coreScope.value(action.key)),
            ...value.events.filter((event) => coreScope.value(event.key))
        ]
        const connection = migrationConnectionId({ core: value.connectionId, bindings: coreBindings })
        if (connection.conflict.length > 1) {
            error.value = t('iotSetup.migrationConnectionConflict', { count: connection.conflict.length })
            return
        }
        // ① 模型：只有私有能力时发布一份新模型；只有本体模型时原样复用。
        //    两者并存时必须把私有能力并进同一份模型再发布 —— 组件的 `modelId`
        //    只能指向一条模型版本，若直接复用本体模型，私有能力会在第 ⑤ 步被清空。
        const modelId = await migrationModelId()
        // ② 组件：按「协议 + 模型」建一个。键由服务端按「协议标识-模型键」派生；
        // 标题只取物模型标题（不拼协议 —— 协议在组件库里是独立一列）。
        const created = await libraryService.save({
            id: '',
            key: '',
            title: componentTitleOf(coreModel.value?.title ?? migrationModelTitle),
            modelId,
            protocol: migrationProtocol(value.protocol)
        })
        // ③ 装配：新增实例，实例键取最小空闲序号（与勾选表同一条规则）。
        const used = value.components.map((component) => `${component.key}.${component.instanceKey}`)
        const instanceKey = nextInstanceKey(created.key, used)
        value.components.push({
            catalogId: created.id,
            key: created.key,
            instanceKey,
            title: created.title,
            modelId: created.modelId,
            protocol: created.protocol
        })
        // ④ 点位 / 动作 / 事件：无前缀 → `组件键.实例键.`。前缀是完整标识的一部分，
        //    动作步骤与事件条件里的属性引用也要一起搬，否则保存期按悬空引用整体回滚。
        const prefix = `${created.key}.${instanceKey}.`
        const protectedPrefixes = value.components.map(
            (component) => `${component.key}.${component.instanceKey}.`
        )
        rekeyCoreBindings(
            { points: value.properties, actions: value.actions, events: value.events },
            prefix,
            protectedPrefixes
        )
        if (connection.id) {
            const target = value.components[value.components.length - 1]!
            target.connectionId = connection.id
        }
        // ⑤ 清掉本体那三段：它们的定义已经由新组件持有，留着会被后端重复合并进并集。
        value.modelId = undefined
        value.protocol = null
        value.privateModel = null
        value.connectionId = null
        // 采集要停：点位键整体换过前缀，启用状态下保存会按旧配置校验。
        value.enabled = false
        useMessage().success(t('iotSetup.migrationDone'))
    } catch (cause) {
        error.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
        converting.value = false
    }
}
/** 私有片段 → 一份可发布的 Thing Model；键由标题派生，派生不出就报错而不是编一个。 */
async function migrationModelId(): Promise<string> {
    const plan = migrationModelPlan({
        kind: props.context.kind,
        core: coreModel.value,
        privateSections: privateSections.value
    })
    if ('reuseId' in plan) return plan.reuseId
    const published = await libraryService.publishModel(plan.publishKey, plan.document)
    // 发布出去的新版本要进 `models`，否则本页的并集与计数看不到它。
    props.context.models.value = [...props.context.models.value, published]
    return published.id
}
/**
 * 新组件只带协议种类：`properties` 恒空。
 *
 * 本体协议里的模板地址属于**这台设备**的现场知识，迁移时留在设备点位里
 * （第 ④ 步换前缀），不要复制进租户级组件定义。
 */
function migrationProtocol(protocol: ComponentProtocol): ComponentProtocol {
    return {
        driverId: protocol.driverId,
        protocolCode: protocol.protocolCode,
        properties: []
    }
}
/** 序列化后的私有片段文本：只用来说明「转换后这一列会被清空」，不参与保存。 */
defineExpose({ privateText: () => serializeSections(privateSections.value) })
</script>
<style scoped>
.migration {
    display: grid;
    gap: 10px;
}
.summary {
    margin: 0 0 6px;
    font-size: 13px;
    line-height: 1.7;
}
.details {
    margin: 0;
    padding-left: 18px;
    font-size: 12px;
    line-height: 1.8;
    color: var(--el-text-color-regular);
}
.actions {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
}
</style>
