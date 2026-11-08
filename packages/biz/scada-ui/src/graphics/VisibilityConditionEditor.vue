<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { graphicsMessages } from './messages'
import type { VisibleWhen } from './runtime-state.d.mts'

// 显示条件只编辑「状态键 + 比较方式 + 比较值」三个字段，
// 真正的求值在 runtime-state.mjs；这里不重复实现比较逻辑。
const props = defineProps<{
  node: { visibleWhen?: VisibleWhen }
  editing: boolean
  update: (patch: { visibleWhen?: VisibleWhen }) => void
}>()
const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

const condition = computed(() => props.node.visibleWhen)
const operator = computed(() => condition.value?.operator ?? 'truthy')

function text(event: Event) {
  return (event.target as HTMLInputElement).value
}

function readValue(raw: string): boolean | number | string | null {
  const value = raw.trim()
  if (value === '') return null
  if (value === 'true') return true
  if (value === 'false') return false
  if (value === 'null') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : value
}

function enable() {
  if (props.editing) props.update({ visibleWhen: { key: 'visible', operator: 'truthy' } })
}

function patch(next: Partial<VisibleWhen>) {
  if (!props.editing || !condition.value) return
  const merged = { ...condition.value, ...next } as VisibleWhen
  // 真值判断不接受比较值；切换方式时一并清掉，避免留下互相矛盾的字段。
  if (merged.operator === 'truthy' || merged.operator === 'falsy') delete merged.value
  else if (merged.value === undefined) merged.value = true
  props.update({ visibleWhen: merged })
}

function clear() {
  if (props.editing) props.update({ visibleWhen: undefined })
}

function setValue(event: Event) {
  patch({ value: readValue(text(event)) })
}

function setOperator(event: Event) {
  patch({ operator: text(event) as VisibleWhen['operator'] })
}
</script>

<template>
  <section class="visibility-condition">
    <div class="visibility-condition__heading">
      <strong>{{ t('visibility') }}</strong>
      <button v-if="!condition" type="button" :disabled="!editing" @click="enable">
        {{ t('addEvent') }}
      </button>
      <button v-else type="button" class="danger" :disabled="!editing" @click="clear">
        {{ t('visibilityClear') }}
      </button>
    </div>
    <p v-if="!condition" class="visibility-condition__hint">{{ t('visibilityHint') }}</p>
    <template v-else>
      <label class="visibility-condition__row">
        {{ t('visibilityKey') }}
        <input
          :value="condition.key"
          :disabled="!editing"
          maxlength="64"
          :aria-label="t('visibilityKey')"
          @change="patch({ key: text($event) })"
        />
      </label>
      <label class="visibility-condition__row">
        {{ t('visibilityOperator') }}
        <select
          :value="operator"
          :disabled="!editing"
          :aria-label="t('visibilityOperator')"
          @change="setOperator"
        >
          <option value="truthy">真值</option>
          <option value="falsy">假值</option>
          <option value="eq">等于</option>
          <option value="ne">不等于</option>
          <option value="gt">大于</option>
          <option value="gte">大于等于</option>
          <option value="lt">小于</option>
          <option value="lte">小于等于</option>
        </select>
      </label>
      <label v-if="operator !== 'truthy' && operator !== 'falsy'" class="visibility-condition__row">
        {{ t('visibilityValue') }}
        <input
          :value="condition.value === null ? 'null' : String(condition.value ?? '')"
          :disabled="!editing"
          :aria-label="t('visibilityValue')"
          @change="setValue"
        />
      </label>
    </template>
  </section>
</template>

<style scoped>
.visibility-condition {
  display: grid;
  gap: 4px;
  padding: 6px 0;
  border-top: 1px solid var(--el-border-color-lighter);
}
.visibility-condition__heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.visibility-condition__hint {
  margin: 0;
  font-size: 11px;
  color: var(--el-text-color-secondary);
}
.visibility-condition__row {
  display: grid;
  grid-template-columns: 88px minmax(0, 1fr);
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.visibility-condition__row input,
.visibility-condition__row select {
  min-width: 0;
}
.visibility-condition .danger {
  color: var(--el-color-danger);
}
</style>
