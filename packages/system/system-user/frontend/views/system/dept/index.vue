<template>
  <!--
    部门管理整页由 `runtime_resource: system_dept` 的登记驱动：
    搜索（部门名称/状态）、表格列、新增/编辑表单、分页与权限位来自登记；
    树形关系由 `MetaTable` 的 `tree` 模式按 `parentId` 现场折成 children。
    页面只保留登记表达不了的：负责人下拉、上级部门树、批量删除。
  -->
  <ContentWrap v-meta="{ parentName: '系统管理', name: '部门管理' }">
    <MetaTable code="system_dept" tree tree-parent-key="parentId" :page-size="100" selection
      :column-patch="columnPatch">
      <template #toolbar="{ selected, reload }">
        <UiButton v-if="$hasPermi(['system:dept:delete'])" type="danger" plain
          :disabled="(selected as Record<string, unknown>[]).length === 0" @click="handleDeleteBatch(selected, reload)">
          批量删除
        </UiButton>
      </template>
    </MetaTable>
  </ContentWrap>
</template>
<script lang="ts" setup>
import { UiButton } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import ContentWrap from '@zjarlin/ui-compose/content-wrap'
import MetaTable from '@zjarlin/runtime-crud-ui/MetaTable.vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { DeptService, UserService } from '@zjarlin/system-user-ui/shared'
import { listToTree } from '@zjarlin/tree-kit/shared'
import type { DeptVO, UserVO } from '@zjarlin/system-user-ui/shared'
defineOptions({ name: 'SystemDept' })
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const dept = useService(DeptService)
const user = useService(UserService)
const message = useMessage()
const { t } = useI18n()
const users = ref<UserVO[]>([])
const deptTree = ref<DeptVO[]>([])
/**
 * 登记表达不了的列口径：
 * - `parentId` 在登记里是 input（库列是 long），表单要画成部门树；
 * - `leaderUserId` 要显示/选择用户昵称，而不是裸 id；
 * - 电话/邮箱只在表单里维护，列表不占宽度；
 * - `leafFlag` 由子节点维护，表单隐藏但提交 true（契约要求必填）。
 */
const columnPatch = computed(() => {
  const patch: Record<string, Record<string, unknown>> = {
    parentId: {
      hide: true,
      type: 'tree',
      dicData: deptTree.value,
      props: { label: 'name', value: 'id', children: 'children' },
      checkStrictly: true,
      clearable: true,
    },
    phone: { hide: true },
    email: { hide: true },
    leafFlag: {
      hide: true,
      addDisplay: false,
      editDisplay: false,
      viewDisplay: false,
      // 隐藏列仍参与表单初值：新建的部门下面还没有子部门，就是叶子。
      value: true,
    },
  }
  if (users.value.length > 0) {
    patch.leaderUserId = {
      type: 'select',
      clearable: true,
      dicData: users.value.map((item) => ({ label: item.nickname, value: item.id })),
    }
  }
  return patch
})
onMounted(async () => {
  const [userList, deptList] = await Promise.all([
    user.getSimpleUserList(),
    dept.getDeptList({}),
  ])
  users.value = userList
  deptTree.value = listToTree(deptList)
})
async function handleDeleteBatch(selected: Record<string, unknown>[], reload: () => Promise<void>) {
  const ids = selected
    .map((row) => row['id'])
    .filter((id): id is string | number => id !== undefined && id !== null)
  if (ids.length === 0) return
  try {
    await message.delConfirm()
    await dept.deleteDeptList(ids.map((id) => Number(id)))
    message.success(t('common.delSuccess'))
    await reload()
  } catch {
    // 取消或失败由 message / 传输层提示。
  }
}
</script>
