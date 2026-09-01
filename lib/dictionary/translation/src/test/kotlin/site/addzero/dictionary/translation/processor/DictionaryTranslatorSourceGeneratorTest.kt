package site.addzero.dictionary.translation.processor

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class DictionaryTranslatorSourceGeneratorTest {
    @Test
    fun recognizesGradleAndToolchainGeneratedKspSources() {
        assertTrue("/project/lib/build/generated/ksp/main/kotlin/EntityDraft.kt".isKspGeneratedPath())
        assertTrue("C:\\project\\build\\generated\\system-user\\main\\src\\ksp\\kotlin\\EntityDraft.kt".isKspGeneratedPath())
        assertTrue("/project/build/run/generated/system-user/main/src/ksp/kotlin/EntityDraft.kt".isKspGeneratedPath())
        assertFalse("/project/lib/src/main/kotlin/build/generated/BusinessType.kt".isKspGeneratedPath())
    }

    @Test
    fun generatesDirectPropertyAccessAndKoinBinding() {
        val source = DictionaryTranslatorSourceGenerator.generate(
            LsiDictionaryType(
                packageName = "site.addzero.system.user",
                qualifiedName = "site.addzero.system.user.SystemUser",
                generatedPackageName = "site.addzero.system.user.dictionary.generated",
                translatorClassName = "SystemUserDictionaryTranslator",
                jimmerImmutable = true,
                properties = listOf(
                    LsiDictionaryProperty("id", "id", null, false),
                    LsiDictionaryProperty("status", "statusCode", "common_status", false),
                    LsiDictionaryProperty("dept", "dept", null, true),
                ),
            ),
        )

        assertTrue(source.packageName.endsWith(".generated"))
        assertTrue(source.content.contains("value is site.addzero.system.user.SystemUser"))
        assertTrue(source.content.contains("@Single"))
        assertTrue(source.content.contains("site.addzero.dictionary.translation.DictionaryObjectTranslator"))
        assertTrue(source.content.contains("immutable.__isLoaded(\"status\")"))
        assertTrue(source.content.contains("val property1 = typed.status"))
        assertTrue(source.content.contains("\"statusCode_dictText\", \"common_status\", property1"))
        assertTrue(source.content.contains("context.visit(property2, output.get(\"dept\"))"))
        assertFalse(source.content.contains("java.lang.reflect"))
        assertFalse(source.content.contains("kotlin.reflect"))
    }
}
