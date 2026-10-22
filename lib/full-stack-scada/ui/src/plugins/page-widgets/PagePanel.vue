<script setup lang="ts">
// 页面控件的统一外观：深色面板、标题栏与状态提示，避免每个控件各写一套样式。
defineProps<{
  /** 控件种类钩子：供宿主与 E2E 精确定位，不参与业务逻辑。 */
  kind?: string
  title?: string
  subtitle?: string
  status?: string
  error?: string
}>()
</script>

<template>
  <section
    class="page-panel"
    :data-page-widget="kind ?? ''"
    :data-page-status="status ?? 'idle'"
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
.page-panel {
  background: var(--scada-widget-bg);
  border: 1px solid var(--scada-widget-border);
  border-radius: 6px;
  box-sizing: border-box;
  color: var(--scada-widget-text);
  display: flex;
  flex-direction: column;
  font-family: system-ui, sans-serif;
  font-size: 12px;
  height: 100%;
  overflow: hidden;
  width: 100%;
}
.page-panel__head {
  align-items: center;
  background: var(--scada-widget-head);
  border-bottom: 1px solid var(--scada-widget-border);
  display: flex;
  gap: 8px;
  justify-content: space-between;
  padding: 6px 10px;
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
  padding: 6px;
}
</style>
<style src="../../graphics/scada-theme.css" />
