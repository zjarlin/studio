<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from '@ui-kit/host'
import ProjectSelect from './ProjectSelect.vue'
import {
  loadProjects,
  projectContext,
  projectForRoute,
  requiresProject,
  selectProject
} from './context'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const required = computed(() => requiresProject(route))
const available = computed(() => projectForRoute(route))
const invalid = computed(() => Boolean(route.query.project) && !available.value)

async function reload() {
  await loadProjects(true)
  // 重试成功且链接未指定项目时，直接进入默认项目，不再停在空态。
  if (!route.query.project && required.value && projectContext.id) {
    await selectProject(router, projectContext.id)
  }
}
</script>

<template>
  <slot v-if="!required || available" />
  <section v-else class="project-context" :aria-busy="projectContext.loading">
    <h1>{{ t('scada.selectProject') }}</h1>
    <p>{{ t('scada.projectContextHint') }}</p>
    <ElAlert
      v-if="projectContext.error || invalid"
      type="error"
      :closable="false"
      :title="projectContext.error || t('scada.projectUnavailable')"
    />
    <ProjectSelect />
    <ElEmpty
      v-if="!projectContext.projects.length"
      :description="t(projectContext.loading ? 'scada.loading' : 'scada.noAccessibleProjects')"
    />
    <ElButton :loading="projectContext.loading" @click="reload">{{ t('scada.reload') }}</ElButton>
  </section>
</template>

<style scoped>
.project-context {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 20px;
  padding: 64px 24px;
}
.project-context h1 {
  font-size: 24px;
  margin: 0;
}
.project-context p {
  color: var(--el-text-color-secondary);
  margin: 0;
}
.project-context .el-alert {
  max-width: 560px;
}
</style>
