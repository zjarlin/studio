<script setup lang="ts">
import { ref, watch, watchEffect } from 'vue'
import { useRoute, useRouter, RouterLink } from 'vue-router'
import { ElButton, ElResult, ElSkeleton, ElSkeletonItem } from 'element-plus'
import {
  isRetiredPath,
  menuAccessPending,
  menuAssemblyError
} from '../../../features/navigation/access'
import { MENUS_CHANGED_EVENT } from '../../../features/navigation/events'
import { useMessage } from '../../../host'
import { useI18n } from '@zjarlin/i18n/host'

defineOptions({ name: 'RouteFallback' })

const { t } = useI18n()
const message = useMessage()

// 重试复用布局里唯一的装配入口：布局监听该事件后强制重取身份与权限。
const reload = () => window.dispatchEvent(new Event(MENUS_CHANGED_EVENT))

const route = useRoute()
const router = useRouter()

// 只重定向一次：万一回首页又被送回来（首页本身不可访问），不能无限 replace，
// 那时落到最下面的 404 兜底。地址一变就解锁，避免影响后续导航。
const redirecting = ref(false)
watch(
  () => route.fullPath,
  () => {
    redirecting.value = false
  }
)
watchEffect(() => {
  if (redirecting.value || route.path === '/' || !isRetiredPath(route.path)) return
  redirecting.value = true
  message.info(t('error.retiredRedirect'))
  void router.replace('/')
})
</script>

<template>
  <!--
    菜单路由是运行期装配的（installMenuRoutes），直接打开深层地址时首帧必然先落到本兜底路由。
    此时「没有匹配路由」只说明路由还没注册，不代表页面不存在 —— 先显示加载态，
    等菜单装配完成、vue-router 重新解析出真实路由后才允许下结论。
    否则刷新或从外部链接进入会先把「页面未找到」摆在用户面前好几秒。
  -->
  <section
    v-if="menuAccessPending || redirecting"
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
  <!--
    装配失败（后端部署重启窗口的 502、断网）：菜单为空、路由没注册，
    但这不是「页面不存在」。给错误态 + 重试，不能把服务端事故渲染成 404。
  -->
  <section v-else-if="menuAssemblyError" class="error-page error-state" role="alert">
    <ElResult icon="warning" :title="menuAssemblyError" :sub-title="t('app.navigationFailedHint')">
      <template #extra>
        <ElButton type="primary" @click="reload">{{ t('app.retryNavigation') }}</ElButton>
      </template>
    </ElResult>
  </section>
  <!--
    安全网：已装配完成、地址也不可用时上面已经把用户送回首页，正常走不到这里。
    只有回首页同样被拒绝（首页本身不可访问）才显示。
  -->
  <section v-else class="error-page">
    <span class="error-number">404</span>
    <h1>{{ t('error.title') }}</h1>
    <p>{{ t('error.description') }}</p>
    <RouterLink to="/"
      ><ElButton type="primary">{{ t('error.backHome') }}</ElButton></RouterLink
    >
  </section>
</template>
