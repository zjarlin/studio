import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

export const METADATA_SNAPSHOT_PATH = path.join("src", "main", "lowcode-metadata", "metadata.json");
const METADATA_MIGRATION_DIRECTORY = path.join("src", "main", "lowcode-metadata", "db", "studio", "migration");

const METADATA_SECTIONS = [
  "models",
  "dtoDefinitions",
  "routeBindings",
  "contracts",
  "features",
  "dictionaries",
  "constantGroups",
  "conventionFiles",
  "functions",
];

// Kotlin 持久化类型到 Studio API 契约类型/格式的映射；新增类型时两边必须同时更新。
const API_TYPE_BY_KOTLIN = {
  String: { type: "string", format: null },
  Int: { type: "integer", format: "int32" },
  Long: { type: "integer", format: "int64" },
  Boolean: { type: "boolean", format: null },
  Double: { type: "number", format: "double" },
  "java.math.BigDecimal": { type: "number", format: "decimal" },
  "java.time.LocalDate": { type: "string", format: "date" },
  "java.time.LocalDateTime": { type: "string", format: "date-time" },
  "java.time.LocalTime": { type: "string", format: "time" },
};

// DTO 字段的 Kotlin 类型限定名；与 API_TYPE_BY_KOTLIN 使用同一组基础类型。
const DTO_KOTLIN_BY_NAME = {
  String: "kotlin.String",
  Int: "kotlin.Int",
  Long: "kotlin.Long",
  Boolean: "kotlin.Boolean",
  Double: "kotlin.Double",
  BigDecimal: "java.math.BigDecimal",
  LocalDate: "java.time.LocalDate",
  LocalDateTime: "java.time.LocalDateTime",
  LocalTime: "java.time.LocalTime",
};

