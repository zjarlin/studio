/**
 * 契约驱动 CRUD/runtime RESTful 的装配面。
 *
 * ## 与 `@zjarlin/system-runtime-crud` 的分工
 *
 * 两个包都能「不写一行代码就提供 CRUD」，但它们服务的是**两种不同的表**：
 *
 * | 维度 | `system-runtime-crud`（`/runtime-crud/**`） | 本包（18 个真实基址） |
 * | --- | --- | --- |
 * | 表从哪来 | 运行期登记（`runtime_resource` 登记表，用户在建表向导里建） | 迁移里的**静态表**（`iot_protocol` / `system_mail_template` …） |
 * | 端点形状 | 一套通用端点（`/runtime-crud/:resourceCode/…`），资源码是路径参数 | 每张表**自己的**基址与端点表（`/iot/protocol/page` …），由契约的 `enabledOperations` 决定 |
 * | 契约从哪来 | 无（列信息即契约） | `lowcode_runtime_contract` 的 `route_config`（`required` / `queryFields` / `defaultOrders` / `excel`） |
 * | 快照键序 | 按列序 | **逐模型实测**（`contract-rows.ts` 的 `KEY_ORDER`）—— 与 JVM 的 DTO 声明序对齐 |
 * | 与前端的关系 | 新建的表自己造页面 | 这 18 个模块的页面**已经存在**，它们按旧协议的形状取值 |
 *
 * 一句话：`runtime-crud` 给「用户新建的表」用，本包给「迁移里已有的表」用。
 * 两者的判据不通用 —— 前者的响应形状由列序决定，后者必须与 JVM 逐字节对齐
 * （键序、`_dictText` 的缺席规则、`modifiedEntity` 的三份键集都不一样）。
 *
 * ## 这个出口给谁
 *
 * | 消费方 | 用哪几位 |
 * | --- | --- |
 * | 宿主组合根（`backend-ts/src/app/host/plugins.ts`） | `loadContractCrudCatalog` + `CONTRACT_CATALOG` + `bindContractCatalog` |
 * | 本包的用例 | 上面那些 + 两个 Service 类 |
 * | 别的功能包 | **不该**用（契约驱动的表由本包独占；手写包走自己的 service） |
 */
export { ContractCatalogCompiletimePlugin } from './host-plugin.ts'
export {
  bindContractCatalog,
  CONTRACT_CATALOG,
  ContractCatalogHolder,
} from './contract-snapshot.ts'
export type { ContractCatalogSnapshot } from './contract-snapshot.ts'
export {
  CONTRACT_CRUD_DESCRIPTOR_OWNER,
  loadContractCrudCatalog,
} from './service/contract-catalog.ts'
export type {
  ContractCrudCatalog,
  ContractCrudCatalogResult,
  ContractFormCatalog,
} from './service/contract-catalog.ts'
export { ContractReadService, modelNameOf, ordersOf, projectionOf } from './service/contract-read.ts'
export type { ContractPage, ContractReadDb } from './service/contract-read.ts'
export {
  ContractExcelService,
  customExportRowProjectorOf,
  faultAlarmExportRowOf,
  powerFaultPredictionExportRowOf,
} from './service/contract-excel.ts'
export type { ContractExcelDb } from './service/contract-excel.ts'
export { ContractFormService } from './service/contract-form.ts'
export { ContractWriteService } from './service/contract-write.ts'
export type { ContractWriteDb } from './service/contract-write.ts'
// 写侧的业务规则贡献点：别的功能包（`iot-assembly` …）用 `@Single(ContractWriteRule)`
// 或 `ctx.di.contribute()` 往这里注册，本包在每条写路径的固定位置调用。
export { ContractWriteRule } from './model/contract-write-rule.ts'
export type {
  ContractWritePhase,
  ContractWriteValues,
} from './model/contract-write-rule.ts'
export { conditionsOf, filtersOf, scopeFiltersOf } from './model/contract-conditions.ts'
export { dictionaryOptionsOf, statusLabels } from './service/dictionary.ts'
export type { Conditions } from './model/contract-conditions.ts'
export { contractFiltersOf, filterKindOf } from './model/contract-filters.ts'
export {
  CONTRACT_CRUD_MODELS,
  DICT_TEXT_DICTIONARY,
  DICT_TEXT_PROPERTIES,
  HANDLED_ELSEWHERE,
  EXTRA_ENDPOINTS,
  SIMPLE_LIST_SEMANTICS,
  TABLE_SCOPE,
  columnNameOf,
  endpointsOf,
  excelEndpointsOf,
  operationsOf,
  partialSpecOf,
  propertiesOf,
  queryFieldsOf,
  defaultOrdersOf,
  specOf,
  tableNameOf,
} from './model/contract-spec.ts'
export type {
  ContractCrudShape,
  ContractCrudSpec,
  ContractEndpoint,
  ContractEndpointOperation,
  EndpointMethod,
  ContractProperty,
  ContractRoute,
  DefaultOrder,
  QueryField,
} from './model/contract-spec.ts'
// 表单元数据投影：契约 `properties` → Avue `option.column[]`。手写表单页与
// `/system/contract/form-option` 共用这一份纯函数，页面不抄字段表。
export { formOptionOf } from './model/contract-form.ts'
export type {
  ContractFormColumn,
  ContractFormDictionaries,
  ContractFormDictionaryEntry,
  ContractFormDictionaryItem,
  ContractFormOption,
  ContractFormSpec,
} from './model/contract-form.ts'
export { KEY_ORDER, cellOf, isIdListProperty, isIdView, keyOrderOf, rowOf, writeKeyOrderOf, writeRowOf } from './model/contract-rows.ts'
export type { Row } from './model/contract-rows.ts'
export {
  ASSOCIATION_MODELS,
  ASSOCIATION_PROPERTIES,
  ASSOCIATION_SCOPE,
  associationDescriptors,
  idViewsOf,
  // 物模型视图：`/iot/thing-model/get` 与 `/iot/thing-binding/page` 里嵌套的
  // `thingModel` 是**逐字段相同**的对象（实测），所以只能有一处实现。
  // `iot-assembly` 用它补嵌套关联，不再抄第三份。
  thingModelViewOf,
} from './model/declaration.ts'
export type { IdViewOf } from './model/declaration.ts'
export { tableColumnsOf } from './service/contract-schema.ts'
export type { TableColumn } from './service/contract-schema.ts'
export { dictionaryOf, writeDictTextOf } from './service/dictionary.ts'
export { associationViewsOf } from './service/contract-associations.ts'
