<script setup lang="ts">
import { computed, getCurrentInstance, useAttrs, useSlots } from 'vue'
import { QuestionFilled } from '../icons'
import BuiTooltip from './BuiTooltip.vue'

/**
 * 标签后问号：`#help` 放 `<UiTooltip content="..."/>`（仅取文本/content 作提示负载），
 * 触发器由这里的 QuestionFilled 与 .bui-form-item__label-help 提供。
 *
 * 必填/选填：tag 有值才补标签尾缀（业务按需传入，例如「必填」或「选填」），
 * 星号仍只由 required 控制，不用星号冒充「非必填」的说明。
 *
 * 取值注意：无头层把 tag/tagType/showTag 经 UiFormItem 的 $attrs 透传下来，到了这里
 * 可能落在 props（声明过同名 prop）、attrs 或原始 vnode.props 三处之一；三处都读，
 * 否则缺省值（'' / 'optional' / true）会把真值盖掉，尾缀就永远不显示。
 */
const props = withDefaults(defineProps<{
  label?: string
  error?: string
  required?: boolean
  prop?: string
  labelWidth?: string | number
  tag?: string
  tagType?: 'required' | 'optional'
  showTag?: boolean
}>(), { label: '', error: '', required: false, tag: '', tagType: 'optional', showTag: true })

const attrs = useAttrs()
const slots = useSlots()
const instance = getCurrentInstance()
const vnodeProps = computed<Record<string, unknown>>(() => (instance?.vnode.props ?? {}) as Record<string, unknown>)

function attrText(name: string): string | undefined {
  const record = attrs as Record<string, unknown>
  const kebab = name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
  for (const key of [name, kebab]) {
    const value = record[key]
    if (typeof value === 'string' && value !== '') return value
  }
  return undefined
}

function readString(name: string): string | undefined {
  const fromProps = (props as Record<string, unknown>)[name]
  if (typeof fromProps === 'string' && fromProps !== '') return fromProps
  const fromAttrs = attrText(name)
  if (fromAttrs !== undefined) return fromAttrs
  const raw = vnodeProps.value[name]
  return typeof raw === 'string' && raw !== '' ? raw : undefined
}

const tagText = computed(() => readString('tag') ?? '')
const tagKind = computed(() => (readString('tagType') === 'required' ? 'required' : 'optional'))
const tagVisible = computed(() => {
  // 只有显式传 false 才隐藏：「false」既可能出现在 props（Vue 的 Boolean 转换结果），也可能在 attrs。
  // 关键：没传 showTag 时 props.showTag === false，所以 props 侧必须看 vnode.props 是否显式带了这个键。
  const vp = vnodeProps.value
  if ('showTag' in vp && (vp.showTag === false || vp.showTag === 'false')) return false
  const record = attrs as Record<string, unknown>
  const raw = record.showTag ?? record['show-tag']
  if (raw === false || raw === 'false') return false
  return true
})

const help = computed(() => {
  const nodes = slots.help?.() ?? []
  const content: { has: boolean; text: string } = { has: false, text: '' }
  const walk = (list: unknown[]) => {
    for (const node of list) {
      if (node == null || typeof node === 'boolean') continue
      if (Array.isArray(node)) { walk(node); continue }
      if (typeof node === 'string' || typeof node === 'number') {
        content.has = true
        content.text += String(node)
        continue
      }
      const record = node as { children?: unknown; props?: Record<string, unknown> }
      if (record.children) walk(Array.isArray(record.children) ? record.children : [record.children])
      if (record.props && typeof record.props.content === 'string' && record.props.content) {
        content.has = true
        content.text += record.props.content
      }
    }
  }
  walk(nodes)
  return content
})
</script>

<template>
  <label :class="['bui-form-item', { 'is-error': props.error, 'is-required': props.required }]">
    <span v-if="props.label || $slots.label || props.required" class="bui-form-item__label">
      <i v-if="props.required" class="bui-form-item__required" aria-hidden="true">*</i>
      <span class="bui-form-item__label-text"><slot name="label">{{ props.label }}</slot></span>
      <span v-if="tagText && tagVisible" :class="['bui-form-item__tag', `is-${tagKind}`]">{{ tagText }}</span>
      <BuiTooltip v-if="help.has" :content="help.text" class="bui-form-item__label-help">
        <QuestionFilled class="bui-form-item__help-icon" />
      </BuiTooltip>
    </span>
    <span class="bui-form-item__content"><slot /></span>
    <span v-if="props.error" class="bui-form-item__error" role="alert">{{ props.error }}</span>
  </label>
</template>
