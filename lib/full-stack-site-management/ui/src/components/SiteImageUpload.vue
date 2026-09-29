<template>
  <div class="site-image-upload">
    <el-upload
      accept="image/jpeg,image/png,image/gif,image/webp"
      :disabled="disabled || uploading"
      :http-request="handleUpload"
      :show-file-list="false"
    >
      <div v-loading="uploading" class="site-image-upload__surface">
        <el-image
          v-if="previewUrl"
          :src="previewUrl"
          class="site-image-upload__preview"
          fit="contain"
        >
          <template #error>
            <div class="site-image-upload__error">预览不可用</div>
          </template>
        </el-image>
        <div v-else class="site-image-upload__empty">
          <Icon icon="ep:plus" />
          <span>上传图片</span>
        </div>
      </div>
    </el-upload>
    <div v-if="modelValue" class="site-image-upload__meta">
      <span class="site-image-upload__id">文件 ID：{{ modelValue }}</span>
      <el-button v-if="!disabled" link type="danger" @click="clearImage">
        <Icon icon="ep:delete" />
        移除
      </el-button>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed, ref } from "vue";
import { ElMessage } from "element-plus";
import type { UploadRawFile, UploadRequestOptions } from "element-plus";
import { siteFileContentUrl, uploadSiteImage } from "../api/siteCrud";
import type { SiteFieldValue } from "../types/site";

const props = withDefaults(
  defineProps<{
    modelValue?: SiteFieldValue;
    disabled?: boolean;
    directory?: string;
    maxSizeMb?: number;
  }>(),
  {
    disabled: false,
    directory: "site-management",
    maxSizeMb: 5,
  },
);

const emit = defineEmits<{
  "update:modelValue": [value: string | null];
}>();

const uploading = ref(false);
const previewUrl = computed(() => {
  if (
    props.modelValue === undefined ||
    props.modelValue === null ||
    props.modelValue === ""
  ) {
    return "";
  }
  return siteFileContentUrl(props.modelValue as string | number);
});

function validateImage(file: UploadRawFile) {
  if (!file.type.startsWith("image/")) {
    throw new Error("请选择图片文件");
  }
  if (file.size > props.maxSizeMb * 1024 * 1024) {
    throw new Error(`图片大小不能超过 ${props.maxSizeMb} MB`);
  }
}

async function handleUpload(options: UploadRequestOptions) {
  uploading.value = true;
  try {
    validateImage(options.file);
    const uploaded = await uploadSiteImage(options.file, props.directory);
    emit("update:modelValue", uploaded.id);
    ElMessage.success("图片上传成功");
    return uploaded;
  } catch (error) {
    const message = error instanceof Error ? error.message : "图片上传失败";
    ElMessage.error(message);
    throw error;
  } finally {
    uploading.value = false;
  }
}

function clearImage() {
  emit("update:modelValue", null);
}
</script>

<style scoped>
.site-image-upload {
  width: 100%;
}

.site-image-upload__surface {
  width: 160px;
  height: 112px;
  overflow: hidden;
  border: 1px dashed var(--el-border-color-darker);
  border-radius: 6px;
  background: var(--el-fill-color-lighter);
  transition: border-color var(--el-transition-duration-fast);
}

.site-image-upload__surface:hover {
  border-color: var(--el-color-primary);
}

.site-image-upload__preview {
  width: 100%;
  height: 100%;
}

.site-image-upload__empty,
.site-image-upload__error {
  display: flex;
  width: 100%;
  height: 100%;
  align-items: center;
  justify-content: center;
  color: var(--el-text-color-secondary);
}

.site-image-upload__empty {
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
}

.site-image-upload__empty :deep(.el-icon) {
  font-size: 24px;
}

.site-image-upload__error {
  font-size: 12px;
}

.site-image-upload__meta {
  display: flex;
  max-width: 100%;
  min-height: 28px;
  align-items: center;
  gap: 10px;
  margin-top: 6px;
}

.site-image-upload__id {
  min-width: 0;
  overflow: hidden;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
