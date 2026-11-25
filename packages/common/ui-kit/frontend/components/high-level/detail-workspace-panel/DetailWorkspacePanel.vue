<template>
  <component v-if="panel" :is="panel.component" ref="content" v-bind="panel.props" :key="`${owner.modelCode}:${owner.id}`" :owner="owner" :record="record" @refresh="$emit('refresh')" />
  <el-alert v-else type="error" :closable="false" :title="`未注册详情面板：${panelKey}`" />
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import { resolveWorkspacePanel, type WorkspaceOwner } from './registry'

defineOptions({ name: 'DetailWorkspacePanel' })
const props = defineProps<{ panelKey: string; owner: WorkspaceOwner; record?: Record<string, unknown> }>()
defineEmits<{ refresh: [] }>()
const content = ref<{ beforeLeave?: () => Promise<boolean> }>()
defineExpose({ beforeLeave: async () => (await content.value?.beforeLeave?.()) !== false })
const panel = computed(() => resolveWorkspacePanel(props.panelKey))
</script>
