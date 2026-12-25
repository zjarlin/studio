<template>
  <!--
    「用户管理」列表页由 `runtime_resource: system_user` 的登记驱动：
    搜索栏（账号 / 手机号 / 状态 / 创建时间区间）、表格列、分页与权限位都来自
    元数据；部门树是页面级条件（`MetaTable` 的 `filter`），只影响列表查询。
    页面只保留登记表达不了的三类动作：
      · 新增 / 修改 / 导入 —— 用户的写侧不变量（密码摘要、账号唯一、三张关联表）
        在 `UserForm.vue` / `UserImportForm.vue` 里，内置表单由
        `option.actions` 关掉；
      · 更多（重置密码 / 分配角色）—— 独立业务端点；
      · 导出 / 批量删除 —— 走 `#toolbar` 作用域里的搜索条件与勾选行。
  -->
  <UiRow
    v-meta="{ parentName: '系统管理', name: '用户管理' }"
    :gutter="7"
  >
    <!-- 左侧部门树 -->
    <UiCol :span="4" :xs="24" class="h-1/1">
      <ContentWrap class="h-85vh">
        <DeptTree @node-click="handleDeptNodeClick" />
      </ContentWrap>
    </UiCol>
    <UiCol :span="20" :xs="24">
      <ContentWrap class="h-72vh">
        <MetaTable
          ref="tableRef"
          code="system_user"
          selection
          :filter="deptFilter"
          :column-patch="columnPatch"
        >
          <template #toolbar="{ rawSearch, selected, reload }">
            <UiButton
              v-if="$hasPermi(['system:user:create'])"
              type="primary"
              plain
              @click="openForm('create')"
            >
              <Icon icon="ep:plus" /> 新增
            </UiButton>
            <UiButton
              v-if="$hasPermi(['system:user:import'])"
              type="warning"
              plain
              @click="handleImport"
            >
              <Icon icon="ep:upload" /> 导入
            </UiButton>
            <UiButton
              v-if="$hasPermi(['system:user:export'])"
              type="success"
              plain
              :loading="exportLoading"
              @click="handleExport(rawSearch)"
            >
              <Icon icon="ep:download" /> 导出
            </UiButton>
            <UiButton
              v-if="$hasPermi(['system:user:delete'])"
              type="danger"
              plain
              :disabled="(selected as Record<string, unknown>[]).length === 0"
              @click="handleDeleteBatch(selected, reload)"
            >
              <Icon icon="ep:delete" /> 批量删除
            </UiButton>
          </template>
          <!-- 状态就地开关：与旧页面同一交互；标签仍是同一份元数据列。 -->
          <template #status="{ row }">
            <UiSwitch
              v-model="row.status"
              :active-value="ENABLE"
              :inactive-value="DISABLE"
              :disabled="!checkPermi(['system:user:update'])"
              @change="handleStatusChange(row)"
            />
          </template>
          <!--
            修改与删除常驻可见：每行都会用到。低频动作（重置密码 / 分配角色）
            收进「更多」，没有权限时整个下拉不出现。
          -->
          <template #menu-before="{ row }">
            <UiButton
              v-if="$hasPermi(['system:user:update'])"
              type="primary"
              link
              @click="openForm('update', row.id)"
            >
              <Icon icon="ep:edit" /> 修改
            </UiButton>
            <UiButton
              v-if="$hasPermi(['system:user:delete'])"
              type="danger"
              link
              @click="handleDelete(row.id)"
            >
              <Icon icon="ep:delete" /> 删除
            </UiButton>
            <UiDropdown
              v-if="$hasPermi([
                'system:user:update-password',
                'system:permission:assign-user-role',
              ])"
              @command="(command: string) => handleCommand(command, row)"
            >
              <UiButton type="primary" link>
                <Icon icon="ep:d-arrow-right" /> 更多
              </UiButton>
              <template #dropdown>
                <UiDropdownMenu>
                  <UiDropdownItem
                    v-if="checkPermi(['system:user:update-password'])"
                    command="handleResetPwd"
                  >
                    <Icon icon="ep:key" />重置密码
                  </UiDropdownItem>
                  <UiDropdownItem
                    v-if="checkPermi(['system:permission:assign-user-role'])"
                    command="handleRole"
                  >
                    <Icon icon="ep:circle-check" />分配角色
                  </UiDropdownItem>
                </UiDropdownMenu>
              </template>
            </UiDropdown>
          </template>
        </MetaTable>
      </ContentWrap>
    </UiCol>
  </UiRow>
  <!-- 用户新增/修改 -->
  <UserForm ref="formRef" @success="reload" />
  <!-- 用户导入对话框 -->
  <UserImportForm ref="importFormRef" @success="reload" />
  <!-- 分配角色 -->
  <UserAssignRoleForm ref="assignRoleFormRef" @success="reload" />