export function readMetadataSnapshot(file) {
  if (!existsSync(file)) {
    throw new Error(`metadata snapshot not found: ${file}`);
  }
  let value;
  try {
    value = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${file} is not valid JSON: ${error.message}`);
  }
  if (value.formatVersion !== 1 || typeof value.contributorId !== "string" || typeof value.metadata !== "object") {
    throw new Error(`${file} does not match metadata snapshot formatVersion 1`);
  }
  for (const section of METADATA_SECTIONS) {
    if (!Array.isArray(value.metadata[section])) {
      value.metadata[section] = [];
    }
  }
  return value;
}

export function renderMetadataSnapshot(snapshot) {
  return `${JSON.stringify(snapshot, null, 2)}\n`;
}

export function kotlinPackageSegment(segment) {
  return segment.replaceAll("-", "_");
}

// 库模块的包名与 CLI 生成的应用包保持同一约定：application.<module>。
export function modulePackageName(moduleSegments) {
  return ["application", ...moduleSegments.map(kotlinPackageSegment)].join(".");
}

export function upperFirst(value) {
  return value ? value[0].toUpperCase() + value.slice(1) : value;
}

export function camelCase(value) {
  const parts = String(value).split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (parts.length === 0) {
    throw new Error(`invalid identifier: ${value}`);
  }
  return parts[0].toLowerCase() + parts.slice(1).map(upperFirst).join("");
}

export function pascalCase(value) {
  const parts = String(value).split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (parts.length === 0) {
    throw new Error(`invalid identifier: ${value}`);
  }
  return parts.map(upperFirst).join("");
}

export function snakeCase(value) {
  return String(value)
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
}

export function assertModelCode(value) {
  if (typeof value !== "string" || !/^[a-z][A-Za-z0-9]*$/.test(value)) {
    throw new Error(`model code must be lowerCamelCase starting with a letter: ${value}`);
  }
  return value;
}

export function assertDtoCode(value) {
  if (typeof value !== "string" || !/^[a-z][A-Za-z0-9]*$/.test(value)) {
    throw new Error(`dto code must be lowerCamelCase starting with a letter: ${value}`);
  }
  return value;
}

export function parseFieldSpec(spec) {
  // 形如 name:String、status:Int:dict=common_status:control=radio:required。
  const segments = String(spec).split(":");
  const name = segments.shift();
  if (!name || !/^[a-z][A-Za-z0-9]*$/.test(name)) {
    throw new Error(`field must start with a lowerCamelCase name: ${spec}`);
  }
  const kotlinType = segments.shift() ?? "String";
  if (!Object.hasOwn(API_TYPE_BY_KOTLIN, kotlinType)) {
    throw new Error(`unsupported field type ${kotlinType}; supported: ${Object.keys(API_TYPE_BY_KOTLIN).join(", ")}`);
  }
  const field = { name, kotlinType, required: false, listVisible: true, formVisible: true, formControl: "input" };
  for (const option of segments) {
    const [key, value] = option.includes("=") ? option.split(/=(.*)/s) : [option, true];
    switch (key) {
      case "required":
        field.required = true;
        break;
      case "hidden":
        field.listVisible = false;
        field.formVisible = false;
        break;
      case "noform":
        field.formVisible = false;
        break;
      case "nolist":
        field.listVisible = false;
        break;
      case "key":
        field.key = true;
        break;
      case "dict":
        field.dictCode = value;
        break;
      case "control":
        field.formControl = value;
        break;
      case "label":
        field.label = value;
        break;
      case "max":
        field.maxLength = Number(value);
        break;
      default:
        throw new Error(`unknown field option ${option}`);
    }
  }
  return field;
}

export function nextNegativeId(snapshot, seed) {
  // 元数据 ID 必须稳定且为负，避免与 Studio 自增 ID 冲突；这里按现有最小值继续递减。
  let minimum = seed;
  const visit = (value) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (value && typeof value === "object") {
      for (const [key, item] of Object.entries(value)) {
        if ((key === "id" || key.endsWith("Id")) && typeof item === "number" && item < 0) {
          minimum = Math.min(minimum, item);
        }
        visit(item);
      }
    }
  };
  visit(snapshot.metadata);
  return minimum - 1;
}

export function findModel(snapshot, modelCode) {
  return snapshot.metadata.models.find((model) => model.modelCode === modelCode);
}

export function findDto(snapshot, dtoCode) {
  return snapshot.metadata.dtoDefinitions.find((dto) => dto.dtoCode === dtoCode);
}

export function featureForContributor(snapshot, contributorId, packageName, options = {}) {
  const existing = snapshot.metadata.features.find((feature) => feature.contributorId === contributorId);
  if (existing) {
    return existing;
  }
  const feature = {
    featureCode: packageName,
    name: contributorId,
    description: options.description ?? `CLI 初始化的 ${contributorId} 元数据。`,
    packageName,
    contributorId,
    modelCodes: [],
    dtoCodes: [],
    contractCodes: [],
    featureId: nextNegativeId(snapshot, -20260000000),
    libraryId: nextNegativeId(snapshot, -20261000000),
    parentId: null,
  };
  snapshot.metadata.features.push(feature);
  return feature;
}

export function apiPropertyFromField(field, packageName, className) {
  const mapping = API_TYPE_BY_KOTLIN[field.kotlinType];
  return {
    name: field.name,
    type: mapping.type,
    format: mapping.format,
    required: Boolean(field.required),
    arrayItemType: null,
    description: field.label ?? null,
    dictionaryCode: field.dictCode ?? null,
    referenceTargetModelCode: null,
    referencePropertyName: null,
    enumValues: [],
    maxLength: field.maxLength ?? null,
    identifier: Boolean(field.key),
    createWritable: field.createWritable !== false,
    updateWritable: field.updateWritable !== false,
  };
}

export function buildModel({
  id,
  modelCode,
  name,
  packageName,
  className,
  tableName,
  contributorId,
  featurePackageName,
  baseModels,
  tree,
  fields,
  queries,
  routePath,
  menuEnabled,
  treeTable,
}) {
  const inherited = baseModels.includes("NODE");
  return {
    id,
    modelCode,
    name,
    packageName,
    className,
    tableName,
    kind: "ENTITY",
    status: 1,
    version: 1,
    contributorId,
    entityConfig: {
      sourceMode: "GENERATED",
      sourceQualifiedName: null,
      sourceContributorId: null,
      baseMode: inherited ? "INHERITED" : "DEFAULT",
      baseModels,
      superTypes: [],
      inheritedProperties: [],
      inheritedRelationCodes: [],
      fieldAnnotations: {},
      relationOrderings: {},
      formulaProperties: [],
      transientProperties: [],
      microServiceName: null,
      inheritanceRoot: null,
      inheritanceSubtype: null,
    },
    dtoDefinitions: [],
    routeConfig: {
      packageName,
      qualifiedName: `${packageName}.generated.entity.${className}`,
      className,
      displayName: name,
      description: `${name}。`,
      path: routePath,
      generateController: true,
      aliasPaths: [],
      fetchPaths: [],
      excludePaths: [],
      enabledOperations: tree
        ? ["CREATE", "UPDATE", "DELETE", "GET", "PAGE", "SIMPLE_LIST", "TREE", "LIST_BY_CONDITION"]
        : ["CREATE", "UPDATE", "DELETE", "DELETE_LIST", "GET", "PAGE", "SIMPLE_LIST", "LIST_BY_CONDITION"],
      tree,
      treeTable: treeTable
        ? {
            treeModelCode: treeTable.treeModelCode,
            queryParameter: treeTable.queryParameter,
            nodeKeyProperty: "id",
            queryValueProperty: "id",
            nodeTypeProperty: treeTable.nodeTypeProperty ?? null,
            queryParameterByNodeType: {},
            nodeTypeDisplayValues: [],
            draggable: Boolean(treeTable.draggable),
          }
        : null,
      detailWorkspace: null,
      formStyle: "AUTO",
      menu: menuEnabled ? { enabled: true } : null,
      excel: null,
      properties: fields
        .filter((field) => !field.key)
        .map((field) => apiPropertyFromField(field, packageName, className)),
      queryFields: queries.map((query) => ({
        propertyName: query.field,
        parameterName: query.field,
        operator: query.operator,
        type: API_TYPE_BY_KOTLIN[query.kotlinType].type,
        format: API_TYPE_BY_KOTLIN[query.kotlinType].format,
        endParameterName: null,
        required: false,
        stateCases: [],
        description: query.label ?? null,
      })),
      defaultOrders: [],
      customOperations: [],
      dtoSchemas: [],
      discriminator: null,
      authenticated: true,
      featurePackageName,
      modelCode: null,
      agentExposure: { operations: {} },
    },
    fields: fields.map((field, index) => ({
      id: id * 100 - index,
      modelId: id,
      orderNo: index + 1,
      fieldCode: field.name,
      label: field.label ?? field.name,
      kotlinType: field.kotlinType,
      dbColumn: snakeCase(field.name),
      required: Boolean(field.required),
      listVisible: field.listVisible !== false,
      formVisible: field.formVisible !== false,
      formControl: field.formControl ?? "input",
      dictCode: field.dictCode ?? null,
      defaultValue: null,
      remark: null,
      serialized: false,
      maxLength: field.maxLength ?? null,
      enumStorage: null,
      key: Boolean(field.key),
      createWritable: field.createWritable !== false,
      updateWritable: field.updateWritable !== false,
    })),
    queries: queries.map((query, index) => {
      const queryId = id * 1000 - index;
      return {
        id: queryId,
        modelId: id,
        orderNo: index + 1,
        queryCode: query.field,
        label: query.label ?? query.field,
        logic: "AND",
        items: [
          {
            id: queryId * 10,
            queryId,
            orderNo: 1,
            fieldCode: query.field,
            operator: query.operator,
            valueType: query.valueType ?? "SINGLE",
            paramName: query.field,
          },
        ],
      };
    }),
    relations: [],
    featurePackageName,
  };
}

export function buildDto({ id, dtoCode, name, packageName, className, contributorId, featurePackageName, kind, sourceModelCode, fields, description }) {
  return {
    id,
    dtoCode,
    name,
    packageName,
    className,
    kind,
    visibility: "PUBLIC",
    contributorId,
    status: 1,
    version: 1,
    description: description ?? `${name}。`,
    annotations: [],
    superTypes: [],
    sourceModelCode: sourceModelCode ?? null,
    selectionMode: "EXPLICIT",
    excludedPaths: [],
    fields: fields.map((field) => {
      const qualifiedName = DTO_KOTLIN_BY_NAME[field.kotlinType];
      if (!qualifiedName) {
        throw new Error(`unsupported dto field type ${field.kotlinType}; supported: ${Object.keys(DTO_KOTLIN_BY_NAME).join(", ")}`);
      }
      return {
        name: field.name,
        sourcePath: field.name,
        nullability: field.required ? "NON_NULL" : "NULLABLE",
        schema: null,
        kotlinType: { qualifiedName, arguments: [], nullable: !field.required },
        validations: [],
        annotations: [],
        defaultValue: null,
        description: field.label ?? null,
      };
    }),
    featurePackageName,
    ref: { modelCode: sourceModelCode ?? null, dtoCode },
  };
}

export async function writeMetadataSnapshot(file, snapshot) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, renderMetadataSnapshot(snapshot));
}

export function metadataMigrationDirectory(moduleDirectory) {
  return path.join(moduleDirectory, METADATA_MIGRATION_DIRECTORY);
}

export function latestMigrationStamp(directory) {
  const pattern = /^V(\d{8})_(\d{6})__/;
  let latest = "19700101_000000";
  if (existsSync(directory)) {
    for (const entry of readdirSync(directory)) {
      const match = pattern.exec(entry);
      if (match && `${match[1]}_${match[2]}` > latest) {
        latest = `${match[1]}_${match[2]}`;
      }
    }
  }
  return latest;
}

// 生成比现有迁移更大的时间戳；同一秒内多次调用也能得到稳定且递增的版本号。
export function nextMigrationStamp(directory, now = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  const candidate = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const latest = latestMigrationStamp(directory);
  if (candidate > latest) {
    return candidate;
  }
  const [date, time] = latest.split("_");
  const next = Number(time) + 1;
  const padded = String(next).padStart(6, "0");
  return `${date}_${padded}`;
}

// 把快照里的模型/DTO/特性渲染成 Studio 元数据迁移。
// 运行时读的是 SQL（快照只在编译期使用），因此两者必须一起写，保持同源。
function jsonbBlock(name, rows) {
  return `SELECT * FROM jsonb_populate_recordset(NULL::\${studioSchema}.${name}, $metadata$\n${JSON.stringify(rows, null, 4)}\n$metadata$::jsonb);`;
}

function stamp(value) {
  return value ?? "2026-01-01T00:00:00";
}

export function renderMetadataMigration({ snapshot, models, dtos, feature, library }) {
  const createdAt = stamp();
  const sections = [];

  if (feature && !feature.existing) {
    // library_feature 依赖 library_definition；新建特性时必须先建库定义，否则外键失败。
    sections.push(
      `INSERT INTO \${studioSchema}.lowcode_definition\n` +
        jsonbBlock("lowcode_definition", [
          {
            id: feature.libraryId,
            code: feature.contributorId,
            display_name: library?.displayName ?? feature.contributorId,
            version: 1,
            status: 1,
            definition_type: "LIBRARY",
            creator: null,
            updater: null,
            create_time: createdAt,
            update_time: createdAt,
          },
        ]),
    );
    sections.push(
      `INSERT INTO \${studioSchema}.library_definition\n` +
        jsonbBlock("library_definition", [
          {
            id: feature.libraryId,
            spec: {
              schemaVersion: 1,
              description: feature.description ?? null,
              contributorId: feature.contributorId,
              packagePrefix: feature.packageName,
              scanPackage: feature.packageName,
              dependency: library?.dependency ?? null,
              kind: "BUSINESS",
              runtimeDependencies: [],
              applicationSelectable: true,
            },
          },
        ]),
    );
    sections.push(
      `INSERT INTO \${studioSchema}.library_feature\n` +
        jsonbBlock("library_feature", [
          {
            id: feature.featureId,
            library_id: feature.libraryId,
            parent_id: feature.parentId ?? null,
            feature_code: feature.featureCode,
            name: feature.name,
            description: feature.description ?? null,
            creator: null,
            updater: null,
            create_time: createdAt,
            update_time: createdAt,
          },
        ]),
    );
  }

  for (const model of models) {
    sections.push(
      `INSERT INTO \${studioSchema}.lowcode_model\n` +
        jsonbBlock("lowcode_model", [
          {
            id: model.id,
            name: model.name,
            remark: model.routeConfig.description ?? null,
            status: model.status,
            creator: null,
            updater: null,
            version: model.version,
            class_name: model.className,
            feature_id: feature.featureId,
            model_code: model.modelCode,
            model_type: model.kind,
            table_name: model.tableName,
            create_time: createdAt,
            update_time: createdAt,
            route_config: model.routeConfig,
            entity_config: model.entityConfig,
          },
        ]),
    );
    if (model.fields.length > 0) {
      sections.push(
        `INSERT INTO \${studioSchema}.lowcode_field\n` +
          jsonbBlock(
            "lowcode_field",
            model.fields.map((field) => ({
              id: field.id,
              label: field.label,
              remark: field.remark,
              creator: null,
              updater: null,
              model_id: field.modelId,
              order_no: field.orderNo,
              required: field.required,
              db_column: field.dbColumn,
              dict_code: field.dictCode,
              field_code: field.fieldCode,
              max_length: field.maxLength,
              serialized: field.serialized,
              create_time: createdAt,
              kotlin_type: field.kotlinType,
              natural_key: field.key,
              update_time: createdAt,
              enum_storage: field.enumStorage,
              form_control: field.formControl,
              form_visible: field.formVisible,
              list_visible: field.listVisible,
              default_value: field.defaultValue,
              create_writable: field.createWritable,
              update_writable: field.updateWritable,
            })),
          ),
      );
    }
    if (model.queries.length > 0) {
      sections.push(
        `INSERT INTO \${studioSchema}.lowcode_query\n` +
          jsonbBlock(
            "lowcode_query",
            model.queries.map((query) => ({
              id: query.id,
              label: query.label,
              creator: null,
              updater: null,
              model_id: query.modelId,
              order_no: query.orderNo,
              query_code: query.queryCode,
              create_time: createdAt,
              query_logic: query.logic,
              update_time: createdAt,
            })),
          ),
      );
      sections.push(
        `INSERT INTO \${studioSchema}.lowcode_query_condition\n` +
          jsonbBlock(
            "lowcode_query_condition",
            model.queries.flatMap((query) =>
              query.items.map((item) => ({
                id: item.id,
                creator: null,
                updater: null,
                query_id: item.queryId,
                order_no: item.orderNo,
                field_code: item.fieldCode,
                query_operator: item.operator,
                value_type: item.valueType,
                param_name: item.paramName,
                create_time: createdAt,
                update_time: createdAt,
              })),
            ),
          ),
      );
    }
  }

  for (const dto of dtos) {
    sections.push(
      `INSERT INTO \${studioSchema}.lowcode_dto\n` +
        jsonbBlock("lowcode_dto", [
          {
            id: dto.id,
            kind: dto.kind,
            name: dto.name,
            fields: dto.fields,
            status: dto.status,
            creator: null,
            updater: null,
            version: dto.version,
            dto_code: dto.dtoCode,
            class_name: dto.className,
            feature_id: feature.featureId,
            visibility: dto.visibility,
            annotations: dto.annotations,
            create_time: createdAt,
            description: dto.description,
            super_types: dto.superTypes,
            update_time: createdAt,
            excluded_paths: dto.excludedPaths,
            selection_mode: dto.selectionMode,
            source_model_id: dto.sourceModelId ?? null,
          },
        ]),
    );
  }

  return `-- generated by code-studio；模型与 DTO 元数据写入 Studio schema。\n${sections.join("\n\n")}\n`;
}

export function metadataMigrationFileName(stampValue, slug) {
  return `V${stampValue}__${slug}.sql`;
}
