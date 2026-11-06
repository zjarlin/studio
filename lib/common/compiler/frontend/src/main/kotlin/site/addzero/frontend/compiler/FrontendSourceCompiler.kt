package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LowcodeFieldMeta
import site.addzero.platform.lowcode.generator.LowcodeModelMeta
import site.addzero.platform.lowcode.generator.LowcodeQueryConditionMeta
import site.addzero.platform.lowcode.generator.LsiLowcodeTreeTable
import site.addzero.platform.lowcode.generator.LsiLowcodeFormStyle
import site.addzero.platform.lowcode.generator.resolvedInheritedProperties
import site.addzero.platform.lowcode.generator.resolvedFormStyle

data class FrontendCompilation(
    val directoryName: String,
    val files: List<FrontendGeneratedFile>,
)

data class FrontendGeneratedFile(
    val fileName: String,
    val content: String,
)

internal data class FrontendQueryField(
    val condition: LowcodeQueryConditionMeta,
    val field: LowcodeFieldMeta,
    val label: String,
) {
    val parameterName: String = condition.paramName ?: condition.fieldCode
}

internal data class FrontendTreeTable(
    val config: LsiLowcodeTreeTable,
    val sourceModel: LowcodeModelMeta,
) {
    val sourceRoute = requireNotNull(sourceModel.routeConfig)
    val sourceTree = sourceRoute.tree
    val apiName = "${sourceModel.className}Api"
    val childrenProperty = sourceTree?.childrenProperty ?: "children"
    val keywordProperty = sourceTree?.keywordProperty ?: "name"
    val canCreate = sourceTree != null && "CREATE" in sourceRoute.enabledOperations
    val canUpdate = sourceTree != null && "UPDATE" in sourceRoute.enabledOperations && "GET" in sourceRoute.enabledOperations
    val canDelete = sourceTree != null && "DELETE" in sourceRoute.enabledOperations
    val hasForm = canCreate || canUpdate
    val canSort = config.draggable && sourceTree?.sortProperty != null && "TREE" in sourceRoute.enabledOperations
    val hasNodeActions = hasForm || canDelete || canSort
    val nodeTypeDictionaryCode = config.nodeTypeProperty?.let { propertyName ->
        sourceRoute.properties.firstOrNull { property -> property.name == propertyName }?.dictionaryCode
            ?: sourceModel.entityConfig.resolvedInheritedProperties()
                .firstOrNull { property -> property.name == propertyName }
                ?.dictionaryCode
    }
    val queryParameters = (config.queryParameterByNodeType.values + config.queryParameter).toSortedSet()
}

