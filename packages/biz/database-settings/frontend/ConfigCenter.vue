<script setup lang="ts">
import { onMounted, onScopeDispose, reactive, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { useService } from "@zjarlin/cordis-ext/frontend/vue";
import {
  ConfigCenterManagementService,
  type ConfigCenterEntry,
} from "../shared/index.ts";

const service = useService(ConfigCenterManagementService);
const controller = new AbortController();
const rows = ref<ConfigCenterEntry[]>([]);
const loading = ref(false);
const error = ref("");
const draft = reactive({
  key: "",
  value: "",
  description: "",
  deletable: true,
});
const editingId = ref<string>();

function resetDraft() {
  editingId.value = undefined;
  draft.key = "";
  draft.value = "";
  draft.description = "";
  draft.deletable = true;
}

async function load() {
  loading.value = true;
  error.value = "";
  try {
    rows.value = [...(await service.list(controller.signal))];
  } catch (cause) {
    if (!controller.signal.aborted)
      error.value = cause instanceof Error ? cause.message : "加载配置失败";
  } finally {
    loading.value = false;
  }
}

function edit(row: ConfigCenterEntry) {
  editingId.value = row.id;
  draft.key = row.key;
  draft.value = row.value;
  draft.description = row.description;
  draft.deletable = row.deletable;
}

async function save() {
  const key = draft.key.trim();
  if (!key) return;
  loading.value = true;
  error.value = "";
  try {
    await service.save(
      {
        ...(editingId.value === undefined ? {} : { id: editingId.value }),
        key,
        value: draft.value,
        description: draft.description,
        deletable: draft.deletable,
      },
      controller.signal,
    );
    ElMessage.success("配置已保存");
    resetDraft();
    await load();
  } catch (cause) {
    if (!controller.signal.aborted)
      error.value = cause instanceof Error ? cause.message : "保存配置失败";
  } finally {
    loading.value = false;
  }
}

async function remove(row: ConfigCenterEntry) {
  if (!row.id || !row.deletable) return;
  const confirmed = await ElMessageBox.confirm(
    `确定删除配置 ${row.key} 吗？`,
    "删除配置",
    { type: "warning" },
  ).then(
    () => true,
    () => false,
  );
  if (!confirmed) return;
  loading.value = true;
  error.value = "";
  try {
    await service.remove(row.id, controller.signal);
    ElMessage.success("配置已删除");
    if (editingId.value === row.id) resetDraft();
    await load();
  } catch (cause) {
    if (!controller.signal.aborted)
      error.value = cause instanceof Error ? cause.message : "删除配置失败";
  } finally {
    loading.value = false;
  }
}

onMounted(load);
onScopeDispose(() => controller.abort());
</script>

<template>
  <section v-loading="loading" class="config-center" :aria-busy="loading">
    <ElAlert
      title="配置中心优先于 .env；数据库连接键不会热切换当前连接池，首次连接仍需 .env/部署引导，存储和 MinIO 键可供运行期读取。"
      type="info"
      :closable="false"
    />
    <ElAlert v-if="error" :title="error" type="error" :closable="false" />
    <ElForm inline @submit.prevent="save">
      <ElFormItem label="键"
        ><ElInput v-model="draft.key" placeholder="MINIO_ENDPOINT"
      /></ElFormItem>
      <ElFormItem label="值"><ElInput v-model="draft.value" /></ElFormItem>
      <ElFormItem label="描述"
        ><ElInput v-model="draft.description"
      /></ElFormItem>
      <ElFormItem
        ><ElCheckbox v-model="draft.deletable">可删除</ElCheckbox></ElFormItem
      >
      <ElFormItem>
        <ElButton
          type="primary"
          native-type="submit"
          :disabled="!draft.key.trim()"
          >保存</ElButton
        >
        <ElButton v-if="editingId" @click="resetDraft">新建</ElButton>
        <ElButton @click="load">刷新</ElButton>
      </ElFormItem>
    </ElForm>
    <ElTable :data="rows" stripe>
      <ElTableColumn prop="key" label="键" min-width="220" />
      <ElTableColumn
        prop="value"
        label="值"
        min-width="280"
        show-overflow-tooltip
      />
      <ElTableColumn
        prop="description"
        label="描述"
        min-width="220"
        show-overflow-tooltip
      />
      <ElTableColumn label="可删除" width="100"
        ><template #default="scope">{{
          scope.row.deletable ? "是" : "否"
        }}</template></ElTableColumn
      >
      <ElTableColumn label="操作" width="150" fixed="right">
        <template #default="scope">
          <ElButton link type="primary" @click="edit(scope.row)">编辑</ElButton>
          <ElButton
            v-if="scope.row.deletable"
            link
            type="danger"
            @click="remove(scope.row)"
            >删除</ElButton
          >
        </template>
      </ElTableColumn>
    </ElTable>
  </section>
</template>
