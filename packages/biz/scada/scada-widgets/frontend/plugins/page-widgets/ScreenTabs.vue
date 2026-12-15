<script setup lang="ts">
import { computed, ref } from 'vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { EMBEDDED_SCREEN } from './embedded-screen.ts'
const props = defineProps<{ config: Record<string, unknown>; editing?: boolean }>()
const renderer = useService(EMBEDDED_SCREEN, { optional: true })
const tabs = computed(() => Array.isArray(props.config.tabs) ? props.config.tabs : [])
const selected = ref(0)
const index = computed(() => selected.value < tabs.value.length ? selected.value : 0)
const target = computed(() => String(tabs.value[index.value]?.screen ?? ''))
</script>
<template>
    <section class="screen-tabs">
        <nav aria-label="子画面"><button v-for="(tab, i) in tabs" :key="i" type="button"
            :aria-pressed="index === i" @click="selected = i">{{ tab.label || tab.screen || '未命名页签' }}</button></nav>
        <p v-if="!target">请在属性面板配置页签和目标画面</p>
        <p v-else-if="editing">目标画面：{{ target }}</p>
        <component v-else-if="renderer" :is="renderer" :key="index + ':' + target" :screen="target" />
        <p v-else>当前宿主无法展示子画面</p>
    </section>
</template>
<style scoped>
.screen-tabs { display: grid; grid-template-rows: auto minmax(0, 1fr); height: 100%; overflow: hidden; background: var(--scada-widget-bg); }
nav { display: flex; gap: 4px; overflow-x: auto; }
button[aria-pressed="true"] { color: var(--el-color-primary); border-bottom: 2px solid currentColor; }
</style>
