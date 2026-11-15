<script setup lang="ts">
import { computed, inject, onActivated, onBeforeUnmount, onDeactivated, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElAlert, ElButton, ElEmpty, ElMessage } from 'element-plus'
import ProjectDrawing from '../project-assets/ProjectDrawing.vue'
import { SCADA_SYMBOL_PLUGINS } from '../workspace/symbol-plugins'
import { useI18n } from '../host/i18n'
import { canvasIdentityRevision } from '../host/identity'
import { dispatchFormSubmit, formSubmitPayload } from '../workspace/form-submit'
import { pageViewState, readPage, type PageRelease } from './api'
import { homeOpenTarget } from './component-events.mjs'

const props = defineProps<{ code: string }>()
const { t } = useI18n()
const router = useRouter()
const openSettings = inject<() => void>('openSettings')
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

/**
 * 发布页面的表单提交：表单值不进发布快照，只能由宿主注入的 `formSubmit` 落到业务接口。
 * 没注入时提示一次并保留用户已填的内容，不假装提交成功。
 */
async function handleRequest(payload: unknown) {
  const releaseValue = release.value
  if (!releaseValue) return
  const form = formSubmitPayload(payload, releaseValue.screenCode)
  if (!form) return
  try {
    if (!(await dispatchFormSubmit(form))) ElMessage.warning(t('scada.formSubmitUnavailable'))
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : String(cause))
  }
}

/** 首页图元只可打开宿主的受控入口；事件内容不能直接成为导航目标。 */
function handleComponentEvent(payload: unknown) {
  if (release.value?.code !== 'home_overview') return
  const target = homeOpenTarget(payload)
  if (!target) return
  if (target === 'settings') {
    if (openSettings) openSettings()
    else ElMessage.warning(t('scada.pageNavigationUnavailable'))
    return
  }
  void router.push(target)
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
      @component-event="handleComponentEvent"
      @request="handleRequest"
      @screen="error = t('scada.pageNavigationUnavailable')"
    />
    <div v-else-if="loading" role="status" aria-live="polite">
      <ElEmpty :description="t('scada.loading')" />
    </div>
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
