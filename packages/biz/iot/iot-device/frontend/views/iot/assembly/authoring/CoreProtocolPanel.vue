<!--
  本体协议：本体（如钢化炉 PLC）自己的协议；独立子设备做成组件，在装配页勾选。

  存量装配里还可能留着这一段（`configuration.protocol` + 无前缀点位）。新语义下
  能力只来自组件，这里不再提供「按属性填地址」的表：寄存器地址、倍率与偏移是设备侧
  plc4x 上下文的绑定，统一在「接入」页按实例完成。保留协议选择是为了让存量本体
  在迁移成组件前仍能显示「它原来讲什么协议」。
-->
<template>
    <section v-if="config" class="core-panel">
        <div class="heading">
            <strong>本体协议</strong>
            <span class="hint">本体自己接什么协议；三色灯、电表这类独立设备做成「组件」，在「{{ assemblyTab }}」里勾选。</span>
        </div>
        <!-- 能力的来源现在有两条：本体物模型、或「私有能力」里的属性。只要有一条就能配协议，
             所以判据是「两处都空」而不是「没选模型」—— 否则刚定义完私有属性的用户会看到
             一句「先选物模型」，而他刚刚做的事恰好就是给了这台设备属性。 -->
        <p v-if="!config.modelId && !hasPrivateProperties" class="hint">
            先在上方模型库选择本体物模型（或在「私有能力」里定义一个属性），再回来配置协议。
        </p>
        <template v-else>
            <ProtocolSelect :drivers="drivers" :model-value="config.protocol?.driverId"
                @update:model-value="selectProtocol" />
            <el-alert v-if="config.protocol" type="info" :closable="false"
                :title="t('iotSetup.coreProtocolAddressHint', { protocol: driver?.name || config.protocol.protocolCode })" />
            <el-alert v-if="config.protocol && !config.connectionId" type="info" :closable="false"
                title="协议已就绪；到「接入」页选本体、添加现场连接并填写点位地址后即可采集。" />
        </template>
    </section>
</template>
<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { useI18n } from 'vue-i18n'
import { computed } from 'vue'
import { sectionsOf } from '../../../../../shared/private-model.ts'
import type { ComponentProtocol } from '../shared/types.ts'
import type { AssemblyContext } from '../shared/useAssembly.ts'
import ProtocolSelect from './ProtocolSelect.vue'
const props = defineProps<{ context: AssemblyContext }>()
const { t } = useI18n()
const config = computed(() => props.context.configuration.value)
const assemblyTab = computed(() => (props.context.kind === 'product' ? '成套清单' : '装配'))
const drivers = computed(() => props.context.drivers.value)
/**
 * 「有这个属性可配」而不是「有一份模型文档」。
 *
 * 本体协议的属性清单来自本体模型 + 私有片段（同处一个无前缀命名空间）。
 * 协议在这里只决定「讲哪种话」，具体取哪个寄存器在「接入」页按实例填。
 */
const privateProperties = computed(() => sectionsOf(config.value?.privateModel).properties)
const hasPrivateProperties = computed(() => Object.keys(privateProperties.value).length > 0)
const driver = computed(() =>
    drivers.value.find((item) => item.driverId === config.value?.protocol?.driverId)
)
/** 本体点位不带组件前缀；换协议时只清本体点位，组件点位原样保留。 */
function coreOnly(key: string) {
    const prefixes = (config.value?.components || []).map(
        (part) => `${part.key}.${part.instanceKey}.`
    )
    return prefixes.every((prefix) => !key.startsWith(prefix))
}
/**
 * 换协议会清掉本体的点位/动作/事件绑定：地址格式跟着协议变，旧地址在新协议下
 * 没有意义。只要已经选了协议就问一句 —— 判据不挂在 `protocol.properties` 上，
 * 那是改造前写在组件 / 本体协议里的存量点位，新装配恒为空，拿它当
 * 「有没有可清的东西」会恒假。
 */
async function selectProtocol(id: string) {
    const current = config.value
    const next = drivers.value.find((item) => item.driverId === id)
    if (!current || !next || current.protocol?.driverId === id) return
    if (current.connectionId) {
        ElMessage.warning('本体已绑定现场连接，请先在「接入」页解除绑定再更换协议')
        return
    }
    if (current.protocol) {
        try {
            await ElMessageBox.confirm(
                '更换协议会清空本体的点位绑定，组件点位不受影响。是否继续？',
                '更换协议',
                { type: 'warning' }
            )
        } catch {
            return
        }
    }
    current.protocol = { driverId: next.driverId, protocolCode: next.code, properties: [] } as ComponentProtocol
    current.properties = current.properties.filter((point) => !coreOnly(point.key))
    current.actions = current.actions.filter((action) => !coreOnly(action.key))
    current.events = current.events.filter((event) => !coreOnly(event.key))
    current.enabled = false
}
</script>
<style scoped>
.core-panel {
    display: grid;
    gap: 14px;
    padding: 16px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 8px;
}

.heading {
    display: flex;
    align-items: baseline;
    gap: 12px;
    flex-wrap: wrap;
}

.hint {
    margin: 0;
    font-size: 12px;
    color: var(--el-text-color-secondary);
}
</style>
