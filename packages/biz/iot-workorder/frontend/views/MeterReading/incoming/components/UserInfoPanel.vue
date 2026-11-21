<template>
  <ContentWrap class="h-1/1">
    <el-card class="box-card">
      <template #header>
        <div class="card-header">
          <span>{{ userInfo?.username || '用户名' }}</span>
          <el-popover
            v-if="canSwitchTenant"
            placement="bottom"
            :disabled="!canSwitchTenant"
            :width="205"
            trigger="click"
          >
            <template #reference>
              <el-button type="primary" text>切换</el-button>
            </template>
            <TenantVisit v-if="canSwitchTenant" />
          </el-popover>
        </div>
      </template>
      <div class="user-main">
        <el-avatar
          :size="100"
          :src="userInfo?.avatar || 'https://cube.elemecdn.com/3/7c/3ea6beec64369c2642b92c6726f1epng.png'"
        />
        <div>{{ userInfo?.username || '用户名' }}({{ userInfo?.mobile }})</div>
        <div>{{ userInfo?.nickname }}</div>
      </div>
      <template #footer>
        <div class="user-footer">
          <div class="badge-item" v-for="(item, index) in badges" :key="index">
            <div class="circle"></div>
            <div class="text">
              <div>{{ item.name }}</div>
              <div>{{ item.value }}个</div>
            </div>
          </div>
        </div>
      </template>
    </el-card>
  </ContentWrap>
</template>

<script setup lang="ts">
import ContentWrap from '@ui-kit/components/ContentWrap/ContentWrap.vue'
// 访问租户切换器的唯一实现就是租户包的 `TenantSelect`（它自己按权限决定是否渲染），
// 不再经 `hostComponent('TenantVisit')` 那套组件注册表兜一圈 —— 那条链路在宿主里
// 从来没有注册点，取到的是渲染空 span 的占位组件。
import TenantVisit from '@zjarlin/system-tenant-ui/frontend/components/TenantSelect.vue'

defineProps<{
  userInfo: Record<string, any>
  badges: Array<{ name: string; value: number }>
  canSwitchTenant: boolean
}>()
</script>

<style scoped>
.card-header {
  height: 10px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  box-sizing: border-box;
}

.user-main {
  padding: 10px 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  box-sizing: border-box;
}

.user-main div {
  padding-bottom: 5px;
}

.user-footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  box-sizing: border-box;
}

.badge-item {
  width: 50%;
  text-align: center;
  padding: 10px;
  display: flex;
  align-items: center;
  font-size: 14px;
}

.badge-item:nth-child(1) .circle {
  background: #00d1ff;
}

.badge-item:nth-child(2) .circle {
  background: #9d9d9d;
}

.badge-item:nth-child(3) .circle {
  background: #dfb111;
}

.badge-item:nth-child(4) .circle {
  background: #e83333;
}

.circle {
  width: 10px;
  height: 10px;
  border-radius: 50%;
}

.text {
  margin-left: 10px;
}
</style>
