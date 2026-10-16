<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle" width="1180px">
    <el-form
      ref="formRef"
      v-loading="formLoading"
      :model="formData"
      :rules="formRules"
      label-width="100px"
    >
      <el-tabs v-model="activeTab">
        <el-tab-pane label="基本信息" name="basic">
          <el-row :gutter="16">
            <el-col :span="12">
              <el-form-item label="模型名称" prop="name">
                <el-input
                  v-model="formData.name"
                  placeholder="如：设备、产品"
                />
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="模型编码" prop="modelCode">
                <el-input
                  v-model="formData.modelCode"
                  placeholder="例如 device"
                />
              </el-form-item>
            </el-col>
          </el-row>

          <el-row :gutter="16">
            <el-col :span="12">
              <el-form-item label="数据表" prop="tableName">
                <el-input
                  v-model="formData.tableName"
                  placeholder="例如 iot_device"
                />
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="类名" prop="className">
                <el-input
                  v-model="formData.className"
                  placeholder="例如 IotDevice"
                />
              </el-form-item>
            </el-col>
          </el-row>

          <el-row :gutter="16">
            <el-col :span="12">
              <el-form-item label="功能目录" prop="featureId">
                <el-select
                  v-model="formData.featureId"
                  class="w-full"
                  placeholder="选择所属功能目录"
                >
                  <el-option
                    v-for="feature in features"
                    :key="feature.id"
                    :label="feature.name"
                    :value="feature.id"
                  />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="选库" prop="libraryId">
                <el-select
                  v-model="libraryId"
                  class="w-full"
                  placeholder="选择所属库"
                >
                  <el-option
                    v-for="library in libraries"
                    :key="library.id"
                    :label="library.displayName"
                    :value="library.id"
                  />
                </el-select>
              </el-form-item>
            </el-col>
          </el-row>

          <el-form-item label="说明" prop="remark">
            <el-input
              v-model="formData.remark"
              placeholder="可选，模型用途说明"
            />
          </el-form-item>
        </el-tab-pane>

        <el-tab-pane v-if="formData.routeConfig" label="页面与菜单" name="page">
          <el-alert
            class="mb-10px"
            :closable="false"
            show-icon
            type="info"
            title="该菜单页的元数据都在这里：页面与菜单、字段、查询条件、关联关系。保存即刻写入元数据控制面；页面与接口要看到变化，仍需重新生成并部署。"
          />
          <el-row :gutter="16">
            <el-col :span="12">
              <el-form-item label="菜单显示名">
                <el-input
                  v-model="menuDisplayName"
                  placeholder="留空回退模型名称"
                />
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="页面路径">
                <el-input
                  v-model="menuPath"
                  placeholder="以 / 开头，例如 /iot/product"
                />
              </el-form-item>
            </el-col>
          </el-row>
          <el-row :gutter="16">
            <el-col :span="12">
              <el-form-item label="菜单中显示">
                <el-switch v-model="menuEnabled" />
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="菜单排序">
                <el-input-number
                  v-model="menuSort"
                  :min="0"
                  :step="1"
                  controls-position="right"
                />
              </el-form-item>
            </el-col>
          </el-row>
          <el-form-item label="启用操作">
            <el-select
              v-model="enabledOperations"
              class="w-full"
              multiple
              collapse-tags
            >
              <el-option
                v-for="item in operationOptions"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
            <span class="ml-10px"
              >决定生成页有哪些按钮与接口；工作台形态必须含 GET。</span
            >
          </el-form-item>
          <el-form-item label="表单形态">
            <el-select v-model="formStyle" class="w-240px">
              <el-option
                v-for="item in formStyleOptions"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
            <span class="ml-10px"
              >选「工作台」需要该模型已配置
              detailWorkspace，否则保存会被拒绝。</span
            >
          </el-form-item>
          <el-row :gutter="16">
            <el-col :span="12">
              <el-form-item label="列表隐藏字段">
                <el-select
                  v-model="listHiddenFields"
                  class="w-full"
                  multiple
                  filterable
                  collapse-tags
                >
                  <el-option
                    v-for="field in fieldChoices"
                    :key="field.value"
                    :label="field.label"
                    :value="field.value"
                  />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="表单必填字段">
                <el-select
                  v-model="formRequiredFields"
                  class="w-full"
                  multiple
                  filterable
                  collapse-tags
                >
                  <el-option
                    v-for="field in fieldChoices"
                    :key="field.value"
                    :label="field.label"
                    :value="field.value"
                  />
                </el-select>
              </el-form-item>
            </el-col>
          </el-row>
        </el-tab-pane>

        <el-tab-pane :label="`字段（${formData.fields.length}）`" name="fields">
          <el-table :data="formData.fields" border size="small">
            <el-table-column type="expand" width="40">
              <template #default="{ row }">
                <el-row :gutter="16">
                  <el-col :span="8">
                    <el-form-item label="必填"
                      ><el-switch v-model="row.required"
                    /></el-form-item>
                  </el-col>
                  <el-col :span="8">
                    <el-form-item label="列表可见"
                      ><el-switch v-model="row.listVisible"
                    /></el-form-item>
                  </el-col>
                  <el-col :span="8">
                    <el-form-item label="表单可见"
                      ><el-switch v-model="row.formVisible"
                    /></el-form-item>
                  </el-col>
                </el-row>
                <el-row :gutter="16">
                  <el-col :span="8">
                    <el-form-item label="新增可写"
                      ><el-switch v-model="row.createWritable"
                    /></el-form-item>
                  </el-col>
                  <el-col :span="8">
                    <el-form-item label="更新可写"
                      ><el-switch v-model="row.updateWritable"
                    /></el-form-item>
                  </el-col>
                  <el-col :span="8">
                    <el-form-item label="序列化 JSON"
                      ><el-switch v-model="row.serialized"
                    /></el-form-item>
                  </el-col>
                </el-row>
                <el-row :gutter="16">
                  <el-col :span="8">
                    <el-form-item label="自然键"
                      ><el-switch v-model="row.key"
                    /></el-form-item>
                  </el-col>
                  <el-col :span="8">
                    <el-form-item label="表单控件">
                      <el-select v-model="row.formControl" class="w-full">
                        <el-option
                          v-for="item in formControlOptions"
                          :key="item.value"
                          :label="item.label"
                          :value="item.value"
                        />
                      </el-select>
                    </el-form-item>
                  </el-col>
                  <el-col :span="8">
                    <el-form-item label="字典编码">
                      <el-input
                        v-model="row.dictCode"
                        placeholder="填了就渲染成下拉，如 iot_product_status"
                      />
                    </el-form-item>
                  </el-col>
                </el-row>
                <el-row :gutter="16">
                  <el-col :span="8">
                    <el-form-item label="默认值"
                      ><el-input v-model="row.defaultValue"
                    /></el-form-item>
                  </el-col>
                  <el-col :span="8">
                    <el-form-item label="最大长度">
                      <el-input-number
                        v-model="row.maxLength"
                        :min="0"
                        controls-position="right"
                      />
                    </el-form-item>
                  </el-col>
                  <el-col :span="8">
                    <el-form-item label="枚举存储">
                      <el-input
                        v-model="row.enumStorage"
                        placeholder="STRING / ORDINAL"
                      />
                    </el-form-item>
                  </el-col>
                </el-row>
                <el-row :gutter="16">
                  <el-col :span="24">
                    <el-form-item label="备注"
                      ><el-input v-model="row.remark"
                    /></el-form-item>
                  </el-col>
                </el-row>
              </template>
            </el-table-column>
            <el-table-column label="编码" width="130">
              <template #default="{ row }">
                <el-input v-model="row.fieldCode" placeholder="fieldCode" />
              </template>
            </el-table-column>
            <el-table-column label="显示名" width="110">
              <template #default="{ row }">
                <el-input v-model="row.label" placeholder="label" />
              </template>
            </el-table-column>
            <el-table-column label="类型" width="130">
              <template #default="{ row }">
                <el-input
                  v-model="row.kotlinType"
                  placeholder="String / Long"
                />
              </template>
            </el-table-column>
            <el-table-column label="列名" width="130">
              <template #default="{ row }">
                <el-input v-model="row.dbColumn" placeholder="db_column" />
              </template>
            </el-table-column>
            <el-table-column label="表单控件" width="130">
              <template #default="{ row }">
                <el-select v-model="row.formControl">
                  <el-option
                    v-for="item in formControlOptions"
                    :key="item.value"
                    :label="item.label"
                    :value="item.value"
                  />
                </el-select>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="80">
              <template #default="{ $index }">
                <el-button
                  link
                  type="danger"
                  @click="formData.fields.splice($index, 1)"
                  >删除</el-button
                >
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>

        <el-tab-pane
          :label="`查询条件（${formData.queries.length}）`"
          name="queries"
        >
          <el-alert
            class="mb-10px"
            :closable="false"
            show-icon
            type="info"
            title="查询条件决定列表页顶部的筛选控件；字段取自「字段」页签，参数名留空时默认按字段名请求。展开行编辑该条件组的字段条件。"
          />
          <el-table :data="formData.queries" border size="small">
            <el-table-column type="expand" width="40">
              <template #default="{ row }">
                <el-table
                  :data="row.items"
                  border
                  size="small"
                  class="metadata-query__items"
                >
                  <el-table-column label="字段" min-width="170">
                    <template #default="{ row: item }">
                      <el-select
                        v-model="item.fieldCode"
                        filterable
                        placeholder="选择字段"
                        class="w-full"
                        @change="syncParamName(item)"
                      >
                        <el-option
                          v-for="field in formData.fields"
                          :key="field.fieldCode"
                          :label="fieldLabel(field)"
                          :value="field.fieldCode"
                        />
                      </el-select>
                    </template>
                  </el-table-column>
                  <el-table-column label="运算符" width="150">
                    <template #default="{ row: item }">
                      <el-select v-model="item.operator" class="w-full">
                        <el-option
                          v-for="option in queryOperatorOptions"
                          :key="option.value"
                          :label="option.label"
                          :value="option.value"
                        />
                      </el-select>
                    </template>
                  </el-table-column>
                  <el-table-column label="值类型" width="140">
                    <template #default="{ row: item }">
                      <el-select v-model="item.valueType" class="w-full">
                        <el-option
                          v-for="option in queryValueTypeOptions"
                          :key="option.value"
                          :label="option.label"
                          :value="option.value"
                        />
                      </el-select>
                    </template>
                  </el-table-column>
                  <el-table-column label="参数名" width="170">
                    <template #default="{ row: item }">
                      <el-input
                        v-model="item.paramName"
                        placeholder="留空用字段名"
                      />
                    </template>
                  </el-table-column>
                  <el-table-column label="操作" width="80">
                    <template #default="{ $index }">
                      <el-button
                        link
                        type="danger"
                        @click="row.items.splice($index, 1)"
                        >删除</el-button
                      >
                    </template>
                  </el-table-column>
                </el-table>
                <el-button
                  class="mt-10px"
                  text
                  type="primary"
                  @click="addQueryItem(row)"
                >
                  新增字段条件
                </el-button>
              </template>
            </el-table-column>
            <el-table-column label="编码" width="200">
              <template #default="{ row }">
                <el-input v-model="row.queryCode" placeholder="例如 name" />
              </template>
            </el-table-column>
            <el-table-column label="标签" min-width="180">
              <template #default="{ row }">
                <el-input v-model="row.label" placeholder="列表页显示名" />
              </template>
            </el-table-column>
            <el-table-column label="组逻辑" width="130">
              <template #default="{ row }">
                <el-select v-model="row.logic" class="w-full">
                  <el-option
                    v-for="option in queryLogicOptions"
                    :key="option.value"
                    :label="option.label"
                    :value="option.value"
                  />
                </el-select>
              </template>
            </el-table-column>
            <el-table-column label="字段条件" width="110" align="center">
              <template #default="{ row }">{{ row.items.length }} 条</template>
            </el-table-column>
            <el-table-column label="操作" width="110">
              <template #default="{ $index }">
                <el-button
                  link
                  type="danger"
                  @click="formData.queries.splice($index, 1)"
                >
                  删除条件组
                </el-button>
              </template>
            </el-table-column>
          </el-table>
          <el-button class="mt-10px" text type="primary" @click="addQuery"
            >新增查询条件组</el-button
          >
        </el-tab-pane>

        <el-tab-pane
          v-if="formData.routeConfig"
          label="标识规则"
          name="identifier"
        >
          <el-form-item label="默认转拼音">
            <el-switch v-model="autoIdentifier" />
            <span class="ml-10px">新建时随名称生成，手改后停止联动</span>
          </el-form-item>
          <el-table :data="identifierRules" size="small">
            <el-table-column label="标识字段">
              <template #default="{ row }">
                <el-select v-model="row.target" placeholder="选择标识字段">
                  <el-option
                    v-for="field in identifierFields"
                    :key="field.fieldCode"
                    :label="field.label"
                    :value="field.fieldCode"
                  />
                </el-select>
              </template>
            </el-table-column>
            <el-table-column label="名称来源（留空关闭该字段）">
              <template #default="{ row }">
                <el-select
                  v-model="row.source"
                  clearable
                  placeholder="关闭自动生成"
                >
                  <el-option
                    v-for="field in identifierFields"
                    :key="field.fieldCode"
                    :label="field.label"
                    :value="field.fieldCode"
                  />
                </el-select>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="80">
              <template #default="{ $index }">
                <el-button
                  link
                  type="danger"
                  @click="identifierRules.splice($index, 1)"
                  >删除</el-button
                >
              </template>
            </el-table-column>
          </el-table>
          <el-button
            text
            type="primary"
            @click="identifierRules.push({ target: '', source: '' })"
            >新增覆盖规则</el-button
          >
        </el-tab-pane>

        <el-tab-pane
          :label="`关联关系（${formData.relations.length}）`"
          name="relations"
        >
          <el-table :data="formData.relations" border size="small">
            <el-table-column type="expand" width="40">
              <template #default="{ row }">
                <el-row :gutter="16">
                  <el-col :span="6">
                    <el-form-item label="列表可见"
                      ><el-switch v-model="row.listVisible"
                    /></el-form-item>
                  </el-col>
                  <el-col :span="6">
                    <el-form-item label="表单可见"
                      ><el-switch v-model="row.formVisible"
                    /></el-form-item>
                  </el-col>
                  <el-col :span="6">
                    <el-form-item label="新增可写"
                      ><el-switch v-model="row.createWritable"
                    /></el-form-item>
                  </el-col>
                  <el-col :span="6">
                    <el-form-item label="更新可写"
                      ><el-switch v-model="row.updateWritable"
                    /></el-form-item>
                  </el-col>
                </el-row>
                <el-row :gutter="16">
                  <el-col :span="8">
                    <el-form-item label="连接表"
                      ><el-input
                        v-model="row.joinTable"
                        placeholder="多对多中间表"
                    /></el-form-item>
                  </el-col>
                  <el-col :span="8">
                    <el-form-item label="连接表当前列"
                      ><el-input v-model="row.joinTableJoinColumn"
                    /></el-form-item>
                  </el-col>
                  <el-col :span="8">
                    <el-form-item label="连接表反向列"
                      ><el-input v-model="row.joinTableInverseColumn"
                    /></el-form-item>
                  </el-col>
                </el-row>
                <el-row :gutter="16">
                  <el-col :span="12">
                    <el-form-item label="连接表过滤列"
                      ><el-input v-model="row.joinTableFilterColumn"
                    /></el-form-item>
                  </el-col>
                  <el-col :span="12">
                    <el-form-item label="过滤值">
                      <el-input
                        v-model="row.joinTableFilterText"
                        placeholder="多个值用英文逗号分隔"
                      />
                    </el-form-item>
                  </el-col>
                </el-row>
              </template>
            </el-table-column>
            <el-table-column label="编码" width="140">
              <template #default="{ row }">
                <el-input
                  v-model="row.relationCode"
                  placeholder="relationCode"
                />
              </template>
            </el-table-column>
            <el-table-column label="显示名" width="120">
              <template #default="{ row }">
                <el-input v-model="row.label" placeholder="label" />
              </template>
            </el-table-column>
            <el-table-column label="类型" width="150">
              <template #default="{ row }">
                <el-select v-model="row.relationType">
                  <el-option
                    v-for="item in relationTypeOptions"
                    :key="item.value"
                    :label="item.label"
                    :value="item.value"
                  />
                </el-select>
              </template>
            </el-table-column>
            <el-table-column label="目标模型" min-width="200">
              <template #default="{ row }">
                <el-select
                  v-model="row.targetModelCode"
                  filterable
                  placeholder="选择目标模型"
                >
                  <el-option
                    v-for="model in targetModels"
                    :key="model.id"
                    :label="modelOptionLabel(model)"
                    :value="model.modelCode"
                  />
                </el-select>
              </template>
            </el-table-column>
            <el-table-column label="关联列" width="130">
              <template #default="{ row }">
                <el-input v-model="row.joinColumn" placeholder="join_column" />
              </template>
            </el-table-column>
            <el-table-column label="反向属性" width="130">
              <template #default="{ row }">
                <el-input v-model="row.mappedBy" placeholder="mappedBy" />
              </template>
            </el-table-column>
            <el-table-column label="解除动作" width="140">
              <template #default="{ row }">
                <el-select v-model="row.dissociateAction">
                  <el-option
                    v-for="item in dissociateActionOptions"
                    :key="item.value"
                    :label="item.label"
                    :value="item.value"
                  />
                </el-select>
              </template>
            </el-table-column>
            <el-table-column label="必填" width="80">
              <template #default="{ row }"
                ><el-switch v-model="row.required"
              /></template>
            </el-table-column>
            <el-table-column label="操作" width="80">
              <template #default="{ $index }">
                <el-button
                  link
                  type="danger"
                  @click="formData.relations.splice($index, 1)"
                  >删除</el-button
                >
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>
      </el-tabs>
    </el-form>

    <template #footer>
      <el-button @click="dialogVisible = false">取消</el-button>
      <el-button :loading="submitLoading" type="primary" @click="submitForm"
        >确定</el-button
      >
    </template>
  </Dialog>
