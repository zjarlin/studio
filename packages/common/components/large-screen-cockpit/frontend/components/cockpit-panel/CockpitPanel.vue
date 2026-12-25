<script setup lang="ts">
import { UiAlert, UiButton, UiEmpty } from '@zjarlin/ui-overlay'
import { computed } from 'vue'
import { useAll, useService } from '@zjarlin/cordis-ext/frontend/vue'
import { CockpitSelectionPort } from '../../../shared/contracts.ts'
import { resolveCockpitView } from '../../../shared/resolve.mjs'
import { CockpitCanvasContribution } from '../../canvas/contributions.ts'
import { t } from '../../i18n/index.ts'

/**
 * 整屏面板：按「当前驾驶舱」或指定的画面，渲染一个呈现器。
 *
 * 它不知道画面是什么，也不取任何数：只做四件事 —— 取出全部呈现器、决定画谁、
 * 按 `code` 交给那个呈现器、给出空态与「呈现器被卸载」的说明。
 *
 * ## 两种用法
 *
 * | 用法 | 谁决定画面 | 典型调用方 |
 * | --- | --- | --- |
 * | 首屏驾驶舱 | 用户偏好（`CockpitSelectionPort`），可在设置中心改 | 首页 |
 * | 固定画面 | 调用方的 `code` prop，偏好只用来挑呈现器 | 已发布页、预览、截图夹具 |
 *
 * 两种用法共用同一个渲染路径是有意的：以前「首页看到的画面」与「菜单点进去的画面」
 * 各有一套取数逻辑，两边逐渐长出差异，最后同一份发布页在两个入口表现不同。
 */
defineOptions({ name: 'CockpitPanel' })

const props = withDefaults(
  defineProps<{
    /** 固定画面标识；省略 = 走用户偏好（首屏驾驶舱）。 */
    code?: string
    /** 配合 `code` 指定呈现器；省略时沿用偏好里的呈现器，再回落到默认呈现器。 */
    renderer?: string
    /** 固定画面的展示名，只用于提示。 */
    title?: string
    /** 去掉内边距与最小高度，给「整页就是一张大屏」的宿主用。 */
    bare?: boolean
  }>(),
  { code: '', renderer: '', title: '', bare: false }
)

// 呈现器是**多实现目录**：插件装卸会改变它的条数，所以用 `useAll`（返回 ComputedRef）。
const canvases = useAll(CockpitCanvasContribution)
// 选择端口可能还没装配（只装本包、没装配置中心）：`reactive` 隐含 optional。
// 两层 `.value` 不是笔误：`useService(..., { reactive: true })` 返回 ComputedRef，
// 里层 `.value` 才是 `CockpitSelectionPort.value`（偏好本身）。
const selectionPort = useService(CockpitSelectionPort, { reactive: true })
const view = computed(() =>
  resolveCockpitView(
    canvases.value,
    selectionPort.value?.value,
    props.code ? { code: props.code, renderer: props.renderer, title: props.title } : undefined
  )
)

/** 偏好没内容时不必给按钮：那只会点出一个「恢复了但什么也没变」。 */
const canReset = computed(() => Boolean(selectionPort.value?.value.code))

/** 呈现器约定只收 `code`：面板不向它传容器、尺寸或主题，两个包才拆得开。 */
const code = computed(() => view.value.selection?.code ?? '')
</script>

<template>
  <section class="cockpit-panel" :class="{ 'is-bare': props.bare }" aria-live="polite">
    <UiAlert
      v-if="view.status !== 'empty' && view.missingKind"
      class="cockpit-panel-notice"
      type="warning"
      :closable="false"
      :title="t('cockpit.missingCanvas').replace('{kind}', view.missingKind)"
    />
    <!-- 呈现器自己按 code 取数与清理；面板只在「呈现器 + code」变化时重建实例。 -->
    <component
      :is="view.contribution!.component"
      v-if="view.contribution && code"
      :key="`${view.contribution.id}:${code}`"
      class="cockpit-panel-canvas"
      :code="code"
    />
    <UiEmpty v-else-if="view.status === 'empty'" :description="t('cockpit.noCanvas')">
      <p class="cockpit-panel-hint">{{ t('cockpit.noCanvasHint') }}</p>
    </UiEmpty>
    <UiEmpty v-else :description="t('cockpit.none')">
      <p class="cockpit-panel-hint">{{ t('cockpit.noneHint') }}</p>
      <UiButton type="primary" :disabled="!canReset" @click="selectionPort?.reset()">{{
        t('cockpit.reset')
      }}</UiButton>
    </UiEmpty>
  </section>
</template>

<style scoped>
.cockpit-panel {
  display: flex;
  min-height: 320px;
  flex: 1;
  flex-direction: column;
  gap: 8px;
}

/* `bare`：整块就是画面本身，不加卡片内边距，也不与内容区争高度。 */
.cockpit-panel.is-bare {
  height: 100%;
  gap: 0;
}

/* 渲染器的尺寸**由渲染器自己说**：面板只给它「可用的那份空间」，不替它决定主轴尺寸。
   所以这里是 `flex-basis: auto` 而不是 `0%` —— 后者会把子元素声明的 `height` 整个盖掉
   （flex 主轴尺寸优先看 `flex-basis`，与 `height` 无关）。真实症状：发布页在独立运行态
   （`?mode=run`）写的是 `height: 100dvh`，但它是本面板的 flex 子项，`flex-basis: 0%` 让它
   只剩内容高度 —— 1920×1080 的大屏实测只渲染出 390px 高，其余是空白，而类型检查、
   构建、单测全绿。`min-height: 0` 保留：让子元素能收缩到父容器里，而不是把父容器顶大。 */
.cockpit-panel-canvas {
  flex: 1 1 auto;
  min-height: 0;
}

.cockpit-panel-notice {
  margin-block-end: 8px;
}

.cockpit-panel-hint {
  max-width: 420px;
  margin: 0 auto;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  line-height: 1.6;
  text-align: center;
}
</style>
