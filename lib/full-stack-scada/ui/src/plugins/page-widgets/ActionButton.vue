<script setup lang="ts">
import type { NodeDataRequest, SymbolNodeView } from '../../../../../canvas-kernel/ui/src/plugin/types.d.mts'

// 按钮控件：把配置化的动作/链接上抛，宿主决定执行什么，控件不自行访问网络。
const props = defineProps<{
  node: SymbolNodeView
  config: Record<string, unknown>
  data?: Record<string, unknown>
  editing?: boolean
}>()
const emit = defineEmits<{ request: [request: Omit<NodeDataRequest, 'nodeId'>] }>()

function fire() {
  const action = String(props.config.action ?? '')
  if (!action || props.editing === true) return
  // source 让工具按钮能作用于对应数据来源（例如“新增产品”）；留空则交给宿主判断。
  emit('request', {
    kind: 'action',
    params: {
      source: String(props.config.source ?? ''),
      action,
      payload: props.config.payload ?? {}
    }
  })
}
</script>

<template>
  <button
    type="button"
    class="action-button"
    :disabled="editing === true"
    :style="{ width: String(config.width ?? ''), height: String(config.height ?? '') }"
    @click="fire"
  >
    {{ String(config.text ?? '按钮') }}
  </button>
</template>

<style scoped>
.action-button {
  background: var(--scada-widget-active);
  border: 1px solid var(--scada-widget-button-border);
  border-radius: 4px;
  color: var(--scada-widget-text);
  cursor: pointer;
  display: inline-block;
  font-size: 12px;
  min-width: 56px;
  padding: 4px 10px;
}
.action-button:disabled {
  cursor: default;
  opacity: 0.85;
}
</style>
