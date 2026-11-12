<template>
  <section v-loading="state.loading" class="runtime-crud">
    <el-alert v-if="state.error" :title="state.error" type="error" :closable="false" show-icon>
      <el-button link @click="controller.select(resource)">{{ t('retry') }}</el-button>
    </el-alert>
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
  </section>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessageBox } from 'element-plus'
import request from '@ui-kit/http'
import { createController, initialState, type Row } from './controller.mjs'
import { messages } from './messages'

const props = defineProps<{ resource: string }>()
const { t } = useI18n({ useScope: 'local', messages })
const state = reactive(initialState())
const form = ref<Row>({})
const controller = createController(request, state, {
  failed: t('failed'), invalid: t('invalid'), denied: t('denied'), missingId: t('missingId')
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
async function remove(row: Row, index: number, done: () => void) {
  try {
    await ElMessageBox.confirm(t('remove'), t('confirm'), {
      confirmButtonText: t('confirm'), cancelButtonText: t('cancel'), type: 'warning'
    })
  } catch { return }
  await controller.remove(row, index, done)
}
</script>
