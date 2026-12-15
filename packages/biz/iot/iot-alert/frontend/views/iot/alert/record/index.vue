<template>
  <AlertWorkflow
    v-meta="{
      parentName: '告警中心',
      parent: '/iot/alert-center',
      path: '/iot/alert/record',
      name: '告警记录',
    }"
  >
    <ContentWrap>
      <Form
        ref="queryFormRef"
        v-model="queryParams"
        :schema="queryFields"
        inline
        class="-mb-15px"
      >
        <template #action>
          <el-button type="primary" @click="handleQuery">
            <Icon class="mr-5px" icon="ep:search" />查询
          </el-button>
          <el-button @click="resetQuery">
            <Icon class="mr-5px" icon="ep:refresh" />重置
          </el-button>

          <el-button link @click="queryExpanded = !queryExpanded">
            {{ queryExpanded ? "收起" : "展开" }}
            <Icon :icon="queryExpanded ? 'ep:arrow-up' : 'ep:arrow-down'" />
          </el-button>
        </template>
      </Form>
    </ContentWrap>

    <ContentWrap>
      <el-table v-loading="loading" :data="list" row-key="id" stripe>
        <el-table-column label="告警时间" prop="alarmTime" width="180">
          <template #default="{ row }">
            {{
              row.alarmTime
                ? formatTime(asUtcInstant(row.alarmTime), "yyyy-MM-dd HH:mm:ss")
                : "-"
            }}
          </template>
        </el-table-column>
        <el-table-column label="设备" min-width="160">
          <template #default="{ row }">
            <div>{{ row.deviceName || row.deviceCode || "-" }}</div>
            <div
              v-if="row.deviceName && row.deviceCode"
              class="text-12px text-gray-500"
            >
              {{ row.deviceCode }}
            </div>
          </template>
        </el-table-column>
        <el-table-column label="联动规则" min-width="130" prop="ruleName" />
        <el-table-column label="告警级别" width="90">
          <template #default="{ row }">
            <el-tag
              v-if="row.alarmLevel"
              :type="alarmLevelTagType(row.alarmLevel)"
            >
              {{ alarmLevelLabel(row.alarmLevel) }}
            </el-tag>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column
          label="告警内容"
          min-width="260"
          prop="alarmContent"
          show-overflow-tooltip
        />
        <el-table-column label="告警状态" width="100">
          <template #default="{ row }">
            <el-tag
              v-if="row.alarmStatus"
              :type="lifecycleTagType(row.alarmStatus)"
              size="small"
            >
              {{ lifecycleLabel(row.alarmStatus) }}
            </el-tag>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column label="处理状态" width="100">
          <template #default="{ row }">
            <el-tag :type="processStatusType(row.processStatus)">
              {{ processStatusLabel(row.processStatus) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="处理信息" min-width="180">
          <template #default="{ row }">
            <div>{{ row.processDescription || "-" }}</div>
            <div v-if="row.processTime" class="mt-3px text-12px text-gray-500">
              {{
                formatTime(asUtcInstant(row.processTime), "yyyy-MM-dd HH:mm:ss")
              }}
            </div>
          </template>
        </el-table-column>
        <el-table-column fixed="right" label="操作" width="180">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDetail(row)"
              >轨迹</el-button
            >
            <el-button
              v-if="
                row.processStatus !== 'PROCESSED' &&
                $hasPermi(['POST:/iot/fault-alarm/**'])
              "
              link
              type="primary"
              @click="handleProcess(row)"
              >处理</el-button
            >
            <span
              v-else-if="row.processStatus === 'PROCESSED'"
              class="text-gray-400"
              >已完成</span
            >
          </template>
        </el-table-column>
      </el-table>
      <Pagination
        v-model:limit="queryParams.pageSize"
        v-model:page="queryParams.pageNo"
        :total="total"
        @pagination="getList"
      />
    </ContentWrap>

    <Dialog v-model="detailVisible" title="告警详情与轨迹" width="920px">
      <div v-loading="detailLoading">
        <div class="mb-10px flex flex-wrap gap-x-30px gap-y-4px text-13px">
          <div>告警 ID：{{ detail?.alarmId ?? "-" }}</div>
          <div>
            生命周期：
            <el-tag
              v-if="detail?.alarmStatus"
              :type="lifecycleTagType(detail.alarmStatus)"
              size="small"
            >
              {{ lifecycleLabel(detail.alarmStatus) }}
            </el-tag>
            <span v-else>-</span>
          </div>
          <div>触发时间：{{ formatInstant(detail?.firingSince) }}</div>
          <div>确认时间：{{ formatInstant(detail?.ackAt) }}</div>
          <div>最后通知时间：{{ formatInstant(detail?.lastNotifiedAt) }}</div>
          <div>恢复时间：{{ formatInstant(detail?.recoverTime) }}</div>
        </div>

        <div class="mb-8px font-bold">状态轨迹</div>
        <el-table :data="detail?.events ?? []" border size="small">
          <el-table-column label="时间" width="180">
            <template #default="{ row }">{{
              formatInstant(row.occurredAt)
            }}</template>
          </el-table-column>
          <el-table-column label="事件" width="150">
            <template #default="{ row }">{{
              eventLabel(row.eventType)
            }}</template>
          </el-table-column>
          <el-table-column label="状态变化" min-width="180">
            <template #default="{ row }">
              {{ lifecycleLabel(row.fromState) }} →
              {{ lifecycleLabel(row.toState) }}
            </template>
          </el-table-column>
          <el-table-column label="说明" min-width="200" prop="note" />
        </el-table>

        <div class="mt-15px mb-8px font-bold">投递回执</div>
        <el-table :data="detail?.deliveries ?? []" border size="small">
          <el-table-column label="时间" width="180">
            <template #default="{ row }">{{
              formatInstant(row.createdAt)
            }}</template>
          </el-table-column>
          <el-table-column label="渠道" width="140">
            <template #default="{ row }">{{
              channelLabel(row.channel)
            }}</template>
          </el-table-column>
          <el-table-column
            label="收件人"
            min-width="180"
            prop="recipient"
            show-overflow-tooltip
          />
          <el-table-column label="状态" width="100" prop="state" />
          <el-table-column label="次数" width="80" prop="attempts" />
          <el-table-column
            label="错误"
            min-width="200"
            prop="error"
            show-overflow-tooltip
          />
        </el-table>
      </div>
      <template #footer>
        <el-button @click="detailVisible = false">关闭</el-button>
        <el-button
          v-if="detail?.alarmStatus === 'ACTIVE'"
          type="primary"
          :loading="detailLoading"
          @click="handleAcknowledge"
          >确认告警</el-button
        >
        <el-button
          v-if="
            detail && detail.alarmStatus && detail.alarmStatus !== 'RECOVERED'
          "
          type="success"
          :loading="detailLoading"
          @click="handleRecover"
          >人工恢复</el-button
        >
      </template>
    </Dialog>
  </AlertWorkflow>
