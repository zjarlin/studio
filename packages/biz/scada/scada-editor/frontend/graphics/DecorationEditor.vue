<script setup lang="ts">
import type { DrawingDecoration } from '@scada-kernel/graphics/decoration.mjs'
import { DECORATION_LIMITS } from '@scada-kernel/graphics/decoration.mjs'
import { DECORATION_DEFAULTS, toggleDecorationSection } from '@scada-kernel/graphics/selection-edit.mjs'
import { computed } from 'vue'
import { ElButton, ElSwitch } from 'element-plus'
import PanelInput from './PanelInput.vue'
import { useI18n } from 'vue-i18n'
import { graphicsMessages } from './messages'

// 装饰编辑器：三段（背景/边框/阴影）+ 整体透明度 + 装饰总开关。
// 只描述配置形状，几何换算交给 decoration.mjs，画布与导出共用同一份求值。
const props = defineProps<{
    decoration?: DrawingDecoration
    editing: boolean
}>()

const emit = defineEmits<{
    update: [decoration: DrawingDecoration | undefined]
}>()

const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

// 装饰段取值就地内联：它依赖这一行常量，属于组件私有派生类型，不值得单开一份类型文件。
const sections = ['background', 'border', 'shadow'] as const

const current = computed(() => props.decoration)
const enabled = computed(() => current.value?.enabled !== false)

function commit(next: DrawingDecoration | undefined) {
    if (!props.editing) return
    emit('update', next)
}

/** 开关一段：开就落默认值，关就删掉该段（与工具条共用同一份默认值）。 */
function toggle(section: (typeof sections)[number], on: boolean) {
    commit(toggleDecorationSection(current.value, section, on))
}

function patchSection(section: (typeof sections)[number], patch: Record<string, unknown>) {
    const base = current.value?.[section] ?? DECORATION_DEFAULTS[section]
    commit({ ...(current.value ?? {}), [section]: { ...base, ...patch } })
}

/** 数值字段：按内核声明的区间钳制，界面不回填被钳制后的值（控件是受控输入，
 *  提交后文档变化会把规范值推回输入框，非数字在这里直接判非法）。 */
function number(section: (typeof sections)[number], key: string, raw: string) {
    const [min, max] = DECORATION_LIMITS[key] ?? [-1e9, 1e9]
    const value = Number(raw)
    const next = Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : 0
    patchSection(section, { [key]: next })
}

