<template>
  <section v-loading="state.loading" class="runtime-crud">
    <el-alert v-if="state.error" :title="state.error" type="error" :closable="false" show-icon>
      <el-button link @click="controller.select(resource)">{{ t('retry') }}</el-button>
    </el-alert>
    <div v-if="state.metadata?.permissions.read" class="runtime-crud__toolbar">
      <el-button
        v-if="metadataEditable"
        :icon="Setting"
        :loading="metadataLoading"
        @click="openMetadataEditor"
      >
        {{ t('metadata') }}
      </el-button>
    </div>
    <avue-crud
      v-if="state.metadata?.permissions.read"
      :key="resource"
      v-model="form"
      v-model:page="state.page"
      :data="state.rows"
      :option="option"
      :table-loading="state.loading"
      @row-save="controller.save"
      @row-update="controller.update"
      @row-del="remove"
      @search-change="controller.search"
      @search-reset="controller.reset"
      @sort-change="controller.sort"
      @current-change="controller.current"
      @size-change="controller.size"
      @refresh-change="controller.load"
    />
    <el-empty v-else-if="state.metadata" :description="t('denied')" />

    <el-dialog v-model="metadataDialogVisible" :title="t('metadataTitle')" width="min(1000px, 92vw)" destroy-on-close>
      <el-alert v-if="metadataError" :title="metadataError" type="error" :closable="false" show-icon />
      <el-form v-if="queryFields.length" label-position="top" class="runtime-crud__metadata-form">
        <el-form-item :label="t('queryFields')">
          <el-checkbox-group v-model="selectedSearchFields">
            <el-checkbox v-for="field in queryFields" :key="field.prop" :label="field.prop">
              {{ field.label || field.prop }}
            </el-checkbox>
          </el-checkbox-group>
        </el-form-item>
      </el-form>
      <el-input
        v-model="metadataText"
        type="textarea"
        :rows="24"
        spellcheck="false"
        @input="syncMetadataDocument"
      />
      <template #footer>
        <el-button @click="metadataDialogVisible = false">{{ t('cancel') }}</el-button>
        <el-button type="primary" :loading="metadataSaving" @click="saveMetadata">{{ t('save') }}</el-button>
      </template>
    </el-dialog>
  </section>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Setting } from '@element-plus/icons-vue'
import request from '@ui-kit/http'
import { MENUS_CHANGED_EVENT } from '@ui-kit/features/navigation/events'
import { createController, initialState, type Row } from './controller.mjs'
import { messages } from './messages'

interface MetadataField {
  prop: string
  label?: string
  search?: boolean
  [key: string]: unknown
}

interface MetadataDocument {
  code?: unknown
  option?: {
    column?: MetadataField[]
    [key: string]: unknown
  }
  [key: string]: unknown
}

const props = defineProps<{ resource: string; metadataEditable?: boolean }>()
const { t } = useI18n({ useScope: 'local', messages })
const state = reactive(initialState())
const form = ref<Row>({})
const controller = createController(request, state, {
  failed: t('failed'), invalid: t('invalid'), denied: t('denied'), missingId: t('missingId')
})
const metadataEditable = computed(() => props.metadataEditable === true && state.metadata?.metadataEditable !== false)
const metadataDialogVisible = ref(false)
const metadataLoading = ref(false)
const metadataSaving = ref(false)
const metadataError = ref('')
const metadataText = ref('')
const metadataDocument = ref<MetadataDocument | null>(null)
const queryFields = computed(() => {
  const columns = metadataDocument.value?.option?.column
  if (!Array.isArray(columns)) return []
  return columns
})
const selectedSearchFields = computed<string[]>({
  get: () => queryFields.value.filter((field) => field.search === true).map((field) => field.prop),
  set: (selected) => {
    for (const field of queryFields.value) field.search = selected.includes(field.prop)
    metadataText.value = JSON.stringify(metadataDocument.value, null, 2)
  },
})
const option = computed(() => ({
  ...state.metadata?.option,
  addBtn: state.metadata?.permissions.create === true,
  editBtn: state.metadata?.permissions.update === true,
  delBtn: state.metadata?.permissions.delete === true,
  viewBtn: state.metadata?.permissions.read === true
}))
watch(() => props.resource, (code) => { form.value = {}; void controller.select(code) }, { immediate: true })
onBeforeUnmount(controller.dispose)

async function openMetadataEditor() {
  metadataLoading.value = true
  metadataError.value = ''
  try {
    const result = await request.get<{ list?: Array<{ code?: string; definition?: string }> }>({
      url: '/runtime-crud/runtime_resource/page',
      params: { code: props.resource, pageNo: 1, pageSize: 1 },
      mode: 'api',
    })
    const row = result.list?.[0]
    if (row?.code !== props.resource || typeof row.definition !== 'string') {
      throw new Error(t('metadataMissing'))
    }
    const document: unknown = JSON.parse(row.definition)
    if (!isMetadataDocument(document)) {
      throw new Error(t('metadataInvalid'))
    }
    metadataDocument.value = document
    metadataText.value = JSON.stringify(metadataDocument.value, null, 2)
    metadataDialogVisible.value = true
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : t('failed'))
  } finally {
    metadataLoading.value = false
  }
}

function syncMetadataDocument() {
  try {
    const next: unknown = JSON.parse(metadataText.value)
    if (isMetadataDocument(next)) {
      metadataDocument.value = next
    }
  } catch {
    // 保存时统一校验并展示语法错误；编辑过程中保留用户原文。
  }
}

async function saveMetadata() {
  metadataSaving.value = true
  metadataError.value = ''
  try {
    const parsed: unknown = JSON.parse(metadataText.value)
    if (!isMetadataDocument(parsed)) {
      throw new Error(t('metadataInvalid'))
    }
    const definition = parsed
    if (definition.code !== props.resource) {
      throw new Error(t('metadataCodeMismatch'))
    }
    await request.put({
      url: '/runtime-crud/runtime_resource/update',
      data: { code: props.resource, definition: JSON.stringify(definition) },
      mode: 'api',
    })
    metadataDialogVisible.value = false
    ElMessage.success(t('saved'))
    await controller.select(props.resource)
    window.dispatchEvent(new Event(MENUS_CHANGED_EVENT))
  } catch (error) {
    metadataError.value = error instanceof Error ? error.message : t('failed')
  } finally {
    metadataSaving.value = false
  }
}

function isMetadataDocument(value: unknown): value is MetadataDocument {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

async function remove(row: Row, index: number, done: () => void) {
  try {
    await ElMessageBox.confirm(t('remove'), t('confirm'), {
      confirmButtonText: t('confirm'), cancelButtonText: t('cancel'), type: 'warning'
    })
  } catch { return }
  await controller.remove(row, index, done)
}
</script>

<style scoped>
.runtime-crud__toolbar {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 8px;
}

.runtime-crud__metadata-form {
  margin-bottom: 12px;
}
</style>
