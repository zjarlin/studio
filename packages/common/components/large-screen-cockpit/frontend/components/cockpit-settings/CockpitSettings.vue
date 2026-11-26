<script setup lang="ts">
import { ElAlert, ElButton, ElEmpty, ElMessage, ElOption, ElSelect } from 'element-plus'
import { computed, onMounted, ref, watch } from 'vue'
import { useAll, useService } from '@zjarlin/cordis-ext/frontend/vue'
import type { CockpitOption } from '../../../shared/contracts.ts'
import { CockpitSelectionPort } from '../../../shared/contracts.ts'
import { selectionOf } from '../../../shared/normalize.mjs'
import { CockpitCanvasContribution } from '../../canvas/contributions.ts'
import { t } from '../../i18n/index.ts'

/**
 * 设置中心的「驾驶舱」页签。
 *
 * 只做三件事：列出各呈现器自报的可选画面、写偏好、恢复默认。
 * 它不判断「哪一份画面更好」——那是呈现器的知识，见 `CockpitCanvasContribution.options()`。
 */
defineOptions({ name: 'CockpitSettings' })

/** 一个下拉项：呈现器 + 它自报的可选画面。 */
interface Choice extends CockpitOption {
  readonly kind: string
  readonly key: string
}

const canvases = useAll(CockpitCanvasContribution)
// `reactive` 隐含 optional：端口由 `./di` 提供，宿主漏装时页面显示空态而不是崩掉。
const selection = useService(CockpitSelectionPort, { reactive: true })
const model = ref('')
const choices = ref<readonly Choice[]>([])
const loading = ref(false)
const error = ref('')
// 每次 `refresh()` 递增；回包时比对，避免慢请求覆盖新一轮结果。
let sequence = 0

const current = computed(() => selectionOf(selection.value?.value))

/** 多个呈现器并存时标签要带来源，否则两份同名画面在下拉里分不出来。 */
function optionsOf() {
  return canvases.value.map((canvas) => ({ canvas }))
}

async function refresh() {
  const operation = ++sequence
  if (!canvases.value.length) {
    choices.value = []
    error.value = ''
    loading.value = false
    return
  }
  loading.value = true
  error.value = ''
  const collected: Choice[] = []
  const failures: string[] = []
  for (const { canvas } of optionsOf()) {
    try {
      const items = await canvas.options()
      for (const item of items) {
        collected.push({ ...item, kind: canvas.id, key: `${canvas.id}:${item.code}` })
      }
    } catch (cause) {
      // 一个呈现器读不到列表不影响其它呈现器：面板列出能读的那些，并把原因说清楚。
      failures.push(`${canvas.title}：${cause instanceof Error ? cause.message : String(cause)}`)
    }
  }
  if (operation !== sequence) return
  choices.value = collected
  error.value = failures.join('；')
  loading.value = false
}

function select(key: string) {
  const target = choices.value.find((item) => item.key === key)
  const port = selection.value
  if (!target || !port) return
  port.select({ kind: target.kind, code: target.code, title: target.title })
  ElMessage.success(t('cockpit.selected').replace('{title}', target.title))
}

function reset() {
  selection.value?.reset()
  model.value = ''
  ElMessage.success(t('cockpit.resetting'))
}

// 偏好被别处改掉（画面工作台的「设为驾驶舱」）时同步下拉显示。
watch(
  current,
  (value) => {
    model.value = value ? `${value.kind}:${value.code}` : ''
  },
  { immediate: true }
)
// 呈现器集合变化（插件装卸）时重取列表：卸载掉的呈现器的可选项不该继续留在下拉里。
watch(
  () => canvases.value.map((canvas) => canvas.id).join(','),
  () => void refresh()
)
onMounted(() => void refresh())
</script>

<template>
  <section class="cockpit-settings">
    <p class="cockpit-settings-description">{{ t('cockpit.settingsDescription') }}</p>
    <p class="cockpit-settings-current">
      <span class="cockpit-settings-label">{{ t('cockpit.current') }}</span>
      <span v-if="current">{{ current.title }}</span>
      <span v-else class="cockpit-settings-empty">{{ t('cockpit.none') }}</span>
    </p>
    <ElAlert v-if="error" :title="t('cockpit.loadFailed').replace('{reason}', error)" type="warning"
      :closable="false" />
    <ElSelect v-model="model" class="cockpit-settings-select" :aria-label="t('cockpit.current')"
      :loading="loading" :placeholder="t('cockpit.loading')" @change="select">
      <ElOption v-for="item in choices" :key="item.key" :label="item.title" :value="item.key" />
    </ElSelect>
    <ElEmpty v-if="!loading && !choices.length && !error" :description="t('cockpit.empty')" />
    <div class="cockpit-settings-actions">
      <ElButton :disabled="!current" @click="reset">{{ t('cockpit.reset') }}</ElButton>
      <ElButton :disabled="loading" :loading="loading" @click="refresh">{{ t('cockpit.reload') }}</ElButton>
    </div>
  </section>
</template>

<style scoped>
.cockpit-settings {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.cockpit-settings-description {
  margin: 0;
  color: var(--el-text-color-regular);
  font-size: 13px;
  line-height: 1.6;
}

.cockpit-settings-current {
  display: flex;
  gap: 8px;
  margin: 0;
  font-size: 14px;
}

.cockpit-settings-label {
  color: var(--el-text-color-secondary);
}

.cockpit-settings-empty {
  color: var(--el-text-color-placeholder);
}

.cockpit-settings-select {
  width: 100%;
}

.cockpit-settings-actions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
}
</style>