</template>
<script lang="ts" setup>
import {
  LibraryApi,
  LibraryFeatureApi,
  ModelApi,
  type LibraryFeatureView,
  type LibraryView,
  type ModelCommand,
  type ModelView,
  type QueryCommand,
  type QueryConditionCommand,
  type RelationCommand,
} from "../../../api/studioMetadata";

defineOptions({ name: "InfraMetadataModelForm" });

const emit = defineEmits(["success"]);

const formRef = ref();
const dialogVisible = ref(false);
const dialogTitle = ref("");
const formType = ref<"create" | "update">("create");
const formLoading = ref(false);
const submitLoading = ref(false);
/** 元数据分页签展示：基本信息 / 页面与菜单 / 字段 / 查询条件 / 标识规则 / 关联关系。 */
const activeTab = ref("basic");

const libraries = ref<LibraryView[]>([]);
const features = ref<LibraryFeatureView[]>([]);
const libraryId = ref<number>();
const targetModels = ref<ModelView[]>([]);

/** routeConfig 的读写入口；清空时删除键，避免留下空串。 */
const routeConfig = () => (formData.routeConfig ?? {}) as Record<string, any>;

const routeConfigText = (key: string) => {
  const value = routeConfig()[key];
  return typeof value === "string" ? value : "";
};

