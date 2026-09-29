<template>
  <div class="site-crud-workspace">
    <ContentWrap>
      <el-form
        ref="queryFormRef"
        :inline="true"
        :model="queryValues"
        class="site-query-form"
        label-width="92px"
        @submit.prevent
      >
        <el-form-item
          v-for="field in resource.searchFields"
          :key="field.key"
          :label="field.label"
          :prop="field.key"
        >
          <el-input
            v-if="field.kind === 'text'"
            v-model="queryValues[field.key]"
            :maxlength="field.maxLength"
            :placeholder="field.placeholder || `请输入${field.label}`"
            clearable
            class="site-search-control"
            @keyup.enter="handleQuery"
          />
          <el-select
            v-else-if="field.kind === 'select'"
            v-model="queryValues[field.key]"
            :placeholder="field.placeholder || `请选择${field.label}`"
            clearable
            class="site-search-control"
          >
            <el-option
              v-for="option in field.options"
              :key="String(option.value)"
              :label="option.label"
              :value="option.value"
            />
          </el-select>
          <el-date-picker
            v-else-if="field.kind === 'date'"
            v-model="queryValues[field.key]"
            type="date"
            value-format="YYYY-MM-DD"
            :placeholder="field.placeholder || `请选择${field.label}`"
            class="site-search-control"
          />
          <el-date-picker
            v-else-if="field.kind === 'datetime'"
            v-model="queryValues[field.key]"
            type="datetime"
            value-format="YYYY-MM-DDTHH:mm:ss"
            :placeholder="field.placeholder || `请选择${field.label}`"
            class="site-search-control"
          />
        </el-form-item>

        <el-form-item>
          <el-button :loading="loading" @click="handleQuery">
            <Icon icon="ep:search" />
            搜索
          </el-button>
          <el-button @click="resetQuery">
            <Icon icon="ep:refresh" />
            重置
          </el-button>
          <el-button
            v-if="!resource.singleton"
            type="primary"
            plain
            @click="openCreateForm"
          >
            <Icon icon="ep:plus" />
            新增
          </el-button>
          <el-button
            v-if="!resource.singleton"
            type="danger"
            plain
            :disabled="selectedIds.length === 0"
            @click="handleBatchDelete"
          >
            <Icon icon="ep:delete" />
            批量删除
          </el-button>
        </el-form-item>
      </el-form>
    </ContentWrap>

    <ContentWrap>
      <el-table
        v-loading="loading"
        :data="rows"
        row-key="id"
        stripe
        @selection-change="handleSelectionChange"
      >
        <el-table-column
          v-if="!resource.singleton"
          type="selection"
          width="50"
          reserve-selection
        />
        <el-table-column
          v-for="column in resource.columns"
          :key="column.key"
          :label="column.label"
          :min-width="column.minWidth"
          :prop="column.key"
          :width="column.width"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <el-tag
              v-if="column.kind === 'boolean'"
              :type="
                optionFor(column.options, valueFor(row, column.key))?.type ||
                'info'
              "
              effect="plain"
            >
              {{
                optionFor(column.options, valueFor(row, column.key))?.label ||
                displayValue(row, column.key)
              }}
            </el-tag>
            <el-tag
              v-else-if="column.kind === 'status'"
              :type="
                optionFor(column.options, valueFor(row, column.key))?.type ||
                'info'
              "
              effect="plain"
            >
              {{
                optionFor(column.options, valueFor(row, column.key))?.label ||
                displayValue(row, column.key)
              }}
            </el-tag>
            <div
              v-else-if="column.kind === 'file-id'"
              class="site-file-preview"
            >
              <el-image
                v-if="valueFor(row, column.key)"
                :preview-src-list="[fileUrl(valueFor(row, column.key))]"
                :src="fileUrl(valueFor(row, column.key))"
                fit="cover"
                preview-teleported
              />
              <span v-else>-</span>
            </div>
            <span v-else>{{ displayValue(row, column.key, column.kind) }}</span>
          </template>
        </el-table-column>

        <el-table-column fixed="right" label="操作" width="210">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDetail(row)">
              <Icon icon="ep:view" />
              详情
            </el-button>
            <el-button link type="primary" @click="openEditForm(row.id)">
              <Icon icon="ep:edit" />
              {{ resource.editActionLabel || "编辑" }}
            </el-button>
            <el-button
              v-if="!resource.singleton"
              link
              type="danger"
              @click="handleDelete(row)"
            >
              <Icon icon="ep:delete" />
              删除
            </el-button>
          </template>
        </el-table-column>
      </el-table>

      <Pagination
        v-model:limit="pageSize"
        v-model:page="pageNo"
        :total="total"
        @pagination="loadRows"
      />
    </ContentWrap>
  </div>

  <el-dialog
    v-model="formVisible"
    :close-on-click-modal="false"
    :title="formTitle"
    destroy-on-close
    width="min(760px, 94vw)"
    @closed="clearForm"
  >
    <el-form
      ref="formRef"
      v-loading="formLoading"
      :model="formValues"
      :rules="formRules"
      label-position="top"
    >
      <el-row :gutter="18">
        <el-col
          v-for="field in resource.fields"
          :key="field.key"
          :md="field.span || 12"
          :sm="24"
          :xs="24"
        >
          <el-form-item :label="field.label" :prop="field.key">
            <el-input
              v-if="field.kind === 'text'"
              v-model="formValues[field.key]"
              :disabled="field.readonly"
              :maxlength="field.maxLength"
              :placeholder="field.placeholder || `请输入${field.label}`"
              :show-word-limit="Boolean(field.maxLength)"
              clearable
            />
            <el-input
              v-else-if="field.kind === 'textarea'"
              v-model="formValues[field.key]"
              :disabled="field.readonly"
              :maxlength="field.maxLength"
              :placeholder="field.placeholder || `请输入${field.label}`"
              :rows="field.rows || 4"
              :show-word-limit="Boolean(field.maxLength)"
              resize="vertical"
              type="textarea"
            />
            <el-input-number
              v-else-if="field.kind === 'number'"
              v-model="formValues[field.key]"
              :disabled="field.readonly"
              :max="field.max"
              :min="field.min"
              :step="field.step || 1"
              controls-position="right"
              class="site-number-control"
            />
            <SiteImageUpload
              v-else-if="field.kind === 'file-id'"
              v-model="formValues[field.key]"
              :disabled="field.readonly"
            />
            <el-switch
              v-else-if="field.kind === 'boolean'"
              v-model="formValues[field.key]"
              :disabled="field.readonly"
              active-text="是"
              inactive-text="否"
            />
            <el-select
              v-else-if="field.kind === 'select'"
              v-model="formValues[field.key]"
              :disabled="field.readonly"
              :placeholder="field.placeholder || `请选择${field.label}`"
              clearable
              class="site-form-control"
            >
              <el-option
                v-for="option in field.options"
                :key="String(option.value)"
                :label="option.label"
                :value="option.value"
              />
            </el-select>
            <el-date-picker
              v-else-if="field.kind === 'date'"
              v-model="formValues[field.key]"
              :disabled="field.readonly"
              type="date"
              value-format="YYYY-MM-DD"
              :placeholder="field.placeholder || `请选择${field.label}`"
              class="site-form-control"
            />
            <el-date-picker
              v-else-if="field.kind === 'datetime'"
              v-model="formValues[field.key]"
              :disabled="field.readonly"
              type="datetime"
              value-format="YYYY-MM-DDTHH:mm:ss"
              :placeholder="field.placeholder || `请选择${field.label}`"
              class="site-form-control"
            />
            <div v-if="field.help" class="site-field-help">
              {{ field.help }}
            </div>
          </el-form-item>
        </el-col>
      </el-row>
    </el-form>

    <template #footer>
      <el-button @click="formVisible = false">取消</el-button>
      <el-button type="primary" :loading="formLoading" @click="submitForm">
        保存
      </el-button>
    </template>
  </el-dialog>

  <el-drawer
    v-model="detailVisible"
    :title="`${resource.itemLabel}详情`"
    size="min(560px, 94vw)"
  >
    <div v-loading="detailLoading">
      <el-descriptions v-if="detailRecord" :column="1" border>
        <el-descriptions-item
          v-for="item in detailItems"
          :key="item.key"
          :label="item.label"
          label-class-name="site-detail-label"
        >
          <el-tag
            v-if="item.kind === 'boolean' || item.kind === 'status'"
            :type="item.option?.type || 'info'"
            effect="plain"
          >
            {{ item.option?.label || item.value }}
          </el-tag>
          <el-image
            v-else-if="item.kind === 'file-id' && item.rawValue"
            :preview-src-list="[fileUrl(item.rawValue)]"
            :src="fileUrl(item.rawValue)"
            class="site-detail-image"
            fit="contain"
            preview-teleported
          />
          <span v-else class="site-detail-value">{{ item.value }}</span>
        </el-descriptions-item>
      </el-descriptions>
    </div>
  </el-drawer>
