<script setup lang="ts">
import AppIcon from './AppIcon.vue'
import type { WorkspaceTip } from '../data/home-content'

defineProps<{ tips: WorkspaceTip[] }>()
</script>

<template>
  <footer class="workspace-tips">
    <div class="workspace-tips__heading">
      <span class="workspace-tips__mark"><AppIcon name="layers" :size="14" /></span>
      <strong>从这里开始</strong>
      <span class="workspace-tips__hint">三项常用操作</span>
    </div>
    <div class="workspace-tips__grid">
      <article v-for="tip in tips" :key="tip.title" class="workspace-tip">
        <h3>{{ tip.title }}</h3>
        <p>{{ tip.description }}</p>
      </article>
    </div>
  </footer>
</template>

<style scoped>
.workspace-tips {
  padding: 13px 16px 14px;
  border: 1px solid #e1e9f4;
  border-radius: 12px;
  background: #fff;
}

.workspace-tips__heading {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 11px;
  color: #17233a;
  font-size: 12px;
}

.workspace-tips__mark {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 7px;
  background: #eef4fe;
  color: #3b82f6;
}

.workspace-tips__hint {
  margin-left: auto;
  color: #93a2b8;
  font-size: 10px;
}

.workspace-tips__grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
}

.workspace-tip h3 {
  margin: 0 0 4px;
  color: #22314c;
  font-size: 11.5px;
  font-weight: 620;
}

.workspace-tip p {
  margin: 0;
  color: #76859d;
  font-size: 10.5px;
  line-height: 1.65;
}

@media (max-width: 480px) {
  .workspace-tips {
    display: none;
  }
}
</style>
