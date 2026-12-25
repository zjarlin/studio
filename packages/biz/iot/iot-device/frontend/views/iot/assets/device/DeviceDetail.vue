<!-- 已固化为源码：由 Studio 生成后转为人工维护；生成链已于 2026-11-13 退役，本文件属于手写维护代码。 -->
<template>
  <UiDialog
    v-model="dialogVisible"
    class="detail-workspace-dialog"
    destroy-on-close
    fullscreen
    :show-close="true"
    :before-close="closeWorkspace"
  >
    <template #header>
      <div class="detail-workspace__header">
        <div class="detail-workspace__identity">
          <strong>{{ workspaceTitle }}</strong>
          <span v-if="workspaceSubtitle">{{ workspaceSubtitle }}</span>
        </div>
        <dict-tag
          v-if="detail?.status != null"
          type="common_status"
          :value="detail.status"
        />
      </div>
    </template>

    <div class="detail-workspace">
      <div
        v-if="detail && mode !== 'create'"
        class="detail-workspace__summary-bar flex flex-wrap items-center gap-x-6 gap-y-2 rounded-md bg-fill px-3 py-2 text-[13px]"
      >
        <span
          v-for="item in summaryItems"
          :key="item.label"
          class="detail-workspace__summary-item inline-flex items-baseline gap-1.5"
        >
          <span class="text-muted">{{ item.label }}</span>
          <strong class="text-strong">{{ item.value }}</strong>
        </span>
      </div>
      <p
        v-if="detail && mode !== 'create' && !hasAssemblyPanels"
        class="detail-workspace__panels-note m-0 rounded-md border border-dashed border-line px-3 py-2 text-[12px] text-muted"
      >
        装配面板未启用，实时数据 / 采集历史 / 接入 / 动作 / 事件不可用。
      </p>
      <UiTabs
        v-model="activeTab"
        class="detail-workspace__tabs"
        :before-leave="leavePanel"
        @tab-change="loadActiveTab"
      >
        <UiTabPane label="基本信息" name="basic">
          <div class="detail-workspace__pane-scroll">
            <IotDeviceForm
              ref="formRef"
              :readonly="mode === 'view'"
              :record="detail"
              :show-title="false"
              @success="handleFormSuccess"
            />
          </div>
        </UiTabPane>
        <UiTabPane
          v-if="observationsPanel"
          label="实时数据"
          name="observations"
          :disabled="detail?.id == null"
        >
          <template v-if="activeTab === 'observations'">
            <DetailWorkspacePanel
              ref="activePanel"
              v-if="activeTab === 'observations'"
              panel-key="iot.assembly.observations"
              :owner="{ modelCode: 'iotDevice', id: detail?.id ?? '' }"
              :record="detail"
              @refresh="refreshPanel"
            />
          </template>
        </UiTabPane>
        <!-- 采集历史紧跟实时数据：两者是同一份数据的两个时间尺度（此刻 / 过去），
             中间隔着配置页签会让人以为它们是两件不相干的事。 -->
        <UiTabPane
          v-if="historyPanel"
          label="采集历史"
          name="history"
          :disabled="detail?.id == null"
        >
          <template v-if="activeTab === 'history'">
            <DetailWorkspacePanel
              ref="activePanel"
              v-if="activeTab === 'history'"
              panel-key="iot.assembly.history"
              :owner="{ modelCode: 'iotDevice', id: detail?.id ?? '' }"
              :record="detail"
              @refresh="refreshPanel"
            />
          </template>
        </UiTabPane>
        <!-- 计算点位紧跟采集历史：它产出的是同一种样本（实时值 + 历史曲线 + 可进告警），
             只是来源从「现场地址」换成「已有测点的公式」。放在配置类页签之后会让人
             以为它只是又一份配置。 -->
        <UiTabPane
          v-if="computedPanel"
          label="计算点位"
          name="computed"
          :disabled="detail?.id == null"
        >
          <template v-if="activeTab === 'computed'">
            <DetailWorkspacePanel
              ref="activePanel"
              v-if="activeTab === 'computed'"
              panel-key="iot.assembly.computed"
              :owner="{ modelCode: 'iotDevice', id: detail?.id ?? '' }"
              :record="detail"
              @refresh="refreshPanel"
            />
          </template>
        </UiTabPane>
        <UiTabPane
          v-if="componentsPanel"
          label="组件"
          name="components"
          :disabled="detail?.id == null"
        >
          <template v-if="activeTab === 'components'">
            <DetailWorkspacePanel
              ref="activePanel"
              v-if="activeTab === 'components'"
              panel-key="iot.assembly.components"
              :owner="{ modelCode: 'iotDevice', id: detail?.id ?? '' }"
              :record="detail"
              @refresh="refreshPanel"
            />
          </template>
        </UiTabPane>
        <!-- 连接与点位按实例合并为「接入」：一个实例只有一条连接，点位就挂在这条连接下，
             拆成两个页签等于让人来回跳着确认自己配的是同一台表。 -->
        <UiTabPane
          v-if="accessPanel"
          label="接入"
          name="access"
          :disabled="detail?.id == null"
        >
          <template v-if="activeTab === 'access'">
            <DetailWorkspacePanel
              ref="activePanel"
              v-if="activeTab === 'access'"
              panel-key="iot.assembly.access"
              :owner="{ modelCode: 'iotDevice', id: detail?.id ?? '' }"
              :record="detail"
              @refresh="refreshPanel"
            />
          </template>
        </UiTabPane>
        <UiTabPane
          v-if="actionsPanel"
          label="动作"
          name="actions"
          :disabled="detail?.id == null"
        >
          <template v-if="activeTab === 'actions'">
            <DetailWorkspacePanel
              ref="activePanel"
              v-if="activeTab === 'actions'"
              panel-key="iot.assembly.actions"
              :owner="{ modelCode: 'iotDevice', id: detail?.id ?? '' }"
              :record="detail"
              @refresh="refreshPanel"
            />
          </template>
        </UiTabPane>
        <UiTabPane
          v-if="eventsPanel"
          label="事件"
          name="events"
          :disabled="detail?.id == null"
        >
          <template v-if="activeTab === 'events'">
            <DetailWorkspacePanel
              ref="activePanel"
              v-if="activeTab === 'events'"
              panel-key="iot.assembly.events"
              :owner="{ modelCode: 'iotDevice', id: detail?.id ?? '' }"
              :record="detail"
              @refresh="refreshPanel"
            />
          </template>
        </UiTabPane>
      </UiTabs>
    </div>
  </UiDialog>
