<script lang="ts" setup>
import type { CodeStudioSidecarEndpoint } from '../../types/desktop'

defineOptions({ name: 'ScadaNodeRedIndex' })

const sidecar = ref<CodeStudioSidecarEndpoint | null>(null)
const loading = ref(true)
const frameKey = ref(0)

onMounted(() => {
  const endpoint = window.__codeStudioSidecars?.find((item) => item.id === 'node-red')
  if (endpoint?.origin) {
    sidecar.value = endpoint
  }
  loading.value = false
})

const editorUrl = computed(() => (sidecar.value ? `${sidecar.value.origin}${sidecar.value.route}/` : ''))

const reload = () => {
  frameKey.value += 1
}
</script>

<template>
  <ContentWrap>
    <div class="scada-node-red">
      <div class="scada-node-red__toolbar">
        <div>
          <strong>Node-RED</strong>
          <span class="scada-node-red__origin">{{ sidecar?.origin || 'sidecar 未运行' }}</span>
        </div>
        <el-button size="small" :disabled="!sidecar" @click="reload">重新加载</el-button>
      </div>
      <div v-if="sidecar" class="scada-node-red__frame">
        <iframe
          :key="frameKey"
          :src="editorUrl"
          title="Node-RED"
          referrerpolicy="no-referrer"
          allow="clipboard-read; clipboard-write"
        />
      </div>
      <el-empty v-else-if="!loading" description="当前桌面未启动 Node-RED sidecar" />
    </div>
  </ContentWrap>
</template>

<style scoped>
.scada-node-red {
  height: calc(100vh - 190px);
  display: flex;
  flex-direction: column;
}

.scada-node-red__toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 12px;
}

.scada-node-red__origin {
  margin-left: 12px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.scada-node-red__frame {
  flex: 1;
  min-height: 0;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  overflow: hidden;
  background: #fff;
}

.scada-node-red__frame iframe {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
}
</style>