const setRouteConfigText = (key: string, value: string) => {
  const config = formData.routeConfig as Record<string, any> | null;
  if (!config) {
    return;
  }
  const text = value?.trim() ?? "";
  if (text) {
    config[key] = text;
  } else {
    delete config[key];
  }
};

const menuDisplayName = computed({
  get: () => routeConfigText("displayName"),
  set: (value: string) => setRouteConfigText("displayName", value),
});

const menuPath = computed({
  get: () => routeConfigText("path"),
  set: (value: string) => setRouteConfigText("path", value),
});

const menuEnabled = computed({
  get: () => routeConfig().menu?.enabled === true,
  set: (value: boolean) => {
    const config = formData.routeConfig as Record<string, any> | null;
    if (!config) {
      return;
    }
    const menu = { ...(config.menu ?? {}), enabled: value };
    if (!value && typeof menu.sort !== "number") {
      delete config.menu;
      return;
    }
    config.menu = menu;
  },
});

const menuSort = computed({
  get: () => {
    const sort = routeConfig().menu?.sort;
    return typeof sort === "number" ? sort : undefined;
  },
  set: (value?: number) => {
    const config = formData.routeConfig as Record<string, any> | null;
    if (!config) {
      return;
    }
    const enabled = config.menu?.enabled === true;
    if (typeof value !== "number") {
      if (enabled) {
        config.menu = { ...(config.menu ?? {}), enabled };
        delete config.menu.sort;
      } else {
        delete config.menu;
      }
      return;
    }
    config.menu = { ...(config.menu ?? {}), enabled, sort: value };
  },
});

