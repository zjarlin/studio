<template>
  <el-form class="-mb-15px" :inline="true">
    <el-form-item label="所属库">
      <el-select
        :model-value="libraryId"
        class="!w-220px"
        clearable
        placeholder="选择库"
        :suffix-icon="ArrowDownBold"
        @update:model-value="emit('update:libraryId', $event)"
      >
        <el-option
          v-for="library in libraries"
          :key="library.id"
          :label="library.displayName"
          :value="library.id"
        />
      </el-select>
    </el-form-item>
    <el-form-item label="功能目录">
      <el-select
        :model-value="featureId"
        class="!w-220px"
        clearable
        placeholder="选择功能目录"
        :suffix-icon="ArrowDownBold"
        @update:model-value="emit('update:featureId', $event)"
      >
        <el-option
          v-for="feature in features"
          :key="feature.id"
          :label="feature.name"
          :value="feature.id"
        />
      </el-select>
    </el-form-item>
    <slot />
  </el-form>
</template>
<script lang="ts" setup>
import { ArrowDownBold } from '@element-plus/icons-vue'
import type { LibraryFeatureView, LibraryView } from '../api/studioMetadata'

defineOptions({ name: 'MetadataScopeBar' })

defineProps<{
  libraries: LibraryView[]
  features: LibraryFeatureView[]
  libraryId?: number
  featureId?: number
}>()

const emit = defineEmits<{
  'update:libraryId': [value?: number]
  'update:featureId': [value?: number]
}>()
</script>
