<template>
  <!-- TODO 收敛个人资料页布局与表单状态。 -->
  <div class="flex">
    <UiCard class="user w-1/3" shadow="hover">
      <template #header>
        <div class="card-header">
          <span>{{ t('profile.user.title') }}</span>
        </div>
      </template>
      <ProfileUser ref="profileUserRef" />
    </UiCard>
    <UiCard class="user ml-3 w-2/3" shadow="hover">
      <div>
        <UiTabs v-model="activeName" class="profile-tabs" style="height: 400px" tab-position="top">
          <UiTabPane :label="t('profile.info.basicInfo')" name="basicInfo">
            <BasicInfo @success="handleBasicInfoSuccess" />
          </UiTabPane>
          <UiTabPane :label="t('profile.info.resetPwd')" name="resetPwd">
            <ResetPwd />
          </UiTabPane>
        </UiTabs>
      </div>
    </UiCard>
  </div>
</template>
<script lang="ts" setup>
import { UiCard, UiTabs, UiTabPane } from '@zjarlin/ui-overlay'
import BasicInfo from './components/BasicInfo.vue'
import ProfileUser from './components/ProfileUser.vue'
import ResetPwd from './components/ResetPwd.vue'

const { t } = useI18n()
defineOptions({ name: 'Profile' })
const activeName = ref('basicInfo')
const profileUserRef = ref()

// 处理基本信息更新成功
const handleBasicInfoSuccess = async () => {
  await profileUserRef.value?.refresh()
}
</script>
<style scoped>
.user {
  max-height: 960px;
  padding: 15px 20px 20px;
}

.card-header {
  display: flex;
  justify-content: center;
  align-items: center;
}

:deep(.el-card .el-card__header, .el-card .el-card__body) {
  padding: 15px !important;
}

.profile-tabs > .el-tabs__content {
  padding: 32px;
  font-weight: 600;
  color: #6b778c;
}

.el-tabs--left .el-tabs__content {
  height: 100%;
}
</style>
