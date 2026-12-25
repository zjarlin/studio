<template>
    <ContentWrap v-meta="{ parentName: '基础设施', parent: '/infra', name: '运行期资源', hidden: true }">
        <!-- 只作为运行期资源菜单的渲染组件：资源编码由菜单行（`runtimeResource`）给定，
             页面本身不提供选择器，也不在侧栏出现。 -->
        <RuntimeCrud v-if="code" :key="code" :resource="code" />
        <UiEmpty v-else description="当前菜单没有运行期资源编码" />
    </ContentWrap>
</template>
<script setup lang="ts">
import { UiEmpty } from '@zjarlin/ui-overlay'
import ContentWrap from '@zjarlin/ui-compose/content-wrap'
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import RuntimeCrud from '../../RuntimeCrud.vue'

defineOptions({ name: 'RuntimeResourcePage' })
const route = useRoute()
const code = computed(() => typeof route.meta.runtimeResource === 'string' ? route.meta.runtimeResource : '')
</script>
