package site.addzero.platform.lowcode.generator

import site.addzero.platform.lowcode.LowcodeRuntimeController
import site.addzero.platform.lowcode.LowcodeExcelContract
import site.addzero.platform.lowcode.LowcodeQueryField
import site.addzero.platform.lowcode.LowcodeQueryStateCase
import site.addzero.platform.lowcode.LowcodeOrderContract
import site.addzero.platform.lowcode.LowcodeOrderDirection
import site.addzero.platform.lowcode.LowcodeRestContract
import site.addzero.platform.lowcode.LowcodeSchemaProperty
import site.addzero.platform.lowcode.LowcodeTreeContract

/**
 * 把运行时路由合同收敛为可持久化的 LSI 配置。
 */
fun LowcodeRuntimeController.toLsiLowcodeRoute(): LsiLowcodeRoute {
    val sourceEntityClass = requireNotNull(entityClass) {
        "独立业务契约不能转换成实体路由: ${contract.schemaName}"
    }
    val qualifiedName = requireNotNull(sourceEntityClass.qualifiedName) {
        "低代码实体必须具有全限定名: $sourceEntityClass"
    }
    val packageName = qualifiedName.substringBeforeLast('.')
    return LsiLowcodeRoute(
        packageName = packageName,
        qualifiedName = qualifiedName,
        className = sourceEntityClass.simpleName.orEmpty(),
        modelCode = contract.modelCode,
        description = contract.modelDescription,
        path = contract.path,
        aliasPaths = contract.aliasPaths,
        authenticated = contract.authenticated,
        fetchPaths = contract.fetchPaths,
        excludePaths = contract.excludePaths,
        enabledOperations = contract.enabledOperations,
        tree = contract.tree?.let { tree ->
            LsiLowcodeTree(
                parentIdProperty = tree.parentIdProperty,
                childrenProperty = tree.childrenProperty,
                keywordProperty = tree.keywordProperty,
                sortProperty = tree.sortProperty,
            )
        },
        excel = contract.excel?.let { excel ->
            LsiLowcodeExcel(
                importEnabled = excel.importEnabled,
                exportEnabled = excel.exportEnabled,
                customImport = excel.customImport,
                customExport = excel.customExport,
                fileName = excel.fileName,
                templateFileName = excel.templateFileName,
                sheetName = excel.sheetName,
                templateSheetName = excel.templateSheetName,
                importColumns = excel.importColumns.map { column -> column.toLsiProperty() },
                exportColumns = excel.exportColumns.map { column -> column.toLsiProperty() },
            )
        },
        properties = contract.properties.map { property -> property.toLsiProperty() },
        queryFields = contract.queryFields.map { field ->
            LsiLowcodeQueryField(
                propertyName = field.propertyName,
                label = field.label,
                parameterName = field.parameterName,
                operator = field.operator,
                type = field.type,
                format = field.format,
                endParameterName = field.endParameterName,
                required = field.required,
                stateCases = field.stateCases.map { stateCase ->
                    LsiLowcodeStateCase(
                        parameterValue = stateCase.parameterValue,
                        operator = stateCase.operator,
                        expression = stateCase.expression,
                    )
                },
                description = field.description,
                enumValues = field.enumValues,
            )
        },
        defaultOrders = contract.defaultOrders.map { order ->
            LsiLowcodeOrder(
                propertyName = order.propertyName,
                direction = LsiLowcodeOrderDirection.valueOf(order.direction.name),
            )
        },
        customOperations = contract.customOperations,
        dtoSchemas = contract.dtoSchemas,
        discriminator = contract.discriminator,
    )
}

/**
 * 把持久化 LSI 配置转换成运行时路由合同。
 */
