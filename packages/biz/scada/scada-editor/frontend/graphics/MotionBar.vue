<script setup lang="ts">
import type {
    DrawingBinding,
    ShapeAnimationOrigin,
    ShapeAnimationTarget,
    ShapeAnimations
} from '@scada-kernel/graphics/scene.mjs'
import { ElButton, ElOption, ElSelect, ElSwitch } from 'element-plus'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { graphicsMessages } from './messages'
import PanelInput from './PanelInput.vue'

// 画布上的几何动画工具条：符号图元与基本形状共用同一条线性映射协议，
// 因此两个对象类型只传动画配置进来，不各自维护一份表单。
// 控件统一用 Element Plus：这里原先的自带按钮带 `active` 类，和组件库按钮混排时
// 同一行会有两种按下态外观；换成 el-button 后用 `:type`/`:plain` 表达选中与取消。
const props = defineProps<{
    animations?: ShapeAnimations
    origin?: ShapeAnimationOrigin
    binding?: DrawingBinding
    editing: boolean
}>()

const emit = defineEmits<{
    update: [patch: { animations?: ShapeAnimations; animationOrigin?: ShapeAnimationOrigin }]
}>()

const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

const targets: ShapeAnimationTarget[] = ['scale', 'rotation', 'x', 'y']
const defaults: Record<ShapeAnimationTarget, { outputMin: number; outputMax: number; axis?: 'both' }> = {
    scale: { outputMin: 1, outputMax: 2, axis: 'both' },
    rotation: { outputMin: 0, outputMax: 90 },
    x: { outputMin: 0, outputMax: 100 },
    y: { outputMin: 0, outputMax: 100 }
}
const enabled = computed(() => targets.filter((target) => Boolean(props.animations?.[target])))
const canAnimate = computed(() => Boolean(props.binding))
const hasOrigin = computed(() => Boolean(props.animations?.scale || props.animations?.rotation))

function toggle(target: ShapeAnimationTarget) {
    const animations = { ...(props.animations ?? {}) }
    if (animations[target]) {
        delete animations[target]
    } else {
        animations[target] = { inputMin: 0, inputMax: 100, ...defaults[target] }
    }
    const keepsOrigin = Boolean(animations.scale || animations.rotation)
    emit('update', {
        animations: Object.keys(animations).length ? animations : undefined,
        ...(!keepsOrigin && props.origin ? { animationOrigin: undefined } : {})
    })
}

function mapping(target: ShapeAnimationTarget) {
    return props.animations?.[target]
}

function number(
    target: ShapeAnimationTarget,
    key: 'inputMin' | 'inputMax' | 'outputMin' | 'outputMax',
    value: string
) {
    const current = mapping(target)
    if (!current) return
    const next = { ...current, [key]: Number(value) }
    if (key === 'inputMin' && next.inputMin >= next.inputMax) next.inputMax = next.inputMin + 1
    if (key === 'inputMax' && next.inputMax <= next.inputMin) next.inputMin = next.inputMax - 1
    emit('update', { animations: { ...props.animations, [target]: next } })
}

function axis(target: ShapeAnimationTarget, value: string | number | boolean | undefined) {
    const current = mapping(target)
    if (!current || typeof value !== 'string') return
    emit('update', {
        animations: {
            ...props.animations,
            [target]: { ...current, axis: value as 'both' | 'x' | 'y' }
        }
    })
}

function toggleOrigin(next: boolean) {
    emit('update', { animationOrigin: next ? (props.origin ?? { x: 0.5, y: 0.5 }) : undefined })
}

function originValue(key: 'x' | 'y', value: string) {
    const percent = Math.min(100, Math.max(0, Number(value)))
    emit('update', {
        animationOrigin: { ...(props.origin ?? { x: 0.5, y: 0.5 }), [key]: percent / 100 }
    })
}
</script>

