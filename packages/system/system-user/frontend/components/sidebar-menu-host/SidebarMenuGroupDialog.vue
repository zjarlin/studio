<script setup lang="ts">
import { computed } from 'vue'
import { createTranslator } from '@zjarlin/i18n/host'
import { sidebarMenuAdminMessages } from './messages'
import { useSidebarMenuGroup } from './useSidebarMenuGroup'
import type { SidebarMenuTarget } from './types'

/**
 * 「移入分组」对话框：挑一个目标目录，或者顺手新建一个再把这条挂进去。
 *
 * 为什么是弹窗而不是二级右键菜单：分组候选是后台的目录树（数量取决于租户里建了
 * 多少目录），塞进右键弹层就得自己实现滚动、层级缩进与搜索；那三件事
 * `el-tree-select` 已经做完了。这里只负责把选中值变成一条命令。
 *
 * 表单状态全在 `useSidebarMenuGroup`，本组件只渲染 —— 与 `SidebarMenuAdminLayer`
 * 同一分工：装配件接宿主，逻辑在组合式函数，纯规则在 `menu-group.mjs`。
 */
const props = defineProps<{ onSaved: () => void | Promise<void> }>()

const translate = createTranslator()
const zh = sidebarMenuAdminMessages['zh-CN'] as Record<string, string>
const tr = (key: keyof (typeof sidebarMenuAdminMessages)['zh-CN']): string =>
  translate(key, zh[key])

const {
  visible,
  loading,
  saving,
  error,
  target,
  groups,
  selected,
  creating,
  groupName,
  groupPath,
  defaultTreeProps,
  open,
  close,
  submit
} = useSidebarMenuGroup({ onSaved: () => props.onSaved() })

const treeProps = computed(() => ({ ...defaultTreeProps }))
const title = computed(() =>
  target.value
    ? `${tr('sidebarMenuAdmin.groupTitle')} · ${target.value.label}`
    : tr('sidebarMenuAdmin.groupTitle')
)

defineExpose({ open: (node: SidebarMenuTarget) => open(node) })
</script>

<template>
  <Dialog v-model="visible" :title="title" width="520px" :fullscreen="false">
    <el-form v-loading="loading" label-width="96px" @submit.prevent>
      <el-form-item :label="tr('sidebarMenuAdmin.groupTitle')">
        <el-tree-select
          v-model="selected"
          :data="groups"
          :props="treeProps"
          node-key="id"
          check-strictly
          default-expand-all
          :disabled="creating"
          class="menu-group__select"
        />
      </el-form-item>
      <el-form-item label=" ">
        <el-checkbox v-model="creating">{{ tr('sidebarMenuAdmin.groupCreate') }}</el-checkbox>
      </el-form-item>
      <template v-if="creating">
        <el-form-item :label="tr('sidebarMenuAdmin.groupName')" required>
          <el-input v-model="groupName" clearable :placeholder="tr('sidebarMenuAdmin.groupName')" />
        </el-form-item>
        <el-form-item :label="tr('sidebarMenuAdmin.groupPath')" required>
          <div class="menu-group__path">
            <el-input v-model="groupPath" clearable placeholder="maintenance" />
            <span class="menu-group__hint">{{ tr('sidebarMenuAdmin.groupPathHint') }}</span>
          </div>
        </el-form-item>
      </template>
      <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon />
    </el-form>
    <template #footer>
      <el-button :disabled="saving" @click="close">取消</el-button>
      <el-button type="primary" :loading="saving" @click="submit">确定</el-button>
    </template>
  </Dialog>
</template>

<style scoped>
.menu-group__select {
  width: 100%;
}

.menu-group__path {
  display: flex;
  flex-direction: column;
  width: 100%;
  gap: 4px;
}

.menu-group__hint {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 18px;
}
</style>