</template>

<script setup lang="ts">
import { ElMessageBox } from "element-plus";
import { useService } from "@zjarlin/cordis-ext/frontend/vue";
import {
  AlarmLifecycleService,
  FaultAlarmService,
  NOTIFY_CHANNELS,
  type AlarmLifecycleDetail,
  type FaultAlarmProcessStatus,
  type FaultAlarmRecord,
} from "../../../../../shared/index.ts";
import {
  ALARM_LEVEL_OPTIONS,
  alarmLevelLabel,
  alarmLevelTagType,
} from "../alarm/alarmSocket.mjs";
import { formatTime } from "@zjarlin/ui-foundation/time/format-time";
import type { FormSchema } from "@zjarlin/ui-foundation/types";
import { Form, type FormExpose } from "@zjarlin/ui-form-kit/form";
import { asUtcInstant, asUtcWallClock } from "./alarm-time.ts";

import { AlertWorkflow } from "@zjarlin/iot-alert-ui/alert-center";
import { computed, ref, reactive, onMounted } from "vue";

defineOptions({ name: "IotAlertRecord" });

const lifecycleService = useService(AlarmLifecycleService);
const faultAlarmService = useService(FaultAlarmService);
const message = useMessage();
const loading = ref(false);
const list = ref<FaultAlarmRecord[]>([]);
const total = ref(0);
const queryFormRef = ref<FormExpose>();
const queryExpanded = ref(false);
const detailVisible = ref(false);
const detailLoading = ref(false);
const detail = ref<AlarmLifecycleDetail | null>(null);
const emptyQuery = () => ({
  deviceName: undefined as string | undefined,
  ruleName: undefined as string | undefined,
  alarmLevel: undefined as string | undefined,
  processStatus: undefined as FaultAlarmProcessStatus | undefined,
  alarmTime: [] as string[],
});

