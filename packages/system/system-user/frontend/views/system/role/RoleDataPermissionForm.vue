<template>
    <Dialog v-model="dialogVisible" title="数据权限" width="800">
        <UiForm ref="formRef" v-loading="formLoading" :model="formData" label-width="80px">
            <UiFormItem label="角色名称">
                <UiTag>{{ formData.name }}</UiTag>
            </UiFormItem>
            <UiFormItem label="角色标识">
                <UiTag>{{ formData.code }}</UiTag>
            </UiFormItem>
            <UiFormItem label="权限范围">
                <UiSelect v-model="formData.dataScope">
                    <UiOption v-for="item in getIntDictOptions(DICT_TYPE.SYSTEM_DATA_SCOPE)" :key="item.value"
                        :label="item.label" :value="item.value" />
                </UiSelect>
            </UiFormItem>
        </UiForm>
        <UiFormItem v-if="formData.dataScope === SystemDataScopeEnum.DEPT_CUSTOM" label="部门范围" label-width="80px">
            <UiCard class="w-full h-400px !overflow-y-scroll" shadow="never">
                <template #header>
                    全选/全不选:
                    <UiSwitch v-model="treeNodeAll" active-text="是" inactive-text="否" inline-prompt
                        @change="handleCheckedTreeNodeAll()" />
                    全部展开/折叠:
                    <UiSwitch v-model="deptExpand" active-text="展开" inactive-text="折叠" inline-prompt
                        @change="handleCheckedTreeExpand" />
                    父子联动(选中父节点，自动选择子节点):
                    <UiSwitch v-model="checkStrictly" active-text="是" inactive-text="否" inline-prompt />
                </template>
                <UiTree ref="treeRef" :check-strictly="!checkStrictly" :data="deptOptions" :props="defaultTreeProps"
                    default-expand-all empty-text="加载中，请稍后" node-key="id" show-checkbox />
            </UiCard>
        </UiFormItem>
        <template #footer>
            <UiButton :disabled="formLoading" type="primary" @click="submitForm">确 定</UiButton>
            <UiButton @click="dialogVisible = false">取 消</UiButton>
        </template>
    </Dialog>
</template>
<script lang="ts" setup>
import { defaultTreeProps, listToTree } from '@zjarlin/tree-kit/shared'
import { RoleVO } from '@zjarlin/system-user-ui/shared'
import { SystemDataScopeEnum } from '@zjarlin/ui-foundation/enum/constants'
import { uniqueIds } from '@zjarlin/ui-foundation/value/id'
import { UiForm, UiFormItem, UiTag, UiSelect, UiOption, UiCard, UiSwitch, UiTree, UiButton, type FormInstance } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { DICT_TYPE, getIntDictOptions } from '@zjarlin/system-dict-ui/dict'
import {
    PermissionService,
    type RoleDataPermissionFormData, DeptService } from '@zjarlin/system-user-ui/shared'
// 授权走本包契约（`PermissionService`），不再经 `SystemServices` 的旧聚合：
// 后者的 `permission` 成员已在 2026-11-29 移除。`dept` 仍是旧聚合成员（本批范围外）。
const dept = useService(DeptService)
const permission = useService(PermissionService)
defineOptions({ name: 'SystemRoleDataPermissionForm' })
const { t } = useI18n() // 国际化
const message = useMessage() // 消息弹窗
const dialogVisible = ref(false) // 弹窗的是否展示
const formLoading = ref(false) // 表单的加载中：1）修改时的数据加载；2）提交的按钮禁用
const formData = reactive<RoleDataPermissionFormData>({
    id: undefined,
    name: '',
    code: '',
    dataScope: undefined,
    dataScopeDeptIds: []
})
const formRef = ref<FormInstance>() // 表单 Ref
const deptOptions = ref<any[]>([]) // 部门树形结构
const deptExpand = ref(true) // 展开/折叠
const treeRef = ref<InstanceType<typeof UiTree>>() // 菜单树组件 Ref
const treeNodeAll = ref(false) // 全选/全不选
const checkStrictly = ref(true) // 是否严格模式，即父子不关联
/** 打开弹窗 */
const open = async (row: RoleVO) => {
    dialogVisible.value = true
    resetForm()
    formLoading.value = true
    try {
        // 先加载部门，再等待自定义权限范围的树组件渲染。
        deptOptions.value = listToTree(await dept.getSimpleDeptList())
        formData.id = row.id
        formData.name = row.name
        formData.code = row.code
        // 列表行里的 long 列被 Avue 归一化成字符串，而字典项的值是数字；
        // 不转回数字时 `el-select` 匹配不到标签，`v-if`（指定部门）也永远为假。
        formData.dataScope = row.dataScope === undefined || row.dataScope === null || String(row.dataScope) === ''
            ? undefined
            : Number(row.dataScope)
        formData.dataScopeDeptIds = [...(row.dataScopeDeptIds ?? [])]
        await nextTick()
        formData.dataScopeDeptIds.forEach((deptId) => {
            treeRef.value?.setChecked(deptId, true, false)
        })
    } finally {
        formLoading.value = false
    }
}
defineExpose({ open }) // 提供 open 方法，用于打开弹窗
/** 提交表单 */
const emit = defineEmits(['success']) // 定义 success 事件，用于操作成功后的回调
const submitForm = async () => {
    const { id: roleId, dataScope } = formData
    if (roleId === undefined || dataScope === undefined) {
        message.error('请选择角色及权限范围后再提交')
        return
    }
    let dataScopeDeptIds: string[] = []
    if (dataScope === SystemDataScopeEnum.DEPT_CUSTOM) {
        if (!treeRef.value) {
            message.error('部门范围尚未加载，请稍后再试')
            return
        }
        // 部门编号同样是 `bigint` 的字符串形态；按 `typeof key === 'number'` 过滤会把
        // 自定义数据范围整体清空（后端那一路是「缺键 = 写 []」）。
        dataScopeDeptIds = uniqueIds(treeRef.value.getCheckedKeys(false))
    }
    formLoading.value = true
    try {
        const data = {
            roleId,
            dataScope,
            dataScopeDeptIds
        }
        await permission.assignRoleDataScope(data)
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
    deptExpand.value = true
    checkStrictly.value = true
    // 重置表单
    Object.assign(formData, {
        id: undefined,
        name: '',
        code: '',
        dataScope: undefined,
        dataScopeDeptIds: []
    })
    treeRef.value?.setCheckedNodes([])
    formRef.value?.resetFields()
}
/** 全选/全不选 */
const handleCheckedTreeNodeAll = () => {
    treeRef.value?.setCheckedNodes(treeNodeAll.value ? deptOptions.value : [])
}
/** 展开/折叠全部 */
const handleCheckedTreeExpand = () => {
    const nodes = treeRef.value?.store.nodesMap ?? {}
    for (let node in nodes) {
        if (nodes[node].expanded === deptExpand.value) {
            continue
        }
        nodes[node].expanded = deptExpand.value
    }
}
</script>
