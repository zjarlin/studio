<template>
  <main
    v-meta="{
      name: '我的',
      parentName: '移动端',
    }"
    class="my-page"
  >
    <header class="my-page__hero">
      <van-nav-bar title="我的" :border="false" safe-area-inset-top />

      <section class="my-page__identity" aria-label="个人资料">
        <div class="my-page__avatar" aria-hidden="true">
          <img v-if="avatar" :src="avatar" alt="" />
          <van-icon v-else name="manager-o" />
        </div>
        <div class="my-page__details">
          <strong class="my-page__name">{{ displayName }}</strong>
          <p>用户账号：{{ username }}</p>
          <p>所属部门：{{ department }}</p>
          <p>联系方式：{{ contact }}</p>
        </div>
        <!-- 「编辑资料」跳转移动端编辑页（views/mobile/edit/index.vue）。 -->
        <div class="my-page__edit" role="button" tabindex="0" @click="goEdit" @keydown.enter="goEdit">
          <span>编辑资料</span>
          <van-icon name="arrow" aria-hidden="true" />
        </div>
      </section>
    </header>

    <section class="my-page__shortcuts" aria-label="常用功能">
      <div v-for="item in shortcuts" :key="item.icon" class="my-page__shortcut">
        <van-icon :name="item.icon" aria-hidden="true" />
        <span>{{ item.label }}</span>
      </div>
    </section>

    <section class="my-page__menu" aria-label="账户设置">
      <div
        v-for="item in menuItems"
        :key="item.icon"
        class="my-page__menu-item"
        :role="item.route ? 'button' : undefined"
        :tabindex="item.route ? 0 : undefined"
        @click="goMenu(item)"
        @keydown.enter="goMenu(item)"
      >
        <van-icon :name="item.icon" class="my-page__menu-icon" aria-hidden="true" />
        <span class="my-page__menu-label">{{ item.label }}</span>
        <span v-if="item.trailing === 'unbound'" class="my-page__account-status">
          未绑定
        </span>
        <van-icon v-else-if="item.trailing === 'arrow'" name="arrow" class="my-page__arrow" aria-hidden="true" />
      </div>
    </section>

    <div class="my-page__logout-area">
      <MobileLogoutButton />
    </div>
  </main>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import MobileLogoutButton from '@ui-kit/features/account/mobile/MobileLogoutButton.vue'
import {
  MOBILE_EDIT_ROUTE,
  MOBILE_FORGOT_PASSWORD_ROUTE,
  pathOfRoute
} from '@ui-kit/host/router'
import { resolveApiFileUrl } from '@zjarlin/system-file-ui/shared'
import { resolveSystemServices } from '@ui-kit/system-services/services'
import type { ProfileVO } from '@ui-kit/system-services/system/user/profile'

const router = useRouter()
const { profile } = resolveSystemServices()

const userInfo = ref<ProfileVO | null>(null)
const displayName = computed(() => userInfo.value?.nickname || userInfo.value?.username || '—')
const username = computed(() => userInfo.value?.username || '—')
const department = computed(() => userInfo.value?.dept?.name || '—')
const contact = computed(() => userInfo.value?.mobile || userInfo.value?.email || '—')
const avatar = computed(() => resolveApiFileUrl(userInfo.value?.avatar))

onMounted(async () => {
  try {
    userInfo.value = await profile.getUserProfile()
  } catch (error) {
    console.warn('获取用户资料失败', error)
  }
})

/** 跳转移动端编辑资料页（路由名声明在 views/mobile/edit/index.vue）。 */
function goEdit() {
  const path = pathOfRoute(MOBILE_EDIT_ROUTE)
  if (path) void router.push(path)
}

/**
 * 菜单点击：声明了 `route` 的项按路由名现取已装配路径，
 * 其余项暂无落地页，点击无动作。
 */
function goMenu(item: { route?: string }) {
  if (!item.route) return
  const path = pathOfRoute(item.route)
  if (path) void router.push(path)
}

const shortcuts = [
  { icon: 'todo-list-o', label: '任务处理' },
  { icon: 'orders-o', label: '保养历史' },
  { icon: 'records', label: '上报记录' },
  { icon: 'question-o', label: '使用帮助' },
] as const

/** 菜单项：`route` 声明落地页（有则点击跳转），无落地页的项省略。 */
type MenuItem = {
  icon: string
  label: string
  trailing: 'arrow' | 'unbound' | ''
  route?: string
}