<template>
    <div class="motion-bar" :class="{ 'is-disabled': !canAnimate }">
        <strong class="motion-title">{{ t('shapes.motionTitle') }}</strong>
        <span v-if="!canAnimate" class="motion-hint">{{ t('shapes.motionNeedsBinding') }}</span>
        <template v-else>
            <div class="motion-targets" role="group" :aria-label="t('shapes.motionTitle')">
                <ElButton v-for="target in targets" :key="target" size="small"
                    :type="mapping(target) ? 'primary' : 'default'" :plain="!mapping(target)"
                    :aria-pressed="Boolean(mapping(target))" :disabled="!editing" @click="toggle(target)">
                    {{ t('shapes.animation_' + target) }}
                </ElButton>
            </div>
            <div v-for="target in enabled" :key="target" class="motion-mapping">
                <span class="motion-target-name">{{ t('shapes.animation_' + target) }}</span>
                <label><span>{{ t('shapes.inputMin') }}</span>
                    <PanelInput type="number" step="any" :aria-label="t('shapes.inputMin')"
                        :model-value="String(mapping(target)?.inputMin ?? '')" :disabled="!editing"
                        @change="(value: string) => number(target, 'inputMin', value)" /></label>
                <span aria-hidden="true">→</span>
                <label><span>{{ t('shapes.inputMax') }}</span>
                    <PanelInput type="number" step="any" :aria-label="t('shapes.inputMax')"
                        :model-value="String(mapping(target)?.inputMax ?? '')" :disabled="!editing"
                        @change="(value: string) => number(target, 'inputMax', value)" /></label>
                <span aria-hidden="true">⇒</span>
                <label><span>{{ t('shapes.outputMin') }}</span>
                    <PanelInput type="number" step="any" :aria-label="t('shapes.outputMin')"
                        :model-value="String(mapping(target)?.outputMin ?? '')" :disabled="!editing"
                        @change="(value: string) => number(target, 'outputMin', value)" /></label>
                <span aria-hidden="true">→</span>
                <label><span>{{ t('shapes.outputMax') }}</span>
                    <PanelInput type="number" step="any" :aria-label="t('shapes.outputMax')"
                        :model-value="String(mapping(target)?.outputMax ?? '')" :disabled="!editing"
                        @change="(value: string) => number(target, 'outputMax', value)" /></label>
                <label v-if="target === 'scale'" class="motion-axis"><span>{{ t('shapes.scaleAxis') }}</span>
                    <ElSelect size="small" :model-value="mapping(target)?.axis ?? 'both'" :disabled="!editing"
                        :aria-label="t('shapes.scaleAxis')" popper-class="scada-select-popper"
                        @change="(value: string | number | boolean | undefined) => axis(target, value)">
                        <ElOption value="both" :label="t('shapes.scaleAxis_both')" />
                        <ElOption value="x" :label="t('shapes.scaleAxis_x')" />
                        <ElOption value="y" :label="t('shapes.scaleAxis_y')" />
                    </ElSelect>
                </label>
            </div>
            <div v-if="hasOrigin" class="motion-origin">
                <label class="motion-origin-toggle">
                    <ElSwitch size="small" :model-value="Boolean(origin)" :disabled="!editing"
                        :aria-label="t('shapes.animationOrigin')"
                        @update:model-value="(value: string | number | boolean) => toggleOrigin(value === true)" />
                    {{ t('shapes.animationOrigin') }}
                </label>
                <template v-if="origin">
                    <label><span>{{ t('shapes.animationOriginX') }}</span>
                        <PanelInput type="number" min="0" max="100" step="1"
                            :aria-label="t('shapes.animationOriginX')" :model-value="String(origin.x * 100)"
                            :disabled="!editing" @change="(value: string) => originValue('x', value)" /></label>
                    <label><span>{{ t('shapes.animationOriginY') }}</span>
                        <PanelInput type="number" min="0" max="100" step="1"
                            :aria-label="t('shapes.animationOriginY')" :model-value="String(origin.y * 100)"
                            :disabled="!editing" @change="(value: string) => originValue('y', value)" /></label>
                </template>
            </div>
        </template>
    </div>
</template>

<style scoped src="./motion-bar.css" />