</template>
<script lang="ts" setup>
import { UiRow, UiCol, UiButton, UiSwitch, UiDropdown, UiDropdownMenu, UiDropdownItem } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import ContentWrap from '@zjarlin/ui-compose/content-wrap'
import MetaTable from '@zjarlin/runtime-crud-ui/MetaTable.vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { UserService } from '@zjarlin/system-user-ui/shared'
import type { UserVO } from '@zjarlin/system-user-ui/shared'
import { checkPermi } from '@zjarlin/ui-ports/host'
import download from '@zjarlin/ui-foundation/file/download'
import { CommonStatusEnum } from '@zjarlin/ui-foundation/enum/constants'
import UserForm from './UserForm.vue'
import UserImportForm from './UserImportForm.vue'
import UserAssignRoleForm from './UserAssignRoleForm.vue'
import DeptTree from './DeptTree.vue'
defineOptions({ name: 'SystemUser' })
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const user = useService(UserService)
const message = useMessage()
const { t } = useI18n()
const tableRef = ref<InstanceType<typeof MetaTable>>()
const reload = () => tableRef.value?.reload()
// runtime-crud 的 long 列回的是字符串，开关的取值也必须是字符串，否则 `===` 匹配不到。
const ENABLE = String(CommonStatusEnum.ENABLE)
const DISABLE = String(CommonStatusEnum.DISABLE)
/**
 * 部门树选中的范围：只进列表查询，不进新增体。
 *
 * 新增用户属于哪些部门由 `UserForm` 的 `deptIds` 决定；这里只是「现在看哪些行」。
 * 值通过 `MetaTable` 的 `filter` 交给控制器，部门子树展开在运行期 CRUD 的
 * `option.relationFilters` 里完成 —— 页面不拼 `deptId` 查询串。
 */
const selectedDeptId = ref<string | number | undefined>()
const deptFilter = computed<Record<string, unknown>>(() =>
  selectedDeptId.value === undefined ? {} : { deptId: selectedDeptId.value },
)
function handleDeptNodeClick(row: { id?: string | number } | undefined) {
  selectedDeptId.value = row?.id
}
/** 表格列口径：登记表达不了的只有「宽度/溢出提示」这类展示细节。 */
const columnPatch = {
  username: { showOverflowTooltip: true },
  nickname: { showOverflowTooltip: true },
  deptName: { showOverflowTooltip: true },
  mobile: { showOverflowTooltip: true },
}
/** 添加/修改操作 */
const formRef = ref<InstanceType<typeof UserForm>>()
/**
 * 64 位主键从后端回来是十进制字符串。
 *
 * 这里**不能** `Number(id)`：19 位雪花号过一遍 `number` 会丢精度，`get` / `delete`
 * 会指向另一行（浏览器实测：编辑弹窗打开即 `Cannot read properties of null`）。
 * `as number` 只是兼容既有契约类型；运行期保持字符串原样。
 */
