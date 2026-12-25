<!--
  产品分类 / 设备分类共用的维护面板（抽屉内容）。

  两种分类在业务上是同一件事——「按名字分组的一棵树」，接口形状也一一对应，
  所以只有这一份组件；`kind` 决定走哪套接口、标题怎么写、要不要排序值。
  之前产品分类与设备分类各有一份页面 + 表单 + 详情，改一处必然漏另一处，
  这里合并后不再有第二套实现。

  行级动作与产品树保持一致：编辑、删除是图标按钮且常驻可见，不折叠进「更多」。
-->
<template>
  <ContentWrap>
    <div
      class="category-toolbar flex flex-wrap items-center justify-between gap-3"
    >
      <UiInput
        v-model="keyword"
        class="flex-[1_1_100%] max-w-none"
        clearable
        :placeholder="`搜索${source?.label ?? '分类'}`"
      />
      <div
        class="category-toolbar__actions flex flex-[1_1_100%] items-center justify-end gap-2"
      >
        <UiTooltip content="批量删除所选分类" placement="top">
          <UiButton
            :icon="'ep:delete'"
            :disabled="checkedIds.length === 0"
            :aria-label="`批量删除所选${source?.label ?? '分类'}`"
            @click="removeChecked"
          />
        </UiTooltip>
        <UiButton type="primary" :icon="'ep:plus'" @click="openForm('create')"
          >新增{{ source?.label ?? "分类" }}</UiButton
        >
      </div>
    </div>
  </ContentWrap>

  <ContentWrap>
    <UiTree
      ref="treeRef"
      v-loading="loading"
      :data="rows"
      :filter-node-method="filterCategoryNode"
      :props="treeProps"
      show-checkbox
      draggable
      :allow-drop="allowDrop"
      default-expand-all
      node-key="id"
      empty-text="还没有分类"
      @check="onCheck"
      @node-drop="onDrop"
    >
      <template #default="{ data }">
        <div
          class="category-node flex w-full min-w-0 items-center gap-1.5"
          :class="{ 'category-node--current': isCurrent(data) }"
        >
          <span
            class="category-node__name min-w-0 flex-[1_1_auto] truncate"
            :class="isCurrent(data) ? 'text-primary font-semibold' : ''"
            :title="data.name"
            >{{ data.name }}</span
          >
          <span
            v-if="isCurrent(data)"
            class="category-node__current shrink-0 rounded bg-primary/12 px-1.5 py-0.5 text-[11px] text-primary"
            >当前筛选</span
          >
          <!-- 排序值只有产品分类有；设备分类的元数据里 sortProperty 为空，不显示空列。 -->
          <span
            v-if="source?.hasSort"
            class="category-node__sort shrink-0 text-[12px] tabular-nums text-muted"
            >{{ data.sort ?? "-" }}</span
          >
          <span
            class="category-node__actions shrink-0 inline-flex items-center opacity-60 [transition:opacity_0.15s_ease] focus-within:opacity-100 [.el-tree-node\_\_content:hover_&]:opacity-100"
            @click.stop
          >
            <UiTooltip :content="`编辑 ${data.name}`" placement="top">
              <UiButton
                class="!m-0 !h-6 !w-6 !min-w-6 !p-0"
                :icon="'ep:edit'"
                text
                :aria-label="`编辑${source?.label ?? '分类'} ${data.name}`"
                @click.stop="openForm('update', data.id)"
              />
            </UiTooltip>
            <UiTooltip :content="`删除 ${data.name}`" placement="top">
              <UiButton
                class="!m-0 !h-6 !w-6 !min-w-6 !p-0"
                :icon="'ep:delete'"
                text
                type="danger"
                :aria-label="`删除${source?.label ?? '分类'} ${data.name}`"
                @click.stop="removeOne(data.id)"
              />
            </UiTooltip>
          </span>
        </div>
      </template>
    </UiTree>
  </ContentWrap>

  <CategoryForm ref="formRef" :kind="kind" @success="loadTree" />
</template>

<script setup lang="ts">
import { UiInput, UiTooltip, UiButton, UiTree } from '@zjarlin/ui-overlay'
import { ref, computed, watch, onMounted } from "vue";
import { useMessage } from "@zjarlin/ui-ports/host/message";
import { useI18n } from "@zjarlin/i18n/host";
import { useService } from "@zjarlin/cordis-ext/frontend/vue";
import { categorySource, filterCategoryNode } from "./category-source";
import type { CategoryKind, CategoryNode, EntityId } from "./category-source";
import CategoryForm from "./CategoryForm.vue";
import { IOT_DEVICE_SERVICE_TOKEN } from "../../../../../shared/index.ts";

defineOptions({ name: "CategoryManager" });

const props = defineProps<{ kind: CategoryKind; currentId?: EntityId }>();

const message = useMessage();
const { t } = useI18n();
const service = useService(IOT_DEVICE_SERVICE_TOKEN, { optional: true });
const source = computed(() =>
  service ? categorySource(service, props.kind) : undefined,
);

const loading = ref(false);
const keyword = ref("");
const rows = ref<CategoryNode[]>([]);
const treeRef = ref();
const checkedIds = ref<EntityId[]>([]);
const treeProps = { children: "children", label: "name" };
const isCurrent = (data: CategoryNode) =>
  props.currentId !== undefined && String(data.id) === String(props.currentId);

watch(keyword, (value) => treeRef.value?.filter(value));

async function loadTree() {
  if (!source.value) return;
  loading.value = true;
  try {
    rows.value = await source.value.tree();
    checkedIds.value = [];
  } finally {
    loading.value = false;
  }
}

const formRef = ref();
const openForm = (type: "create" | "update", id?: EntityId) => {
  formRef.value?.open(type, id);
};

const onCheck = (
  _data: CategoryNode,
  checked: { checkedKeys: Array<string | number> },
) => {
  checkedIds.value = checked.checkedKeys;
};

/** 取消确认不是失败：吞掉 MessageBox 的 reject，避免点「取消」抛未处理异常。 */
async function confirmRemove(tip: string) {
  return message.delConfirm(tip).then(
    () => true,
    () => false,
  );
}

async function removeOne(id: EntityId) {
  if (!source.value) return;
  if (!(await confirmRemove(`删除该${source.value.label}？`))) return;
  await source.value.remove(id);
  message.success(t("common.delSuccess"));
  await loadTree();
}

async function removeChecked() {
  if (!source.value) return;
  if (!checkedIds.value.length) return;
  if (
    !(await confirmRemove(
      `删除选中的 ${checkedIds.value.length} 个${source.value.label}？`,
    ))
  )
    return;
  await source.value.removeMany(checkedIds.value);
  message.success(t("common.delSuccess"));
  await loadTree();
}

// 分类树只有层级关系：拖到节点之间（before/after）没有语义，只允许拖进内部。
const allowDrop = (
  _draggingNode: unknown,
  _dropNode: unknown,
  dropType: string,
) => dropType === "inner";

async function onDrop(
  draggingNode: { data: CategoryNode },
  dropNode: { data: CategoryNode },
  dropType: "before" | "after" | "inner",
) {
  if (!source.value) return;
  if (dropType !== "inner") return;
  loading.value = true;
  try {
    await source.value.move({
      sourceId: draggingNode.data.id,
      targetId: dropNode.data.id,
      dropType,
    });
    message.success(`上级${source.value.label}已更新`);
  } finally {
    await loadTree();
  }
}

// 抽屉每次按 kind 打开都会重新挂载，这里直接按当前种类加载一次即可。
onMounted(loadTree);
</script>
