/**
 * 契约元数据驱动的独立表单（不渲染表格）：`MetadataForm.vue` 的无头版本。
 *
 * 列结构由 `formTableOptionOf` 从后端投影的 option 收出来，控件全部用
 * `@zjarlin/ui-overlay`（皮肤可切 Element Plus / Blender），不 import Avue。
 *
 * - `mode` 决定 `addDisplay` / `editDisplay` 与 `addDisabled` / `editDisabled` 哪一位生效；
 * - `columnPatch` 按列 `prop` 叠加（`dicData` / `multiple` / `type` / `disabled`）；
 * - `hiddenColumns` 整列摘掉，不参与渲染；
 * - `#<prop>` 插槽整列替换（树 / 富文本 / 图标选择器）；
 * - `validate()` 校验必填，`clearValidate()` 只清错误提示。
 */
<script setup lang="ts">
import {
  UiForm, UiFormItem, UiInput, UiInputNumber, UiSelect, UiOption, UiRadioGroup, UiRadio,
  UiSwitch, UiDatePicker,
} from '@zjarlin/ui-overlay'
import { computed, reactive, useSlots } from 'vue'
import { formTableOptionOf } from './form-option.mjs'

const props = withDefaults(defineProps<{
  /** 后端契约投影出来的 option（`/system/contract/form-option` 的 `option`）。 */
  option: Record<string, unknown>
  modelValue: Record<string, unknown>
  mode: 'create' | 'update'
  loading?: boolean
  /** 按列 `prop` 叠加的列配置（`dicData` / `multiple` / `type` / `disabled` …）。 */
  columnPatch?: Record<string, Record<string, unknown>>
  /** 按 `prop` 的显隐覆盖：值为 `false` 时该列整列隐藏。 */
  hiddenColumns?: readonly string[]
}>(), {
  loading: false,
  columnPatch: () => ({}),
  hiddenColumns: () => [],
})

const emit = defineEmits<{
  'update:modelValue': [value: Record<string, unknown>]
}>()

const slots = useSlots()

/** 契约投影 + 调用方的列级叠加：深拷贝后再改，入参一个字节都不动。 */
const columns = computed(() => {
  const table = formTableOptionOf(props.option, props.mode) as {
    column?: Record<string, unknown>[]
  }
  const hidden = new Set(props.hiddenColumns)
  let list = Array.isArray(table.column) ? table.column : []
  if (hidden.size > 0) list = list.filter((item) => !hidden.has(String(item['prop'] ?? '')))
  const patch = props.columnPatch
  if (Object.keys(patch).length === 0) return list
  return list.map((item) => {
    const extra = patch[String(item['prop'] ?? '')]
    return extra === undefined ? item : { ...item, ...extra }
  })
})

/** 列当前的只读位：`view` 一律只读；`boxType` 决定 create / update 用哪一位。 */
function disabledOf(column: Record<string, unknown>): boolean {
  if (props.mode === 'update' && column.editDisabled === true) return true
  if (props.mode === 'create' && column.addDisabled === true) return true
  return column.disabled === true
}

/** 列控件类型：`type` 收窄到无头组件认识的几种，未知一律文本输入。 */
function controlOf(column: Record<string, unknown>): string {
  switch (column.type) {
    case 'select':
    case 'cascader':
    case 'tree':
      return 'select'
    case 'radio':
    case 'radio-group':
      return 'radio'
    case 'switch':
      return 'switch'
    case 'number':
    case 'input-number':
      return 'number'
    case 'textarea':
      return 'textarea'
    case 'date':
    case 'datetime':
    case 'daterange':
    case 'monthrange':
      return 'date'
    default:
      return 'input'
  }
}

function optionsOf(column: Record<string, unknown>): Record<string, unknown>[] {
  return Array.isArray(column.dicData) ? (column.dicData as Record<string, unknown>[]) : []
}

function requiredOf(column: Record<string, unknown>): boolean {
  if (column.required === true) return true
  const rules = column.rules
  if (!Array.isArray(rules)) return false
  return rules.some((rule) => rule && (rule as Record<string, unknown>).required === true)
}

