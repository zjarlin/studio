<script setup lang="ts">
import type { SymbolTemplateParameter } from './symbol-draft-types'
// 只展示参数表：名字来自模板变量，类型与默认值由用户调整，改动整体回抛给容器。
// 形状复用草稿契约里的 `SymbolTemplateParameter`，不与容器各写一份。
const props = defineProps<{ parameters: SymbolTemplateParameter[]; disabled?: boolean }>()
const emit = defineEmits<{ change: [parameters: SymbolTemplateParameter[]] }>()

function patch(name: string, key: 'type' | 'value', value: string | number | boolean) {
  emit(
    'change',
    props.parameters.map((item) => {
      if (item.name !== name) return item
      if (key === 'type') {
        const type = value as SymbolTemplateParameter['type']
        return { ...item, type, value: type === 'boolean' ? false : type === 'number' ? 0 : '' }
      }
      return { ...item, value }
    })
  )
}
</script>

<template>
  <div class="template-params">
    <p v-if="!parameters.length" class="template-params__empty">
      模板里还没有变量。写一个 <code v-pre>{{ label }}</code> 或
      <code v-pre>:fill="state"</code> 就会出现在这里。
    </p>
    <div v-for="item in parameters" :key="item.name" class="template-params__row">
      <code class="template-params__name">{{ item.name }}</code>
      <ElSelect
        :model-value="item.type"
        size="small"
        :disabled="disabled"
        class="template-params__type"
        @update:model-value="patch(item.name, 'type', $event)"
      >
        <ElOption label="数值" value="number" />
        <ElOption label="文本" value="string" />
        <ElOption label="开关" value="boolean" />
      </ElSelect>
      <ElInputNumber
        v-if="item.type === 'number'"
        :model-value="item.value as number"
        size="small"
        controls-position="right"
        :disabled="disabled"
        class="template-params__value"
        @update:model-value="patch(item.name, 'value', $event ?? 0)"
      />
      <ElSwitch
        v-else-if="item.type === 'boolean'"
        :model-value="item.value as boolean"
        size="small"
        :disabled="disabled"
        @update:model-value="patch(item.name, 'value', $event)"
      />
      <ElInput
        v-else
        :model-value="item.value as string"
        size="small"
        :disabled="disabled"
        class="template-params__value"
        @update:model-value="patch(item.name, 'value', $event)"
      />
    </div>
  </div>
</template>

<style scoped>
.template-params {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.template-params__empty {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.6;
}
.template-params__row {
  display: grid;
  grid-template-columns: minmax(64px, 1fr) 76px 96px;
  align-items: center;
  gap: 6px;
}
.template-params__name {
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.template-params__value {
  width: 96px;
}
</style>
