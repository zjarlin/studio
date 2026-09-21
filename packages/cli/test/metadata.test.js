import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDto,
  buildModel,
  camelCase,
  featureForContributor,
  nextMigrationStamp,
  nextNegativeId,
  parseFieldSpec,
  pascalCase,
  readMetadataSnapshot,
  renderMetadataMigration,
  renderMetadataSnapshot,
  snakeCase,
} from "../src/metadata.js";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

test("field spec 解析类型与选项，非法类型和未知选项都拒绝", () => {
  assert.deepEqual(parseFieldSpec("name:String:required:max=128"), {
    name: "name",
    kotlinType: "String",
    required: true,
    listVisible: true,
    formVisible: true,
    formControl: "input",
    maxLength: 128,
  });
  const status = parseFieldSpec("status:Int:dict=common_status:control=radio");
  assert.equal(status.dictCode, "common_status");
  assert.equal(status.formControl, "radio");
  assert.equal(parseFieldSpec("secret:String:hidden").formVisible, false);
  assert.throws(() => parseFieldSpec("name:Unknown"), /unsupported field type/);
  assert.throws(() => parseFieldSpec("name:String:bogus"), /unknown field option/);
  assert.throws(() => parseFieldSpec("Name:String"), /lowerCamelCase/);
});

test("标识符转换生成类名、列名与包名片段", () => {
  assert.equal(pascalCase("demo_record"), "DemoRecord");
  assert.equal(camelCase("demo-record"), "demoRecord");
  assert.equal(snakeCase("demoRecord"), "demo_record");
  assert.equal(snakeCase("DemoRecord"), "demo_record");
});

test("buildModel 生成实体契约、字段、查询与树配置", () => {
  const fields = [parseFieldSpec("name:String:required"), parseFieldSpec("status:Int:dict=common_status")];
  const model = buildModel({
    id: -1,
    modelCode: "demoRecord",
    name: "示例记录",
    packageName: "application.demo_lib",
    className: "DemoRecord",
    tableName: "demo_record",
    contributorId: "demo-lib",
    featurePackageName: "application.demo_lib",
    baseModels: ["BASE_ENTITY", "DELETED"],
    tree: null,
    fields,
    queries: [{ field: "name", label: "名称", operator: "LIKE", kotlinType: "String", valueType: "SINGLE" }],
    routePath: "/demo/record",
    menuEnabled: true,
  });
  assert.equal(model.routeConfig.qualifiedName, "application.demo_lib.generated.entity.DemoRecord");
  assert.equal(model.entityConfig.baseMode, "DEFAULT");
  assert.ok(model.routeConfig.enabledOperations.includes("DELETE_LIST"));
  assert.equal(model.routeConfig.properties.length, 2);
  assert.equal(model.routeConfig.properties[1].dictionaryCode, "common_status");
  assert.equal(model.fields[0].dbColumn, "name");
  assert.equal(model.fields[0].required, true);
  assert.equal(model.queries[0].items[0].operator, "LIKE");
  assert.equal(model.routeConfig.menu.enabled, true);

  const tree = buildModel({
    ...{ id: -2, modelCode: "demoCategory", name: "分类", packageName: "application.demo_lib", className: "DemoCategory", tableName: "demo_category", contributorId: "demo-lib", featurePackageName: "application.demo_lib", fields, queries: [], routePath: "/demo/category", menuEnabled: false },
    baseModels: ["NODE"],
    tree: { parentIdProperty: "parentId", childrenProperty: "children", keywordProperty: "name", sortProperty: "sort" },
  });
  assert.equal(tree.entityConfig.baseMode, "INHERITED");
  assert.ok(tree.routeConfig.enabledOperations.includes("TREE"));
  assert.equal(tree.routeConfig.menu, null);
});

test("buildDto 生成 DTO 字段类型、可空性与来源模型", () => {
  const dto = buildDto({
    id: -9,
    dtoCode: "productQuery",
    name: "商品查询",
    packageName: "application.shop_lib",
    className: "ProductQuery",
    contributorId: "shop-lib",
    featurePackageName: "application.shop_lib",
    kind: "INPUT",
    sourceModelCode: "product",
    fields: [parseFieldSpec("name:String:required"), parseFieldSpec("status:Int")],
  });
  assert.equal(dto.fields[0].kotlinType.qualifiedName, "kotlin.String");
  assert.equal(dto.fields[0].kotlinType.nullable, false);
  assert.equal(dto.fields[1].kotlinType.nullable, true);
  assert.equal(dto.ref.modelCode, "product");
  assert.equal(dto.selectionMode, "EXPLICIT");
  assert.throws(
    () => buildDto({ id: -9, dtoCode: "x", name: "x", packageName: "p", className: "X", contributorId: "c", featurePackageName: "p", kind: "INPUT", fields: [parseFieldSpec("amount:Unknown")] }),
    /unsupported field type/,
  );
});

