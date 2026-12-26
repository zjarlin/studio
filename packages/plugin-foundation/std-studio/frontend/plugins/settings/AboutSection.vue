<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { aboutText, fetchBackendAbout, frontendAbout, sameBuild, type AboutInfo } from './about'

// 后端 /api/about 是权威底座版本：前端构建值若与之一致，说明页面资源与后端是同一次发布。
// 不一致只提示强刷，不自动刷新——避免用户刚打开设置抽屉就被打断。
const backendAbout = ref<AboutInfo | null>(null)
const backendAboutFailed = ref(false)
onMounted(async () => {
  try {
    backendAbout.value = await fetchBackendAbout()
  } catch {
    backendAboutFailed.value = true
  }
})
</script>

<template>
  <section class="settings-section">
    <h3>关于</h3>
    <div class="settings-row">
      <span>底座版本</span>
      <span class="about-value text-strong">{{ aboutText(backendAbout) }}</span>
    </div>
    <div v-if="backendAboutFailed" class="settings-row">
      <span class="about-warn text-warning">无法读取后端版本（/api/about），请确认底座已更新。</span>
    </div>
    <div v-else-if="!sameBuild(frontendAbout, backendAbout)" class="settings-row">
      <span class="about-warn text-warning">页面资源版本（{{ aboutText(frontendAbout) }}）与后端不一致，请强制刷新（Ctrl+Shift+R）。</span>
    </div>
  </section>
</template>

<style scoped>
.about-value {
  font-size: 13px;
}
.about-warn {
  font-size: 12px;
}
</style>
