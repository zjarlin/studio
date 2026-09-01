package site.addzero.biz.system.file

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.lowcode.generator.LowcodeOperationImplementation
import site.addzero.platform.lowcode.generator.LowcodeOperationTransport

class LowcodeStoredFileGenerationTest {
    @Test
    fun `generates page-only file contract from model KDoc`() {
        val contract = runtimeModelContract("storedFile")

        assertEquals("/infra/file", contract.path)
        assertEquals(setOf("PAGE"), contract.enabledOperations)
        assertEquals("系统文件。\n\n文件内容通过统一对象存储能力保存。", contract.modelDescription)
        assertEquals(
            "根据文件编号计算的统一内容接口相对路径。",
            contract.properties.single { it.name == "url" }.description,
        )
        assertEquals("是否允许通过公开内容接口访问。", contract.properties.single { it.name == "publicAccess" }.description)
        assertEquals(
            "文件内容的 SHA-256，用于后端幂等上传。",
            contract.properties.single { it.name == "contentSha256" }.description,
        )
        assertTrue(contract.queryFields.any { it.parameterName == "name" })
        assertFalse(contract.queryFields.any { it.parameterName == "url" })
        assertFalse(contract.enabledOperations.contains("DELETE"))

        val operations = contract.customOperations.associateBy { operation -> operation.operationCode }
        assertEquals(
            setOf(
                "deleteFile",
                "getFileContent",
                "getUploadProgress",
                "observeUploadProgress",
                "uploadFile",
                "uploadFileWithId",
                "uploadFolder",
                "uploadStreamWithId",
            ),
            operations.keys,
        )
        assertTrue(operations.values.all { operation ->
            operation.implementation == LowcodeOperationImplementation.EXISTING_REST
        })
        assertEquals(false, operations.getValue("uploadFile").authenticated)
        assertEquals(false, operations.getValue("uploadFileWithId").authenticated)
        assertEquals(false, operations.getValue("getFileContent").authenticated)
        assertEquals(false, operations.getValue("uploadFolder").authenticated)
        assertEquals(false, operations.getValue("uploadStreamWithId").authenticated)
        assertEquals(LowcodeOperationTransport.SSE, operations.getValue("observeUploadProgress").transport)
        assertEquals(false, operations.getValue("observeUploadProgress").responseEnvelope)
        assertEquals(false, operations.getValue("getFileContent").responseEnvelope)

        assertEquals("string", operations.getValue("uploadFile").responseBody?.schema?.type)
        listOf("uploadFileWithId", "uploadStreamWithId").forEach { operationCode ->
            assertEquals(
                "fileUploadOutput",
                operations.getValue(operationCode).responseBody?.schema?.typeRef?.dtoCode,
            )
        }
        val uploadOutput = contract.dtoSchemas.single { schema -> schema.ref.dtoCode == "fileUploadOutput" }
        assertEquals(setOf("id", "url"), uploadOutput.properties.keys)
        assertEquals(setOf("id", "url"), uploadOutput.required)
        assertEquals("string", uploadOutput.properties.getValue("id").type)
        assertEquals("string", uploadOutput.properties.getValue("url").type)
    }
}
