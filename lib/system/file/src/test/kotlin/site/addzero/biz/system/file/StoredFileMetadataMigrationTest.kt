package site.addzero.biz.system.file

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertFalse

class StoredFileMetadataMigrationTest {
    @Test
    fun `keeps field labels concise and descriptions in remarks`() {
        val sql = Path.of(MIGRATION_PATH).readText()

        assertContains(sql, "('name', '文件名称', '文件名称。')")
        assertContains(sql, "('path', '文件逻辑路径', '文件逻辑路径。')")
        assertContains(sql, "('size', '文件大小', '文件大小，单位为字节。')")
        assertContains(sql, "('type', '文件 MIME 类型', '文件 MIME 类型。')")
        assertContains(sql, "('url', '文件公开访问地址', '文件公开访问地址。')")
        assertContains(sql, "('publicAccess', '是否公开访问', '是否允许通过公开内容接口访问。')")
    }

    @Test
    fun `defines hidden content sha256 metadata`() {
        val sql = Path.of(CONTENT_SHA256_METADATA_MIGRATION_PATH).readText()

        assertContains(sql, "'contentSha256'")
        assertContains(sql, "'content_sha256'")
        assertContains(sql, "'文件内容的 SHA-256，用于后端幂等上传。'")
        assertContains(sql, "false,\n    false,\n    false,")
    }

    @Test
    fun `defines one public output for every single file upload path`() {
        val sql = Path.of(FILE_UPLOAD_OUTPUT_MIGRATION_PATH).readText()
        val stringIdsSql = Path.of(STRING_FILE_IDS_MIGRATION_PATH).readText()

        assertContains(sql, "'fileUploadOutput'")
        assertContains(sql, "'FileUploadOutput'")
        assertContains(sql, "'OUTPUT'")
        assertContains(sql, "'PUBLIC'")
        assertContains(sql, "feature_id")
        assertContains(sql, "library.spec ->> 'dependency' = '//studio/lib/system/file'")
        assertContains(sql, "function resolveApiRelativeUrl")
        assertContains(sql, "async function uploadFile(browserFile: File")
        assertContains(sql, "formData.append('file', browserFile)")
        assertContains(sql, "'uploadFileWithId'")
        assertContains(sql, "'uploadStreamWithId'")
        assertContains(sql, "\"schema\": {\"typeRef\": {\"dtoCode\": \"fileUploadOutput\"}}")
        assertContains(stringIdsSql, "WHERE dto_code = 'fileUploadProgressOutput'")
        assertContains(stringIdsSql, "'type', 'string'")
        assertContains(stringIdsSql, "'FileUploadOutput.url 指向该接口的相对路径。'")
    }

    @Test
    fun `derives file url and keeps legacy upload response compatible`() {
        val sql = Path.of(DERIVED_URL_METADATA_MIGRATION_PATH).readText()

        assertContains(sql, "field.field_code = 'url'")
        assertContains(sql, "query.query_code = 'url'")
        assertContains(sql, "condition.field_code = 'url'")
        assertContains(sql, "\"propertyCode\":\"url\"")
        assertContains(sql, "\"kind\":\"KOTLIN\"")
        assertContains(sql, "\"expression\":\"\\\"/infra/file/content/\$id\\\"\"")
        assertContains(sql, "\"dependencies\":[\"id\"]")
        assertContains(sql, "\"type\":\"string\"")
        assertContains(sql, "\"typeRef\":{\"dtoCode\":\"fileUploadOutput\"}")
        assertContains(sql, "//lib/starter/starter-file-content")
    }

    @Test
    fun `documents safe file content delivery`() {
        val sql = Path.of(FILE_CONTENT_SECURITY_MIGRATION_PATH).readText()

        assertContains(sql, "'getFileContent'")
        assertContains(sql, "X-Content-Type-Options: nosniff")
        assertContains(sql, "Content-Disposition: attachment")
        assertContains(sql, "HTML、SVG、XML、JavaScript")
    }

    @Test
    fun `restores yudao upload and identified alias contracts`() {
        val sql = Path.of(RESTORE_UPLOAD_CONTRACT_MIGRATION_PATH).readText()

        assertContains(sql, "'uploadFile', 'uploadFileWithId'")
        assertContains(sql, "Yudao 兼容上传接口。CommonResult.data 直接返回")
        assertContains(sql, "'operationCode', 'uploadFileWithId'")
        assertContains(sql, "'path', '/infra/file/upload-with-id'")
        assertContains(sql, "\"typeRef\":{\"dtoCode\":\"fileUploadOutput\"}")
    }

    @Test
    fun `removes the unused single upload form field`() {
        val sql = Path.of(REMOVE_SINGLE_UPLOAD_FORM_MIGRATION_PATH).readText()

        assertContains(sql, "dto.dto_code = 'stagedSingleUpload'")
        assertContains(sql, "item.field ->> 'name' <> 'form'")
        assertContains(sql, "version = dto.version + 1")
    }

    @Test
    fun `authenticates single file uploads without changing public content access`() {
        val sql = Path.of(AUTHENTICATE_FILE_UPLOADS_MIGRATION_PATH).readText()

        assertContains(sql, "'uploadFile', 'uploadFileWithId'")
        assertContains(sql, "JSONB_BUILD_OBJECT('authenticated', TRUE)")
        assertContains(sql, "operation -> 'authenticated' IS DISTINCT FROM 'true'::JSONB")
        assertFalse(sql.contains("getFileContent"))
    }

    @Test
    fun `allows anonymous access to every file upload endpoint`() {
        val sql = Path.of(ALLOW_ANONYMOUS_FILE_UPLOADS_MIGRATION_PATH).readText()

        assertContains(sql, "'uploadFile'")
        assertContains(sql, "'uploadFileWithId'")
        assertContains(sql, "'uploadFolder'")
        assertContains(sql, "'uploadStreamWithId'")
        assertContains(sql, "JSONB_BUILD_OBJECT('authenticated', FALSE)")
        assertContains(sql, "operation -> 'authenticated' IS DISTINCT FROM 'false'::JSONB")
    }
}

private const val MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260818_185600__normalize_stored_file_field_labels.sql"
private const val CONTENT_SHA256_METADATA_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260818_203000__stored_file_content_sha256.sql"
private const val FILE_UPLOAD_OUTPUT_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260824_172000__unify_file_upload_output.sql"
private const val STRING_FILE_IDS_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260824_172100__stringify_public_file_ids.sql"
private const val DERIVED_URL_METADATA_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260825_130000__derive_stored_file_url.sql"
private const val FILE_CONTENT_SECURITY_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260825_131000__secure_stored_file_content.sql"
private const val RESTORE_UPLOAD_CONTRACT_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260825_150200__restore_yudao_file_upload_compatibility.sql"
private const val REMOVE_SINGLE_UPLOAD_FORM_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260825_150300__remove_unused_single_upload_form.sql"
private const val AUTHENTICATE_FILE_UPLOADS_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260825_150320__authenticate_file_uploads.sql"
private const val ALLOW_ANONYMOUS_FILE_UPLOADS_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260831_090000__allow_anonymous_file_uploads.sql"
