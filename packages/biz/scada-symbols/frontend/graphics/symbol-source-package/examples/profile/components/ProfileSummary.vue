<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from './AppIcon.vue'
import {
  displayName,
  formatDate,
  initials,
  resolveAvatar,
  type PermissionInfo,
  type ProfileData
} from '../data/profile'

const props = defineProps<{
  profile: ProfileData
  permissions: PermissionInfo
}>()

const avatar = computed(() => resolveAvatar(props.profile.avatar))
const roleNames = computed(() =>
  props.profile.roles?.map((role) => role.name).filter(Boolean).join('、') || '未分配角色'
)
const statusText = computed(() => props.permissions.permissions.length ? '接口身份已验证' : '基础身份已登录')
const details = computed(() => [
  { icon: 'user', label: '账号', value: props.profile.username || '未设置' },
  { icon: 'phone', label: '手机', value: props.profile.mobile || '未设置' },
  { icon: 'message', label: '邮箱', value: props.profile.email || '未设置' },
  { icon: 'office', label: '部门', value: props.profile.dept?.name || '未分配' },
  // 岗位（posts）在 ProfileData 里一直有、旧个人中心页也渲染，示例图元漏了这行。
  {
    icon: 'postcard',
    label: '岗位',
    value: props.profile.posts?.map((post) => post.name).filter(Boolean).join('、') || '未分配岗位'
  },
  { icon: 'calendar', label: '加入时间', value: formatDate(props.profile.createTime) }
])
</script>

<template>
  <aside class="profile-summary" aria-label="个人资料摘要">
    <div class="profile-summary__glow" />
    <div class="profile-summary__identity">
      <div class="profile-avatar">
        <img v-if="avatar" :src="avatar" :alt="`${displayName(profile)}的头像`" />
        <span v-else>{{ initials(profile) }}</span>
        <i class="profile-avatar__online" />
      </div>
      <h2>{{ displayName(profile) }}</h2>
      <p>@{{ profile.username || 'account' }}</p>
      <span class="profile-summary__verified"><AppIcon name="check" :size="12" />{{ statusText }}</span>
    </div>

    <dl class="profile-details">
      <div v-for="item in details" :key="item.label" class="profile-detail">
        <dt><AppIcon :name="item.icon" :size="14" />{{ item.label }}</dt>
        <dd>{{ item.value }}</dd>
      </div>
    </dl>

    <div class="profile-role-block">
      <span class="profile-role-block__label">角色与范围</span>
      <strong>{{ roleNames }}</strong>
      <p>{{ permissions.permissions.length }} 项权限 · {{ permissions.menus.length }} 个可见菜单</p>
    </div>

    <div class="profile-summary__foot">
      <span>最近登录</span>
      <strong>{{ formatDate(profile.loginDate) }}</strong>
    </div>
  </aside>
</template>
