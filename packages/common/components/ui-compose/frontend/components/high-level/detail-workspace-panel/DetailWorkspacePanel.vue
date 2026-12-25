<template>
  <component v-if="panel" :is="panel.component" ref="content" v-bind="panel.props" :key="`${owner.modelCode}:${owner.id}`" :owner="owner" :record="record" @refresh="$emit('refresh')" />
  <UiAlert v-else type="error" :closable="false" :title="`未注册详情面板：${panelKey}`" />
</template>
<script setup lang="ts">
import { UiAlert } from '@zjarlin/ui-overlay'
import { ref } from 'vue'
import { useWorkspacePanelEntry, type WorkspaceOwner } from './registry'

defineOptions({ name: 'DetailWorkspacePanel' })
const props = defineProps<{ panelKey: string; owner: WorkspaceOwner; record?: Record<string, unknown> }>()
defineEmits<{ refresh: [] }>()
const content = ref<{ beforeLeave?: () => Promise<boolean> }>()
defineExpose({ beforeLeave: async () => (await content.value?.beforeLeave?.()) !== false })
// 面板来自容器里的贡献点：装配包装上就有、卸掉就没有，组件不需要自己订阅任何注册表。
const panel = useWorkspacePanelEntry(props.panelKey)
</script>
