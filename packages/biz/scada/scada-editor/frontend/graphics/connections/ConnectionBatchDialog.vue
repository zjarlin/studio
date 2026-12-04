<script setup lang="ts">
import type { DrawingEndpoint, DrawingScene } from '@scada-kernel/graphics/scene.mjs'
import type { SymbolDefinition } from '@zjarlin/canvas-kernel/catalog/catalog'
import {
    ElAlert,
    ElButton,
    ElCheckbox,
    ElCheckboxGroup,
    ElDialog,
    ElEmpty,
    ElForm,
    ElFormItem,
    ElInput,
    ElPopconfirm,
    ElRadioButton,
    ElRadioGroup,
    ElSelectV2
} from 'element-plus'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { graphicsMessages } from '../messages.ts'
import { drawingPorts, planConnections, type ConnectionPair, type ConnectionPattern } from './batch-connections.ts'

const props = defineProps<{
    action: 'add' | 'remove'
    scene: DrawingScene
    catalog: SymbolDefinition[]
    selectedId: string
    error: string
    add: (pairs: readonly ConnectionPair[]) => boolean
    remove: (ids: string[]) => boolean
}>()
const emit = defineEmits<{ closed: [] }>()
const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

const visible = ref(true)
const pattern = ref<ConnectionPattern>('fanOut')
const query = ref('')
const picked = ref<string[]>([])
const showingError = ref(false)
const creating = computed(() => props.action === 'add')
const ports = computed(() => new Map(props.scene.nodes.map((node) => [node.id, drawingPorts(node, props.catalog)])))
const source = ref(ports.value.get(props.selectedId)?.from ? props.selectedId : '')

const labels = computed(() => {
    const names = new Map<string, number>()
    const objects = [
        ...props.scene.nodes.map((node) => ({ id: node.id, name: node.label || node.id })),
        ...(props.scene.shapes ?? []).map((shape) => ({ id: shape.id, name: shape.text || shape.id }))
    ]
    for (const { name } of objects) {
        names.set(name, (names.get(name) ?? 0) + 1)
    }
    const indices = new Map<string, number>()
    return new Map(objects.map(({ id, name }) => {
        if (names.get(name) === 1) {
            return [id, name]
        }
        const index = (indices.get(name) ?? 0) + 1
        indices.set(name, index)
        return [id, `${name} · #${index}`]
    }))
})

function nodeLabel(id: string) {
    return labels.value.get(id) ?? id
}

function endpointLabel(end: DrawingEndpoint) {
    return `${nodeLabel(end.node)} · ${end.port}`
}

const sourceOptions = computed(() => props.scene.nodes
    .filter((node) => ports.value.get(node.id)?.from)
    .map((node) => ({ value: node.id, label: nodeLabel(node.id) })))
const options = computed(() => creating.value
    ? sourceOptions.value.filter(({ value }) => source.value && value !== source.value)
    : props.scene.connections.map((line) => ({
        value: line.id,
        label: `${endpointLabel(line.from)} → ${endpointLabel(line.to)} · ${t(line.kind === 'data' ? 'dataConnections' : 'batchConnections.drawing')}`
    })))
const optionIds = computed(() => new Set(options.value.map(({ value }) => value)))
const selection = computed(() => picked.value.filter((id) => optionIds.value.has(id)))
const selectedSet = computed(() => new Set(selection.value))
const matching = computed(() => {
    const text = query.value.trim().toLocaleLowerCase()
    return options.value.filter(({ label, value }) => `${label} ${value}`.toLocaleLowerCase().includes(text))
})
const matchingSelected = computed(() => matching.value.filter(({ value }) => selectedSet.value.has(value)).length)
const plan = computed(() => creating.value
    ? planConnections(ports.value, props.scene.connections, source.value, selection.value, pattern.value)
    : { additions: [], duplicates: 0 })
const filterLabel = computed(() => t(creating.value ? 'batchConnections.findNode' : 'batchConnections.findLine'))
const title = computed(() => t(`batchConnections.${props.action}`))

watch(source, (id) => {
    picked.value = picked.value.filter((value) => value !== id)
})
watch([source, picked, pattern], () => {
    showingError.value = false
})

