<script setup lang="ts">
// 页面控件的统一外观：深色面板、标题栏与状态提示，避免每个控件各写一套样式。
import { computed } from 'vue'

const props = defineProps<{
  /** 控件种类钩子：供宿主与 E2E 精确定位，不参与业务逻辑。 */
  kind?: string
  /**
   * 面板底色。
   *
   * 空串＝跟随主题（`--scada-widget-bg`）。平铺到画布上的页面控件各自是一块面板，
   * 每一块都会盖住「画面背景」—— 所以底色必须是**每个图元自己的**配置项，
   * 否则一旦页面由多颗图元拼成，「整张画面改背景」就永远看不见效果。
   * 填 `transparent` 即透出画面背景。
   */
  background?: string
  /** 边框：与底色同理，整页铺满时要去掉边框才能和画面背景连成一片。 */
  border?: string
  title?: string
  subtitle?: string
  status?: string
  error?: string
  /**
   * 紧凑模式：单行控件（筛选栏）用。
   * 面板的常规内边距是给「标题 + 内容」两段留的，一行控件再套 10px 就只剩半行高，
   * 输入框会被挤到裁切；紧凑模式只保留 4px 上下留白。
   */
  compact?: boolean
}>()

/**
 * 只覆盖**显式配置过**的属性。
 *
 * `undefined` 而不是空对象：不配置时 `style` 完全缺席，CSS 里的
 * `var(--scada-widget-bg)` 与 `1px solid var(--scada-widget-border)` 照常生效 ——
 * 一旦给 `background: ''`，内联样式会把主题色顶掉（空值算非法值，浏览器丢掉声明，
 * 表面上一样，但「跟随主题」就不再是「不写」而是「写了个空」）。
 */
const panelStyle = computed(() => {
  const style: Record<string, string> = {}
  const background = props.background?.trim()
  if (background) style.background = background
  const border = props.border?.trim()
  if (border) style.border = border
  return Object.keys(style).length ? style : undefined
})
</script>

<template>
  <section
    class="page-panel"
    :class="{ 'page-panel--compact': compact }"
    :data-page-widget="kind ?? ''"
    :data-page-status="status ?? 'idle'"
    :style="panelStyle"
  >
    <header v-if="title || subtitle" class="page-panel__head">
      <strong>{{ title }}</strong>
      <span v-if="subtitle">{{ subtitle }}</span>
    </header>
    <p v-if="error" class="page-panel__error" role="alert">{{ error }}</p>
    <p v-else-if="status === 'loading'" class="page-panel__hint">数据加载中…</p>
    <div class="page-panel__body">
      <slot />
    </div>
  </section>
</template>

<style scoped>
/* 布局图元内部复用同一批控件：子控件不再画一层边框，避免出现「面板套面板」的双层框。 */
.page-panel {
  border: 0;
  border-radius: 0;
}
/* 外壳对齐生成页的 ContentWrap（ElCard shadow=never，body padding 10px）：
 * 同一圈边框、同一个圆角、同一档标题字号，图元页与生成页看起来才是同一个产品。
 * 颜色仍走 --scada-widget-*，深色组态皮肤下由 scada-theme.css 的 --el-* 令牌接管。 */
.page-panel {
  background: var(--scada-widget-bg);
  border: 1px solid var(--scada-widget-border);
  border-radius: 4px;
  box-sizing: border-box;
  color: var(--scada-widget-text);
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  width: 100%;
}
.page-panel__head {
  align-items: center;
  display: flex;
  gap: 8px;
  justify-content: space-between;
  padding: 10px 10px 0;
}
.page-panel__head strong {
  font-size: 16px;
  font-weight: 700;
}
.page-panel__head span {
  color: var(--scada-widget-muted);
}
.page-panel__error {
  background: var(--scada-widget-danger-bg);
  color: var(--scada-danger);
  margin: 0;
  padding: 4px 10px;
}
.page-panel__hint {
  color: var(--scada-widget-accent);
  margin: 0;
  padding: 4px 10px;
}
.page-panel__body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 10px;
}
/* 单行控件不滚动：内容就是一整行，出滚动条说明宽度真的不够，交给内部控件让位。 */
.page-panel--compact .page-panel__body {
  align-items: center;
  display: flex;
  overflow: visible;
  padding: 6px 8px;
}
</style>
<style src="../../graphics/scada-theme.css" />
