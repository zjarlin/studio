<template>
  <!-- 搜索 -->
  <ContentWrap v-meta="{ parentName: '基础设施', name: '文件配置' }">
    <UiForm
      class="-mb-15px"
      :model="queryParams"
      ref="queryFormRef"
      :inline="true"
      label-width="68px"
    >
      <UiFormItem label="配置名" prop="name">
        <UiInput
          v-model="queryParams.name"
          placeholder="请输入配置名"
          clearable
          @keyup.enter="handleQuery"
          class="!w-240px"
        />
      </UiFormItem>
      <UiFormItem label="存储器" prop="storage">
        <UiSelect
          v-model="queryParams.storage"
          placeholder="请选择存储器"
          clearable
          class="!w-240px"
        >
          <UiOption
            v-for="dict in getIntDictOptions(DICT_TYPE.INFRA_FILE_STORAGE)"
            :key="dict.value"
            :label="dict.label"
            :value="dict.value"
          />
        </UiSelect>
      </UiFormItem>
      <UiFormItem label="创建时间" prop="createTime">
        <UiDatePicker
          v-model="queryParams.createTime"
          value-format="YYYY-MM-DD HH:mm:ss"
          type="daterange"
          start-placeholder="开始日期"
          end-placeholder="结束日期"
          :default-time="[new Date('1 00:00:00'), new Date('1 23:59:59')]"
          class="!w-240px"
        />
      </UiFormItem>
      <UiFormItem>
        <UiButton @click="handleQuery">
          <Icon icon="ep:search" class="mr-5px" /> 搜索
        </UiButton>
        <UiButton @click="resetQuery">
          <Icon icon="ep:refresh" class="mr-5px" /> 重置
        </UiButton>
        <UiButton
          type="primary"
          plain
          @click="openForm('create')"
          v-if="$hasPermi(['infra:file-config:create'])"
        >
          <Icon icon="ep:plus" class="mr-5px" /> 新增
        </UiButton>
        <UiButton
          type="danger"
          plain
          :disabled="checkedIds.length === 0"
          @click="handleDeleteBatch"
          v-if="$hasPermi(['infra:file-config:delete'])"
        >
          <Icon icon="ep:delete" class="mr-5px" /> 批量删除
        </UiButton>
      </UiFormItem>
    </UiForm>
  </ContentWrap>
  <!-- 列表 -->
  <ContentWrap>
    <UiTable
      v-loading="loading"
      :data="list"
      @selection-change="handleRowCheckboxChange"
    >
      <UiTableColumn type="selection" width="55" />
      <UiTableColumn label="配置名" align="center" prop="name" />
      <UiTableColumn label="存储器" align="center" prop="storage">
        <template #default="scope">
          <dict-tag
            :type="DICT_TYPE.INFRA_FILE_STORAGE"
            :value="scope.row.storage"
          />
        </template>
      </UiTableColumn>
      <UiTableColumn label="备注" align="center" prop="remark" />
      <UiTableColumn label="主配置" align="center" prop="primary">
        <template #default="scope">
          <dict-tag
            :type="DICT_TYPE.INFRA_BOOLEAN_STRING"
            :value="scope.row.master"
          />
        </template>
      </UiTableColumn>
      <UiTableColumn
        label="创建时间"
        align="center"
        prop="createTime"
        width="180"
        :formatter="dateFormatter"
      />
      <UiTableColumn label="操作" align="center" width="240px">
        <template #default="scope">
          <UiButton
            link
            type="primary"
            @click="openForm('update', scope.row.id)"
            v-if="$hasPermi(['infra:file-config:update'])"
          >
            编辑
          </UiButton>
          <UiButton
            link
            type="primary"
            :disabled="scope.row.master"
            @click="handleMaster(scope.row.id)"
            v-if="$hasPermi(['infra:file-config:update'])"
          >
            主配置
          </UiButton>
          <UiButton link type="primary" @click="handleTest(scope.row.id)">
            测试
          </UiButton>
          <UiButton
            link
            type="danger"
            @click="handleDelete(scope.row.id)"
            v-if="$hasPermi(['infra:file-config:delete'])"
          >
            删除
          </UiButton>
        </template>
      </UiTableColumn>
    </UiTable>
    <!-- 分页 -->
    <Pagination
      :total="total"
      v-model:page="queryParams.pageNo"
      v-model:limit="queryParams.pageSize"
      @pagination="getList"
    />
  </ContentWrap>
  <!-- 表单弹窗：添加/修改 -->
  <FileConfigForm ref="formRef" @success="getList" />
