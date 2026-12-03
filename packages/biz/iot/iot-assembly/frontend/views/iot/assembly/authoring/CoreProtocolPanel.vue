<!-- 本体协议：本体（如钢化炉 PLC）自己的协议与点位；独立子设备做成组件，在装配页勾选。 -->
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
            先在上方模型库选择本体物模型（或在「私有能力」里定义一个属性），再回来配置协议与点位地址。
        </p>
        <template v-else>
            <ProtocolSelect :drivers="drivers" :model-value="config.protocol?.driverId"
                @update:model-value="selectProtocol" />
            <ComponentPointTemplate v-if="config.protocol" v-model="config.protocol.properties" :document="document"
                :extra-properties="privateProperties" :driver="driver" />
            <el-alert v-if="config.protocol && !config.connectionId" type="info" :closable="false"
                title="协议模板已就绪；到「接入」页选本体、添加现场连接后即可采集。" />
        </template>
    </section>
</template>
<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed } from 'vue'
import { sectionsOf } from '../../../../../shared/private-model.ts'
import type { ComponentProtocol } from '../shared/types.ts'
import type { AssemblyContext } from '../shared/useAssembly.ts'
import ComponentPointTemplate from './ComponentPointTemplate.vue'
import ProtocolSelect from './ProtocolSelect.vue'
const props = defineProps<{ context: AssemblyContext }>()
const config = computed(() => props.context.configuration.value)
const assemblyTab = computed(() => (props.context.kind === 'product' ? '成套清单' : '装配'))
const drivers = computed(() => props.context.drivers.value)
const document = computed(() =>
    props.context.models.value.find((model) => model.id === config.value?.modelId)
)
/**
 * 「有这个属性可配」而不是「有一份模型文档」。
 *
 * `ComponentPointTemplate` 只认 `document: ModelDocument` 这一种入参（组件向导也在用），
 * 所以私有属性不并进这张表 —— 它们的点位不叫模板点位：私有能力本来就属于这一台，
 * 地址在「接入」页按实例直接填，没有「模板 → 实例」这一跳。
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
async function selectProtocol(id: string) {
    const current = config.value
    const next = drivers.value.find((item) => item.driverId === id)
    if (!current || !next || current.protocol?.driverId === id) return
    if (current.connectionId) {
        ElMessage.warning('本体已绑定现场连接，请先在「接入」页解除绑定再更换协议')
        return
    }
    if (current.protocol?.properties.length) {
        try {
            await ElMessageBox.confirm(
                '更换协议会清空本体的模板点位地址，组件点位不受影响。是否继续？',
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
