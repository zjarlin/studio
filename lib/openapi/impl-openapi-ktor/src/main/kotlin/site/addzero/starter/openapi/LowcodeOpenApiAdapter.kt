package site.addzero.starter.openapi

import site.addzero.openapi.compiler.LsiOpenApiContract
import site.addzero.openapi.compiler.LsiOpenApiExcel
import site.addzero.openapi.compiler.LsiOpenApiProperty
import site.addzero.openapi.compiler.LsiOpenApiQueryField
import site.addzero.platform.lowcode.LowcodeRestContract
import site.addzero.platform.lowcode.generator.LowcodeOperationImplementation
import site.addzero.starter.web.ApiRoutePrefix

/**
 * 将运行时路由合同收敛为 OpenAPI 编译器的 LSI 输入。
 */
internal fun LowcodeRestContract.toLsiOpenApiContract(
    apiPrefix: ApiRoutePrefix = ApiRoutePrefix.ROOT,
): LsiOpenApiContract = LsiOpenApiContract(
    name = modelName,
    modelCode = modelCode,
    description = modelDescription,
    schemaName = schemaName,
    path = apiPrefix.prepend(path),
    aliasPaths = aliasPaths.map(apiPrefix::prepend),
    enabledOperations = enabledOperations,
    authenticated = authenticated,
    properties = properties.map { property ->
        LsiOpenApiProperty(
            name = property.name,
            type = property.type,
            format = property.format,
            required = property.required,
            identifier = property.identifier,
            createWritable = property.createWritable,
            updateWritable = property.updateWritable,
            arrayItemType = property.arrayItemType,
            description = property.description,
            referenceTargetModelCode = property.referenceTargetModelCode,
            referencePropertyName = property.referencePropertyName,
            enumValues = property.enumValues,
            maxLength = property.maxLength,
        )
    },
    queryFields = queryFields.map { field ->
        LsiOpenApiQueryField(
            parameterName = field.parameterName,
            operator = field.operator,
            type = field.type,
            format = field.format,
            endParameterName = field.endParameterName,
            required = field.required,
            description = field.description,
            enumValues = field.enumValues,
        )
    },
    excel = excel?.let { value ->
        LsiOpenApiExcel(
            importEnabled = value.importEnabled,
            exportEnabled = value.exportEnabled,
            fileName = value.fileName,
            templateFileName = value.templateFileName,
        )
    },
    customOperations = customOperations
        .filter { operation -> operation.implementation != LowcodeOperationImplementation.SERVICE_ONLY }
        .map { operation -> operation.copy(path = apiPrefix.prepend(operation.path)) },
    dtoSchemas = dtoSchemas,
    discriminator = discriminator,
)