const formStyle = computed({
  get: () => routeConfigText("formStyle") || "AUTO",
  set: (value: string) => {
    const config = formData.routeConfig as Record<string, any> | null;
    if (config) {
      config.formStyle = value;
    }
  },
});

const stringList = (key: string) =>
  computed({
    get: () => {
      const value = routeConfig()[key];
      return Array.isArray(value) ? [...value] : [];
    },
    set: (value: string[]) => {
      const config = formData.routeConfig as Record<string, any> | null;
      if (!config) {
        return;
      }
      if (value.length) {
        config[key] = [...value];
      } else {
        delete config[key];
      }
    },
  });

const enabledOperations = stringList("enabledOperations");
const listHiddenFields = stringList("listHiddenFields");
const formRequiredFields = stringList("formRequiredFields");

/** 字段显示名：有标签就带编码，便于区分同名字段。 */
const fieldLabel = (field: { label?: string | null; fieldCode: string }) =>
  field.label ? `${field.label}（${field.fieldCode}）` : field.fieldCode;

/** 字段下拉选项：编码为值，标签带显示名。 */
const fieldChoices = computed(() =>
  formData.fields
    .filter((field) => field.fieldCode?.trim())
    .map((field) => ({ value: field.fieldCode, label: fieldLabel(field) })),
);

