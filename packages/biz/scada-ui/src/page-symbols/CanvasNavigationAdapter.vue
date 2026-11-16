<script setup lang="ts">
import { ref } from 'vue'
import CanvasNavigation from '@scada-editor/graphics/CanvasNavigation.vue'

// 独立源码图元的输入输出适配，原组件源码与点击语义不变。
const scale = ref(1)
</script>

<template>
  <section class="navigation-adapter">
    <output aria-label="缩放倍率">{{ scale.toFixed(2) }}</output>
    <CanvasNavigation
      zoom-out-label="缩小"
      zoom-in-label="放大"
      fit-label="适应"
      :show-fit="true"
      @zoom-out="scale = Math.max(0.25, scale - 0.25)"
      @zoom-in="scale += 0.25"
      @fit="scale = 1"
    />
  </section>
</template>

<style scoped>
.navigation-adapter {
  position: relative;
  box-sizing: border-box;
  height: 100%;
  min-height: 160px;
  padding: 24px;
  background: #17233b;
  color: #f1f5ff;
  --scada-bg-float: #23456b;
  --scada-border: #639edc;
  --scada-button-text: #ffffff;
}
</style>
