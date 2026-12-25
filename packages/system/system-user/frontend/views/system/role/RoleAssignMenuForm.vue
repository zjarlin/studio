<template>
    <Dialog v-model="dialogVisible" title="视图权限">
        <UiForm ref="formRef" v-loading="formLoading" :model="formData" label-width="80px">
            <UiFormItem label="角色名称">
                <UiTag>{{ formData.name }}</UiTag>
            </UiFormItem>
            <UiFormItem label="角色标识">
                <UiTag>{{ formData.code }}</UiTag>
            </UiFormItem>
            <UiFormItem label="视图权限">
                <div class="w-full">
                    <!-- 视图 ≠ 侧栏菜单：详情页等 hidden 视图不进侧栏，但同样要在这里授权。 -->
                    <UiAlert class="mb-8px" :closable="false" show-icon
                        title="这里列出全部视图（含侧栏隐藏的详情页）；侧栏是否显示由视图自身的 hidden 声明决定，不影响授权。" type="info" />
                    <UiCard class="w-full h-400px !overflow-y-scroll" shadow="never">
                        <template #header>
                            全选/全不选:
                            <UiSwitch v-model="treeNodeAll" active-text="是" inactive-text="否" inline-prompt
                                @change="handleCheckedTreeNodeAll" />
                            全部展开/折叠:
                            <UiSwitch v-model="menuExpand" active-text="展开" inactive-text="折叠" inline-prompt
                                @change="handleCheckedTreeExpand" />
                        </template>
                        <UiTree ref="treeRef" :data="menuOptions" :props="defaultTreeProps" empty-text="加载中，请稍候"
                            node-key="id" show-checkbox />
                    </UiCard>
                </div>
            </UiFormItem>
        </UiForm>
        <template #footer>
            <UiButton :disabled="formLoading" type="primary" @click="submitForm">确 定</UiButton>
            <UiButton @click="dialogVisible = false">取 消</UiButton>
        </template>
    </Dialog>
</template>
<script lang="ts" setup>
import { UiForm, UiFormItem, UiTag, UiAlert, UiCard, UiSwitch, UiTree, UiButton, type FormInstance } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import {  PermissionService, type RoleMenuFormData, MenuService } from '@zjarlin/system-user-ui/shared'
import { defaultTreeProps, listToTree } from '@zjarlin/tree-kit/shared'
import type { RoleVO } from '@zjarlin/system-user-ui/shared'
import { uniqueIds } from '@zjarlin/ui-foundation/value/id'
// 授权走本包契约（`PermissionService`），不再经 `SystemServices` 的旧聚合：
// 后者的 `permission` 成员已在 2026-11-29 移除。`menu` 仍是旧聚合成员（本批范围外）。
const menu = useService(MenuService)
const permission = useService(PermissionService)
defineOptions({ name: 'SystemRoleAssignMenuForm' })
const { t } = useI18n() // 国际化
const message = useMessage() // 消息弹窗
const dialogVisible = ref(false) // 弹窗的是否展示
const formLoading = ref(false) // 表单的加载中：1）修改时的数据加载；2）提交的按钮禁用
const formData = reactive<RoleMenuFormData>({
    id: undefined,
    name: '',
    code: '',
    menuIds: []
})
const formRef = ref<FormInstance>() // 表单 Ref
const menuOptions = ref<any[]>([]) // 菜单树形结构
const menuExpand = ref(false) // 展开/折叠
const treeRef = ref<InstanceType<typeof UiTree>>() // 菜单树组件 Ref
const treeNodeAll = ref(false) // 全选/全不选
/** 打开弹窗 */
const open = async (row: RoleVO) => {
    dialogVisible.value = true
    resetForm()
    formLoading.value = true
    try {
        // 先加载菜单并等待树组件渲染，再恢复选中状态。
        menuOptions.value = listToTree(await menu.getSimpleMenusList())
        formData.id = row.id
        formData.name = row.name
        formData.code = row.code
        formData.menuIds = await permission.listRoleMenuIds(row.id)
        await nextTick()
        // 仅恢复叶子权限，父节点的半选状态由树组件推导，避免扩大权限范围。
        const selectedLeafIds = formData.menuIds.filter(
            (menuId) => treeRef.value?.getNode(menuId)?.isLeaf
        )
        treeRef.value?.setCheckedKeys(selectedLeafIds)
    } finally {
        formLoading.value = false
    }
}
defineExpose({ open }) // 提供 open 方法，用于打开弹窗
/** 提交表单 */
const emit = defineEmits(['success']) // 定义 success 事件，用于操作成功后的回调
const submitForm = async () => {
    const roleId = formData.id
    if (roleId === undefined) {
        message.error('角色信息尚未加载，请重新打开弹窗')
        return
    }
    // 校验表单
    if (!formRef.value || !treeRef.value) {
        return
    }
    const valid = await formRef.value.validate()
    if (!valid) {
        return
    }
    // 保存选中节点和半选中的父节点。
    //
    // 树键是**编号字符串**（`system_menu.id` 是 19 位 `bigint`，`node-key` 按字符串匹配），
    // 不能按 `typeof key === 'number'` 过滤 —— 那会把每一项都丢掉，提交出去是空集合，
    // 后端 `assign-role-menu` 的语义是「全删全插」，于是保存一次就把该角色的菜单权限清空。
    const menuIds = uniqueIds([
        ...treeRef.value.getCheckedKeys(false),
        ...treeRef.value.getHalfCheckedKeys()
    ])
    // 提交请求
    formLoading.value = true
    try {
        const data = {
            roleId,
            menuIds
        }
        await permission.assignRoleMenus(data)
        message.success(t('common.updateSuccess'))
        dialogVisible.value = false
        // 发送操作成功的事件
        emit('success')
    } finally {
        formLoading.value = false
    }
}
/** 重置表单 */
const resetForm = () => {
    // 重置选项
    treeNodeAll.value = false
    menuExpand.value = false
    // 重置表单
    Object.assign(formData, {
        id: undefined,
        name: '',
        code: '',
        menuIds: []
    })
    treeRef.value?.setCheckedNodes([])
    formRef.value?.resetFields()
}
/** 全选/全不选 */
const handleCheckedTreeNodeAll = () => {
    treeRef.value?.setCheckedNodes(treeNodeAll.value ? menuOptions.value : [])
}
/** 展开/折叠全部 */
const handleCheckedTreeExpand = () => {
    const nodes = treeRef.value?.store.nodesMap ?? {}
    for (let node in nodes) {
        if (nodes[node].expanded === menuExpand.value) {
            continue
        }
        nodes[node].expanded = menuExpand.value
    }
}
</script>
