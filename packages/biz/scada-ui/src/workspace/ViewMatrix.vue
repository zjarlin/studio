<script setup lang="ts">
import { computed, ref } from 'vue'
import { Monitor, Plus, Search, StarFilled } from '@element-plus/icons-vue'
import { CardMatrix } from '@ui-kit/components/CardMatrix'
import { ContentCard } from '@ui-kit/components/ContentCard'
import { useI18n } from '../host/i18n'
import type { ScadaView } from './view-store'
import type { ViewCommand } from './useProjectWorkspace'

const props = defineProps<{
  views: ScadaView[]
  startViewId: string
  disabled?: boolean
  canRecycle?: boolean
}>()
defineEmits<{
  open: [id: string]
  create: []
  recycle: []
  command: [command: ViewCommand, view: ScadaView]
}>()
const { t } = useI18n()
const keyword = ref('')
const filtered = computed(() => {
  const query = keyword.value.trim().toLocaleLowerCase()
  return props.views.filter((view) => view.name.toLocaleLowerCase().includes(query))
})
</script>

<template>
  <section class="view-matrix">
    <header class="view-matrix__header">
      <h2>
        {{ t('scada.views') }} <small>{{ views.length }}</small>
      </h2>
      <div class="view-matrix__tools">
        <ElInput
          v-model="keyword"
          :prefix-icon="Search"
          :placeholder="t('scada.searchViews')"
          :aria-label="t('scada.searchViews')"
          clearable
        />
        <ElButton v-if="canRecycle" :disabled="disabled" @click="$emit('recycle')">{{
          t('scada.viewRecycleShort')
        }}</ElButton>
        <ElButton type="primary" :icon="Plus" :disabled="disabled" @click="$emit('create')">{{
          t('scada.viewCreate')
        }}</ElButton>
      </div>
    </header>
    <CardMatrix v-if="filtered.length">
      <ContentCard v-for="view in filtered" :key="view.id">
        <template #preview>
          <button
            class="view-matrix__preview"
            :disabled="disabled"
            :aria-label="`${t('scada.openView')} ${view.name}`"
            @click="$emit('open', view.id)"
          >
            <Monitor />
            <span>{{ view.width }} × {{ view.height }}</span>
          </button>
        </template>
        <strong class="view-matrix__name" :title="view.name">{{ view.name }}</strong>
        <span class="view-matrix__meta">
          <template v-if="view.id === startViewId"
            ><ElIcon><StarFilled /></ElIcon> {{ t('scada.startupView') }}</template
          >
          <template v-else>{{
            t(view.editor === 'drawing' ? 'scada.toolDrawing' : 'scada.legacyView')
          }}</template>
        </span>
        <template #actions>
          <ElDropdown
            trigger="click"
            :disabled="disabled"
            @command="$emit('command', $event, view)"
          >
            <ElButton
              text
              :disabled="disabled"
              :aria-label="`${view.name} · ${t('scada.moreActions')}`"
              >{{ t('scada.moreActions') }}</ElButton
            >
            <template #dropdown>
              <ElDropdownMenu>
                <ElDropdownItem command="rename">{{ t('scada.viewRename') }}</ElDropdownItem>
                <ElDropdownItem command="duplicate" :disabled="view.editor !== 'drawing'">{{
                  t('scada.viewDuplicate')
                }}</ElDropdownItem>
                <ElDropdownItem command="startup" :disabled="view.editor !== 'drawing'">{{
                  t('scada.setStartupView')
                }}</ElDropdownItem>
                <ElDropdownItem command="delete" divided>{{
                  t('scada.viewDelete')
                }}</ElDropdownItem>
              </ElDropdownMenu>
            </template>
          </ElDropdown>
          <ElButton type="primary" plain :disabled="disabled" @click="$emit('open', view.id)">{{
            t('scada.openView')
          }}</ElButton>
        </template>
      </ContentCard>
    </CardMatrix>
    <ElEmpty v-else :description="t(keyword.trim() ? 'scada.noMatchingViews' : 'scada.noViews')" />
  </section>
</template>

<style scoped>
.view-matrix {
  flex: 1;
  min-width: 0;
  padding: 20px;
  overflow: auto;
}
.view-matrix__header,
.view-matrix__tools {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}
.view-matrix__header {
  justify-content: space-between;
  margin-bottom: 20px;
}
h2 {
  margin: 0;
  font-size: 18px;
}
h2 small {
  margin-left: 8px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  font-weight: 400;
}
.view-matrix__tools .el-input {
  width: 240px;
  max-width: 100%;
}
.view-matrix__tools .el-button {
  margin-left: 0;
}
.view-matrix__preview {
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 10px;
  width: 100%;
  height: 100%;
  border: 0;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  cursor: pointer;
}
.view-matrix__preview svg {
  width: 42px;
  height: 42px;
}
.view-matrix__preview:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: -4px;
}
.view-matrix__preview:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
.view-matrix__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
}
.view-matrix__meta {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
