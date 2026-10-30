<!-- 已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。 -->
<template>
  <Dialog v-model="dialogVisible" title="查看项目" width="760">
    <el-descriptions v-loading="loading" :column="2" border>
      <el-descriptions-item label="项目名称">
        {{ detail?.name ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="项目状态">
        <dict-tag type="common_status" :value="detail?.status" />
      </el-descriptions-item>
      <el-descriptions-item label="描述">
        {{ detail?.description ?? '-' }}
      </el-descriptions-item>
    </el-descriptions>
  </Dialog>
</template>

<script setup lang="ts">
import * as IotProjectApi from './IotProjectApi'

type IotProjectDetail = Awaited<ReturnType<typeof IotProjectApi.getIotProject>>
type EntityId = string | number

defineOptions({ name: 'IotProjectDetail' })

const dialogVisible = ref(false)
const loading = ref(false)
const detail = ref<IotProjectDetail>()

const open = async (id: EntityId) => {
  detail.value = undefined
  dialogVisible.value = true
  loading.value = true
  try {
    detail.value = await IotProjectApi.getIotProject(id)
  } finally {
    loading.value = false
  }
}
defineExpose({ open })
</script>
