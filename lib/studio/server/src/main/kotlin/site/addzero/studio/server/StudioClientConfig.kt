package site.addzero.studio.server

import site.addzero.studio.runtime.MetadataContributor
import site.addzero.studio.runtime.StudioConfig
import site.addzero.studio.contract.MetadataContributorSummary
import site.addzero.studio.contract.StudioClientConfig
import site.addzero.studio.contract.StudioHostApplicationView
import site.addzero.studio.contract.StudioHostConfigEntryView
import site.addzero.studio.contract.StudioHostEnvironmentView
import site.addzero.studio.runtime.StudioHostApplication

internal fun StudioConfig.toClientConfig(): StudioClientConfig = StudioClientConfig(
    contributorId = contributorId,
    applicationId = applicationId,
    displayName = displayName,
    apiBaseUrl = apiBaseUrl,
    openApiPath = openApiPath,
    editableContributorId = editableContributorId,
    capabilities = capabilities.toSortedSet(),
    hostApplication = hostApplicationConfig?.read()?.toView(),
)

internal fun StudioHostApplication.toView(): StudioHostApplicationView =
    StudioHostApplicationView(
        profile = profile,
        identityMode = identityMode,
        environments = environments.map { environment ->
            StudioHostEnvironmentView(
                id = environment.id,
                active = environment.active,
                editable = environment.editable,
                configuration = environment.configuration.map { entry ->
                    StudioHostConfigEntryView(
                        path = entry.path,
                        value = entry.value,
                        sensitive = entry.sensitive,
                        environmentVariable = entry.environmentVariable,
                        configured = entry.configured,
                    )
                },
            )
        },
    )

internal fun MetadataContributor.toSummary(editableContributorId: String): MetadataContributorSummary =
    MetadataContributorSummary(
        id = id,
        requires = requires.sorted(),
        editable = id == editableContributorId,
    )