function color(section: (typeof sections)[number], key: string, raw: string) {
    const value = (raw ?? '').trim()
    if (!/^(none|#[0-9a-fA-F]{6})$/.test(value)) return
    patchSection(section, { [key]: value })
}

function opacity(raw: string) {
    const [min, max] = DECORATION_LIMITS.opacity
    const value = Number(raw)
    const next = Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : 1
    commit({ ...(current.value ?? {}), opacity: next })
}

function toggleEnabled(on: boolean) {
    // 总开关只改 enabled，不销毁已配好的三段，重新打开时原样恢复。
    commit({ ...(current.value ?? {}), enabled: on })
}
</script>

<template>
    <section class="decoration-editor">
        <p class="decoration-hint">{{ t('shapes.decorationHint') }}</p>
        <label class="decoration-toggle is-strong">
            <ElSwitch size="small" :model-value="enabled" :disabled="!editing"
                :aria-label="t('shapes.decorationEnabled')"
                @update:model-value="(value: string | number | boolean) => toggleEnabled(value === true)" />
            {{ t('shapes.decorationEnabled') }}
        </label>
        <label class="decoration-field">
            {{ t('shapes.opacity') }}
            <PanelInput type="number" min="0.2" max="1" step="0.05" :aria-label="t('shapes.opacity')"
                :model-value="String(current?.opacity ?? 1)" :disabled="!editing || !enabled"
                @change="opacity" />
        </label>

        <fieldset v-for="section in sections" :key="section" class="decoration-section">
            <legend>
                <label class="decoration-toggle">
                    <ElSwitch size="small" :model-value="Boolean(current?.[section])"
                        :disabled="!editing || !enabled" :aria-label="t('shapes.' + section)"
                        @update:model-value="(value: string | number | boolean) => toggle(section, value === true)" />
                    {{ t('shapes.' + section) }}
                </label>
            </legend>
            <template v-if="current?.[section]">
                <template v-if="section === 'background'">
                    <label class="decoration-field">
                        {{ t('shapes.backgroundColor') }}
                        <PanelInput :model-value="current.background?.color ?? 'none'" :disabled="!editing"
                            placeholder="#0b1a29 / none" :aria-label="t('shapes.backgroundColor')"
                            @change="(value: string) => color('background', 'color', value)" />
                    </label>
                    <label class="decoration-field">
                        {{ t('shapes.backgroundRadius') }}
                        <PanelInput type="number" min="0" max="64" :aria-label="t('shapes.backgroundRadius')"
                            :model-value="String(current.background?.radius ?? 8)" :disabled="!editing"
                            @change="(value: string) => number('background', 'radius', value)" />
                    </label>
                    <label class="decoration-field">
                        {{ t('shapes.backgroundPadding') }}
                        <PanelInput type="number" min="0" max="32" :aria-label="t('shapes.backgroundPadding')"
                            :model-value="String(current.background?.padding ?? 6)" :disabled="!editing"
                            @change="(value: string) => number('background', 'padding', value)" />
                    </label>
                </template>
                <template v-else-if="section === 'border'">
                    <label class="decoration-field">
                        {{ t('shapes.borderColor') }}
                        <PanelInput :model-value="current.border?.color ?? '#38bdf8'" :disabled="!editing"
                            placeholder="#38bdf8" :aria-label="t('shapes.borderColor')"
                            @change="(value: string) => color('border', 'color', value)" />
                    </label>
                    <label class="decoration-field">
                        {{ t('shapes.borderWidth') }}
                        <PanelInput type="number" min="0" max="16" :aria-label="t('shapes.borderWidth')"
                            :model-value="String(current.border?.width ?? 2)" :disabled="!editing"
                            @change="(value: string) => number('border', 'width', value)" />
                    </label>
                    <label class="decoration-field">
                        {{ t('shapes.backgroundRadius') }}
                        <PanelInput type="number" min="0" max="64" :aria-label="t('shapes.backgroundRadius')"
                            :model-value="String(current.border?.radius ?? 8)" :disabled="!editing"
                            @change="(value: string) => number('border', 'radius', value)" />
                    </label>
                    <label class="decoration-field">
                        {{ t('shapes.borderDash') }}
                        <PanelInput type="number" min="0" max="32" :aria-label="t('shapes.borderDash')"
                            :model-value="String(current.border?.dash ?? 0)" :disabled="!editing"
                            @change="(value: string) => number('border', 'dash', value)" />
                    </label>
                </template>
                <template v-else>
                    <label class="decoration-field">
                        {{ t('shapes.shadowColor') }}
                        <PanelInput :model-value="current.shadow?.color ?? '#000000'" :disabled="!editing"
                            placeholder="#000000" :aria-label="t('shapes.shadowColor')"
                            @change="(value: string) => color('shadow', 'color', value)" />
                    </label>
                    <label class="decoration-field">
                        {{ t('shapes.shadowBlur') }}
                        <PanelInput type="number" min="0" max="64" :aria-label="t('shapes.shadowBlur')"
                            :model-value="String(current.shadow?.blur ?? 12)" :disabled="!editing"
                            @change="(value: string) => number('shadow', 'blur', value)" />
                    </label>
                    <label class="decoration-field">
                        {{ t('shapes.shadowOffsetX') }}
                        <PanelInput type="number" min="-64" max="64" :aria-label="t('shapes.shadowOffsetX')"
                            :model-value="String(current.shadow?.x ?? 0)" :disabled="!editing"
                            @change="(value: string) => number('shadow', 'x', value)" />
                    </label>
                    <label class="decoration-field">
                        {{ t('shapes.shadowOffsetY') }}
                        <PanelInput type="number" min="-64" max="64" :aria-label="t('shapes.shadowOffsetY')"
                            :model-value="String(current.shadow?.y ?? 4)" :disabled="!editing"
                            @change="(value: string) => number('shadow', 'y', value)" />
                    </label>
                    <label class="decoration-field">
                        {{ t('shapes.shadowAlpha') }}
                        <PanelInput type="number" min="0" max="1" step="0.05" :aria-label="t('shapes.shadowAlpha')"
                            :model-value="String(current.shadow?.alpha ?? 0.35)" :disabled="!editing"
                            @change="(value: string) => number('shadow', 'alpha', value)" />
                    </label>
                </template>
                <!-- 这里删的是装饰段，不是图元：不能复用「删除对象」的文案。 -->
                <ElButton class="decoration-remove" size="small" type="danger" plain :disabled="!editing"
                    @click="toggle(section, false)">
                    {{ t('shapes.removeDecoration') }}
                </ElButton>
            </template>
        </fieldset>
    </section>
</template>

<style scoped>
.decoration-editor {
    display: grid;
    gap: 10px;
}

.decoration-hint {
    margin: 0;
    color: var(--scada-text-dim);
    font-size: 12px;
}

.decoration-toggle {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
}

.decoration-toggle.is-strong {
    color: var(--scada-text-strong);
    font-weight: 600;
}

.decoration-field {
    display: grid;
    gap: 4px;
    font-size: 12px;
}

.decoration-section {
    display: grid;
    gap: 8px;
    margin: 0;
    padding: 8px;
    border: 1px solid var(--scada-track);
    border-radius: 6px;
}

.decoration-section legend {
    padding: 0 4px;
}

.decoration-remove {
    justify-self: start;
    margin-left: 0;
}
</style>
