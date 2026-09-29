package site.addzero.application.compiler

import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class AdministratorConfigurationTest {
    @Test
    fun `administrator username reaches generated environment configuration`() {
        val definition = LsiApplicationDefinition(
            applicationId = "example",
            displayName = "Example",
            identityMode = ApplicationIdentityMode.LOCAL,
            configuration = listOf(LsiApplicationConfigEntry(
                path = "app.admin.username",
                source = ApplicationConfigSource.ENVIRONMENT,
                value = "ADMIN_USERNAME",
                defaultValue = "operator",
            )),
        )
        val output = ApplicationCompiler.compile(definition).files
            .single { it.filePath.endsWith("config/common.yaml") }.content
        assertTrue(output.contains("username: \"\$ADMIN_USERNAME:operator\""))
    }
}
