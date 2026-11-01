<template>
  <el-upload
    v-model:file-list="fileList"
    :auto-upload="true"
    :disabled="disabled"
    :http-request="uploadFile"
    :limit="limit"
    :multiple="limit > 1"
    :on-remove="handleRemove"
    :show-file-list="true"
  >
    <el-button type="primary" plain :disabled="disabled">
      <Icon icon="ep:upload" class="mr-5px" />
      上传附件
    </el-button>
    <template #file="{ file }">
      <div class="file-row">
        <span class="file-name">{{ file.name }}</span>
        <el-link v-if="file.url" :href="file.url" target="_blank" type="primary" :underline="false">
          下载
        </el-link>
      </div>
    </template>
  </el-upload>
</template>

<script setup lang="ts">
import type { PropType } from 'vue'
import type { UploadRequestOptions, UploadUserFile, UploadFile } from 'element-plus'
import { uploadWorkOrderFile } from '@iot-workorder/api/iot/workorder/file'
import type { WorkOrderFileVO } from '@iot-workorder/api/iot/workorder'

defineOptions({ name: 'WorkOrderFileUpload' })

const props = defineProps({
  modelValue: {
    type: Array as PropType<number[]>,
    default: () => []
  },
  files: {
    type: Array as PropType<WorkOrderFileVO[]>,
    default: () => []
  },
  limit: {
    type: Number,
    default: 6
  },
  disabled: {
    type: Boolean,
    default: false
  },
  directory: {
    type: String,
    default: 'iot-work-order'
  }
})

const emit = defineEmits<{
  (e: 'update:modelValue', value: number[]): void
  (e: 'update:files', value: WorkOrderFileVO[]): void
}>()

const message = useMessage()
const fileList = ref<UploadUserFile[]>([])
const innerFiles = ref<WorkOrderFileVO[]>([])

const syncFromProps = () => {
  innerFiles.value = [...props.files]
  fileList.value = innerFiles.value.map((file) => ({
    name: file.name || file.url,
    url: file.url,
    uid: file.id
  }))
}

const uploadFile = async (options: UploadRequestOptions) => {
  const formData = new FormData()
  formData.append('file', options.file)
  formData.append('directory', props.directory)
  const res = await uploadWorkOrderFile(formData)
  const uploaded = res.data
  const file = {
    id: uploaded.id,
    name: uploaded.name || options.file.name,
    url: uploaded.url,
    type: options.file.type
  }
  innerFiles.value.push(file)
  fileList.value = fileList.value.map((item) =>
    item.uid === options.file.uid ? { ...item, uid: file.id, name: file.name, url: file.url } : item
  )
  emitValue()
  message.success('上传成功')
  return res
}

const handleRemove = (file: UploadFile) => {
  innerFiles.value = innerFiles.value.filter(
    (item) => item.id !== Number(file.uid) && item.url !== file.url
  )
  emitValue()
}

const emitValue = () => {
  emit(
    'update:modelValue',
    innerFiles.value.map((file) => file.id)
  )
  emit('update:files', [...innerFiles.value])
}

watch(
  () => props.files,
  () => syncFromProps(),
  { immediate: true, deep: true }
)
</script>

<style scoped>
.file-row {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.file-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
