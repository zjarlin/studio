<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, provide, reactive, ref, watch } from 'vue'

interface SelectOption { id: number; value: unknown; label: string; disabled: boolean; group: string }

const props = withDefaults(defineProps<{
  modelValue?: string | number | boolean | null | object
  multiple?: boolean
  filterable?: boolean
  clearable?: boolean
  collapseTags?: boolean
  collapseTagsTooltip?: boolean
  disabled?: boolean
  placeholder?: string
  size?: 'small' | 'default' | 'large'
  loading?: boolean
  loadingText?: string
  noMatchText?: string
  noDataText?: string
  remote?: boolean
  ariaLabel?: string
}>(), {
  modelValue: '', multiple: false, filterable: false, clearable: false, collapseTags: false,
  collapseTagsTooltip: false, disabled: false, placeholder: '请选择', size: 'default', loading: false,
  loadingText: '加载中', noMatchText: '无匹配数据', noDataText: '暂无数据', remote: false
})
const emit = defineEmits<{
  'update:modelValue': [value: unknown]
  change: [value: unknown]
  'remove-tag': [value: unknown]
  clear: []
  visibleChange: [visible: boolean]
}>()

const options = reactive<SelectOption[]>([])
const open = ref(false)
const filter = ref('')
const trigger = ref<HTMLElement>()
const popupStyle = ref<Record<string, string>>({})
const values = computed<unknown[]>(() => props.multiple
  ? (Array.isArray(props.modelValue) ? props.modelValue : [])
  : [props.modelValue])
const selectedSet = computed(() => new Set(values.value))
const selectedOptions = computed(() => values.value.map((value) => options.find((item) => item.value === value)).filter(Boolean) as SelectOption[])
const display = computed(() => selectedOptions.value.map((item) => item.label).join(', '))
const filtered = computed(() => {
  const keyword = filter.value.trim().toLowerCase()
  return keyword ? options.filter((item) => item.label.toLowerCase().includes(keyword)) : options
})
const groups = computed(() => {
  const result: Array<{ label: string; items: SelectOption[] }> = []
  for (const item of filtered.value) {
    let group = result.find((entry) => entry.label === item.group)
    if (!group) { group = { label: item.group, items: [] }; result.push(group) }
    group.items.push(item)
  }
  return result
})

provide('bui-select', {
  addOption(option: SelectOption) {
    const index = options.findIndex((item) => item.id === option.id)
    if (index >= 0) options.splice(index, 1, option)
    else options.push(option)
  },
  removeOption(id: number) {
    const index = options.findIndex((item) => item.id === id)
    if (index >= 0) options.splice(index, 1)
  }
})

function position() {
  const rect = trigger.value?.getBoundingClientRect()
  if (!rect) return
  const height = Math.min(280, Math.max(34, options.length * 24 + (props.filterable ? 32 : 8)))
  const below = window.innerHeight - rect.bottom > height + 8
  popupStyle.value = {
    left: `${Math.max(4, Math.min(rect.left, window.innerWidth - rect.width - 4))}px`,
    top: `${below ? rect.bottom + 3 : Math.max(4, rect.top - height - 3)}px`,
    width: `${Math.max(rect.width, 140)}px`
  }
}
function toggle() {
  if (props.disabled) return
  open.value = !open.value
  if (open.value) {
    filter.value = ''
    nextTick(() => { position(); (document.querySelector('.bui-select__filter') as HTMLInputElement | null)?.focus() })
  }
  emit('visibleChange', open.value)
}
function close() {
  if (!open.value) return
  open.value = false
  emit('visibleChange', false)
}
function choose(option: SelectOption) {
  if (option.disabled) return
  if (props.multiple) {
    const next = selectedSet.value.has(option.value)
      ? values.value.filter((value) => value !== option.value)
      : [...values.value, option.value]
    emit('update:modelValue', next)
    emit('change', next)
  } else {
    emit('update:modelValue', option.value)
    emit('change', option.value)
    close()
  }
}
function removeTag(value: unknown) {
  const next = values.value.filter((item) => item !== value)
  emit('update:modelValue', next)
  emit('change', next)
  emit('remove-tag', value)
}
function clear() {
  const next = props.multiple ? [] : ''
  emit('update:modelValue', next)
  emit('change', next)
  emit('clear')
}
function onDocumentPointer(event: PointerEvent) {
  const target = event.target as Node
  if (trigger.value?.contains(target) || (target as Element).closest?.('.bui-select__popup')) return
  close()
}
function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape') close()
  if ((event.key === 'Enter' || event.key === ' ') && event.target === trigger.value) { event.preventDefault(); toggle() }
}
watch(open, (value) => value && nextTick(position))
onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointer)
  window.addEventListener('resize', position)
  window.addEventListener('scroll', position, true)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointer)
  window.removeEventListener('resize', position)
  window.removeEventListener('scroll', position, true)
})
defineExpose({ focus: () => trigger.value?.focus(), blur: close })
</script>

<template>
  <div :class="['bui-select', 'el-select', `is-${size}`, { 'is-open': open, 'is-disabled': disabled }]">
    <button ref="trigger" type="button" class="bui-select__trigger" :disabled="disabled" :aria-label="ariaLabel"
      :aria-expanded="open" aria-haspopup="listbox" @click="toggle" @keydown="onKey">
      <span v-if="multiple && selectedOptions.length" class="bui-select__tags">
        <span v-for="option in (collapseTags ? selectedOptions.slice(0, 2) : selectedOptions)" :key="String(option.value)"
          class="bui-select__tag" :title="option.label">{{ option.label }}
          <span role="button" aria-label="移除" @click.stop="removeTag(option.value)">×</span>
        </span>
        <span v-if="collapseTags && selectedOptions.length > 2" class="bui-select__tag">+{{ selectedOptions.length - 2 }}</span>
      </span>
      <span v-else class="bui-select__value" :class="{ 'is-placeholder': !display }">{{ display || placeholder }}</span>
      <span v-if="clearable && display && !disabled" class="bui-select__tag" title="清除" @click.stop="clear">×</span>
      <span class="bui-select__chevron" />
    </button>
    <div class="bui-select__shadow"><slot /></div>
    <Teleport to="body">
      <div v-if="open" class="bui-select__popup" :style="popupStyle" role="listbox" :aria-multiselectable="multiple">
        <input v-if="filterable" v-model="filter" class="bui-select__filter" placeholder="搜索…" aria-label="搜索选项" />
        <div v-if="loading" class="bui-select__empty">{{ loadingText }}</div>
        <div v-else-if="!filtered.length" class="bui-select__empty">{{ filter ? noMatchText : noDataText }}</div>
        <template v-else>
          <template v-for="group in groups" :key="group.label || '__default__'">
            <div v-if="group.label" class="bui-select__section">{{ group.label }}</div>
            <div v-for="option in group.items" :key="option.id" :class="['bui-select__option', {
              'is-selected': selectedSet.has(option.value), 'is-disabled': option.disabled
            }]" role="option" :aria-selected="selectedSet.has(option.value)" @click="choose(option)">
              <span class="bui-select__check">{{ selectedSet.has(option.value) ? '✓' : '' }}</span>
              <span>{{ option.label }}</span>
            </div>
          </template>
        </template>
      </div>
    </Teleport>
  </div>
</template>
