<template>
  <ContentWrap v-meta="{ parentName: '告警管理', name: '告警接收人' }">
    <div class="flex justify-between items-center">
      <strong class="iot-alert-recipient__title">告警接收人</strong>
      <div class="flex items-center">
        <UiButton type="primary" @click="openForm('create')">
          <Icon class="mr-5px" icon="ep:plus" />新增接收人
        </UiButton>
        <UiButton
          :disabled="checkedIds.length === 0"
          plain
          type="danger"
          @click="handleBatchDelete"
        >
          <Icon class="mr-5px" icon="ep:delete" />批量删除
        </UiButton>
      </div>
    </div>
  </ContentWrap>
  <ContentWrap>
    <Form
      ref="queryFormRef"
      v-model="queryParams"
      :schema="queryFields"
      inline
      class="-mb-15px"
    >
      <template #action>
        <UiButton type="primary" @click="handleQuery">
          <Icon class="mr-5px" icon="ep:search" />查询
        </UiButton>
        <UiButton @click="resetQuery">
          <Icon class="mr-5px" icon="ep:refresh" />重置
        </UiButton>
      </template>
    </Form>
  </ContentWrap>
  <ContentWrap>
    <UiTable
      v-loading="loading"
      :data="list"
      border
      row-key="id"
      stripe
      @selection-change="handleSelectionChange"
    >
      <UiTableColumn type="selection" width="50" />
      <UiTableColumn label="姓名" min-width="140" prop="name" />
      <UiTableColumn label="手机号码" min-width="140" prop="mobile">
        <template #default="{ row }">{{ row.mobile || "-" }}</template>
      </UiTableColumn>
      <UiTableColumn label="邮箱地址" min-width="200" prop="email">
        <template #default="{ row }">{{ row.email || "-" }}</template>
      </UiTableColumn>
      <UiTableColumn label="状态" width="90" prop="status">
        <template #default="{ row }">
          <dict-tag :type="DICT_TYPE.COMMON_STATUS" :value="row.status" />
        </template>
      </UiTableColumn>
      <UiTableColumn label="创建时间" prop="createTime" width="180">
        <template #default="{ row }">
          {{
            row.createTime
              ? formatTime(row.createTime, "yyyy-MM-dd HH:mm:ss")
              : "-"
          }}
        </template>
      </UiTableColumn>
      <UiTableColumn fixed="right" label="操作" width="140">
        <template #default="{ row }">
          <UiButton
            link
            size="small"
            type="primary"
            @click="openForm('update', row)"
            >编辑</UiButton
          >
          <UiButton
            link
            size="small"
            type="danger"
            @click="handleDelete(row.id)"
            >删除</UiButton
          >
        </template>
      </UiTableColumn>
    </UiTable>
    <Pagination
      v-model:limit="queryParams.pageSize"
      v-model:page="queryParams.pageNo"
      :total="total"
      @pagination="getList"
    />
  </ContentWrap>
  <DrawerForm ref="formRef" @success="getList" />
</template>
<script setup lang="ts">
import { UiButton, UiTable, UiTableColumn } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { useService } from "@zjarlin/cordis-ext/frontend/vue";
import {
  PushRecipientService,
  type PushRecipient,
} from "../../../../../shared/index.ts";
import type { EntityId } from "@zjarlin/grm-db-core";
import { DICT_TYPE, getIntDictOptions } from "@zjarlin/system-dict-ui/dict";
import { formatTime } from "@zjarlin/ui-foundation/time/format-time";
import type { FormSchema } from "@zjarlin/ui-foundation/types";
import { Form, type FormExpose } from "@zjarlin/ui-form-kit/form";
import DrawerForm from "./RecipientForm.vue";
// 告警接收人是 IoT 域能力，不是某个应用的私有页面：studio/packages/biz/iot 是唯一实现，
// 各应用只保留一个薄壳转调本页，避免同一张表在两个仓库各写一遍。
defineOptions({ name: "IotAlertRecipient" });
const recipient = useService(PushRecipientService);
const message = useMessage();
const loading = ref(true);
const list = ref<PushRecipient[]>([]);
const total = ref(0);
const checkedIds = ref<EntityId[]>([]);
const queryFormRef = ref<FormExpose>();
const formRef = ref();
const emptyQuery = () => ({
  name: undefined as string | undefined,
  mobile: undefined as string | undefined,
  email: undefined as string | undefined,
  status: undefined as number | undefined,
});
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  ...emptyQuery(),
});
const onEnterQuery = (event: KeyboardEvent) => {
  if (event.key === "Enter") handleQuery();
};
const queryFields: FormSchema[] = [
  {
    field: "name",
    label: "姓名",
    component: "Input",
    componentProps: {
      class: "!w-180px",
      clearable: true,
      placeholder: "请输入姓名",
      onKeyup: onEnterQuery,
    },
  },
  {
    field: "mobile",
    label: "手机号码",
    component: "Input",
    componentProps: {
      class: "!w-180px",
      clearable: true,
      placeholder: "请输入手机号码",
      onKeyup: onEnterQuery,
    },
  },
  {
    field: "email",
    label: "邮箱地址",
    component: "Input",
    componentProps: {
      class: "!w-180px",
      clearable: true,
      placeholder: "请输入邮箱地址",
      onKeyup: onEnterQuery,
    },
  },
  {
    field: "status",
    label: "状态",
    component: "Select",
    componentProps: {
      class: "!w-120px",
      clearable: true,
      placeholder: "全部",
      options: getIntDictOptions(DICT_TYPE.COMMON_STATUS),
    },
  },
  { field: "action", formItemProps: { labelWidth: "0px" } },
];
const getList = async () => {
  loading.value = true;
  try {
    const page = await recipient.getPage(queryParams);
    list.value = page.list;
    total.value = page.total;
  } finally {
    loading.value = false;
  }
};
const handleQuery = () => {
  queryParams.pageNo = 1;
  getList();
};
const resetQuery = () => {
  queryFormRef.value?.getElFormRef()?.resetFields();
  Object.assign(queryParams, emptyQuery());
  handleQuery();
};
const openForm = (type: "create" | "update", row?: PushRecipient) => {
  formRef.value?.open(type, row);
};
const handleSelectionChange = (rows: PushRecipient[]) => {
  checkedIds.value = rows.map((row) => row.id!).filter(Boolean);
};
const handleDelete = async (id: EntityId) => {
  try {
    await message.delConfirm();
    await recipient.delete(id);
    message.success("删除成功");
    await getList();
  } catch {}
};
const handleBatchDelete = async () => {
  if (checkedIds.value.length === 0) return;
  try {
    await message.delConfirm();
    await recipient.deleteList(checkedIds.value);
    checkedIds.value = [];
    message.success("删除成功");
    await getList();
  } catch {}
};
onMounted(getList);
</script>
<style scoped>
.iot-alert-recipient__title {
  font-size: 16px;
  padding-left: 8px;
  border-left: 3px solid var(--el-text-color-primary);
}
</style>
