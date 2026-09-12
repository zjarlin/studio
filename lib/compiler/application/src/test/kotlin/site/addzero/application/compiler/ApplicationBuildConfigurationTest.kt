package site.addzero.application.compiler

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class ApplicationBuildConfigurationTest {
    @Test
    fun `generated applications use shared Studio build templates`() {
        val definition = LsiApplicationDefinition(
            applicationId = "example",
            displayName = "Example",
        )

        val compilation = ApplicationCompiler.compile(definition)
        val module = compilation.files.single { it.filePath == "module.yaml" }.content

        assertTrue(module.contains("//studio/build-config/http-server.module-template.yaml"))
        assertTrue(module.contains("//studio/build-config/persistence.module-template.yaml"))
        assertFalse(module.contains("//build-config/"))
    }
}
