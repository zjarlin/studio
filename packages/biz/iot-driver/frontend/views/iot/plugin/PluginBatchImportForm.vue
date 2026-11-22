<template>
  <Dialog v-model="dialogVisible" title="批量上传驱动 jar" width="520">
    <el-upload
      ref="uploadRef"
      v-model:file-list="fileList"
      :auto-upload="false"
      :disabled="formLoading"
      :limit="30"
      :on-exceed="handleExceed"
      accept=".jar"
      drag
      multiple
    >
      <Icon icon="ep:upload" />
      <div class="el-upload__text">将驱动 jar 拖到此处，或<em>点击上传</em></div>
    </el-upload>
    <div class="mt-3 flex items-center justify-between">
      <el-checkbox v-model="enableAfterUpload">上传后启用</el-checkbox>
      <el-text type="info" size="small">已选择 {{ fileList.length }} 个 jar</el-text>
    </div>
    <template #footer>
      <el-button :disabled="formLoading" type="primary" @click="submitForm">确 定</el-button>
      <el-button @click="dialogVisible = false">取 消</el-button>
    </template>
  </Dialog>
</template>

<script lang="ts" setup>
import type { UploadInstance, UploadUserFile } from 'element-plus'
import { requireService } from '@zjarlin/cordis-ext/frontend/vue'
import {
  PluginConfigService,
  type PluginConfigBatchUploadRespVO,
  type UploadEnvelope
} from '../../../../shared/index.ts'

defineOptions({ name: 'PluginBatchImportForm' })

const pluginService = requireService(PluginConfigService)
const message = useMessage()

const dialogVisible = ref(false)
const formLoading = ref(false)
const enableAfterUpload = ref(false)
const uploadRef = ref<UploadInstance>()
const fileList = ref<UploadUserFile[]>([])

const open = (defaultEnable = false) => {
  dialogVisible.value = true
  enableAfterUpload.value = defaultEnable
  resetForm()
}
defineExpose({ open })

const emit = defineEmits(['success'])

const submitForm = async () => {
  const files = fileList.value.filter((item) => item.raw)
  if (files.length === 0) {
    message.error('请上传驱动 jar')
    return
  }

  formLoading.value = true
  try {
    const formData = new FormData()
    formData.append('enable', String(enableAfterUpload.value))
    files.forEach((item) => formData.append('files', item.raw as Blob, item.name))
    const response = await pluginService.uploadPluginFiles(formData)
    handleUploadSuccess(response)
  } catch {
    message.error('批量上传失败')
  } finally {
    formLoading.value = false
  }
}

const handleUploadSuccess = (response: UploadEnvelope<PluginConfigBatchUploadRespVO[]>) => {
  if (response.code !== 0) {
    message.error(response.msg ?? '批量上传失败')
    return
  }
  const results = response.data ?? []
  const failedResults = results.filter((item) => !item.success)
  const successCount = results.length - failedResults.length
  const failedText = failedResults
    .map((item) => `${item.fileName || '-'}：${item.message || '上传失败'}`)
    .join('\n')
  const text =
    `上传成功：${successCount} 个\n上传失败：${failedResults.length} 个` +
    (failedText ? `\n\n失败明细：\n${failedText}` : '')
  message.alert(text)
  dialogVisible.value = false
  emit('success')
}

const resetForm = async () => {
  formLoading.value = false
  fileList.value = []
  await nextTick()
  uploadRef.value?.clearFiles()
}

const handleExceed = () => {
  message.error('最多只能选择 30 个 jar')
}
</script>