const modelOptionLabel = (model: ModelView) =>
  `${model.name}（${model.modelCode}）`;

/** 查询组逻辑、运算符与值类型；与后端 site.addzero.studio.contract 枚举保持一致。 */
const queryLogicOptions = [
  { label: "并且", value: "AND" },
  { label: "或者", value: "OR" },
];

const queryOperatorOptions = [
  { label: "等于", value: "EQ" },
  { label: "不等于", value: "NE" },
  { label: "包含", value: "LIKE" },
  { label: "以此开始", value: "STARTS_WITH" },
  { label: "以此结束", value: "ENDS_WITH" },
  { label: "大于", value: "GT" },
  { label: "大于等于", value: "GE" },
  { label: "小于", value: "LT" },
  { label: "小于等于", value: "LE" },
  { label: "在集合中", value: "IN" },
  { label: "不在集合中", value: "NOT_IN" },
  { label: "区间", value: "BETWEEN" },
  { label: "时间区间", value: "TIME_RANGE" },
  { label: "空值状态", value: "NULL_STATE" },
  { label: "零值状态", value: "ZERO_STATE" },
];

const queryValueTypeOptions = [
  { label: "单值", value: "SINGLE" },
  { label: "区间", value: "RANGE" },
  { label: "日期区间", value: "DATE_RANGE" },
  { label: "日期时间区间", value: "DATETIME_RANGE" },
  { label: "多值", value: "MULTIPLE" },
];