const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  ...emptyQuery(),
});

const onEnterQuery = (event: KeyboardEvent) => {
  if (event.key === "Enter") handleQuery();
};

const queryFields = computed<FormSchema[]>(() => [
  {
    field: "deviceName",
    label: "设备名称",
    component: "Input",
    componentProps: {
      class: "!w-180px",
      clearable: true,
      placeholder: "请输入设备名称",
      onKeyup: onEnterQuery,
    },
  },
  {
    field: "ruleName",
    label: "规则名称",
    component: "Input",
    componentProps: {
      class: "!w-180px",
      clearable: true,
      placeholder: "请输入规则名称",
      onKeyup: onEnterQuery,
    },
  },
  {
    field: "alarmLevel",
    label: "告警级别",
    component: "Select",
    componentProps: {
      class: "!w-150px",
      clearable: true,
      placeholder: "请选择级别",
      options: [...ALARM_LEVEL_OPTIONS],
    },
  },
  ...(queryExpanded.value
    ? ([
        {
          field: "processStatus",
          label: "处理状态",
          component: "Select",
          componentProps: {
            class: "!w-150px",
            clearable: true,
            placeholder: "请选择状态",
            options: [
              { label: "未处理", value: "PENDING" },
              { label: "处理中", value: "PROCESSING" },
              { label: "已处理", value: "PROCESSED" },
            ],
          },
        },
        {
          field: "alarmTime",
          label: "告警时间",
          component: "DatePicker",
          componentProps: {
            class: "!w-360px",
            type: "datetimerange",
            valueFormat: "YYYY-MM-DD HH:mm:ss",
            startPlaceholder: "开始时间",
            endPlaceholder: "结束时间",
          },
        },
      ] as FormSchema[])
    : []),
  { field: "action", formItemProps: { labelWidth: "0px" } },
]);

const processStatusLabel = (status?: FaultAlarmProcessStatus) =>
  ({ PENDING: "未处理", PROCESSING: "处理中", PROCESSED: "已处理" })[
    status ?? "PENDING"
  ];

const processStatusType = (status?: FaultAlarmProcessStatus) =>
  ({ PENDING: "danger", PROCESSING: "warning", PROCESSED: "success" })[
    status ?? "PENDING"
  ] as "danger" | "warning" | "success";

// 状态机收敛为三态：ACTIVE → ACKNOWLEDGED → RECOVERED（恢复可跳过确认）。
// 后三个是历史值兼容显示：迁移已把它们归一，只有未跑迁移的旧库才会出现。
const LIFECYCLE_LABELS: Record<string, string> = {
  ACTIVE: "告警中",
  ACKNOWLEDGED: "已确认",
  RECOVERED: "已恢复",
  CLOSED: "已关闭",
  PENDING: "去抖中",
  FIRING: "已触发",
  RECOVERING: "恢复观察中",
};

