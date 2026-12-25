<template>
    <!-- <div class="head-container">
    <UiInput v-model="deptName" class="mb-20px" clearable placeholder="请输入部门名称">
      <template #prefix>
        <Icon icon="ep:search" />
      </template>
</UiInput>
</div> -->
    <div class="head-container">
        <UiTree ref="treeRef" :data="deptList" :expand-on-click-node="false" :filter-node-method="filterNode"
            :props="defaultTreeProps" default-expand-all highlight-current node-key="id"
            @node-click="handleNodeClick" />
    </div>
</template>

<script lang="ts" setup>
import { UiInput, UiTree } from '@zjarlin/ui-overlay'


import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { DeptService } from '@zjarlin/system-user-ui/shared'
import { defaultTreeProps, listToTree, type TreeNode } from '@zjarlin/tree-kit/shared';
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const dept = useService(DeptService)

defineOptions({ name: 'SystemUserDeptTree' })

const deptName = ref('')
const deptList = ref<TreeNode[]>([]) // 树形结构
const treeRef = ref<InstanceType<typeof UiTree>>()

/** 获得部门树 */
const getTree = async () => {
    const res = await dept.getSimpleDeptList()
    deptList.value = []
    deptList.value.push(...listToTree(res))
}

/** 基于名字过滤 */
const filterNode = (name: string, data: Record<string, any>) => {
    if (!name) return true
    return String(data.name ?? '').includes(name)
}

/** 处理部门被点击 */
let currentNode: any = {}
const handleNodeClick = async (row: { [key: string]: any }, treeNode: any) => {
    // 判断选中状态
    if (currentNode && currentNode.name === row.name) {
        treeNode.checked = !treeNode.checked
    } else {
        treeNode.checked = true
    }
    if (treeNode.checked) {
        // 选中
        currentNode = row
        emits('node-click', row)
    } else {
        // 取消选中
        treeRef.value!.setCurrentKey(undefined)
        emits('node-click', undefined)
        currentNode = null
    }
}
const emits = defineEmits(['node-click'])

/** 监听deptName */
watch(deptName, (val) => {
    treeRef.value!.filter(val)
})

/** 初始化 */
onMounted(async () => {
    await getTree()
})
</script>