/** 页面与菜单：routeConfig 暴露的启用操作。 */
const operationOptions = [
  { label: "分页 PAGE", value: "PAGE" },
  { label: "按条件列表 LIST_BY_CONDITION", value: "LIST_BY_CONDITION" },
  { label: "简单列表 SIMPLE_LIST", value: "SIMPLE_LIST" },
  { label: "详情 GET", value: "GET" },
  { label: "新增 CREATE", value: "CREATE" },
  { label: "更新 UPDATE", value: "UPDATE" },
  { label: "删除 DELETE", value: "DELETE" },
  { label: "批量删除 DELETE_LIST", value: "DELETE_LIST" },
  { label: "存在即更新 UPSERT", value: "UPSERT" },
  { label: "树 TREE", value: "TREE" },
];

const formStyleOptions = [
  { label: "自动（有工作台则走工作台）", value: "AUTO" },
  { label: "表单", value: "FORM" },
  { label: "工作台", value: "WORKSPACE" },
];

/** 与 FieldSourceRenderer 支持的控件一致；填了字典编码时按字典渲染成下拉。 */
const formControlOptions = [
  { label: "输入框", value: "INPUT" },
  { label: "文本域", value: "TEXTAREA" },
  { label: "数字", value: "NUMBER" },
  { label: "开关", value: "SWITCH" },
  { label: "日期", value: "DATE" },
  { label: "日期时间", value: "DATETIME" },
  { label: "图片上传", value: "IMAGE_UPLOAD" },
  { label: "文件上传", value: "FILE_UPLOAD" },
];

const relationTypeOptions = [
  { label: "多对一 MANY_TO_ONE", value: "MANY_TO_ONE" },
  { label: "一对一 ONE_TO_ONE", value: "ONE_TO_ONE" },
  { label: "一对多 ONE_TO_MANY", value: "ONE_TO_MANY" },
  { label: "多对多 MANY_TO_MANY", value: "MANY_TO_MANY" },
];

const dissociateActionOptions = [
  { label: "不处理 NONE", value: "NONE" },
  { label: "宽松 LAX", value: "LAX" },
  { label: "校验 CHECK", value: "CHECK" },
  { label: "置空 SET_NULL", value: "SET_NULL" },
  { label: "级联删除 DELETE", value: "DELETE" },
];

const formData = reactive<ModelCommand>({
  featureId: 0,
  modelCode: "",
  name: "",
  tableName: "",
  className: "",
  fields: [],
  queries: [],
  relations: [],
});