fun LsiLowcodeRoute.toLowcodeRestContract(): LowcodeRestContract = LowcodeRestContract(
    modelName = displayName ?: className,
    modelCode = modelCode,
    modelDescription = description,
    schemaName = qualifiedName.replace('.', '_'),
    path = path,
    aliasPaths = aliasPaths,
    enabledOperations = enabledOperations,
    authenticated = authenticated,
    tree = tree?.let { value ->
        LowcodeTreeContract(
            parentIdProperty = value.parentIdProperty,
            childrenProperty = value.childrenProperty,
            keywordProperty = value.keywordProperty,
            sortProperty = value.sortProperty,
        )
    },
    properties = properties.map(LsiLowcodeProperty::toRuntimeProperty),
    queryFields = queryFields.map { field ->
        LowcodeQueryField(
            propertyName = field.propertyName,
            label = field.label,
            parameterName = field.parameterName,
            operator = field.operator,
            type = field.type,
            format = field.format,
            endParameterName = field.endParameterName,
            required = field.required,
            stateCases = field.stateCases.map { stateCase ->
                LowcodeQueryStateCase(
                    parameterValue = stateCase.parameterValue,
                    operator = stateCase.operator,
                    expression = stateCase.expression,
                )
            },
            description = field.description,
            enumValues = field.enumValues,
        )
    },
    defaultOrders = defaultOrders.map { order ->
        LowcodeOrderContract(
            propertyName = order.propertyName,
            direction = LowcodeOrderDirection.valueOf(order.direction.name),
        )
    },
    fetchPaths = fetchPaths,
    excludePaths = excludePaths,
    excel = excel?.let { value ->
        LowcodeExcelContract(
            importEnabled = value.importEnabled,
            exportEnabled = value.exportEnabled,
            customImport = value.customImport,
            customExport = value.customExport,
            fileName = value.fileName,
            templateFileName = value.templateFileName,
            sheetName = value.sheetName,
            templateSheetName = value.templateSheetName,
            importColumns = value.importColumns.map(LsiLowcodeProperty::toRuntimeProperty),
            exportColumns = value.exportColumns.map(LsiLowcodeProperty::toRuntimeProperty),
        )
    },
    customOperations = customOperations,
    dtoSchemas = dtoSchemas,
    discriminator = discriminator,
    agentExposure = agentExposure,
)

/**
 * 把独立业务契约转换成运行时路由合同。
 */
fun LsiLowcodeContract.toLowcodeRestContract(): LowcodeRestContract = LowcodeRestContract(
    modelName = name,
    modelDescription = description,
    schemaName = qualifiedName.replace('.', '_'),
    path = path,
    enabledOperations = emptySet(),
    properties = emptyList(),
    customOperations = operations,
    dtoSchemas = dtoSchemas,
    agentExposure = agentExposure,
)

private fun site.addzero.platform.lowcode.LowcodeSchemaProperty.toLsiProperty(): LsiLowcodeProperty =
    LsiLowcodeProperty(
        name = name,
        label = label,
        orderNo = orderNo,
        listVisible = listVisible,
        formVisible = formVisible,
        formControl = formControl,
        type = type,
        format = format,
        required = required,
        identifier = identifier,
        createWritable = createWritable,
        updateWritable = updateWritable,
        arrayItemType = arrayItemType,
        description = description,
        dictionaryCode = dictionaryCode,
        referenceTargetModelCode = referenceTargetModelCode,
        referencePropertyName = referencePropertyName,
        enumValues = enumValues,
        maxLength = maxLength,
    )

private fun LsiLowcodeProperty.toRuntimeProperty(): LowcodeSchemaProperty = LowcodeSchemaProperty(
    name = name,
    label = label,
    orderNo = orderNo,
    listVisible = listVisible,
    formVisible = formVisible,
    formControl = formControl,
    type = type,
    format = format,
    required = required,
    identifier = identifier,
    createWritable = createWritable,
    updateWritable = updateWritable,
    arrayItemType = arrayItemType,
    description = description,
    dictionaryCode = dictionaryCode,
    referenceTargetModelCode = referenceTargetModelCode,
    referencePropertyName = referencePropertyName,
    enumValues = enumValues,
    maxLength = maxLength,
)