function selectMatching(checked: unknown) {
    const ids = new Set(matching.value.map(({ value }) => value))
    picked.value = checked === true ? [...new Set([...selection.value, ...ids])] : selection.value.filter((id) => !ids.has(id))
}

function apply() {
    const changed = creating.value
        ? props.add(plan.value.additions)
        : selection.value.length > 0 && props.remove(selection.value)
    if (changed) {
        visible.value = false
    } else {
        showingError.value = true
    }
}
</script>

<template>
    <ElDialog v-model="visible" :title="title" width="min(640px, 94vw)" append-to-body
        :close-on-click-modal="false" @closed="emit('closed')">
        <ElForm v-if="creating" label-position="top">
            <ElFormItem :label="t('batchConnections.pattern')">
                <ElRadioGroup v-model="pattern" :aria-label="t('batchConnections.pattern')">
                    <ElRadioButton value="fanOut">{{ t('batchConnections.fanOut') }}</ElRadioButton>
                    <ElRadioButton value="chain">{{ t('batchConnections.chain') }}</ElRadioButton>
                </ElRadioGroup>
            </ElFormItem>
            <ElFormItem :label="t('batchConnections.source')">
                <ElSelectV2 v-model="source" :options="sourceOptions" filterable class="w-full"
                    :aria-label="t('batchConnections.source')" :placeholder="t('batchConnections.source')"
                    popper-class="scada-select-popper" />
            </ElFormItem>
        </ElForm>
        <div v-if="!creating || source" class="grid gap-2">
            <strong v-if="creating">
                {{ t(pattern === 'chain' ? 'batchConnections.orderedTargets' : 'batchConnections.targets') }}
            </strong>
            <ElInput v-model="query" clearable :aria-label="filterLabel" :placeholder="filterLabel" />
            <div class="flex flex-wrap items-center justify-between gap-x-2">
                <ElCheckbox :model-value="matching.length > 0 && matchingSelected === matching.length"
                    :indeterminate="matchingSelected > 0 && matchingSelected < matching.length"
                    :disabled="!matching.length" @update:model-value="selectMatching">
                    {{ t('batchConnections.selectAll') }}
                </ElCheckbox>
                <span role="status">{{ t('batchConnections.selected', { count: selection.length }) }}</span>
            </div>
            <ElCheckboxGroup v-if="matching.length" v-model="picked" :aria-label="filterLabel"
                class="grid max-h-[30dvh] overflow-auto">
                <ElCheckbox v-for="item in matching" :key="item.value" :value="item.value"
                    class="m-0! max-w-full" :title="item.label">
                    {{ item.label }}
                </ElCheckbox>
            </ElCheckboxGroup>
            <ElEmpty v-else :description="t('batchConnections.empty')" :image-size="36" />
        </div>
        <div v-if="plan.additions.length" class="mt-3">
            <strong>{{ t('batchConnections.preview') }}</strong>
            <ol class="m-0 max-h-[15dvh] overflow-auto ps-5">
                <li v-for="pair in plan.additions" :key="pair.to.node">
                    {{ endpointLabel(pair.from) }} → {{ endpointLabel(pair.to) }}
                </li>
            </ol>
        </div>
        <p v-if="plan.duplicates" class="mt-2" role="status">
            {{ t('batchConnections.duplicates', { count: plan.duplicates }) }}
        </p>
        <ElAlert v-if="showingError && error" :title="error" type="error" :closable="false" class="mt-2" />
        <template #footer>
            <ElButton @click="visible = false">{{ t('cancel') }}</ElButton>
            <ElButton v-if="creating" type="primary" :disabled="!plan.additions.length" @click="apply">
                {{ t('batchConnections.addCount', { count: plan.additions.length }) }}
            </ElButton>
            <ElPopconfirm v-else :title="t('batchConnections.keepNodes', { count: selection.length })"
                :confirm-button-text="t('batchConnections.confirmDelete')" :cancel-button-text="t('cancel')"
                confirm-button-type="danger" :width="260" @confirm="apply">
                <template #reference>
                    <ElButton type="danger" :disabled="!selection.length">
                        {{ t('batchConnections.removeCount', { count: selection.length }) }}
                    </ElButton>
                </template>
            </ElPopconfirm>
        </template>
    </ElDialog>
</template>