</template>

<script setup lang="ts">
import { UiDialog, UiTabs, UiTabPane } from '@zjarlin/ui-overlay'
import { ref, computed, nextTick } from "vue";
import { useService } from "@zjarlin/cordis-ext/frontend/vue";
// 弹窗按 flex 分配高度、只让 .el-tab-pane 滚动的全局规则：
// .el-overlay-dialog 在组件作用域之外，只能走模块级样式表。
import "../detail-workspace.css";
import DetailWorkspacePanel from "@zjarlin/ui-compose/detail-workspace-panel";
import { useWorkspacePanel } from "@zjarlin/ui-compose/detail-workspace-panel/registry";
import IotDeviceForm from "./DeviceForm.vue";
import {
  IOT_DEVICE_SERVICE_TOKEN,
  type EntityId,
  type EntityRecord,
  type WorkspaceMode,
} from "../../../../../shared/index.ts";
import type { AssemblyOverviewView } from "../../../../../shared/assembly.ts";

defineOptions({ name: "IotDeviceDetailWorkspace" });

const dialogVisible = ref(false);
const loading = ref(false);
const detail = ref<EntityRecord>();
const overview = ref<AssemblyOverviewView>();
// 服务可装卸：用会重算的 `useService(..., { reactive: true })`（一次性读会在卸载后仍握旧实例）。
const service = useService(IOT_DEVICE_SERVICE_TOKEN, { reactive: true });
const activeTab = ref("basic");
// 页签由注册表决定：提供方（装配包）装着才有这些标签页，卸掉就整组消失。
// 不能写成静态 v-if="false" 或干脆常显空白面板 —— 前者让功能装不上，后者让人以为页面坏了。
// 每个页签的开关都是**顶层** `const`，不能收进一个普通对象再 `panels.models`：
// `<script setup>` 只自动解包顶层 ref，对象里的 ref 在模板里是「真值对象」，
// `v-if` 永远成立 —— 页签装上就再也去不掉（卸载后点开是空白面板）。
const observationsPanel = useWorkspacePanel("iot.assembly.observations");
const historyPanel = useWorkspacePanel("iot.assembly.history");
// 计算点位：用已有测点算新测点。产出与现场测点同一份样本，所以与上面两页并排。
const computedPanel = useWorkspacePanel("iot.assembly.computed");
// 「模型」不再是独立页签：设备的能力来源（组件 / 本体模型 / 私有能力）是同一件事，
// 统一在「组件」页里分块呈现（见 `ComponentAssembly.vue`）。注册表的
// `iot.assembly.models` 仍然存在，兼容其它宿主把它单独挂出来的形态。
const componentsPanel = useWorkspacePanel("iot.assembly.components");
const accessPanel = useWorkspacePanel("iot.assembly.access");
const actionsPanel = useWorkspacePanel("iot.assembly.actions");
const eventsPanel = useWorkspacePanel("iot.assembly.events");