object FrontendSourceCompiler {
    fun compile(
        model: LowcodeModelMeta,
        modelsByCode: Map<String, LowcodeModelMeta> = mapOf(model.modelCode to model),
        treeApiRequired: Boolean = false,
    ): FrontendCompilation {
        val route = requireNotNull(model.routeConfig) {
            "模型 ${model.modelCode} 未配置 CRUD 路由"
        }
        require("PAGE" in route.enabledOperations) {
            "模型 ${model.modelCode} 未启用分页查询，不能生成 CRUD 页面"
        }
        val formRequiredFields = route.formRequiredFields
        val fields = model.frontendFields().map { field ->
            field.copy(required = field.required || field.fieldCode in formRequiredFields)
        }
        val unknownHiddenFields = route.listHiddenFields - fields.mapTo(hashSetOf(), LowcodeFieldMeta::fieldCode)
        require(unknownHiddenFields.isEmpty()) {
            "列表隐藏字段不存在：${unknownHiddenFields.sorted().joinToString()}"
        }
        val relations = resolveFrontendRelations(model, modelsByCode).map { relation ->
            relation.copy(formRequired = relation.formRequired || relation.inputProperty in formRequiredFields)
        }
        val formRelations = relations.editableForForm()
        val formFields = fields.filter { field ->
            field.formVisible && (field.createWritable || field.updateWritable)
        }.filterNot { field -> formRelations.any { relation -> relation.inputProperty == field.fieldCode } }
        val generatedFormFields = route.tree?.let { tree ->
            formFields + if (formFields.any { field -> field.fieldCode == tree.parentIdProperty }) {
                emptyList()
            } else {
                listOf(
                    LowcodeFieldMeta(
                        id = -model.id,
                        modelId = model.id,
                        orderNo = 0,
                        fieldCode = tree.parentIdProperty,
                        label = "上级${model.displayName}",
                        kotlinType = "Long?",
                        dbColumn = tree.parentIdProperty,
                        required = tree.parentIdProperty in formRequiredFields,
                        listVisible = false,
                        formVisible = true,
                        formControl = "tree-select",
                        dictCode = null,
                        defaultValue = null,
                        remark = null,
                        createWritable = true,
                        updateWritable = true,
                    ),
                )
            }
        } ?: formFields
        val queryFields = model.queries
            .sortedBy { query -> query.orderNo }
            .flatMap { query ->
                query.items.sortedBy(LowcodeQueryConditionMeta::orderNo).mapNotNull { condition ->
                    fields.find { field -> field.fieldCode == condition.fieldCode }
                        ?.let { field ->
                            val label = if (query.items.size == 1) query.label else field.label
                            FrontendQueryField(condition, field, label.trimEnd('。'))
                        }
                }
            }
            .distinctBy(FrontendQueryField::parameterName)
        val hasForm = "CREATE" in route.enabledOperations ||
            ("UPDATE" in route.enabledOperations && "GET" in route.enabledOperations)
        val formStyle = route.resolvedFormStyle()
        if (formStyle == LsiLowcodeFormStyle.WORKSPACE) {
            require(route.detailWorkspace != null) {
                "模型 ${model.modelCode} 使用聚合工作台时必须配置 detailWorkspace"
            }
            require("GET" in route.enabledOperations) {
                "模型 ${model.modelCode} 使用聚合工作台时必须启用 GET"
            }
            require(route.tree == null) {
                "树模型 ${model.modelCode} 暂不支持聚合工作台"
            }
        }
        if (hasForm) {
            val generatedProperties = generatedFormFields.mapTo(hashSetOf(), LowcodeFieldMeta::fieldCode)
            generatedProperties += formRelations.map(FrontendRelation::inputProperty)
            val unknownRequiredFields = formRequiredFields - generatedProperties
            require(unknownRequiredFields.isEmpty()) {
                "模型 ${model.modelCode} 的表单必填字段不可编辑或不存在: ${unknownRequiredFields.sorted().joinToString()}"
            }
        }
        val hasDetail = "GET" in route.enabledOperations
        val treeTable = route.treeTable?.let { config -> resolveTreeTable(model, config, modelsByCode) }
        val files = buildList {
            add(FrontendGeneratedFile("README.md", renderReadme(model)))
            add(
                FrontendGeneratedFile(
                    "${model.className}Api.ts",
                    renderApi(model, route.path, route.enabledOperations, route.tree, treeApiRequired),
                ),
            )
            add(
                FrontendGeneratedFile(
                    "index.vue",
                    renderPage(
                        model,
                        fields,
                        queryFields,
                        route.path,
                        route.enabledOperations,
                        hasForm,
                        hasDetail,
                        hasForm && formStyle == LsiLowcodeFormStyle.WORKSPACE,
                        treeTable,
                        route.tree,
                        relations,
                        route.excel,
                    ).withPageAnchor(model),
                ),
            )
            if (hasForm) {
                add(
                    FrontendGeneratedFile(
                        "${model.className}Form.vue",
                        renderForm(
                            model,
                            generatedFormFields,
                            formRelations,
                            route.enabledOperations,
                            route.tree,
                            embedded = formStyle == LsiLowcodeFormStyle.WORKSPACE,
                        ),
                    ),
                )
            }
            if (hasDetail) {
                add(
                    FrontendGeneratedFile(
                        "${model.className}Detail.vue",
                        route.detailWorkspace?.let { workspace ->
                            renderDetailWorkspace(
                                model,
                                fields,
                                workspace,
                                modelsByCode,
                                editable = hasForm && formStyle == LsiLowcodeFormStyle.WORKSPACE,
                            )
                        } ?: renderDetail(model, fields),
                    ),
                )
            }
        }
        return FrontendCompilation(model.className, files)
    }
}

