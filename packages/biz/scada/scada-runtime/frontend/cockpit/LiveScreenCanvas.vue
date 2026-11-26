<script setup lang="ts">
import { scadaClient } from '@scada-host/workspace/desktop.ts'
import type { ScadaViewState } from '@scada-host/workspace/view-store.ts'
import { SCADA_SYMBOL_PLUGINS } from '@scada-widgets/workspace/symbol-plugins.ts'
import { ElAlert, ElEmpty } from 'element-plus'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import ProjectDrawing from '../project-assets/ProjectDrawing.vue'

/**
 * 驾驶舱呈现器：把「画面工作台里正在编辑的那一张画面」渲染成一整屏。
 *
 * 与发布页呈现器的差别只有一处取数：发布页读的是**发布快照**（`/pages/<code>`），
 * 这里读的是**正在编辑的图纸**（`scadaViews({ action: 'read-drawing' })`）。
 * 保留两个呈现器而不是给一个加开关，是因为它们的失败含义不同：
 * 发布页没内容 = 还没发布；这里的画面没内容 = 没有这张画面。合成一条提示就说不清了。
 *
 * 为什么值得有：画面工作台建出来的大屏，如果必须先「发布」才能上首屏，
 * 那「用画面工作台做大屏」就多了一道没人要求的仪式；预览刚调好的分区还得再点两次。
 *
 * 契约只给 `code`：这里的 `code` 就是画面资产标识（工作台 URL 的 `view=`）。
 */
defineOptions({ name: 'LiveScreenCanvas' })

const props = defineProps<{ code: string }>()

const state = shallowRef<ScadaViewState>()
const error = ref('')
const loading = ref(false)
let sequence = 0

/** 图纸 → 运行器认识的快照形状；`revision` 是运行态判断「读的是哪一版」的依据。 */
const published = computed(() => state.value)

async function load() {
  const current = ++sequence
  state.value = undefined
  error.value = ''
  if (!/^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(props.code)) {
    error.value = '画面标识不可用'
    return
  }
  loading.value = true
  try {
    const result = await scadaClient.scadaViews({ action: 'read-drawing', id: props.code })
    if (current !== sequence) return
    if (!result.document) throw new Error('画面缺少图纸文档')
    state.value = result
  } catch (cause) {
    if (current === sequence) error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    if (current === sequence) loading.value = false
  }
}

watch(() => props.code, () => void load(), { immediate: true })
onBeforeUnmount(() => {
  sequence++
})
</script>

<template>
  <div class="live-screen">
    <ElAlert v-if="error" :title="error" type="error" :closable="false" />
    <!-- `mode="run"`：首屏是给人看的，不是编辑器。设计态的调色板与属性面板会占掉半个屏。 -->
    <ProjectDrawing v-else-if="published" :key="published.viewId ?? code" :view-id="code"
      :published-state="published" :plugins="SCADA_SYMBOL_PLUGINS" mode="run" :connected="true" />
    <ElEmpty v-else-if="loading" description="正在读取画面" />
  </div>
</template>

<style scoped>
.live-screen {
  display: flex;
  height: 100%;
  min-height: 320px;
  flex: 1;
  flex-direction: column;
}

.live-screen :deep(.project-drawing) {
  flex: 1;
  min-height: 0;
}
</style>