const hasAssemblyPanels = computed(
  () =>
    observationsPanel.value ||
    historyPanel.value ||
    componentsPanel.value ||
    accessPanel.value ||
    actionsPanel.value ||
    eventsPanel.value,
);

const emit = defineEmits<{ success: [id?: EntityId] }>();
const mode = ref<WorkspaceMode>("view");
const formRef = ref();

const loadDetail = async (id: EntityId) => {
  if (!service.value) return;
  loading.value = true;
  try {
    detail.value = await service.value.getIotDevice(id);
  } finally {
    loading.value = false;
  }
};

const handleFormSuccess = async (savedId?: EntityId) => {
  // 把新记录 id 交给父级：设备归属产品只能通过装配接口写入，父级需要这个 id。
  emit("success", savedId);
  if (savedId === undefined) {
    dialogVisible.value = false;
    return;
  }
  await loadDetail(savedId);
  mode.value = "update";
  await loadActiveTab();
};

const open = async (
  nextMode: WorkspaceMode,
  id?: EntityId,
  defaults?: Record<string, unknown>,
  nextOverview?: AssemblyOverviewView,
) => {
  activeTab.value = "basic";
  mode.value = nextMode;
  detail.value = undefined;
  overview.value = nextOverview;
  dialogVisible.value = true;
  if (id !== undefined) {
    await loadDetail(id);
    await loadActiveTab();
  }
  await nextTick();
  await formRef.value?.open(
    nextMode === "view" ? "update" : nextMode,
    id,
    defaults,
    detail.value,
  );
};
const activePanel = ref<{ beforeLeave?: () => Promise<boolean> }>();
const leavePanel = async () => {
  if ((await formRef.value?.beforeLeave?.()) === false) return false;
  return (await activePanel.value?.beforeLeave?.()) !== false;
};
// leavePanel 已经覆盖基本信息表单和子页签，关闭时不要重复询问。
const closeWorkspace = async (done: () => void) => {
  if (!(await leavePanel())) return;
  done();
};
const refreshPanel = async () => {
  if (!detail.value || !service.value) return;
  detail.value = await service.value.getIotDevice(detail.value.id);
  emit("success");
};

const loadActiveTab = async () => {
  if (!detail.value) return;
  switch (activeTab.value) {
  }
};

const readValue = (source: unknown, propertyPath: string): unknown => {
  return propertyPath.split(".").reduce<unknown>((value, key) => {
    if (!value || typeof value !== "object") return undefined;
    return (value as Record<string, unknown>)[key];
  }, source);
};

