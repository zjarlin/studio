<script setup lang="ts">
import { computed } from 'vue'
import { ElTag } from 'element-plus'
// 字典读模型走宿主端口：包内不 import 应用壳的 `@/utils/dict`。
import { getDictOptions } from '@ui-kit/host'
import { isArray, isBoolean, isNumber, isString } from '../../../utils/is'

defineOptions({ name: 'DictTag' })

const props = withDefaults(
  defineProps<{
    type: string
    value?: string | number | boolean | Array<unknown>
    /** 字符串分隔符，仅当 value 是字符串时生效。 */
    separator?: string
    /** 每个 tag 之间的间隔。 */
    gutter?: string
  }>(),
  { value: undefined, separator: ',', gutter: '5px' }
)

const isHexColor = (color: string) => /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(color)

const valueArr = computed<string[]>(() => {
  const value = props.value
  if (isNumber(value) || isBoolean(value)) return [String(value)]
  if (isString(value)) return value.split(props.separator)
  if (isArray(value)) return value.map(String)
  return []
})

const matched = computed(() => {
  if (!props.type) return []
  // 解决自定义字典标签值为零时标签不渲染的问题
  if (props.value === undefined || props.value === null || props.value === '') return []
  const dictOptions = getDictOptions(props.type)
  return dictOptions
    .filter((dict) => valueArr.value.includes(dict.value as string))
    .map((dict) => {
      // 不修改宿主字典对象，避免一次渲染污染后续页面的颜色
      const colorType = dict.colorType + '' === 'primary' || dict.colorType + '' === 'default' ? '' : dict.colorType
      const hex = dict.cssClass && isHexColor(dict.cssClass) ? dict.cssClass : ''
      return {
        label: dict.label,
        type: (colorType || undefined) as 'primary' | 'success' | 'warning' | 'info' | 'danger' | undefined,
        color: hex,
        // 旧实现只在自定义背景色时把文字染白，cssClass 本身不当作 class 使用
        useWhiteText: Boolean(dict.cssClass)
      }
    })
})
</script>

<template>
  <div
    v-if="matched.length"
    class="dict-tag"
    :style="{ display: 'inline-flex', gap: gutter, justifyContent: 'center', alignItems: 'center' }"
  >
    <ElTag
      v-for="(dict, index) in matched"
      :key="index"
      :style="dict.useWhiteText ? 'color: #fff' : ''"
      :type="dict.type"
      :color="dict.color"
      :disable-transitions="true"
    >
      {{ dict.label }}
    </ElTag>
  </div>
</template>
