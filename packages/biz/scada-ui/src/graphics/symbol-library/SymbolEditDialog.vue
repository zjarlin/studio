<script setup lang="ts">
import { computed, ref } from 'vue'
import AssetChanges from '../asset-history/AssetChanges.vue'
import AssetReferences from '../asset-history/AssetReferences.vue'
import type { ScadaResource } from '../../runtime/assets.mjs'
import type { SymbolDraftForm } from './symbol-library-types'

// 导入/编辑项目图元的元数据表单；几何与模板仍由「绘制」工作台负责。
const props = defineProps<{
  modelValue: boolean
  symbol: SymbolDraftForm
  projectId: string
  assets: ScadaResource[]
  disabled?: boolean
  saving?: boolean
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  save: []
  restore: [changeId: string]
}>()

const changes = ref<InstanceType<typeof AssetChanges>>()
const title = computed(() => (props.symbol.id ? '编辑项目图元' : '导入项目图元'))

defineExpose({
  reloadChanges: () => changes.value?.reload()
})
</script>

<template>
  <ElDialog
    :model-value="modelValue"
    :show-close="!saving"
    :close-on-press-escape="!saving"
    :title="title"
    width="min(520px, 94vw)"
    :close-on-click-modal="!saving"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <ElForm label-position="top" :disabled="disabled || saving">
      <ElFormItem label="标识">
        <!-- 标识由项目图库自动分配并保持唯一，导入与编辑都不再接受手输。 -->
        <ElInput v-model="symbol.code" disabled maxlength="80" />
      </ElFormItem>
      <ElFormItem label="名称"><ElInput v-model="symbol.name" maxlength="80" /></ElFormItem>
      <ElFormItem label="分类"><ElInput v-model="symbol.category" maxlength="40" /></ElFormItem>
    </ElForm>
    <template v-if="symbol.id">
      <AssetReferences :assets="assets" :asset-id="symbol.id" :disabled="true" />
      <AssetChanges
        ref="changes"
        :project-id="projectId"
        :asset-id="symbol.id"
        :current-revision="symbol.revision"
        :disabled="disabled || saving"
        @restore="emit('restore', $event)"
      />
    </template>
    <template #footer>
      <ElButton :disabled="saving" @click="emit('update:modelValue', false)">取消</ElButton>
      <ElButton type="primary" :loading="saving" @click="emit('save')">保存</ElButton>
    </template>
  </ElDialog>
</template>
