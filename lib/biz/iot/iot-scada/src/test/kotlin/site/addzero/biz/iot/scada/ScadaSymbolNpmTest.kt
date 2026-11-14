package site.addzero.biz.iot.scada

import org.junit.jupiter.api.Test
import site.addzero.platform.core.ValidationException
import kotlin.test.assertFailsWith

class ScadaSymbolNpmTest {
    private fun source(npm: Any?) = mapOf(
        "version" to 1,
        "entry" to "Main.vue",
        "dependencies" to listOf("vue"),
        "npmDependencies" to npm,
        "files" to listOf(mapOf("path" to "Main.vue", "content" to "<template><div /></template>")),
    )

    @Test
    fun `允许精确 npm 版本和作用域包`() {
        validateSymbolSourcePackage(source(mapOf("camelcase" to "8.0.0", "@example/component" to "1.2.3-beta.1")))
    }

    @Test
    fun `拒绝范围版本非法包名和宿主单例覆盖`() {
        for (npm in listOf(null, listOf("camelcase"), mapOf("camelcase" to "^8.0.0"), mapOf("camelcase" to "latest"), mapOf("vue" to "3.5.45"), mapOf("@vue/runtime-core" to "3.5.45"), mapOf("../escape" to "1.0.0"))) {
            assertFailsWith<ValidationException> { validateSymbolSourcePackage(source(npm)) }
        }
    }
    @Test
    fun `保留 TSX HTML 与 mts 声明文件而不执行源码`() {
        val value = source(emptyMap<String, String>()).toMutableMap()
        value["files"] = listOf(
            mapOf("path" to "Main.vue", "content" to "<template src=\"./view.html\" />"),
            mapOf("path" to "view.html", "content" to "<div />"),
            mapOf("path" to "Child.tsx", "content" to "export default () => <div />"),
            mapOf("path" to "types.d.mts", "content" to "export interface Props { value: number }"),
        )
        validateSymbolSourcePackage(value)
    }

}
