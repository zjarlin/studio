<script setup lang="ts">
import { useRouter } from 'vue-router'
// 局部词条走 vue-i18n 的 local scope：本包自带的「项目管理」不必再抄进宿主 locales，
// 缺失的 `scada.*` 键会自动回落到宿主的全局词条。
import { useI18n } from 'vue-i18n'
import { Icon } from '@ui-kit/components/Icon'
import { loadProjects, PROJECT_MANAGEMENT_ROUTE, projectContext, selectProject } from './context'
import { projectMessages } from './messages'

withDefaults(defineProps<{ disabled?: boolean }>(), { disabled: false })

const router = useRouter()
const { t } = useI18n({ useScope: 'local', messages: projectMessages })
</script>

<template>
  <div class="platform-project-tools">
    <ElSelect
      :model-value="projectContext.id || undefined"
      :placeholder="t('scada.selectProject')"
      :aria-label="t('scada.currentProject')"
      :loading="projectContext.loading"
      :disabled="disabled"
      filterable
      class="platform-project-select"
      @change="selectProject(router, $event)"
      @visible-change="$event && loadProjects(true)"
    >
      <ElOption
        v-for="project in projectContext.projects"
        :key="project.id"
        :label="project.name"
        :value="project.id"
      />
    </ElSelect>
    <ElTooltip v-if="router.hasRoute(PROJECT_MANAGEMENT_ROUTE)" :content="t('manageProjects')">
      <RouterLink
        :to="{
          name: PROJECT_MANAGEMENT_ROUTE,
          query: projectContext.id ? { project: projectContext.id } : {}
        }"
        class="project-management-link custom-hover"
        :aria-label="t('manageProjects')"
      >
        <Icon icon="ep:folder-opened" :size="20" />
      </RouterLink>
    </ElTooltip>
  </div>
</template>

<style scoped>
.platform-project-tools {
  display: flex;
  align-items: center;
  gap: 4px;
}
.platform-project-select {
  width: 200px;
}
.project-management-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 4px;
  color: var(--el-text-color-primary);
}
.project-management-link:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}
@media (max-width: 680px) {
  .platform-project-select {
    width: 132px;
  }
}
</style>