</template>
<script lang="ts" setup>
import {
  FileConfigService,
  type FileConfigVO,
} from "@studio/deadcode/system-file/shared/index.ts";
import { useService } from "@zjarlin/cordis-ext/frontend/vue";
import type { EntityId } from "@zjarlin/grm-db-core";
import { DICT_TYPE, getIntDictOptions } from "@zjarlin/system-dict/dict";
import { dateFormatter } from "@zjarlin/ui-foundation/time/format-time";
import {
  UiButton,
  UiDatePicker,
  UiForm,
  UiFormItem,
  UiInput,
  UiOption,
  UiSelect,
  UiTable,
  UiTableColumn,
} from "@zjarlin/ui-overlay";
import { useMessage } from "@zjarlin/ui-ports/host/message";
import FileConfigForm from "./FileConfigForm.vue";
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const fileConfig = useService(FileConfigService);
defineOptions({ name: "InfraFileConfig" });
const message = useMessage(); // 消息弹窗
const { t } = useI18n(); // 国际化
const loading = ref(true); // 列表的加载中
const total = ref(0); // 列表的总页数
const list = ref<FileConfigVO[]>([]);
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  name: undefined,
  storage: undefined,
  createTime: [],
});
const queryFormRef = ref(); // 搜索的表单
/** 查询列表 */
const getList = async () => {
  loading.value = true;
  try {
    const data = await fileConfig.getFileConfigPage(queryParams);
    list.value = data.list;
    total.value = data.total;
  } finally {
    loading.value = false;
  }
};
/** 搜索按钮操作 */
const handleQuery = () => {
  queryParams.pageNo = 1;
  getList();
};
/** 重置按钮操作 */
const resetQuery = () => {
  queryFormRef.value.resetFields();
  handleQuery();
};
/** 添加/修改操作 */
const formRef = ref();
const openForm = (type: string, id?: EntityId) => {
  formRef.value.open(type, id);
};
/** 删除按钮操作 */
const handleDelete = async (id: EntityId) => {
  try {
    // 删除的二次确认
    await message.delConfirm();
    // 发起删除
    await fileConfig.deleteFileConfig(id);
    message.success(t("common.delSuccess"));
    // 刷新列表
    await getList();
  } catch {}
};
/** 批量删除按钮操作 */
const checkedIds = ref<EntityId[]>([]);
const handleRowCheckboxChange = (rows: FileConfigVO[]) => {
  checkedIds.value = rows.map((row) => row.id);
};
const handleDeleteBatch = async () => {
  try {
    // 删除的二次确认
    await message.delConfirm();
    // 发起批量删除
    await fileConfig.deleteFileConfigList(checkedIds.value);
    message.success(t("common.delSuccess"));
    // 刷新列表
    await getList();
  } catch {}
};
/** 主配置按钮操作 */
const handleMaster = async (id: EntityId) => {
  try {
    await message.confirm(
      '是否确认修改配置编号为"' + id + '"的数据项为主配置?',
    );
    await fileConfig.updateFileConfigMaster(id);
    message.success(t("common.updateSuccess"));
    await getList();
  } catch {}
};
/** 测试按钮操作 */
const handleTest = async (id: EntityId) => {
  try {
    const response = await fileConfig.testFileConfig(id);
    await message.confirm("是否要访问该文件？", "测试上传成功");
    window.open(response, "_blank");
  } catch {}
};
/** 初始化 **/
onMounted(() => {
  getList();
});
</script>
