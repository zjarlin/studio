<script setup lang="ts">
import type { SymbolPart } from '@studio/common/components/canvas-kernel/frontend/catalog/catalog.mjs'
import { ElMessage } from 'element-plus'
import { computed, ref, watch } from 'vue'
import SymbolParts from '../SymbolParts.vue'
import { imageFileSource } from './image-source.mjs'
import type { SymbolDraft as Draft } from './symbol-draft-types.ts'

// 「静态」模式：图元只有部件、没有配方（导入的图标与早期图元都走这里）。
// 只允许换一张图，几何与端口保持原样；不改内容时原样回写同一份部件。
const props = defineProps<{ draft: Draft; disabled?: boolean }>()

const fileInput = ref<HTMLInputElement>()
const parts = ref<SymbolPart[]>([])
const image = computed(() => parts.value.find((part) => part.image !== undefined)?.image ?? '')

watch(
    () => props.draft,
    (draft) => {
        parts.value = JSON.parse(JSON.stringify(draft.parts ?? [])) as SymbolPart[]
    },
    { immediate: true }
)

async function replaceImage(event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file || props.disabled) return
    try {
        const source = await imageFileSource(file)
        const next = JSON.parse(JSON.stringify(parts.value)) as SymbolPart[]
        const target = next.find((part) => part.image !== undefined)
        if (target) target.image = source
        else
            next.push({
                id: 'icon',
                image: source,
                x: 4,
                y: 4,
                width: Math.max(16, props.draft.width - 8),
                height: Math.max(16, props.draft.height - 8)
            })
        parts.value = next
    } catch (cause) {
        ElMessage.error(cause instanceof Error ? cause.message : String(cause))
    }
}

/** 交给宿主对话框统一保存：静态图元只回写几何，不携带任何配方。 */
function collect() {
    return {
        category: props.draft.category,
        width: props.draft.width,
        height: props.draft.height,
        parts: JSON.parse(JSON.stringify(parts.value)),
        ports: props.draft.ports,
        signals: props.draft.signals
    }
}

defineExpose({ collect })
</script>

<template>
    <div class="symbol-static">
        <div class="symbol-static__stage">
            <SymbolParts :parts="parts" :width="draft.width" :height="draft.height" />
        </div>
        <div class="symbol-static__actions">
            <ElButton :disabled="disabled" @click="fileInput?.click()">{{
                image ? '更换图片' : '选择图片'
            }}</ElButton>
            <input ref="fileInput" hidden type="file" accept=".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml"
                @change="replaceImage" />
        </div>
    </div>
</template>

<style scoped>
.symbol-static {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 12px;
    height: clamp(300px, 46vh, 520px);
}

.symbol-static__stage {
    display: grid;
    place-items: center;
    min-width: 0;
    padding: 8px;
    overflow: hidden;
    border: 1px solid var(--el-border-color);
    border-radius: 4px;
    background: #0b1218;
}

.symbol-static__stage :deep(svg) {
    max-width: 100%;
    max-height: 100%;
    height: auto;
}

.symbol-static__actions {
    display: flex;
    flex-direction: column;
    gap: 6px;
    align-items: flex-start;
}
</style>