const displayValue = (value: unknown): string => {
  if (value === undefined || value === null || value === "") return "-";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
};

const workspaceTitle = computed(() => {
  if (mode.value === "create") return "新增设备";
  return displayValue(readValue(detail.value, "name"));
});
const workspaceSubtitle = computed(() =>
  detail.value
    ? "设备唯一标识：" + displayValue(readValue(detail.value, "deviceKey"))
    : "",
);

const summaryItems = computed(() => {
  if (!detail.value) return [];
  const categories = Array.isArray(detail.value.categories)
    ? detail.value.categories
        .map((item) =>
          item && typeof item === "object"
            ? String((item as Record<string, unknown>).name ?? "")
            : "",
        )
        .filter(Boolean)
    : [];
  return [
    {
      label: "所属产品",
      value: displayValue(readValue(detail.value, "product.name")),
    },
    {
      label: "分类",
      value: categories.length > 0 ? categories.join(" / ") : "-",
    },
    {
      label: "最后上报",
      value:
        overview.value?.lastSampledAt ||
        displayValue(detail.value.activeTime ?? detail.value.onlineTime),
    },
    { label: "安装日期", value: displayValue(detail.value.installDate) },
    {
      label: "采集点数",
      value:
        overview.value === undefined ? "-" : String(overview.value.pointCount),
    },
  ];
});

defineExpose({ open });
</script>
<style scoped>
.detail-workspace__overview {
  display: flex;
  align-items: flex-start;
  gap: 16px;
}
.detail-workspace__summary {
  flex: 1;
  min-width: 0;
}
.detail-workspace__image {
  width: 112px;
  height: 112px;
  flex-shrink: 0;
}
@media (max-width: 640px) {
  .detail-workspace__overview {
    flex-wrap: wrap;
  }
  .detail-workspace__summary {
    flex-basis: 100%;
  }
}
.detail-workspace {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 110px);
  min-height: 0;
  gap: 16px;
}

.detail-workspace__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  width: 100%;
}

.detail-workspace__identity,
.detail-workspace__header-actions {
  display: flex;
  align-items: center;
  gap: 16px;
}

.detail-workspace__header strong {
  font-size: 18px;
}

.detail-workspace__header span {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

/* 页签头的位置归 Element Plus 管：.el-tabs--top 自己决定方向（2.10.7 起是 column + order:-1，
   更早是 column-reverse），DOM 顺序也由它的 swapChildren 调整。这里只分配高度，
   **不要再写 flex-direction** —— 沿用旧版写法 column-reverse 会在 2.14 上把页签头翻到底部
   （2026-11-28 实测：页签头 top=830、内容 top=58，正是「页签跑到页面最下面」）。 */
.detail-workspace__tabs {
  flex: 1 1 auto;
  min-height: 0;
}
.detail-workspace__pane-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
}

/* 基本信息较长（含地图），保存/重置操作条吸顶，滚动时仍可提交。 */
.detail-workspace__pane-scroll :deep(.generated-form__header) {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--el-bg-color);
}

.detail-workspace__tabs :deep(.el-tabs__content) {
  flex: 1 1 auto;
  min-height: 0;
}

.detail-workspace__tab-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
  color: var(--el-text-color-secondary);
}

/* Element Plus 的 .el-tabs__content 默认 overflow:hidden；装配页签内容较长时会被直接裁掉，
   且 .el-dialog__body 高度被固定，外层不会出现滚动条。让每个 pane 自己承担滚动，
   校验标红/长表单才能滚到；基本信息里的 .pane-scroll 仍是内层滚动容器，不受影响。 */
.detail-workspace__tabs :deep(.el-tab-pane) {
  flex: 1 1 auto;
  min-height: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: auto;
}

.detail-workspace-dialog :deep(.el-dialog__body) {
  height: calc(100vh - 110px);
  overflow: auto;
}
</style>