const idOf = (value: unknown): number => value as number
const openForm = (type: 'create' | 'update', id?: unknown) => {
  formRef.value?.open(type, id === undefined ? undefined : idOf(id))
}
/** 状态开关：确认后走 `PUT /system/user/update-status`；取消时把开关拨回去。 */
const handleStatusChange = async (row: Record<string, unknown>) => {
  // Avue 还会用同名列插槽渲染一份行模型不完整（没有 id / username）的表格骨架；
  // 那里的开关也会发 change。没有主键/账号的一律不当作真实用户操作。
  if (row?.['id'] === undefined || row?.['id'] === null
    || typeof row?.['username'] !== 'string' || row['username'] === '') return
  const next = String(row['status'])
  if (next !== ENABLE && next !== DISABLE) return
  const text = next === ENABLE ? '启用' : '停用'
  try {
    await message.confirm('确认要"' + text + '""' + String(row['username'] ?? '') + '"用户吗?')
    await user.updateUserStatus(idOf(row['id']), Number(next))
    await reload()
  } catch {
    row['status'] = next === ENABLE ? DISABLE : ENABLE
  }
}
/** 用户导入 */
const importFormRef = ref<InstanceType<typeof UserImportForm>>()
const handleImport = () => {
  importFormRef.value?.open()
}
/** 导出按钮操作 */
const exportLoading = ref(false)
const handleExport = async (rawSearch: Record<string, unknown>) => {
  try {
    await message.exportConfirm()
    exportLoading.value = true
    // 导出端点认业务参数名（`username` / `mobile`），不是查询栏翻译后的
    // `username__like`；部门范围与列表当前选中的树节点保持一致。
    const data = await user.exportUser({ ...rawSearch, ...deptFilter.value })
    download.excel(data, '用户数据.xls')
  } catch {
    // 用户取消导出或请求失败都由 message / 传输层提示，这里只负责释放按钮。
  } finally {
    exportLoading.value = false
  }
}
/** 操作分发 */
const handleCommand = (command: string, row: Record<string, unknown>) => {
  switch (command) {
    case 'handleResetPwd':
      void handleResetPwd(row)
      break
    case 'handleRole':
      handleRole(row)
      break
    default:
      break
  }
}
/** 删除按钮操作 */
const handleDelete = async (id: unknown) => {
  try {
    await message.delConfirm()
    await user.deleteUser(idOf(id))
    message.success(t('common.delSuccess'))
    await reload()
  } catch {
    // 取消或失败由 message / 传输层提示。
  }
}
/** 批量删除：勾选行由 `MetaTable` 的 `selection` + `#toolbar` 作用域提供。 */
const handleDeleteBatch = async (
  selected: Record<string, unknown>[],
  refresh: () => Promise<void>,
) => {
  const ids = selected
    .map((row) => row['id'])
    .filter((id): id is string | number => id !== undefined && id !== null)
  if (ids.length === 0) return
  try {
    await message.delConfirm()
    await user.deleteUserList(ids.map(idOf))
    message.success(t('common.delSuccess'))
    await refresh()
  } catch {
    // 同上：取消或失败不在这里重复提示。
  }
}
/** 重置密码 */
const handleResetPwd = async (row: Record<string, unknown>) => {
  try {
    const username = String(row['username'] ?? '')
    const result = await message.prompt(
      '请输入"' + username + '"的新密码',
      t('common.reminder'),
    )
    const password = result.value
    await user.resetUserPassword(idOf(row['id']), password)
    message.success('修改成功，新密码是：' + password)
  } catch {
    // 取消或失败由 message / 传输层提示。
  }
}
/** 分配角色 */
const assignRoleFormRef = ref<InstanceType<typeof UserAssignRoleForm>>()
const handleRole = (row: Record<string, unknown>) => {
  assignRoleFormRef.value?.open(row as unknown as UserVO)
}
</script>