test("feature 只创建一次，ID 稳定为负值", () => {
  const snapshot = { formatVersion: 1, contributorId: "shop-lib", metadata: { models: [], dtoDefinitions: [], features: [] } };
  const first = featureForContributor(snapshot, "shop-lib", "application.shop_lib");
  const second = featureForContributor(snapshot, "shop-lib", "application.shop_lib");
  assert.equal(first, second);
  assert.equal(snapshot.metadata.features.length, 1);
  assert.ok(first.featureId < 0);
  // nextNegativeId 取快照内所有负数 id 的最小值再递减，所以会小于刚创建的 feature id。
  const next = nextNegativeId(snapshot, -10);
  assert.ok(next < first.featureId);
});

test("快照渲染可往返，非法格式拒绝", () => {
  const snapshot = { formatVersion: 1, contributorId: "shop-lib", metadata: { models: [] } };
  const rendered = renderMetadataSnapshot(snapshot);
  assert.ok(rendered.endsWith("\n"));
  const directory = mkdtempSync(path.join(tmpdir(), "metadata-"));
  const file = path.join(directory, "metadata.json");
  writeFileSync(file, rendered);
  const parsed = readMetadataSnapshot(file);
  assert.deepEqual(parsed.metadata.dtoDefinitions, []);
  writeFileSync(file, JSON.stringify({ formatVersion: 2 }));
  assert.throws(() => readMetadataSnapshot(file), /formatVersion 1/);
});

test("迁移时间戳大于已有版本，同秒内递增", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "migration-"));
  writeFileSync(path.join(directory, "V20260101_010203__old.sql"), "-- old");
  // 时间戳使用本地时间，这里用本地构造的日期避免时区偏移影响断言。
  const next = nextMigrationStamp(directory, new Date(2026, 0, 1, 1, 2, 3));
  assert.ok(next > "20260101_010203");
  const later = nextMigrationStamp(directory, new Date(2027, 0, 1, 0, 0, 0));
  assert.equal(later, "20270101_000000");
});

test("元数据迁移包含特性、模型、字段与 DTO 插入语句", () => {
  const model = buildModel({
    id: -1,
    modelCode: "product",
    name: "商品",
    packageName: "application.shop_lib",
    className: "Product",
    tableName: "shop_product",
    contributorId: "shop-lib",
    featurePackageName: "application.shop_lib",
    baseModels: ["BASE_ENTITY", "DELETED"],
    tree: null,
    fields: [parseFieldSpec("name:String:required")],
    queries: [{ field: "name", label: "名称", operator: "LIKE", kotlinType: "String", valueType: "SINGLE" }],
    routePath: "/product",
    menuEnabled: true,
  });
  const dto = buildDto({
    id: -2,
    dtoCode: "productQuery",
    name: "商品查询",
    packageName: "application.shop_lib",
    className: "ProductQuery",
    contributorId: "shop-lib",
    featurePackageName: "application.shop_lib",
    kind: "INPUT",
    fields: [parseFieldSpec("name:String")],
  });
  const feature = { featureId: -3, libraryId: -4, featureCode: "application.shop_lib", name: "shop-lib", contributorId: "shop-lib" };
  const sql = renderMetadataMigration({ snapshot: {}, models: [model], dtos: [dto], feature });
  assert.match(sql, /\$\{studioSchema\}\.library_feature/);
  assert.match(sql, /\$\{studioSchema\}\.lowcode_model/);
  assert.match(sql, /\$\{studioSchema\}\.lowcode_field/);
  assert.match(sql, /\$\{studioSchema\}\.lowcode_query_condition/);
  assert.match(sql, /\$\{studioSchema\}\.lowcode_dto/);
  assert.match(sql, /"model_code": "product"/);
  assert.match(sql, /"dto_code": "productQuery"/);
});
