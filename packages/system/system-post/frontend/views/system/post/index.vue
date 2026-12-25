<template>
  <!--
    岗位管理整页由 `runtime_resource: system_post` 的登记驱动：
    搜索栏（code/name/status）、表格列、新增/编辑表单、分页、权限位全部来自登记；
    写动作经 `option.writePath` 落到 `/system/post/*`，读走 `/runtime-crud/system_post/page`。
    页面只保留两个登记表达不了的页面级动作：导出与批量删除。它们通过
    `#toolbar` 作用域拿到当前搜索条件与勾选行，不再自己维护列表状态。
  -->
  <ContentWrap v-meta="{ parentName: '系统管理', name: '岗位管理' }">
    <MetaTable code="system_post" selection>
      <template #toolbar="{ rawSearch, selected, reload }">
        <UiButton v-if="$hasPermi(['system:post:export'])" type="success" plain :loading="exportLoading"
          @click="handleExport(rawSearch)">
          导出
        </UiButton>
        <UiButton v-if="$hasPermi(['system:post:delete'])" type="danger" plain
          :disabled="(selected as Record<string, unknown>[]).length === 0" @click="handleDeleteBatch(selected, reload)">
          批量删除
        </UiButton>
      </template>
    </MetaTable>
  </ContentWrap>
</template>
<script setup lang="ts">
import { UiButton } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import ContentWrap from '@zjarlin/ui-compose/content-wrap'
import MetaTable from '@zjarlin/runtime-crud-ui/MetaTable.vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { PostService } from '@zjarlin/system-post-ui/shared'
import download from '@zjarlin/ui-foundation/file/download'
defineOptions({ name: 'SystemPost' })
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const post = useService(PostService)
const message = useMessage()
const { t } = useI18n()
const exportLoading = ref(false)
/** 导出：条件就是查询栏这一刻的值（不再带分页参数）。 */
async function handleExport(search: Record<string, unknown>) {
  try {
    await message.exportConfirm()
    exportLoading.value = true
    const data = await post.exportPost({ ...search })
    download.excel(data, '岗位列表.xls')
  } catch {
    // 用户取消导出或请求失败都由 message / 传输层提示，这里只负责释放按钮。
  } finally {
    exportLoading.value = false
  }
}
/** 批量删除：勾选行由 `MetaTable` 的 `selection` + `#toolbar` 作用域提供。 */
async function handleDeleteBatch(selected: Record<string, unknown>[], reload: () => Promise<void>) {
  const ids = selected
    .map((row) => row['id'])
    .filter((id): id is string | number => id !== undefined && id !== null)
  if (ids.length === 0) return
  try {
    await message.delConfirm()
    await post.deletePostList(ids.map((id) => Number(id)))
    message.success(t('common.delSuccess'))
    await reload()
  } catch {
    // 同上：取消或失败不在这里重复提示。
  }
}
</script>
