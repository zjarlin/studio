<script setup lang="ts">
import {
  APPEARANCE_OPERATORS,
  type AppearanceRule,
  type DrawingPoint,
  type DrawingShape
} from './scene.mjs'
const props = defineProps<{
  shape: DrawingShape
  editing: boolean
  t: (key: string) => string
}>()
const emit = defineEmits<{
  update: [patch: Partial<Omit<DrawingShape, 'id' | 'kind'>>]
}>()
const geometry = ['x', 'y', 'width', 'height', 'scale', 'rotation', 'strokeWidth'] as const
const complexPoints = ['polygon', 'polyline', 'bezier']
const pointsText = (points: DrawingPoint[] = []) =>
  points.map((point) => `${point.x},${point.y}`).join(' ')
function number(
  key: (typeof geometry)[number] | 'fontSize' | 'startAngle' | 'endAngle',
  event: Event
) {
  emit('update', { [key]: Number((event.target as HTMLInputElement).value) })
}
function points(event: Event) {
  const value = (event.target as HTMLTextAreaElement).value.trim()
  const parsed = value.split(/\s+/).map((pair) => {
    const [x, y] = pair.split(',').map(Number)
    return { x, y }
  })
  emit('update', { points: parsed })
}
function rules(next: AppearanceRule[]) {
  emit('update', { appearanceRules: next })
}
function addRule() {
  rules([...(props.shape.appearanceRules ?? []), { operator: 'gte', value: 0, fill: '#ef4444' }])
}
function removeRule(index: number) {
  rules((props.shape.appearanceRules ?? []).filter((_, current) => current !== index))
}
function updateRule(index: number, patch: Partial<AppearanceRule>) {
  rules(
    (props.shape.appearanceRules ?? []).map((rule, current) => {
      if (current !== index) {
        return rule
      }
      const next = { ...rule, ...patch }
      if (next.operator === 'between') {
        next.value2 = Math.max(next.value2 ?? next.value + 1, next.value + 1)
      }
      return next
    })
  )
}
function effect(index: number, key: 'fill' | 'stroke', event: Event) {
  const value = (event.target as HTMLInputElement).value.trim()
  const rule = { ...(props.shape.appearanceRules ?? [])[index] }
  if (value) {
    rule[key] = value
  } else {
    delete rule[key]
  }
  updateRule(index, rule)
}
</script>

<template>
  <p>{{ t('shapes.' + shape.kind) }}</p>
  <template v-for="key in geometry" :key="key">
    <label v-if="shape.kind !== 'text' || !['width', 'height', 'strokeWidth'].includes(key)">
      {{ t('shapes.' + key) }}
      <input
        type="number"
        step="any"
        :value="shape[key]"
        :disabled="!editing"
        @change="number(key, $event)"
      />
    </label>
  </template>
  <label v-for="key in ['fill', 'stroke'] as const" :key="key">
    {{ t('shapes.' + key) }}
    <input
      :value="shape[key]"
      :disabled="!editing"
      placeholder="#38bdf8 / none"
      @change="emit('update', { [key]: ($event.target as HTMLInputElement).value })"
    />
  </label>
  <template v-if="shape.kind === 'sector'">
    <label v-for="key in ['startAngle', 'endAngle'] as const" :key="key">
      {{ t('shapes.' + key) }}
      <input
        type="number"
        min="-360"
        max="360"
        :value="shape[key]"
        :disabled="!editing"
        @change="number(key, $event)"
      />
    </label>
  </template>
  <label v-if="complexPoints.includes(shape.kind)">
    {{ t('shapes.points') }}
    <textarea :value="pointsText(shape.points)" :disabled="!editing" rows="4" @change="points" />
  </label>
  <template v-if="shape.kind === 'text'">
    <label
      >{{ t('shapes.text') }}
      <input
        :value="shape.text"
        :disabled="!editing"
        maxlength="2000"
        @change="emit('update', { text: ($event.target as HTMLInputElement).value })"
      />
    </label>
    <label
      >{{ t('shapes.fontSize') }}
      <input
        type="number"
        min="8"
        max="256"
        :value="shape.fontSize"
        :disabled="!editing"
        @change="number('fontSize', $event)"
      />
    </label>
  </template>
  <section class="appearance-rules">
    <div class="appearance-heading">
      <strong>{{ t('shapes.appearanceRules') }}</strong>
      <button
        type="button"
        :disabled="!editing || (shape.appearanceRules?.length ?? 0) >= 16"
        @click="addRule"
      >
        {{ t('shapes.addAppearanceRule') }}
      </button>
    </div>
    <p class="appearance-hint">{{ t('shapes.appearanceHint') }}</p>
    <div v-for="(rule, index) in shape.appearanceRules ?? []" :key="index" class="appearance-rule">
      <select
        :value="rule.operator"
        :disabled="!editing"
        :aria-label="t('shapes.operator')"
        @change="
          updateRule(index, {
            operator: ($event.target as HTMLSelectElement).value as AppearanceRule['operator']
          })
        "
      >
        <option v-for="operator in APPEARANCE_OPERATORS" :key="operator" :value="operator">
          {{ t('shapes.operator_' + operator) }}
        </option>
      </select>
      <input
        type="number"
        step="any"
        :value="rule.value"
        :disabled="!editing"
        :aria-label="t('shapes.threshold')"
        @change="updateRule(index, { value: Number(($event.target as HTMLInputElement).value) })"
      />
      <input
        v-if="rule.operator === 'between'"
        type="number"
        step="any"
        :value="rule.value2"
        :disabled="!editing"
        :aria-label="t('shapes.thresholdEnd')"
        @change="updateRule(index, { value2: Number(($event.target as HTMLInputElement).value) })"
      />
      <label>
        {{ t('shapes.fill') }}
        <input
          :value="rule.fill ?? ''"
          :disabled="!editing"
          placeholder="#ef4444"
          @change="effect(index, 'fill', $event)"
        />
      </label>
      <label>
        {{ t('shapes.stroke') }}
        <input
          :value="rule.stroke ?? ''"
          :disabled="!editing"
          placeholder="#ffffff / none"
          @change="effect(index, 'stroke', $event)"
        />
      </label>
      <label class="appearance-toggle">
        <input
          type="checkbox"
          :checked="rule.hidden === true"
          :disabled="!editing"
          @change="updateRule(index, { hidden: ($event.target as HTMLInputElement).checked })"
        />
        {{ t('shapes.hidden') }}
      </label>
      <button type="button" :disabled="!editing" @click="removeRule(index)">
        {{ t('remove') }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.appearance-rules {
  display: grid;
  gap: 8px;
  border-top: 1px solid #ffffff18;
  padding-top: 10px;
}
.appearance-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.appearance-hint {
  margin: 0;
  color: #8ca6b8;
  font-size: 12px;
}
.appearance-rule {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  padding: 8px;
  border: 1px solid #ffffff18;
}
.appearance-rule > label {
  display: grid;
  gap: 4px;
}
.appearance-toggle {
  display: flex !important;
  align-items: center;
}
</style>