const menuItems: readonly MenuItem[] = [
  // 修改密码页：views/mobile/forgot-password/index.vue。
  { icon: 'lock', label: '修改密码', trailing: 'arrow', route: MOBILE_FORGOT_PASSWORD_ROUTE },
  // { icon: 'volume-o', label: '系统通知', trailing: 'arrow' },
  // { icon: 'chat-o', label: '意见反馈', trailing: 'arrow' },
  { icon: 'service-o', label: '联系客服', trailing: 'arrow' },
  { icon: 'user-o', label: '登录账号', trailing: 'unbound' },
  { icon: 'delete-o', label: '清除缓存', trailing: '' },
]

defineOptions({ name: 'MyPageMobile', layout: 'mobile', mobileFooter: true })
</script>

<style scoped>
.my-page {
  display: flex;
  width: 100%;
  max-width: 480px;
  min-height: 100%;
  margin-inline: auto;
  flex-direction: column;
  overflow: hidden;
  background: #f5f6f8;
  color: #333;
  font-family: var(--van-base-font, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
}

.my-page__hero {
  position: relative;
  overflow: hidden;
  padding-bottom: 48px;
  background: linear-gradient(145deg, #4d7ff0 0%, #72a1f0 70%, #9dbcf4 100%);
  color: #fff;
}

.my-page__hero::before,
.my-page__hero::after {
  position: absolute;
  z-index: 0;
  border-radius: 50%;
  background: rgb(255 255 255 / 8%);
  content: "";
  pointer-events: none;
}

.my-page__hero::before {
  top: 78px;
  right: -54px;
  width: 184px;
  height: 184px;
}

.my-page__hero::after {
  top: 164px;
  left: -56px;
  width: 136px;
  height: 136px;
}

.my-page__hero :deep(.van-nav-bar) {
  position: relative;
  z-index: 1;
  --van-nav-bar-background: transparent;
  --van-nav-bar-title-text-color: #fff;
  --van-nav-bar-title-font-size: 18px;
}

.my-page__identity {
  position: relative;
  z-index: 1;
  display: flex;
  min-width: 0;
  align-items: flex-start;
  gap: 12px;
  padding: 18px 20px 0;
}

.my-page__avatar {
  display: grid;
  width: 58px;
  height: 58px;
  flex: 0 0 58px;
  place-items: center;
  overflow: hidden;
  border: 2px solid rgb(255 255 255 / 70%);
  border-radius: 50%;
  background: #dceaff;
  color: #4c80df;
  font-size: 30px;
}

.my-page__avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.my-page__details {
  min-width: 0;
  flex: 1;
  padding-top: 1px;
}

.my-page__name {
  display: block;
  margin-bottom: 5px;
  font-size: 16px;
  font-weight: 600;
}

.my-page__details p {
  margin: 0 0 3px;
  color: rgb(255 255 255 / 85%);
  font-size: 12px;
  line-height: 1.45;
}

.my-page__edit {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 3px;
  margin-top: 30px;
  color: rgb(255 255 255 / 92%);
  font-size: 12px;
}

.my-page__shortcuts {
  display: grid;
  min-height: 82px;
  margin: -28px 20px 10px;
  padding: 12px 4px 9px;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  align-items: center;
  border-radius: 12px;
  background: #fff;
  box-shadow: 0 3px 12px rgb(42 83 145 / 8%);
  position: relative;
  z-index: 2;
}

.my-page__shortcut {
  display: flex;
  min-width: 0;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  color: #555;
  font-size: 12px;
  white-space: nowrap;
}

.my-page__shortcut :deep(.van-icon) {
  color: #5b95e7;
  font-size: 25px;
}

.my-page__menu {
  margin: 0 20px;
  padding: 2px 14px;
  border-radius: 12px;
  background: #fff;
}

.my-page__menu-item {
  display: flex;
  min-height: 56px;
  align-items: center;
  gap: 13px;
  color: #4d4d4d;
  font-size: 14px;
}

.my-page__menu-icon {
  flex: 0 0 20px;
  color: #555;
  font-size: 18px;
  text-align: center;
}

.my-page__menu-label {
  flex: 1;
}

.my-page__account-status {
  color: #666;
  font-size: 13px;
}

.my-page__arrow {
  color: #c9cdd2;
  font-size: 14px;
}

.my-page__logout-area {
  margin-top: auto;
  padding: 24px 20px max(14px, env(safe-area-inset-bottom));
}
</style>
