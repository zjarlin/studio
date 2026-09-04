package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LowcodeFieldMeta
import site.addzero.platform.lowcode.generator.LowcodeModelMeta
import site.addzero.platform.lowcode.generator.LowcodeQueryConditionMeta
import site.addzero.platform.lowcode.generator.LsiLowcodeTreeTable
import site.addzero.platform.lowcode.generator.resolvedInheritedProperties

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
    val apiName = "${sourceModel.className}Api"
    val childrenProperty = sourceRoute.tree?.childrenProperty ?: "children"
    val keywordProperty = sourceRoute.tree?.keywordProperty ?: "name"
    val nodeTypeDictionaryCode = config.nodeTypeProperty?.let { propertyName ->
        sourceRoute.properties.firstOrNull { property -> property.name == propertyName }?.dictionaryCode
    }
    val queryParameters = (config.queryParameterByNodeType.values + config.queryParameter).toSortedSet()
}

object FrontendSourceCompiler {
    fun compile(
        model: LowcodeModelMeta,
        modelsByCode: Map<String, LowcodeModelMeta> = mapOf(model.modelCode to model),
    ): FrontendCompilation {
        val route = requireNotNull(model.routeConfig) {
            "模型 ${model.modelCode} 未配置 CRUD 路由"
        }
        require("PAGE" in route.enabledOperations) {
            "模型 ${model.modelCode} 未启用分页查询，不能生成 CRUD 页面"
        }
        val fields = model.frontendFields()
        val formFields = fields.filter { field ->
            field.formVisible && (field.createWritable || field.updateWritable)
        }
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
                        label = "上级${model.name}",
                        kotlinType = "Long?",
                        dbColumn = tree.parentIdProperty,
                        required = false,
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
        val hasDetail = "GET" in route.enabledOperations
        val treeTable = route.treeTable?.let { config -> resolveTreeTable(model, config, modelsByCode) }
        val files = buildList {
            add(FrontendGeneratedFile("README.md", renderReadme(model)))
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
                        treeTable,
                        route.tree,
                    ),
                ),
            )
            if (hasForm) {
                add(
                    FrontendGeneratedFile(
                        "${model.className}Form.vue",
                        renderForm(model, generatedFormFields, route.path, route.enabledOperations, route.tree),
                    ),
                )
            }
            if (hasDetail) {
                add(
                    FrontendGeneratedFile(
                        "${model.className}Detail.vue",
                        renderDetail(model, fields, route.path),
                    ),
                )
            }
        }
        return FrontendCompilation(model.className, files)
    }
}

/**
 * 树标签可以来自 BaseNode 等继承属性；这类属性不重复写入 lowcode_field，避免实体生成重复声明。
 */
private fun LowcodeModelMeta.frontendFields(): List<LowcodeFieldMeta> {
    val explicit = fields
    val keyword = routeConfig?.tree?.keywordProperty ?: return explicit.sortedWith(
        compareBy(LowcodeFieldMeta::orderNo, LowcodeFieldMeta::fieldCode),
    )
    if (explicit.any { field -> field.fieldCode == keyword }) {
        return explicit.sortedWith(compareBy(LowcodeFieldMeta::orderNo, LowcodeFieldMeta::fieldCode))
    }
    val inherited = entityConfig.resolvedInheritedProperties().firstOrNull { property -> property.name == keyword }
    val generated = LowcodeFieldMeta(
        id = Long.MIN_VALUE + id,
        modelId = id,
        orderNo = Int.MIN_VALUE,
        fieldCode = keyword,
        label = inherited?.description?.trimEnd('。')
            ?: if (keyword == "name") "名称" else keyword,
        kotlinType = inherited?.kotlinType ?: "String",
        dbColumn = inherited?.dbColumn ?: keyword,
        required = inherited?.required ?: false,
        listVisible = true,
        formVisible = true,
        formControl = "input",
        dictCode = inherited?.dictionaryCode,
        defaultValue = inherited?.defaultValue,
        remark = inherited?.description,
        maxLength = inherited?.maxLength,
        createWritable = inherited?.createWritable ?: true,
        updateWritable = inherited?.updateWritable ?: true,
    )
    return (explicit + generated).sortedWith(compareBy(LowcodeFieldMeta::orderNo, LowcodeFieldMeta::fieldCode))
}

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
    # ${model.name}

    generated by studio，请勿手工修改。模型：`${model.modelCode}`。
""".trimIndent() + "\n"
