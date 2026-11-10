<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import HtmlSymbolStage from '../HtmlSymbolStage.vue'
import { listSymbolComponents, resolveSymbolComponent } from '../symbol-components.mjs'
import type { SymbolDraft as Draft } from './symbol-draft-types'

// 「组件」模式：图元直接用宿主注册的 Vue 组件来画。
// 资产里只保存组件键——组件源码属于应用而不是资产，所以复制图元不会带走可执行代码，
// 没有该组件的宿主（例如别人部署的旧版本）会回退到 parts，不会白屏。
const props = defineProps<{ draft: Draft; disabled?: boolean }>()
const emit = defineEmits<{ commit: [content: Record<string, unknown>] }>()

const available = computed(() => listSymbolComponents())
const selected = ref(props.draft.component ?? '')
// 切换到另一份图元时，选择框要跟随草稿，不能把上一份图元的组件键留在界面上。
watch(
  () => props.draft.component,
  (value) => {
    selected.value = value ?? ''
  }
)
const component = computed(() => resolveSymbolComponent(selected.value))
// 预览用真实的节点视图：组件按同一份 props 渲染，画布上看到的就是这里看到的样子。
const previewNode = computed(() => ({
  id: 'preview',
  symbol: props.draft.code,
  config: {},
  state: 'idle',
  label: props.draft.name,
  value: 42
}))
const missing = computed(() => Boolean(selected.value) && !component.value)

function submit() {
  if (props.disabled) return
  if (!selected.value) return
  // 复用同一份草稿落库逻辑：只发 component 键，parts 作为静态兜底原样保留。
  emit('commit', {
    category: props.draft.category,
    width: props.draft.width,
    height: props.draft.height,
    parts: props.draft.parts,
    ports: props.draft.ports,
    signals: props.draft.signals,
    component: { key: selected.value }
  })
}
</script>

<template>
  <div class="symbol-component">
    <div class="symbol-component__split">
      <section class="symbol-component__form">
        <header class="symbol-component__head">
          <span>组件图元</span>
          <span class="symbol-component__meta">{{ available.length }} 个可用组件</span>
        </header>
        <p class="symbol-component__hint">
          选择宿主已注册的 Vue 组件。组件拥有完整的响应式、动画与生命周期，
          比 HTML 快照更适合趋势图、仪表、表格这类需要持续更新的图元。
        </p>
        <label>
          组件
          <ElSelect
            v-model="selected"
            filterable
            clearable
            :disabled="disabled"
            placeholder="选择一个已注册组件"
          >
            <ElOption v-for="key in available" :key="key" :value="key" :label="key" />
          </ElSelect>
        </label>
        <p v-if="missing" role="alert" class="symbol-component__error">
          当前宿主没有注册组件 {{ selected }}，画布会回退到图元部件。
        </p>
        <p v-else-if="!available.length" class="symbol-component__error">
          当前宿主还没有注册任何组件图元。组件实现由应用提供，不在资产里保存源码。
        </p>
        <footer class="symbol-component__footer">
          <ElButton type="primary" size="small" :disabled="disabled || !selected" @click="submit">
            应用到图元
          </ElButton>
        </footer>
      </section>
      <aside class="symbol-component__side">
        <header class="symbol-component__head"><span>预览</span></header>
        <div class="symbol-component__preview">
          <component
            :is="component"
            v-if="component"
            :node="previewNode"
            :config="{}"
            :editing="false"
          />
          <HtmlSymbolStage
            v-else
            :html="'<div style=\'color:#64748b;font-size:12px;text-align:center\'>未选择组件</div>'"
            :width="draft.width"
            :height="draft.height"
          />
        </div>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.symbol-component {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.symbol-component__split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(220px, 40%);
  gap: 12px;
  height: clamp(300px, 46vh, 520px);
}
.symbol-component__form,
.symbol-component__side {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  min-height: 0;
}
.symbol-component__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}
.symbol-component__meta {
  color: var(--el-text-color-secondary);
  font-size: 11px;
  font-weight: 400;
}
.symbol-component__hint {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.6;
}
.symbol-component__error {
  margin: 0;
  color: var(--el-color-warning);
  font-size: 12px;
}
.symbol-component__footer {
  margin-top: auto;
  display: flex;
  justify-content: flex-end;
}
.symbol-component__preview {
  display: grid;
  place-items: center;
  flex: 1;
  min-height: 0;
  padding: 8px;
  overflow: hidden;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  background: #0b1218;
}
label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
}
</style>