function requiredMessageOf(column: Record<string, unknown>): string {
  if (typeof column.requiredMessage === 'string' && column.requiredMessage !== '') return column.requiredMessage
  const rules = Array.isArray(column.rules) ? (column.rules as Record<string, unknown>[]) : []
  const hit = rules.find((rule) => rule && rule.required === true && typeof rule.message === 'string')
  return hit ? String(hit.message) : `${String(column.label ?? column.prop)} 必填`
}

function writeValue(prop: string, value: unknown) {
  emit('update:modelValue', { ...props.modelValue, [prop]: value })
}

/** 表单错误：`prop -> 提示`；只清不重置字段值。 */
const errors = reactive<Record<string, string>>({})

defineExpose({
  async validate(): Promise<boolean> {
    for (const key of Object.keys(errors)) delete errors[key]
    for (const column of columns.value) {
      if (!requiredOf(column)) continue
      const prop = String(column.prop ?? '')
      const value = props.modelValue[prop]
      const empty = value === undefined || value === null || value === ''
        || (Array.isArray(value) && value.length === 0)
      if (empty) errors[prop] = requiredMessageOf(column)
    }
    return Object.keys(errors).length === 0
  },
  clearValidate(): void {
    for (const key of Object.keys(errors)) delete errors[key]
  },
})
</script>

<template>
  <UiForm :disabled="loading" class="w-full metadata-form">
    <UiFormItem v-for="column in columns" :key="String(column.prop)" :label="String(column.label ?? column.prop)"
      :required="requiredOf(column)" :error="errors[String(column.prop)]">
      <slot v-if="$slots[String(column.prop)]" :name="String(column.prop)" :value="modelValue[String(column.prop)]"
        :model="modelValue" :row="modelValue" :column="column" :disabled="disabledOf(column)">
        {{ modelValue[String(column.prop)] }}
      </slot>
      <template v-else>
        <UiSwitch v-if="controlOf(column) === 'switch'" :model-value="modelValue[String(column.prop)] === true"
          :disabled="disabledOf(column)" @update:model-value="(value: boolean) => writeValue(String(column.prop), value)" />
        <UiRadioGroup v-else-if="controlOf(column) === 'radio'" :model-value="modelValue[String(column.prop)]"
          :disabled="disabledOf(column)" @update:model-value="(value: unknown) => writeValue(String(column.prop), value)">
          <UiRadio v-for="item in optionsOf(column)" :key="String(item.value)" :value="item.value">
            {{ String(item.label ?? item.value) }}
          </UiRadio>
        </UiRadioGroup>
        <UiSelect v-else-if="controlOf(column) === 'select'" :model-value="modelValue[String(column.prop)]"
          :multiple="column.multiple === true" clearable :disabled="disabledOf(column)"
          @update:model-value="(value: unknown) => writeValue(String(column.prop), value)">
          <UiOption v-for="item in optionsOf(column)" :key="String(item.value)"
            :label="String(item.label ?? item.value)" :value="item.value" />
        </UiSelect>
        <UiDatePicker v-else-if="controlOf(column) === 'date'" :model-value="modelValue[String(column.prop)]"
          :type="column.type === 'daterange' ? 'daterange' : column.type === 'monthrange' ? 'monthrange' : column.type === 'datetime' ? 'datetime' : 'date'"
          value-format="YYYY-MM-DD HH:mm:ss" :disabled="disabledOf(column)"
          @update:model-value="(value: unknown) => writeValue(String(column.prop), value)" />
        <UiInputNumber v-else-if="controlOf(column) === 'number'" :model-value="modelValue[String(column.prop)] as number | undefined"
          :disabled="disabledOf(column)" @update:model-value="(value: number | undefined) => writeValue(String(column.prop), value)" />
        <UiInput v-else-if="controlOf(column) === 'textarea'" :model-value="String(modelValue[String(column.prop)] ?? '')"
          type="textarea" :rows="Number(column.minRows ?? 3)" :disabled="disabledOf(column)"
          @update:model-value="(value: string) => writeValue(String(column.prop), value)" />
        <UiInput v-else :model-value="String(modelValue[String(column.prop)] ?? '')"
          :disabled="disabledOf(column)" clearable
          @update:model-value="(value: string) => writeValue(String(column.prop), value)" />
      </template>
    </UiFormItem>
  </UiForm>
</template>
