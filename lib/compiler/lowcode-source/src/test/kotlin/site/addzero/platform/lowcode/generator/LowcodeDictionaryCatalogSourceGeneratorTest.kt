package site.addzero.platform.lowcode.generator

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class LowcodeDictionaryCatalogSourceGeneratorTest {
    @Test
    fun `generates static labels for every dictionary item`() {
        val files = LowcodeDictionaryCatalogSourceGenerator.generate(
            dictionaries = listOf(
                LowcodeDictionaryMeta(
                    dictionaryCode = "order.status",
                    name = "订单状态",
                    generateEnum = false,
                    ownerModelCode = "order",
                    enumClassName = null,
                    enumStorage = LowcodeEnumStorage.NAME,
                    items = listOf(LowcodeDictionaryItemMeta(1, "paid", "已支付", null)),
                ),
            ),
            models = listOf(
                LowcodeModelMeta(
                    id = 1,
                    modelCode = "order",
                    name = "订单",
                    packageName = "example.order",
                    className = "Order",
                    tableName = "order",
                    kind = LowcodeModelKind.ENTITY,
                    status = 1,
                    version = 1,
                    featurePackageName = "example.order",
                    contributorId = "example",
                    fields = emptyList(),
                    queries = emptyList(),
                    relations = emptyList(),
                ),
            ),
            contributorId = "example",
        )

        assertEquals(1, files.size)
        assertTrue(files.single().content.contains("StoredDictionaryLookup(\"order.status\", \"paid\") to \"已支付\""))
        assertTrue(files.single().relativePath.endsWith("generated/dictionaries/DictionaryCatalog.kt"))
    }

    @Test
    fun `skips a global dictionary without a model owner`() {
        val files = LowcodeDictionaryCatalogSourceGenerator.generate(
            dictionaries = listOf(
                LowcodeDictionaryMeta(
                    dictionaryCode = "common.status",
                    name = "通用状态",
                    generateEnum = false,
                    ownerModelCode = null,
                    enumClassName = null,
                    enumStorage = LowcodeEnumStorage.NAME,
                    items = listOf(LowcodeDictionaryItemMeta(1, "1", "启用", null)),
                ),
            ),
            models = emptyList(),
            contributorId = "example",
        )

        assertTrue(files.isEmpty())
    }
}