private fun LowcodeModelMeta.frontendFields(): List<LowcodeFieldMeta> {
    val explicitCodes = fields.mapTo(hashSetOf(), LowcodeFieldMeta::fieldCode)
    val displayName = this.displayName
    val inherited = entityConfig.resolvedInheritedProperties()
        .filter { property ->
            property.name !in INTERNAL_FRONTEND_PROPERTIES &&
                property.name !in explicitCodes &&
                (property.createWritable || property.updateWritable)
        }
        .mapIndexed { index, property ->
            LowcodeFieldMeta(
                id = Long.MIN_VALUE + id + index,
                modelId = id,
                orderNo = Int.MIN_VALUE + index,
                fieldCode = property.name,
                label = when (property.name) {
                    "name" -> "${displayName}名称"
                    "status" -> "${displayName}状态"
                    else -> property.description?.trimEnd('。') ?: property.name
                },
                kotlinType = property.kotlinType,
                dbColumn = property.dbColumn,
                required = property.required,
                listVisible = true,
                formVisible = true,
                formControl = "input",
                dictCode = property.dictionaryCode ?: "common_status".takeIf { property.name == "status" },
                defaultValue = property.defaultValue,
                remark = property.description,
                maxLength = property.maxLength,
                createWritable = property.createWritable,
                updateWritable = property.updateWritable,
            )
        }
    val fieldsWithInherited = fields + inherited
    val keyword = routeConfig?.tree?.keywordProperty
    val keywordFallback = keyword
        ?.takeIf { property -> fieldsWithInherited.none { field -> field.fieldCode == property } }
        ?.let { property ->
            LowcodeFieldMeta(
                id = Long.MIN_VALUE + id + inherited.size,
                modelId = id,
                orderNo = Int.MIN_VALUE + inherited.size,
                fieldCode = property,
                label = if (property == "name") "名称" else property,
                kotlinType = "String",
                dbColumn = property,
                required = false,
                listVisible = true,
                formVisible = true,
                formControl = "input",
                dictCode = null,
                defaultValue = null,
                remark = null,
            )
        }
    return (fieldsWithInherited + listOfNotNull(keywordFallback))
        .sortedWith(compareBy(LowcodeFieldMeta::orderNo, LowcodeFieldMeta::fieldCode))
}

private val INTERNAL_FRONTEND_PROPERTIES = setOf(
    "id",
    "createTime",
    "updateTime",
    "creator",
    "updater",
    "tenantId",
    "namespace",
    "nodeType",
    "deleted",
    "deletedTime",
    "treeLevel",
    "version",
)

private fun resolveTreeTable(
    model: LowcodeModelMeta,
    config: LsiLowcodeTreeTable,
    modelsByCode: Map<String, LowcodeModelMeta>,
): FrontendTreeTable {
    val sourceModel = requireNotNull(modelsByCode[config.treeModelCode]) {
        "模型 ${model.modelCode} 的左树来源不存在: ${config.treeModelCode}"
    }
    require(sourceModel.routeConfig != null) {
        "左树来源模型 ${sourceModel.modelCode} 未配置 CRUD 路由"
    }
    val propertyNames = buildList {
        add(config.queryParameter)
        add(config.nodeKeyProperty)
        add(config.queryValueProperty)
        config.nodeTypeProperty?.let(::add)
        addAll(config.queryParameterByNodeType.values)
    }
    require(propertyNames.all(FRONTEND_PROPERTY_NAME::matches)) {
        "模型 ${model.modelCode} 的左树右表字段必须使用前端属性名"
    }
    require(config.queryParameterByNodeType.keys.none(String::isBlank)) {
        "模型 ${model.modelCode} 的节点类型不能为空"
    }
    return FrontendTreeTable(config, sourceModel)
}

private val FRONTEND_PROPERTY_NAME = Regex("[A-Za-z_$][A-Za-z0-9_$]*")

private fun renderReadme(model: LowcodeModelMeta): String = """
    # ${model.displayName}

    generated by studio，请勿手工修改。模型：`${model.modelCode}`。
""".trimIndent() + "\n"