// DEBOUNCE/BREACH/CLEAR_WATCH/CLEAR_RESET/RECOVER 是 JVM 时代的历史轨迹事件，
// 新代码只产生 STATE_CHANGE（创建）、ACK（确认）、MANUAL_RECOVER（恢复）。
const EVENT_LABELS: Record<string, string> = {
  DEBOUNCE: "进入去抖",
  BREACH: "确认触发",
  ACK: "人工确认",
  CLEAR_WATCH: "进入恢复观察",
  CLEAR_RESET: "清除观察",
  RECOVER: "自动恢复",
  MANUAL_RECOVER: "人工恢复",
  STATE_CHANGE: "状态变化",
};

const lifecycleLabel = (state?: string | null) =>
  state ? (LIFECYCLE_LABELS[state] ?? state) : "-";

const lifecycleTagType = (
  state?: string | null,
): "info" | "danger" | "warning" | "success" =>
  ({
    ACTIVE: "danger",
    ACKNOWLEDGED: "warning",
    RECOVERED: "success",
    CLOSED: "info",
    PENDING: "info",
    FIRING: "danger",
    RECOVERING: "warning",
  })[state ?? "ACTIVE"] as "info" | "danger" | "warning" | "success";

const eventLabel = (type: string) => EVENT_LABELS[type] ?? type;

const channelLabel = (channel: number) =>
  NOTIFY_CHANNELS.find((item) => item.value === channel)?.label ??
  String(channel);

const formatInstant = (value?: string | null) =>
  value ? formatTime(asUtcInstant(value), "yyyy-MM-dd HH:mm:ss") : "-";

const openDetail = async (row: FaultAlarmRecord) => {
  detailVisible.value = true;
  detailLoading.value = true;
  detail.value = null;
  try {
    detail.value = await lifecycleService.detail(row.id);
  } finally {
    detailLoading.value = false;
  }
};

const handleAcknowledge = async () => {
  if (!detail.value) return;
  detailLoading.value = true;
  try {
    await lifecycleService.acknowledge(detail.value.alarmId);
    message.success("已确认");
    detail.value = await lifecycleService.detail(detail.value.alarmId);
  } finally {
    detailLoading.value = false;
  }
};

const handleRecover = async () => {
  if (!detail.value) return;
  detailLoading.value = true;
  try {
    await lifecycleService.recover(detail.value.alarmId);
    message.success("已恢复");
    detail.value = await lifecycleService.detail(detail.value.alarmId);
    await getList();
  } finally {
    detailLoading.value = false;
  }
};

// `BETWEEN` 查询字段的两端是 alarmTime / alarmTimeEnd 两个独立参数；
// 日期选择器给的是本地墙钟，先转到 UTC 墙钟才能和库里的 alarm_time 对上。
const requestParamsOf = () => {
  const { alarmTime, ...rest } = queryParams;
  const [start, end] = alarmTime ?? [];
  return {
    ...rest,
    ...(start ? { alarmTime: asUtcWallClock(start) } : {}),
    ...(end ? { alarmTimeEnd: asUtcWallClock(end) } : {}),
  };
};

const getList = async () => {
  loading.value = true;
  try {
    const page = await faultAlarmService.getPage(requestParamsOf());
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
  queryExpanded.value = false;
  queryFormRef.value?.getElFormRef()?.resetFields();
  Object.assign(queryParams, emptyQuery());
  handleQuery();
};

const handleProcess = async (row: FaultAlarmRecord) => {
  try {
    const { value } = await ElMessageBox.prompt("请输入处理说明", "处理告警", {
      confirmButtonText: "确定",
      cancelButtonText: "取消",
      inputType: "textarea",
      inputValidator: (text) => Boolean(text?.trim()) || "处理说明不能为空",
    });
    await faultAlarmService.process(row.id, value.trim());
    message.success("处理成功");
    await getList();
  } catch {}
};

onMounted(getList);
</script>
