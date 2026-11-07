<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import ScadaScriptPanel from '../../../capabilities/scada-script/ScadaScriptPanel.vue'

// 脚本语言页在组态能力菜单下：项目上下文来自 URL 的 project 参数（全局项目选择器写入），
// 没有选择时脚本仍可运行，只是沙箱里没有项目位号与函数。
const route = useRoute()
const projectId = computed(() => (typeof route.query.project === 'string' ? route.query.project : ''))
</script>

<template>
  <ScadaScriptPanel
    v-meta:id="'scada-script'"
    v-meta="{ page: true, name: '脚本管理', path: '/scada/script', parent: '/scada', group: '组态' }" :project-id="projectId" />
</template>
