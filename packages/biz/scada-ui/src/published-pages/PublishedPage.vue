<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, ref, shallowRef, watch } from 'vue'
import { ElAlert, ElButton, ElEmpty } from 'element-plus'
import ProjectDrawing from '../project-assets/ProjectDrawing.vue'
import { SCADA_SYMBOL_PLUGINS } from '../workspace/symbol-plugins'
import { useI18n } from '../host/i18n'
import { canvasIdentityRevision } from '../host/identity'
import { pageViewState, readPage, type PageRelease } from './api'

const props = defineProps<{ code: string }>()
const { t } = useI18n()
const release = shallowRef<PageRelease>()
const state = computed(() => (release.value ? pageViewState(release.value) : undefined))
const error = ref('')
const loading = ref(false)
const active = ref(true)
let sequence = 0

async function load() {
  const current = ++sequence
  release.value = undefined
  error.value = ''
  loading.value = false
  if (!active.value) return
  if (!/^[a-z][a-z0-9_-]{0,63}$/.test(props.code)) {
    error.value = t('scada.pageChoose')
    return
  }
  loading.value = true
  try {
    const result = await readPage(props.code)
    pageViewState(result)
    if (current === sequence) release.value = result
  } catch (cause) {
    if (current === sequence) error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    if (current === sequence) loading.value = false
  }
}

watch([() => props.code, canvasIdentityRevision()], () => void load(), {
  immediate: true
})
// 即便菜单误开了 KeepAlive，隐藏页面也卸载运行器，停止轮询、动画和订阅。
onDeactivated(() => {
  active.value = false
  sequence++
  release.value = undefined
})
onActivated(() => {
  if (!active.value) {
    active.value = true
    void load()
  }
})
onBeforeUnmount(() => {
  sequence++
})
</script>

<template>
  <section class="published-page" :aria-busy="loading">
    <ElAlert v-if="error" :title="error" type="error" :closable="false">
      <ElButton @click="load">{{ t('scada.reload') }}</ElButton>
    </ElAlert>
    <ProjectDrawing
      v-else-if="active && release && state"
      :key="`${release.code}:${release.revision}`"
      :view-id="release.screenCode"
      :published-state="state"
      :plugins="SCADA_SYMBOL_PLUGINS"
      mode="run"
      @screen="error = t('scada.pageNavigationUnavailable')"
    />
    <ElEmpty v-else-if="loading" :description="t('scada.loading')" />
  </section>
</template>

<style scoped>
.published-page {
  height: calc(100vh - 160px);
  min-height: 400px;
  display: flex;
  flex-direction: column;
}
.published-page :deep(.project-drawing) {
  flex: 1;
  min-height: 0;
}
</style>
