<script setup lang="ts">
import { menuAccessPending } from '@/features/navigation/access'
import { t } from '@/locales'
</script>

<template>
  <!--
    菜单路由是运行期装配的（installMenuRoutes），直接打开深层地址时首帧必然先落到本兜底路由。
    此时「没有匹配路由」只说明路由还没注册，不代表页面不存在 —— 先显示加载态，
    等菜单装配完成、vue-router 重新解析出真实路由后才允许展示 404。
    否则刷新或从外部链接进入会先把「页面未找到」摆在用户面前好几秒。
  -->
  <section
    v-if="menuAccessPending"
    class="page-pending"
    aria-busy="true"
    :aria-label="t('app.pageLoading')"
  >
    <ElSkeleton animated>
      <template #template>
        <ElSkeletonItem variant="h1" style="width: 28%" />
        <ElSkeletonItem variant="text" style="width: 100%; margin-top: 18px" />
        <ElSkeletonItem variant="text" style="width: 96%" />
        <ElSkeletonItem variant="text" style="width: 88%" />
        <ElSkeletonItem variant="text" style="width: 92%; margin-top: 10px" />
        <ElSkeletonItem variant="text" style="width: 60%" />
      </template>
    </ElSkeleton>
    <p class="page-pending-hint">{{ t('app.pageLoading') }}</p>
  </section>
  <section v-else class="error-page">
    <span class="error-number">404</span>
    <h1>{{ t('error.title') }}</h1>
    <p>{{ t('error.description') }}</p>
    <RouterLink to="/"
      ><ElButton type="primary">{{ t('error.backHome') }}</ElButton></RouterLink
    >
  </section>
</template>
