<script setup lang="ts">
import { ref, useId, watch } from 'vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { identifierOptions, type IdentifierKind, type IdentifierOption } from './identifier-options'
import PanelInput from './PanelInput.vue'
const props = defineProps<{ kind: IdentifierKind; source: string; nodeId: string; modelValue: string; disabled?: boolean; label: string }>()
const emit = defineEmits<{ change: [value: string] }>()
const load = useService(identifierOptions, { optional: true })
const list = useId()
const options = ref<IdentifierOption[]>([])
let generation = 0
watch(() => [props.kind, props.source, props.nodeId], () => { generation++; options.value = [] })
async function suggest() {
    if (!load || props.disabled) return
    const current = ++generation
    try {
        const result = await load(props.kind, props.source, props.nodeId)
        if (current === generation) options.value = [...new Map(result.map(item => [item.value, item])).values()]
    } catch {
        // 建议目录不可读时仍保留自由输入，不改写已有标识。
        if (current === generation) options.value = []
    }
}
</script>
<template>
    <PanelInput :list="list" :model-value="modelValue" :aria-label="label" :disabled="disabled"
        @focusin="suggest" @change="emit('change', $event)" />
    <datalist :id="list"><option v-for="item in options" :key="item.value" :value="item.value" :label="item.label" /></datalist>
</template>
