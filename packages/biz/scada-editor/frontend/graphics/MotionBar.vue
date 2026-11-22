<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type {
  ShapeAnimationOrigin,
  ShapeAnimationTarget,
  ShapeAnimations
} from '@scada-kernel/graphics/scene.mjs'
import type { DrawingBinding } from '@scada-kernel/graphics/scene.mjs'
import { graphicsMessages } from './messages'

// 画布上的几何动画工具条：符号图元与基本形状共用同一条线性映射协议，
// 因此两个对象类型只传动画配置进来，不各自维护一份表单。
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
const hasOrigin = computed(
  () => Boolean(props.animations?.scale || props.animations?.rotation)
)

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

function number(target: ShapeAnimationTarget, key: 'inputMin' | 'inputMax' | 'outputMin' | 'outputMax', event: Event) {
  const current = mapping(target)
  if (!current) return
  const next = { ...current, [key]: Number((event.target as HTMLInputElement).value) }
  if (key === 'inputMin' && next.inputMin >= next.inputMax) next.inputMax = next.inputMin + 1
  if (key === 'inputMax' && next.inputMax <= next.inputMin) next.inputMin = next.inputMax - 1
  emit('update', { animations: { ...props.animations, [target]: next } })
}

function axis(target: ShapeAnimationTarget, event: Event) {
  const current = mapping(target)
  if (!current) return
  emit('update', {
    animations: {
      ...props.animations,
      [target]: { ...current, axis: (event.target as HTMLSelectElement).value as 'both' | 'x' | 'y' }
    }
  })
}

function toggleOrigin(next: boolean) {
  emit('update', { animationOrigin: next ? (props.origin ?? { x: 0.5, y: 0.5 }) : undefined })
}

function originValue(key: 'x' | 'y', event: Event) {
  const value = Math.min(100, Math.max(0, Number((event.target as HTMLInputElement).value)))
  emit('update', {
    animationOrigin: { ...(props.origin ?? { x: 0.5, y: 0.5 }), [key]: value / 100 }
  })
}
</script>

<template>
  <div class="motion-bar" :class="{ 'is-disabled': !canAnimate }">
    <strong class="motion-title">{{ t('shapes.motionTitle') }}</strong>
    <span v-if="!canAnimate" class="motion-hint">{{ t('shapes.motionNeedsBinding') }}</span>
    <template v-else>
      <div class="motion-targets" role="group" :aria-label="t('shapes.motionTitle')">
        <button
          v-for="target in targets"
          :key="target"
          type="button"
          :class="{ active: Boolean(mapping(target)) }"
          :aria-pressed="Boolean(mapping(target))"
          :disabled="!editing"
          @click="toggle(target)"
        >
          {{ t('shapes.animation_' + target) }}
        </button>
      </div>
      <div v-for="target in enabled" :key="target" class="motion-mapping">
        <span class="motion-target-name">{{ t('shapes.animation_' + target) }}</span>
        <label
          ><span>{{ t('shapes.inputMin') }}</span>
          <input
            type="number"
            step="any"
            :value="mapping(target)?.inputMin"
            :disabled="!editing"
            @change="number(target, 'inputMin', $event)"
        /></label>
        <span aria-hidden="true">→</span>
        <label
          ><span>{{ t('shapes.inputMax') }}</span>
          <input
            type="number"
            step="any"
            :value="mapping(target)?.inputMax"
            :disabled="!editing"
            @change="number(target, 'inputMax', $event)"
        /></label>
        <span aria-hidden="true">⇒</span>
        <label
          ><span>{{ t('shapes.outputMin') }}</span>
          <input
            type="number"
            step="any"
            :value="mapping(target)?.outputMin"
            :disabled="!editing"
            @change="number(target, 'outputMin', $event)"
        /></label>
        <span aria-hidden="true">→</span>
        <label
          ><span>{{ t('shapes.outputMax') }}</span>
          <input
            type="number"
            step="any"
            :value="mapping(target)?.outputMax"
            :disabled="!editing"
            @change="number(target, 'outputMax', $event)"
        /></label>
        <label v-if="target === 'scale'" class="motion-axis"
          ><span>{{ t('shapes.scaleAxis') }}</span>
          <select :value="mapping(target)?.axis ?? 'both'" :disabled="!editing" @change="axis('scale', $event)">
            <option value="both">{{ t('shapes.scaleAxis_both') }}</option>
            <option value="x">{{ t('shapes.scaleAxis_x') }}</option>
            <option value="y">{{ t('shapes.scaleAxis_y') }}</option>
          </select>
        </label>
      </div>
      <div v-if="hasOrigin" class="motion-origin">
        <label class="motion-origin-toggle">
          <input
            type="checkbox"
            :checked="Boolean(origin)"
            :disabled="!editing"
            @change="toggleOrigin(($event.target as HTMLInputElement).checked)"
          />
          {{ t('shapes.animationOrigin') }}
        </label>
        <template v-if="origin">
          <label
            ><span>{{ t('shapes.animationOriginX') }}</span>
            <input
              type="number"
              min="0"
              max="100"
              step="1"
              :value="origin.x * 100"
              :disabled="!editing"
              @change="originValue('x', $event)"
          /></label>
          <label
            ><span>{{ t('shapes.animationOriginY') }}</span>
            <input
              type="number"
              min="0"
              max="100"
              step="1"
              :value="origin.y * 100"
              :disabled="!editing"
              @change="originValue('y', $event)"
          /></label>
        </template>
      </div>
    </template>
  </div>
</template>

<style scoped src="./motion-bar.css" />
