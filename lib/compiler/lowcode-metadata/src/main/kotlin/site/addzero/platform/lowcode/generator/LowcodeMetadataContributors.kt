package site.addzero.platform.lowcode.generator

/** 仅保留 manifest 依赖闭包内的 LSI，防止共享开发库泄入无关应用元数据。 */
fun LowcodeMetadata.restrictToContributors(contributorIds: Set<String>): LowcodeMetadata {
    require(contributorIds.isNotEmpty()) { "contributor 闭包不能为空" }
    val functionsByCode = functions.associateBy(LowcodeStoredFunctionMeta::functionCode)
    val expandedContributorIds = buildSet {
        addAll(contributorIds)
        val pending = ArrayDeque(
            functions.asSequence()
                .filter { function -> function.contributorId in contributorIds }
                .flatMap(LowcodeStoredFunctionMeta::dependencies)
                .toList(),
        )
        while (pending.isNotEmpty()) {
            val function = functionsByCode.getValue(pending.removeFirst())
            if (add(function.contributorId)) {
                pending.addAll(function.dependencies)
            }
        }
    }
    val selectedModels = models.filter { model -> model.contributorId in expandedContributorIds }
    val selectedModelCodes = selectedModels.map(LowcodeModelMeta::modelCode).toSet()
    val usedDictionaryCodes = buildSet {
        selectedModels.flatMap(LowcodeModelMeta::fields).mapNotNullTo(this) { field -> field.dictCode }
        selectedModels.flatMap { model -> model.entityConfig.inheritedProperties }
            .mapNotNullTo(this) { property -> property.dictionaryCode }
        selectedModels.flatMap { model -> model.entityConfig.transientProperties }
            .mapNotNullTo(this) { property -> property.dictionaryCode }
        routeBindings.filter { binding -> binding.contributorId in expandedContributorIds }
            .flatMap { binding -> binding.route.properties }
            .mapNotNullTo(this) { property -> property.dictionaryCode }
    }
    return LowcodeMetadata(
        models = selectedModels,
        dtoDefinitions = dtoDefinitions.filter { dto -> dto.contributorId in expandedContributorIds },
        routeBindings = routeBindings.filter { binding -> binding.contributorId in expandedContributorIds },
        contracts = contracts.filter { contract -> contract.contributorId in expandedContributorIds },
        conventionFiles = conventionFiles.filter { file -> file.contributorId in expandedContributorIds },
        features = features.filter { feature -> feature.contributorId in expandedContributorIds },
        dictionaries = dictionaries.filter { dictionary ->
            dictionary.ownerModelCode in selectedModelCodes || dictionary.dictionaryCode in usedDictionaryCodes
        },
        constantGroups = constantGroups.filter { group -> group.contributorId in expandedContributorIds },
        functions = functions.filter { function -> function.contributorId in expandedContributorIds },
    )
}