const identifierRules = ref<Array<{ target: string; source: string }>>([]);
const identifierFields = computed(() =>
  formData.fields.filter(
    (field) =>
      ["String", "kotlin.String"].includes(field.kotlinType) &&
      !field.serialized,
  ),
);
const autoIdentifier = computed({
  get: () => formData.routeConfig?.autoIdentifier !== false,
  set: (value: boolean) => {
    if (formData.routeConfig) formData.routeConfig.autoIdentifier = value;
  },
});

const formRules = computed(() => ({
  name: [{ required: true, message: "请输入模型名称", trigger: "blur" }],
  modelCode: [{ required: true, message: "请输入模型编码", trigger: "blur" }],
  tableName: [{ required: true, message: "请输入数据表", trigger: "blur" }],
  className: [{ required: true, message: "请输入类名", trigger: "blur" }],
  featureId: [{ required: true, message: "请选择功能目录", trigger: "change" }],
}));

/** 加载库与功能目录，模型必须归属于某个功能目录。 */
const loadLibraries = async () => {
  try {
    const page = await LibraryApi.page();
    libraries.value = page.list;
  } catch (error) {
    useMessage().error((error as Error).message);
  }
};

const loadFeatures = async () => {
  if (!libraryId.value) {
    features.value = [];
    return;
  }
  try {
    const page = await LibraryFeatureApi.page(libraryId.value);
    features.value = page.rows;
  } catch (error) {
    useMessage().error((error as Error).message);
  }
};

watch(libraryId, () => {
  if (formType.value === "create") {
    formData.featureId = 0;
  }
  loadFeatures();
});

const openForm = async (type: "create" | "update", id?: number) => {
  formType.value = type;
  dialogTitle.value = type === "create" ? "新增模型" : "编辑模型";
  dialogVisible.value = true;
  resetForm();
  activeTab.value = "basic";
  await loadLibraries();
  await loadTargetModels();
  if (id) {
    await loadDetail(id);
  }
};

/** 关系目标模型下拉：全量模型清单，按编码定位。 */
const loadTargetModels = async () => {
  try {
    const page = await ModelApi.page({
      pageNumber: 1,
      pageSize: 500,
      condition: {},
    });
    targetModels.value = page.rows ?? [];
  } catch (error) {
    useMessage().error((error as Error).message);
  }
};

const resetForm = () => {
  formData.id = null;
  formData.featureId = 0;
  formData.modelCode = "";
  formData.name = "";
  formData.tableName = "";
  formData.className = "";
  formData.remark = null;
  formData.fields = [];
  formData.queries = [];
  formData.relations = [];
  formData.routeConfig = null;
  identifierRules.value = [];
  formData.entityConfig = {};
  libraryId.value = undefined;
  features.value = [];
  formRef.value?.resetFields?.();
};

const loadDetail = async (id: number) => {
  formLoading.value = true;
  try {
    const detail = await ModelApi.detail(id);
    Object.assign(formData, detail);
    formData.relations.forEach((relation: RelationCommand) => {
      relation.joinTableFilterText = (
        relation.joinTableFilterValues ?? []
      ).join(",");
    });
    const sources = (formData.routeConfig?.identifierSources ?? {}) as Record<
      string,
      string | null
    >;
    identifierRules.value = Object.entries(sources).map(([target, source]) => ({
      target,
      source: source ?? "",
    }));
    const owner = libraries.value.find((library) =>
      library.features?.some((feature) => feature.id === detail.featureId),
    );
    if (owner) {
      libraryId.value = owner.id;
      features.value = owner.features;
    }
  } catch (error) {
    useMessage().error((error as Error).message);
  } finally {
    formLoading.value = false;
  }
};

const addQuery = () => {
  formData.queries.push({
    orderNo: (formData.queries.length + 1) * 10,
    queryCode: "",
    label: "",
    logic: "AND",
    items: [],
  });
};

const addQueryItem = (query: QueryCommand) => {
  const item: QueryConditionCommand = {
    orderNo: (query.items.length + 1) * 10,
    fieldCode: "",
    operator: "EQ",
    valueType: "SINGLE",
    paramName: null,
  };
  query.items.push(item);
};

/** 记录自动同步过的参数名，用户手改后不再覆盖。 */
const autoParamNames = new WeakMap<QueryConditionCommand, string>();

