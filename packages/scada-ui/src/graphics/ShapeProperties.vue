<script setup lang="ts">
import {
  APPEARANCE_OPERATORS,
  type AppearanceRule,
  type DrawingPoint,
  type DrawingShape
} from './scene.mjs'
import type { ShapeInput } from './input.mjs'
const props = defineProps<{
  shape: DrawingShape
  editing: boolean
  t: (key: string) => string
}>()
const emit = defineEmits<{
  update: [patch: Partial<Omit<DrawingShape, 'id' | 'kind'>>]
}>()
const geometry = ['x', 'y', 'width', 'height', 'scale', 'rotation', 'strokeWidth'] as const
type GeometryKey = (typeof geometry)[number]
const geometryUnits: Partial<Record<GeometryKey, string>> = {
  x: 'px',
  y: 'px',
  width: 'px',
  height: 'px',
  strokeWidth: 'px',
  scale: '×',
  rotation: '°'
}
// 位置和尺寸统一保留两位小数，避免同一组属性出现 536.11 与 160 混排。
const preciseGeometry = new Set<GeometryKey>(['x', 'y', 'width', 'height'])
function formatGeometry(key: GeometryKey, value: number) {
  return preciseGeometry.has(key) ? Number(value).toFixed(2) : value
}
function geometryUnit(key: GeometryKey) {
  return geometryUnits[key] ?? ''
}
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

const animationTargets = ['scale', 'rotation', 'x', 'y'] as const
const animationDefaults = {
  scale: { outputMin: 1, outputMax: 2, axis: 'both' as const },
  rotation: { outputMin: 0, outputMax: 90 },
  x: { outputMin: 0, outputMax: 100 },
  y: { outputMin: 0, outputMax: 100 }
}
function setAnimation(target: (typeof animationTargets)[number], enabled: boolean) {
  const animations = { ...(props.shape.animations ?? {}) }
  if (enabled) {
    animations[target] ??= {
      inputMin: 0,
      inputMax: 100,
      ...animationDefaults[target]
    }
  } else {
    delete animations[target]
  }
  const supportsOrigin = Boolean(animations.scale || animations.rotation)
  emit('update', {
    animations: Object.keys(animations).length ? animations : undefined,
    ...(!supportsOrigin && props.shape.animationOrigin ? { animationOrigin: undefined } : {})
  })
}
function updateAnimation(
  target: (typeof animationTargets)[number],
  key: 'inputMin' | 'inputMax' | 'outputMin' | 'outputMax',
  event: Event
) {
  const mapping = props.shape.animations?.[target]
  if (!mapping) {
    return
  }
  const next = { ...mapping, [key]: Number((event.target as HTMLInputElement).value) }
  if (key === 'inputMin' && next.inputMin >= next.inputMax) {
    next.inputMax = next.inputMin + 1
  }
  if (key === 'inputMax' && next.inputMax <= next.inputMin) {
    next.inputMin = next.inputMax - 1
  }
  emit('update', { animations: { ...props.shape.animations, [target]: next } })
}
function updateScaleAxis(event: Event) {
  const mapping = props.shape.animations?.scale
  if (!mapping) return
  const axis = (event.target as HTMLSelectElement).value as 'both' | 'x' | 'y'
  emit('update', {
    animations: { ...props.shape.animations, scale: { ...mapping, axis } }
  })
}
function setAnimationOrigin(enabled: boolean) {
  emit('update', {
    animationOrigin: enabled ? (props.shape.animationOrigin ?? { x: 0.5, y: 0.5 }) : undefined
  })
}
function updateOutput(patch: Record<string, unknown>) {
  const output = { ...(props.shape.output ?? {}), ...patch }
  emit('update', { output })
}
// 关闭自适应时清掉字号下限，避免残留一个只在下次开启才生效的隐式配置。
function setAutoFit(enabled: boolean) {
  updateOutput(
    enabled
      ? { autoFit: true, minFontSize: Math.min(props.shape.output?.minFontSize ?? 8, props.shape.fontSize) }
      : { autoFit: false, minFontSize: undefined }
  )
}
function setMinFontSize(event: Event) {
  const value = Number((event.target as HTMLInputElement).value)
  // 下限不得高于设计字号：超了就直接钳到字号，界面与服务端校验保持一致。
  updateOutput({ minFontSize: Math.min(Math.max(6, Math.round(value)), props.shape.fontSize) })
}
function setInput(enabled: boolean) {
  emit('update', {
    input: enabled
      ? (props.shape.input ?? {
          mode: 'value', valueType: 'number', direction: 'horizontal', minimum: 0,
          maximum: 100, step: 1, safeMinimum: 0, safeMaximum: 100,
          travel: 240, priority: 0, confirm: true
        })
      : undefined
  })
}
function updateInput(patch: Partial<ShapeInput>) {
  if (!props.shape.input) return
  const next = { ...props.shape.input, ...patch }
  if (next.valueType !== 'number') {
    next.mode = 'value'
    delete next.minimum
    delete next.maximum
    delete next.step
    delete next.safeMinimum
    delete next.safeMaximum
  }
  emit('update', { input: next })
}
function inputNumber(key: keyof ShapeInput, event: Event) {
  updateInput({ [key]: Number((event.target as HTMLInputElement).value) })
}
function updateAnimationOrigin(key: 'x' | 'y', event: Event) {
  const value = Math.min(100, Math.max(0, Number((event.target as HTMLInputElement).value)))
  emit('update', {
    animationOrigin: {
      ...(props.shape.animationOrigin ?? { x: 0.5, y: 0.5 }),
      [key]: value / 100
    }
  })
}
</script>

