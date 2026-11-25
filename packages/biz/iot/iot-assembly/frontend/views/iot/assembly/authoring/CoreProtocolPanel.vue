<!-- 本体协议：本体（如钢化炉 PLC）自己的协议与点位；独立子设备做成组件，在装配页勾选。 -->
<template>
    <section v-if="config" class="core-panel">
        <div class="heading">
            <strong>本体协议</strong>
            <span class="hint">本体自己接什么协议；三色灯、电表这类独立设备做成「组件」，在「{{ assemblyTab }}」里勾选。</span>
        </div>
        <p v-if="!config.modelId" class="hint">
            先在下方模型库选择本体物模型，再回来配置协议与点位地址。
        </p>
        <template v-else>
            <ProtocolSelect :drivers="drivers" :model-value="config.protocol?.driverId"
                @update:model-value="selectProtocol" />
            <ComponentPointTemplate v-if="config.protocol" v-model="config.protocol.properties" :document="document"
                :driver="driver" />
            <el-alert v-if="config.protocol && !config.connectionId" type="info" :closable="false"
                title="协议模板已就绪；到「连接」页把现场连接绑定到本体后即可采集。" />
        </template>
    </section>
</template>
<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed } from 'vue'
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
        ElMessage.warning('本体已绑定现场连接，请先在「连接」页解除绑定再更换协议')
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
