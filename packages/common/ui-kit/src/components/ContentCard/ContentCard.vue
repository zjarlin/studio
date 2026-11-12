<script setup lang="ts">
defineOptions({ name: 'ContentCard' })
defineProps<{ compact?: boolean }>()
</script>

<template>
  <article class="content-card" :class="{ 'content-card--compact': compact }">
    <div v-if="$slots.preview" class="content-card__preview">
      <slot name="preview" />
    </div>
    <div class="content-card__body"><slot /></div>
    <footer v-if="$slots.actions" class="content-card__actions">
      <slot name="actions" />
    </footer>
  </article>
</template>

<style scoped>
.content-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--el-border-color-light);
  border-radius: 12px;
  background: var(--el-bg-color);
  transition:
    border-color 160ms ease,
    box-shadow 160ms ease;
}
.content-card:hover,
.content-card:focus-within {
  border-color: var(--el-color-primary-light-5);
  box-shadow: var(--el-box-shadow-light);
}
.content-card__preview {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 144px;
  margin: 10px 10px 0;
  border-radius: 8px;
  overflow: hidden;
  background: var(--el-fill-color-light);
}
.content-card__body {
  display: grid;
  align-content: start;
  gap: 8px;
  min-width: 0;
  padding: 14px;
}
.content-card__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
  gap: 8px;
  margin-top: auto;
  padding: 10px 14px;
  border-top: 1px solid var(--el-border-color-extra-light);
}
.content-card--compact {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr) auto;
  align-items: center;
  gap: 4px;
  padding: 2px 3px;
  border-color: transparent;
  border-radius: 4px;
}
.content-card--compact .content-card__preview {
  width: 22px;
  height: 22px;
  margin: 0;
  border-radius: 3px;
}
.content-card--compact .content-card__body {
  padding: 0;
  gap: 0;
}
.content-card--compact .content-card__actions {
  padding: 0;
  border: 0;
  margin: 0;
  gap: 2px;
}
@media (prefers-reduced-motion: reduce) {
  .content-card {
    transition: none;
  }
}
</style>