<template>
  <p>{{ t('shapes.' + shape.kind) }}</p>
  <template v-for="key in geometry" :key="key">
    <label v-if="shape.kind !== 'text' || !['width', 'height', 'strokeWidth'].includes(key)">
      {{ t('shapes.' + key) }}
      <span class="geometry-control">
        <input
          type="number"
          step="any"
          :aria-label="t('shapes.' + key)"
          :value="formatGeometry(key, shape[key])"
          :disabled="!editing"
          @change="number(key, $event)"
        />
        <span v-if="geometryUnit(key)" class="geometry-unit" aria-hidden="true">{{
          geometryUnit(key)
        }}</span>
      </span>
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
      <span class="geometry-control">
        <input
          type="number"
          min="-360"
          max="360"
          :aria-label="t('shapes.' + key)"
          :value="shape[key]"
          :disabled="!editing"
          @change="number(key, $event)"
        />
        <span class="geometry-unit" aria-hidden="true">°</span>
      </span>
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
      <span class="geometry-control">
        <input
          type="number"
          min="8"
          max="256"
          :aria-label="t('shapes.fontSize')"
          :value="shape.fontSize"
          :disabled="!editing"
          @change="number('fontSize', $event)"
        />
        <span class="geometry-unit" aria-hidden="true">px</span>
      </span>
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
  <section v-if="shape.kind === 'text' && shape.binding" class="shape-output">
    <strong>{{ t('shapes.outputValue') }}</strong>
    <label>
      {{ t('shapes.outputMode') }}
      <select
        :value="shape.output?.mode ?? 'auto'"
        :disabled="!editing"
        @change="updateOutput({ mode: ($event.target as HTMLSelectElement).value })"
      >
        <option value="auto">{{ t('shapes.outputMode_auto') }}</option>
        <option value="numeric">{{ t('shapes.outputMode_numeric') }}</option>
        <option value="discrete">{{ t('shapes.outputMode_discrete') }}</option>
        <option value="string">{{ t('shapes.outputMode_string') }}</option>
      </select>
    </label>
    <label>
      {{ t('shapes.outputAlignment') }}
      <select
        :value="shape.output?.alignment ?? 'center'"
        :disabled="!editing"
        @change="updateOutput({ alignment: ($event.target as HTMLSelectElement).value })"
      >
        <option value="left">{{ t('shapes.alignment_left') }}</option>
        <option value="center">{{ t('shapes.alignment_center') }}</option>
        <option value="right">{{ t('shapes.alignment_right') }}</option>
      </select>
    </label>
    <template v-if="(shape.output?.mode ?? 'auto') === 'numeric'">
      <label>
        {{ t('shapes.outputDecimals') }}
        <input
          type="number"
          min="0"
          max="6"
          :value="shape.output?.decimals ?? shape.binding.decimals"
          :disabled="!editing"
          @change="updateOutput({ decimals: Number(($event.target as HTMLInputElement).value) })"
        />
      </label>
      <label>
        {{ t('shapes.outputIntegerDigits') }}
        <input
          type="number"
          min="1"
          max="12"
          :value="shape.output?.integerDigits ?? 1"
          :disabled="!editing"
          @change="
            updateOutput({ integerDigits: Number(($event.target as HTMLInputElement).value) })
          "
        />
      </label>
      <label>
        {{ t('shapes.outputNumberFormat') }}
        <select
          :value="shape.output?.numberFormat ?? 'decimal'"
          :disabled="!editing"
          @change="updateOutput({ numberFormat: ($event.target as HTMLSelectElement).value })"
        >
          <option value="decimal">{{ t('shapes.numberFormat_decimal') }}</option>
          <option value="scientific">{{ t('shapes.numberFormat_scientific') }}</option>
          <option value="hex">{{ t('shapes.numberFormat_hex') }}</option>
          <option value="octal">{{ t('shapes.numberFormat_octal') }}</option>
          <option value="binary">{{ t('shapes.numberFormat_binary') }}</option>
        </select>
      </label>
    </template>
    <template v-if="(shape.output?.mode ?? 'auto') === 'discrete'">
      <label>
        {{ t('shapes.outputTrueText') }}
        <input
          maxlength="80"
          :value="shape.output?.trueText ?? '1'"
          :disabled="!editing"
          @change="updateOutput({ trueText: ($event.target as HTMLInputElement).value })"
        />
      </label>
      <label>
        {{ t('shapes.outputFalseText') }}
        <input
          maxlength="80"
          :value="shape.output?.falseText ?? '0'"
          :disabled="!editing"
          @change="updateOutput({ falseText: ($event.target as HTMLInputElement).value })"
        />
      </label>
    </template>
    <p class="appearance-hint">{{ t('shapes.textFitHint') }}</p>
    <label>
      {{ t('shapes.outputOverflow') }}
      <select
        :value="shape.output?.overflow ?? 'show'"
        :disabled="!editing"
        @change="updateOutput({ overflow: ($event.target as HTMLSelectElement).value })"
      >
        <option value="show">{{ t('shapes.overflow_show') }}</option>
        <option value="hide">{{ t('shapes.overflow_hide') }}</option>
        <option value="ellipsis">{{ t('shapes.overflow_ellipsis') }}</option>
      </select>
    </label>
    <label>
      {{ t('shapes.outputWrap') }}
      <select
        :value="shape.output?.wrap ?? 'normal'"
        :disabled="!editing"
        @change="updateOutput({ wrap: ($event.target as HTMLSelectElement).value })"
      >
        <option value="none">{{ t('shapes.wrap_none') }}</option>
        <option value="normal">{{ t('shapes.wrap_normal') }}</option>
        <option value="break">{{ t('shapes.wrap_break') }}</option>
      </select>
    </label>
    <label class="appearance-toggle">
      <input
        type="checkbox"
        :checked="shape.output?.autoFit === true"
        :disabled="!editing"
        @change="setAutoFit(($event.target as HTMLInputElement).checked)"
      />
      {{ t('shapes.outputAutoFit') }}
    </label>
    <label v-if="shape.output?.autoFit">
      {{ t('shapes.outputMinFontSize') }}
      <input
        type="number"
        min="6"
        :max="shape.fontSize"
        :value="shape.output?.minFontSize ?? 8"
        :disabled="!editing"
        @change="setMinFontSize($event)"
      />
    </label>
  </section>
  <section class="geometry-animations">
    <strong>{{ t('shapes.inputTitle') }}</strong>
    <label class="appearance-toggle">
      <input type="checkbox" :checked="Boolean(shape.input)" :disabled="!editing || !shape.binding" @change="setInput(($event.target as HTMLInputElement).checked)" />
      {{ t('shapes.inputEnabled') }}
    </label>
    <p class="appearance-hint">{{ t('shapes.inputHint') }}</p>
    <template v-if="shape.input">
      <label>{{ t('shapes.inputMode') }}
        <select :value="shape.input.mode" :disabled="!editing" @change="updateInput({ mode: ($event.target as HTMLSelectElement).value as ShapeInput['mode'] })">
          <option value="value">{{ t('shapes.inputMode_value') }}</option>
          <option value="slider" :disabled="shape.input.valueType !== 'number'">{{ t('shapes.inputMode_slider') }}</option>
        </select>
      </label>
      <label>{{ t('shapes.inputValueType') }}
        <select :value="shape.input.valueType" :disabled="!editing" @change="updateInput({ valueType: ($event.target as HTMLSelectElement).value as ShapeInput['valueType'] })">
          <option value="number">{{ t('shapes.inputType_number') }}</option>
          <option value="boolean">{{ t('shapes.inputType_boolean') }}</option>
          <option value="string">{{ t('shapes.inputType_string') }}</option>
        </select>
      </label>
      <template v-if="shape.input.valueType === 'number'">
        <label>{{ t('shapes.inputMinimum') }}<input type="number" :value="shape.input.minimum" :disabled="!editing" @change="inputNumber('minimum', $event)" /></label>
        <label>{{ t('shapes.inputMaximum') }}<input type="number" :value="shape.input.maximum" :disabled="!editing" @change="inputNumber('maximum', $event)" /></label>
        <label>{{ t('shapes.inputStep') }}<input type="number" min="0.000001" :value="shape.input.step" :disabled="!editing" @change="inputNumber('step', $event)" /></label>
        <label>{{ t('shapes.inputSafeMinimum') }}<input type="number" :value="shape.input.safeMinimum" :disabled="!editing" @change="inputNumber('safeMinimum', $event)" /></label>
        <label>{{ t('shapes.inputSafeMaximum') }}<input type="number" :value="shape.input.safeMaximum" :disabled="!editing" @change="inputNumber('safeMaximum', $event)" /></label>
      </template>
      <template v-if="shape.input.mode === 'slider'">
        <label>{{ t('shapes.inputDirection') }}
          <select :value="shape.input.direction" :disabled="!editing" @change="updateInput({ direction: ($event.target as HTMLSelectElement).value as ShapeInput['direction'] })">
            <option value="horizontal">{{ t('shapes.inputDirection_horizontal') }}</option>
            <option value="vertical">{{ t('shapes.inputDirection_vertical') }}</option>
          </select>
        </label>
        <label>{{ t('shapes.inputTravel') }}<input type="number" min="80" max="1000" :value="shape.input.travel" :disabled="!editing" @change="inputNumber('travel', $event)" /></label>
      </template>
      <label>{{ t('shapes.inputPriority') }}<input type="number" min="0" max="255" :value="shape.input.priority" :disabled="!editing" @change="inputNumber('priority', $event)" /></label>
      <label class="appearance-toggle"><input type="checkbox" :checked="shape.input.confirm" :disabled="!editing" @change="updateInput({ confirm: ($event.target as HTMLInputElement).checked })" />{{ t('shapes.inputConfirm') }}</label>
    </template>
  </section>
  <section class="geometry-animations">
    <strong>{{ t('shapes.geometryAnimations') }}</strong>
    <p class="appearance-hint">{{ t('shapes.geometryAnimationHint') }}</p>
    <fieldset v-for="target in animationTargets" :key="target" class="geometry-animation">
      <legend>
        <label>
          <input
            type="checkbox"
            :checked="Boolean(shape.animations?.[target])"
            :disabled="!editing"
            @change="setAnimation(target, ($event.target as HTMLInputElement).checked)"
          />
          {{ t('shapes.animation_' + target) }}
        </label>
      </legend>
      <template v-if="shape.animations?.[target]">
        <label v-if="target === 'scale'">
          {{ t('shapes.scaleAxis') }}
          <select
            :value="shape.animations.scale?.axis ?? 'both'"
            :disabled="!editing"
            @change="updateScaleAxis"
          >
            <option value="both">{{ t('shapes.scaleAxis_both') }}</option>
            <option value="x">{{ t('shapes.scaleAxis_x') }}</option>
            <option value="y">{{ t('shapes.scaleAxis_y') }}</option>
          </select>
        </label>
        <label>
          {{ t('shapes.inputMin') }}
          <input
            type="number"
            step="any"
            :value="shape.animations[target]?.inputMin"
            :disabled="!editing"
            @change="updateAnimation(target, 'inputMin', $event)"
          />
        </label>
        <label>
          {{ t('shapes.inputMax') }}
          <input
            type="number"
            step="any"
            :value="shape.animations[target]?.inputMax"
            :disabled="!editing"
            @change="updateAnimation(target, 'inputMax', $event)"
          />
        </label>
        <label>
          {{ t('shapes.outputMin') }}
          <input
            type="number"
            step="any"
            :value="shape.animations[target]?.outputMin"
            :disabled="!editing"
            @change="updateAnimation(target, 'outputMin', $event)"
          />
        </label>
        <label>
          {{ t('shapes.outputMax') }}
          <input
            type="number"
            step="any"
            :value="shape.animations[target]?.outputMax"
            :disabled="!editing"
            @change="updateAnimation(target, 'outputMax', $event)"
          />
        </label>
      </template>
    </fieldset>
    <fieldset
      v-if="shape.animations?.scale || shape.animations?.rotation"
      class="geometry-animation animation-origin"
    >
      <legend>
        <label>
          <input
            type="checkbox"
            :checked="Boolean(shape.animationOrigin)"
            :disabled="!editing"
            @change="setAnimationOrigin(($event.target as HTMLInputElement).checked)"
          />
          {{ t('shapes.animationOrigin') }}
        </label>
      </legend>
      <template v-if="shape.animationOrigin">
        <label>
          {{ t('shapes.animationOriginX') }}
          <input
            type="number"
            min="0"
            max="100"
            step="1"
            :value="shape.animationOrigin.x * 100"
            :disabled="!editing"
            @change="updateAnimationOrigin('x', $event)"
          />
        </label>
        <label>
          {{ t('shapes.animationOriginY') }}
          <input
            type="number"
            min="0"
            max="100"
            step="1"
            :value="shape.animationOrigin.y * 100"
            :disabled="!editing"
            @change="updateAnimationOrigin('y', $event)"
          />
        </label>
      </template>
    </fieldset>
  </section>
</template>

<style scoped>
.appearance-rules {
  display: grid;
  gap: 8px;
  border-top: 1px solid var(--scada-track);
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
  color: var(--scada-text-dim);
  font-size: 12px;
}
.appearance-rule {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  padding: 8px;
  border: 1px solid var(--scada-track);
}
.appearance-rule > label {
  display: grid;
  gap: 4px;
}
.appearance-toggle {
  display: flex !important;
  align-items: center;
}

.shape-output {
  display: grid;
  gap: 8px;
  border-top: 1px solid var(--scada-track);
  padding-top: 10px;
}
.shape-output > label {
  display: grid;
  gap: 4px;
}
.geometry-animations {
  display: grid;
  gap: 8px;
  border-top: 1px solid var(--scada-track);
  padding-top: 10px;
}
.geometry-animation {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  margin: 0;
  padding: 8px;
  border: 1px solid var(--scada-track);
}
.geometry-animation legend {
  padding: 0 4px;
}
.geometry-animation legend label {
  display: flex;
  align-items: center;
  gap: 6px;
}
.geometry-animation > label {
  display: grid;
  gap: 4px;
}
</style>