/** 参数名默认跟随字段名，保证生成的列表页参数与运行时属性映射一致。 */
const syncParamName = (item: QueryConditionCommand) => {
  const autoValue = autoParamNames.get(item);
  if (item.paramName && item.paramName !== autoValue) {
    return;
  }
  item.paramName = item.fieldCode;
  autoParamNames.set(item, item.fieldCode);
};

const addField = () => {
  formData.fields.push({
    orderNo: (formData.fields.length + 1) * 10,
    fieldCode: "",
    label: "",
    kotlinType: "String",
    dbColumn: "",
    required: false,
    createWritable: true,
    updateWritable: true,
    listVisible: true,
    formVisible: true,
    formControl: "INPUT",
    dictCode: null,
    defaultValue: null,
    remark: null,
    serialized: false,
    maxLength: null,
    enumStorage: null,
    key: false,
  });
};

const addRelation = () => {
  formData.relations.push({
    orderNo: (formData.relations.length + 1) * 10,
    relationCode: "",
    label: "",
    relationType: "MANY_TO_ONE",
    targetModelId: null,
    targetModelCode: "",
    joinColumn: "",
    mappedBy: "",
    joinTable: "",
    joinTableJoinColumn: "",
    joinTableInverseColumn: "",
    joinTableFilterColumn: "",
    joinTableFilterValues: [],
    joinTableFilterText: "",
    dissociateAction: "NONE",
    required: false,
    listVisible: true,
    formVisible: true,
    createWritable: true,
    updateWritable: true,
  });
};

/** 空参数名、空标签或空字段条件会被后端拒绝，先给出可读提示，避免整份模型保存失败。 */
const validateQueries = () => {
  for (const [index, query] of formData.queries.entries()) {
    const position = index + 1;
    if (!query.queryCode?.trim()) {
      useMessage().error(`第 ${position} 个查询条件组缺少参数名`);
      return false;
    }
    if (!query.label?.trim()) {
      useMessage().error(`第 ${position} 个查询条件组缺少标签`);
      return false;
    }
    if (!query.items.length) {
      useMessage().error(`第 ${position} 个查询条件组至少需要一个字段条件`);
      return false;
    }
    if (query.items.some((item) => !item.fieldCode)) {
      useMessage().error(`第 ${position} 个查询条件组存在未选择字段的条件`);
      return false;
    }
  }
  return true;
};

/**
 * 关系落库前校验：目标模型按编码换成 id（后端优先用 id），过滤值文本转数组，
 * 避免 UI 与 LowcodeRelationMeta 不一致。
 */
const prepareRelations = () => {
  for (const [index, relation] of formData.relations.entries()) {
    const position = index + 1;
    if (!relation.relationCode?.trim()) {
      useMessage().error(`第 ${position} 个关系缺少编码`);
      return false;
    }
    if (!relation.label?.trim()) {
      useMessage().error(`第 ${position} 个关系缺少显示名`);
      return false;
    }
    const target = targetModels.value.find(
      (model) => model.modelCode === relation.targetModelCode,
    );
    if (!target) {
      useMessage().error(`第 ${position} 个关系未选择目标模型`);
      return false;
    }
    relation.targetModelId = target.id;
    relation.targetModelCode = target.modelCode;
    relation.joinTableFilterValues = (relation.joinTableFilterText ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter((value) => value !== "");
  }
  return true;
};

const submitForm = async () => {
  await formRef.value.validate();
  if (!validateQueries()) {
    return;
  }
  if (formData.routeConfig) {
    const targets = identifierRules.value.map((rule) => rule.target);
    if (
      targets.some((target) => !target) ||
      new Set(targets).size !== targets.length
    ) {
      useMessage().error("请选择标识字段，且每个标识字段只能配置一次");
      return;
    }
    formData.routeConfig.identifierSources = Object.fromEntries(
      identifierRules.value.map((rule) => [rule.target, rule.source || null]),
    );
  }
  if (!prepareRelations()) {
    return;
  }
  formData.queries.forEach((query) => query.items.forEach(syncParamName));
  submitLoading.value = true;
  try {
    const saved =
      formType.value === "create"
        ? await ModelApi.add(formData)
        : await ModelApi.update(formData);
    useMessage().success("保存成功");
    dialogVisible.value = false;
    emit("success", saved);
  } catch (error) {
    useMessage().error((error as Error).message);
  } finally {
    submitLoading.value = false;
  }
};

defineExpose({ open: openForm });
</script>

<style scoped>
.metadata-query__items {
  margin: 0 12px;
}
</style>