</template>

<script lang="ts" setup>
import { computed, nextTick, onMounted, reactive, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import type { FormInstance, FormItemRule, FormRules } from "element-plus";
import {
  createSiteEntity,
  deleteSiteEntity,
  deleteSiteEntityList,
  getSiteEntity,
  getSiteEntityPage,
  siteFileContentUrl,
  updateSiteEntity,
} from "../api/siteCrud";
import SiteImageUpload from "./SiteImageUpload.vue";
import type {
  EntityId,
  SiteColumnSpec,
  SiteFieldSpec,
  SiteFieldValue,
  SiteOption,
  SiteRecord,
  SiteResourceSpec,
} from "../types/site";

const props = defineProps<{
  resource: SiteResourceSpec;
}>();

const queryFormRef = ref<FormInstance>();
const formRef = ref<FormInstance>();
const loading = ref(false);
const formLoading = ref(false);
const detailLoading = ref(false);
const rows = ref<SiteRecord[]>([]);
const total = ref(0);
const pageNo = ref(1);
const pageSize = ref(10);
const selectedIds = ref<EntityId[]>([]);
const formVisible = ref(false);
const detailVisible = ref(false);
const editingId = ref<EntityId>();
const detailRecord = ref<SiteRecord>();
const queryValues = reactive<Record<string, SiteFieldValue>>({});
const formValues = reactive<Record<string, SiteFieldValue>>({});

const formTitle = computed(() =>
  editingId.value === undefined
    ? `新增${props.resource.itemLabel}`
    : `${props.resource.editActionLabel || "编辑"}${props.resource.itemLabel}`,
);

const formRules = computed<FormRules>(() => {
  const rules: Record<string, FormItemRule[]> = {};
  for (const field of props.resource.fields) {
    const fieldRules: FormItemRule[] = [];
    if (field.required && field.kind !== "boolean") {
      fieldRules.push({
        required: true,
        message: `请填写${field.label}`,
        trigger: field.kind === "select" ? "change" : "blur",
      });
    }
    if (field.kind === "file-id") {
      fieldRules.push({ validator: validateFileId, trigger: "blur" });
    }
    if (fieldRules.length > 0) {
      rules[field.key] = fieldRules;
    }
  }
  return rules;
});

const detailItems = computed(() => {
  if (!detailRecord.value) {
    return [];
  }
  const items = [
    {
      key: "id",
      label: "编号",
      kind: "text",
      value: displayValue(detailRecord.value, "id"),
      rawValue: detailRecord.value.id,
      option: undefined,
    },
    ...props.resource.fields.map((field) => {
      const value = valueFor(detailRecord.value as SiteRecord, field.key);
      return {
        key: field.key,
        label: field.label,
        kind: field.kind === "select" ? "status" : field.kind,
        value: displayFieldValue(field, value),
        rawValue: value,
        option: optionFor(field.options, value),
      };
    }),
  ];
  for (const auditField of [
    { key: "createTime", label: "创建时间" },
    { key: "updateTime", label: "更新时间" },
  ]) {
    if (detailRecord.value[auditField.key] !== undefined) {
      items.push({
        ...auditField,
        kind: "date",
        value: formatDate(detailRecord.value[auditField.key]),
        rawValue: detailRecord.value[auditField.key],
        option: undefined,
      });
    }
  }
  return items;
});

function initializeQueryValues() {
  clearRecord(queryValues);
  for (const field of props.resource.searchFields) {
    queryValues[field.key] = undefined;
  }
}

function clearRecord(record: Record<string, unknown>) {
  for (const key of Object.keys(record)) {
    delete record[key];
  }
}

function compactValues(values: Record<string, SiteFieldValue>) {
  return Object.fromEntries(
    Object.entries(values).filter(
      ([, value]) => value !== undefined && value !== null && value !== "",
    ),
  );
}

function validateFileId(
  _rule: unknown,
  value: SiteFieldValue,
  callback: (error?: Error) => void,
) {
  if (value === undefined || value === null || value === "") {
    callback();
    return;
  }
  if (/^[1-9]\d{0,18}$/.test(String(value))) {
    callback();
    return;
  }
  callback(new Error("文件 ID 必须是 1 至 19 位正整数"));
}

function errorMessage(error: unknown) {
  return error instanceof Error && error.message
    ? error.message
    : "操作失败，请稍后重试";
}

async function loadRows() {
  loading.value = true;
  try {
    const result = await getSiteEntityPage(props.resource.path, {
      ...props.resource.fixedQuery,
      ...compactValues(queryValues),
      pageNo: pageNo.value,
      pageSize: pageSize.value,
    });
    rows.value = Array.isArray(result.list) ? result.list : [];
    total.value = Number(result.total || 0);
  } catch (error) {
    ElMessage.error(errorMessage(error));
  } finally {
    loading.value = false;
  }
}

function handleQuery() {
  pageNo.value = 1;
  loadRows();
}

function resetQuery() {
  initializeQueryValues();
  queryFormRef.value?.clearValidate();
  handleQuery();
}

function handleSelectionChange(selection: SiteRecord[]) {
  selectedIds.value = selection.map((row) => row.id);
}

function openCreateForm() {
  editingId.value = undefined;
  assignFormValues();
  formVisible.value = true;
  nextTick(() => formRef.value?.clearValidate());
}

async function openEditForm(id: EntityId) {
  editingId.value = id;
  formVisible.value = true;
  formLoading.value = true;
  try {
    const record = await getSiteEntity(props.resource.path, id);
    assignFormValues(record);
    await nextTick();
    formRef.value?.clearValidate();
  } catch (error) {
    formVisible.value = false;
    ElMessage.error(errorMessage(error));
  } finally {
    formLoading.value = false;
  }
}

function assignFormValues(record?: SiteRecord) {
  clearRecord(formValues);
  for (const field of props.resource.fields) {
    const recordValue = record ? valueFor(record, field.key) : undefined;
    const defaultValue = props.resource.defaults?.[field.key];
    formValues[field.key] = recordValue ?? defaultValue ?? null;
  }
  Object.assign(formValues, props.resource.fixedValues);
}

function clearForm() {
  editingId.value = undefined;
  clearRecord(formValues);
  formRef.value?.clearValidate();
}

function formPayload() {
  const data: Record<string, SiteFieldValue | EntityId> = {};
  for (const field of props.resource.fields) {
    data[field.key] = formValues[field.key];
  }
  Object.assign(data, props.resource.fixedValues);
  if (editingId.value !== undefined) {
    data.id = editingId.value;
  }
  return data;
}

async function submitForm() {
  const valid = await formRef.value?.validate().catch(() => false);
  if (!valid) {
    return;
  }
  formLoading.value = true;
  try {
    const data = formPayload();
    if (editingId.value === undefined) {
      await createSiteEntity(props.resource.path, data);
    } else {
      await updateSiteEntity(props.resource.path, data);
    }
    ElMessage.success("保存成功");
    formVisible.value = false;
    await loadRows();
  } catch (error) {
    ElMessage.error(errorMessage(error));
  } finally {
    formLoading.value = false;
  }
}

async function confirmDelete(message: string) {
  try {
    await ElMessageBox.confirm(message, "删除确认", {
      confirmButtonText: "删除",
      cancelButtonText: "取消",
      confirmButtonClass: "el-button--danger",
      type: "warning",
    });
    return true;
  } catch (error) {
    if (error === "cancel" || error === "close") {
      return false;
    }
    throw error;
  }
}

async function handleDelete(row: SiteRecord) {
  const confirmed = await confirmDelete(
    `确定删除这条${props.resource.itemLabel}吗？`,
  );
  if (!confirmed) {
    return;
  }
  try {
    await deleteSiteEntity(props.resource.path, row.id);
    ElMessage.success("删除成功");
    await reloadAfterDelete(1);
  } catch (error) {
    ElMessage.error(errorMessage(error));
  }
}

async function handleBatchDelete() {
  const ids = [...selectedIds.value];
  if (ids.length === 0) {
    return;
  }
  const confirmed = await confirmDelete(
    `确定删除已选的 ${ids.length} 条记录吗？`,
  );
  if (!confirmed) {
    return;
  }
  try {
    await deleteSiteEntityList(props.resource.path, ids);
    selectedIds.value = [];
    ElMessage.success("批量删除成功");
    await reloadAfterDelete(ids.length);
  } catch (error) {
    ElMessage.error(errorMessage(error));
  }
}

async function reloadAfterDelete(deletedCount: number) {
  if (rows.value.length <= deletedCount && pageNo.value > 1) {
    pageNo.value -= 1;
  }
  await loadRows();
}

async function openDetail(row: SiteRecord) {
  detailRecord.value = row;
  detailVisible.value = true;
  detailLoading.value = true;
  try {
    detailRecord.value = await getSiteEntity(props.resource.path, row.id);
  } catch (error) {
    ElMessage.error(errorMessage(error));
  } finally {
    detailLoading.value = false;
  }
}

function relationKey(fieldKey: string) {
  return fieldKey.endsWith("FileId") ? fieldKey.slice(0, -2) : undefined;
}

function valueFor(record: SiteRecord, key: string) {
  const directValue = record[key];
  if (directValue !== undefined && directValue !== null) {
    return directValue;
  }
  const nestedKey = relationKey(key);
  if (!nestedKey) {
    return directValue;
  }
  const nestedValue = record[nestedKey];
  if (typeof nestedValue !== "object" || nestedValue === null) {
    return directValue;
  }
  return Reflect.get(nestedValue, "id");
}

function optionFor(options: SiteOption[] | undefined, value: unknown) {
  return options?.find((option) => option.value === value);
}

function fileUrl(value: unknown) {
  return siteFileContentUrl(value as EntityId);
}

function displayValue(
  record: SiteRecord,
  key: string,
  kind?: SiteColumnSpec["kind"],
) {
  const value = valueFor(record, key);
  if (kind === "date") {
    return formatDate(value);
  }
  if (value === undefined || value === null || value === "") {
    return "-";
  }
  if (typeof value === "boolean") {
    return value ? "是" : "否";
  }
  return String(value);
}

function displayFieldValue(field: SiteFieldSpec, value: unknown) {
  if (field.kind === "datetime" || field.kind === "date") {
    return formatDate(value);
  }
  const option = optionFor(field.options, value);
  if (option) {
    return option.label;
  }
  if (value === undefined || value === null || value === "") {
    return "-";
  }
  if (typeof value === "boolean") {
    return value ? "是" : "否";
  }
  return String(value);
}

function formatDate(value: unknown) {
  if (value === undefined || value === null || value === "") {
    return "-";
  }
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour:
      String(value).includes("T") || String(value).includes(":")
        ? "2-digit"
        : undefined,
    minute:
      String(value).includes("T") || String(value).includes(":")
        ? "2-digit"
        : undefined,
    second:
      String(value).includes("T") || String(value).includes(":")
        ? "2-digit"
        : undefined,
    hour12: false,
  }).format(date);
}

initializeQueryValues();
onMounted(loadRows);
</script>

<style scoped>
.site-crud-workspace {
  min-width: 0;
}

.site-query-form {
  margin-bottom: -18px;
}

.site-search-control {
  width: 220px;
}

.site-form-control,
.site-number-control {
  width: 100%;
}

.site-field-help {
  width: 100%;
  margin-top: 4px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 18px;
}

.site-detail-value {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.site-file-preview :deep(.el-image) {
  display: block;
  width: 48px;
  height: 40px;
  border-radius: 4px;
}

.site-detail-image {
  width: min(320px, 100%);
  height: 180px;
  border-radius: 6px;
}

:deep(.site-detail-label) {
  width: 132px;
}

@media (max-width: 767px) {
  .site-query-form :deep(.el-form-item) {
    width: 100%;
    margin-right: 0;
  }

  .site-search-control {
    width: 100%;
  }
}
</style>
