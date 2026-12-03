<script setup lang="ts">
import { blockType, dataPorts } from '@scada-kernel/graphics/fbd/model.mjs'
import type { DrawingCommand, DrawingScene } from '@scada-kernel/graphics/scene.mjs'
import { ElButton, ElOption, ElSelect } from 'element-plus'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { DataflowResult } from './engine.mjs'
import { fbdMessages } from './messages'

const props = defineProps<{
    scene: DrawingScene
    result: DataflowResult
    apply: (commands: DrawingCommand[]) => boolean
}>()
const { t } = useI18n({ useScope: 'local', messages: fbdMessages })
const from = ref('')
const to = ref('')
const port = ref('')
// 连线失败必须就地说明：上层只把原因写进画布错误条，浮动面板里看不到就等于点了没反应。
const error = ref('')
const objects = computed(() => [...props.scene.nodes, ...(props.scene.shapes ?? [])])
const sources = computed(() => props.scene.nodes.filter((node) => blockType(node)))
const targets = computed(() =>
    objects.value.filter(
        (node) => node.id !== from.value && dataPorts(node).some((item) => item.direction === 'input')
    )
)
const ports = computed(() => {
    const node = objects.value.find((entry) => entry.id === to.value)
    return node ? dataPorts(node).filter((entry) => entry.direction === 'input') : []
})
const lines = computed(() => props.scene.connections.filter((line) => line.kind === 'data'))
watch(to, () => {
    port.value = ports.value[0]?.id ?? ''
    error.value = ''
})
// 换了来源后原目标可能正好是它自己，留着会让「连接」按到一条自己连自己的线。
watch(from, () => {
    if (to.value && to.value === from.value) {
        to.value = ''
    }
    error.value = ''
})
function label(id: string) {
    const node = objects.value.find((entry) => entry.id === id)
    return (node && ('label' in node ? node.label : node.text)) || id
}
function portLabel(value: string) {
    return value.startsWith('data:') ? t(value.slice(5)) : value
}
function connect() {
    if (!from.value || !to.value || !port.value) {
        error.value = t('incomplete')
        return
    }
    const id =
        'data-' +
        Array.from(crypto.getRandomValues(new Uint8Array(8)), (value) =>
            value.toString(16).padStart(2, '0')
        ).join('')
    const applied = props.apply([
        {
            op: 'connect',
            kind: 'data',
            id,
            from: { node: from.value, port: 'out' },
            to: { node: to.value, port: port.value }
        }
    ])
    if (applied) {
        error.value = ''
    } else {
        // 具体原因（类型不匹配、端口已占用等）由画布错误条给出，这里只保证面板不会静默无反应。
        error.value = t('applyFailed')
    }
}
</script>

<template>
    <section class="data-connections" data-testid="data-connections">
        <p>{{ t('hint') }}</p>
        <p v-if="!sources.length" class="data-connections-empty" data-testid="fbd-no-source">
            {{ t('noSource') }}
        </p>
        <label>{{ t('from') }}
            <ElSelect v-model="from" size="small" data-testid="fbd-from" :aria-label="t('from')"
                popper-class="scada-select-popper">
                <ElOption value="" :label="t('empty')" />
                <ElOption v-for="node in sources" :key="node.id" :value="node.id" :label="label(node.id)" />
            </ElSelect>
        </label>
        <label>{{ t('to') }}
            <ElSelect v-model="to" size="small" data-testid="fbd-to" :aria-label="t('to')"
                popper-class="scada-select-popper">
                <ElOption value="" :label="t('empty')" />
                <ElOption v-for="node in targets" :key="node.id" :value="node.id" :label="label(node.id)" />
            </ElSelect>
        </label>
        <p v-if="sources.length && !targets.length" class="data-connections-empty" data-testid="fbd-no-target">
            {{ t('noTarget') }}
        </p>
        <label>{{ t('port') }}
            <ElSelect v-model="port" size="small" data-testid="fbd-port" :aria-label="t('port')"
                popper-class="scada-select-popper">
                <ElOption v-for="entry in ports" :key="entry.id" :value="entry.id"
                    :label="`${portLabel(entry.id)} · ${entry.dataType}`" />
            </ElSelect>
        </label>
        <ElButton size="small" type="primary" data-testid="fbd-connect" :disabled="!from || !to || !port"
            @click="connect">
            {{ t('connect') }}
        </ElButton>
        <p v-if="error" class="data-connections-error" role="alert" data-testid="fbd-error">
            {{ error }}
        </p>
        <ul>
            <li v-for="line in lines" :key="line.id">
                <span>{{ label(line.from.node) }} → {{ label(line.to.node) }} ·
                    {{ portLabel(line.to.port) }}</span>
                <output>{{
                    result.blocks[line.from.node]?.status === 'good'
                        ? JSON.stringify(result.blocks[line.from.node]?.value)
                        : result.blocks[line.from.node]?.quality ?? '—'
                }}</output>
                <ElButton text size="small" type="danger" :aria-label="t('remove')" :title="t('remove')"
                    @click="apply([{ op: 'remove', id: line.id }])">
                    ×
                </ElButton>
            </li>
        </ul>
    </section>
</template>

<style scoped>
.data-connections {
    display: grid;
    gap: 10px;
}

.data-connections-empty {
    padding: 6px 8px;
    color: var(--scada-text);
    border: 1px dashed var(--scada-border-strong);
}

.data-connections-error {
    color: var(--scada-danger, #d4380d);
}

p {
    margin: 0;
    font-size: 12px;
    color: var(--scada-text-muted);
}

label {
    display: grid;
    gap: 4px;
}

/* 三个下拉都是 el-select：这里只让它占满标签列，皮肤与弹层交给组件库
 * （`popper-class="scada-select-popper"` 负责深色；原生 select 的弹层是浏览器画的，
 * 深色面板下会掉出一块白底）。 */
.data-connections label :deep(.el-select) {
    width: 100%;
}

ul {
    padding: 0;
    margin: 0;
    list-style: none;
}

li {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 8px;
    font-size: 12px;
}

li span {
    flex: 1;
    overflow-wrap: anywhere;
}

output {
    color: var(--scada-text);
}
</style>
