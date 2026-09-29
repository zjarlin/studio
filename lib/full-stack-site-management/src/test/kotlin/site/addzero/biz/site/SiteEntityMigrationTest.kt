package site.addzero.biz.site

import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.sql.Table
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.site.about.generated.entity.CompanyCertificate
import site.addzero.biz.site.about.generated.entity.CompanyHistory
import site.addzero.biz.site.about.generated.entity.CompanyProfile
import site.addzero.biz.site.config.generated.entity.SiteConfig
import site.addzero.biz.site.content.generated.entity.SiteProduct
import site.addzero.biz.site.content.generated.entity.SiteSolution
import site.addzero.biz.site.home.generated.entity.SiteBanner
import site.addzero.biz.site.home.generated.entity.SitePartner
import site.addzero.biz.site.information.generated.entity.SiteIndustryInformation
import site.addzero.biz.site.lead.generated.entity.ContactLead
import site.addzero.biz.site.lead.generated.entity.DemoBooking
import site.addzero.biz.site.news.generated.entity.SiteNews
import site.addzero.biz.site.recruitment.generated.entity.SiteJob
import site.addzero.platform.persistence.model.BaseDeletedTime
import java.nio.file.Files
import java.nio.file.Path
import kotlin.io.path.exists
import kotlin.io.path.readText

class SiteEntityMigrationTest {
    @Test
    fun `all site entities expose Jimmer metadata`() {
        ENTITY_TABLES.forEach { (entityType, tableName) ->
            val immutableType = ImmutableType.get(entityType.java)
            assertEquals(tableName, entityType.java.getAnnotation(Table::class.java).name)
            assertEquals("id", immutableType.idProp.name)
            assertTrue(immutableType.props.containsKey("createTime"))
            assertTrue(immutableType.props.containsKey("updateTime"))
            assertTrue(immutableType.props.containsKey("updater"))
            assertTrue(immutableType.props.containsKey("creator"))
            assertFalse(immutableType.props.containsKey("createdAt"))
            assertFalse(immutableType.props.containsKey("updatedAt"))
        }
    }

    @Test
    fun `soft deletable site entities reuse the platform base model`() {
        SOFT_DELETABLE_ENTITIES.forEach { entityType ->
            val immutableType = ImmutableType.get(entityType.java)

            assertTrue(BaseDeletedTime::class.java.isAssignableFrom(entityType.java))
            assertTrue(immutableType.props.containsKey("deletedTime"))
            assertFalse(immutableType.props.containsKey("deletedAt"))
        }
    }

    @Test
    fun `incremental migrations replace redundant site base models`() {
        val metadataSql = metadataMigrationText(BASE_MODEL_METADATA_MIGRATION_PATH)
        val runtimeSql = migrationText(DELETED_TIME_MIGRATION_PATH)

        assertTrue(metadataSql.contains("ARRAY['BASE_ENTITY', 'DELETED_TIME']"))
        assertTrue(metadataSql.contains("DELETE FROM lowcode_model"))
        assertTrue(metadataSql.contains("'siteRecord', 'softDeletableSiteRecord'"))
        assertTrue(runtimeSql.contains("RENAME COLUMN deleted_at TO deleted_time"))
    }

    @Test
    fun `site audit fields are aligned by an incremental migration`() {
        val sql = migrationText(AUDIT_FIELD_MIGRATION_PATH) +
            metadataMigrationText(AUDIT_FIELD_METADATA_MIGRATION)

        assertTrue(sql.contains("RENAME COLUMN created_at TO create_time"))
        assertTrue(sql.contains("RENAME COLUMN updated_at TO update_time"))
        assertTrue(sql.contains("ADD COLUMN IF NOT EXISTS updater BIGINT"))
        assertTrue(sql.contains("ADD COLUMN IF NOT EXISTS creator BIGINT"))
        assertTrue(sql.contains("pg_temp.rename_site_audit_metadata"))
        assertTrue(sql.contains("WHERE model.target_module = ':lib:biz:offcial'"))
        assertTrue(sql.contains("'name', 'updater'"))
        assertTrue(sql.contains("'name', 'creator'"))

        val nullabilitySql = metadataMigrationText(AUDIT_NULLABILITY_MIGRATION_PATH)
        assertTrue(nullabilitySql.contains("property ->> 'name' = 'updateTime'"))
        assertTrue(nullabilitySql.contains("'{required}', 'false'::JSONB"))
    }

    @Test
    fun `product creation time is server managed by metadata`() {
        val sql = studioMetadataMigrationText(PRODUCT_CREATE_TIME_METADATA_MIGRATION_PATH)

        assertTrue(sql.contains("model.model_code = 'siteProduct'"))
        assertTrue(sql.contains("inherited.property ->> 'name' = 'createTime'"))
        assertTrue(sql.contains("{\"createWritable\":false,\"updateWritable\":false}"))
    }

    @Test
    fun `stale site audit metadata is realigned by a later migration`() {
        val sql = metadataMigrationText(AUDIT_METADATA_REALIGNMENT_MIGRATION_PATH)

        assertTrue(sql.contains("WHEN 'createdAt' THEN 'createTime'"))
        assertTrue(sql.contains("WHEN 'updatedAt' THEN 'updateTime'"))
        assertTrue(sql.contains("WHEN 'created_at' THEN to_jsonb('create_time'::TEXT)"))
        assertTrue(sql.contains("WHEN 'updated_at' THEN to_jsonb('update_time'::TEXT)"))
        assertTrue(sql.contains("model.entity_config IS DISTINCT FROM aligned.entity_config"))
        assertTrue(sql.contains("model.dto_definitions IS DISTINCT FROM aligned.dto_definitions"))
        assertTrue(sql.contains("contract.operations IS DISTINCT FROM aligned.operations"))
    }

    @Test
    fun `Flyway migration creates every site entity table`() {
        val baseResource = javaClass.classLoader.getResource(MIGRATION_PATH)
        val informationResource = javaClass.classLoader.getResource(INFORMATION_RESTORE_MIGRATION_PATH)
        assertNotNull(baseResource)
        assertNotNull(informationResource)
        val sql = checkNotNull(baseResource).readText() + checkNotNull(informationResource).readText()

        ENTITY_TABLES.values.forEach { tableName ->
            assertTrue(
                sql.contains("CREATE TABLE $tableName (") || sql.contains("CREATE TABLE IF NOT EXISTS $tableName ("),
                "Flyway migration does not create $tableName",
            )
        }
    }

    @Test
    fun `cleanup migration only removes obsolete corporate site contracts`() {
        val sql = metadataMigrationText(CONTRACT_CLEANUP_MIGRATION_PATH)

        assertTrue(sql.contains("target_module = ':lib:biz:offcial'"))
        assertTrue(sql.contains("package_name LIKE 'site.addzero.biz.site.%'"))
        assertTrue(sql.contains("DELETE FROM lowcode_api_contract"))
    }

    @Test
    fun `company profile team size has an incremental migration`() {
        val resource = javaClass.classLoader.getResource(TEAM_SIZE_MIGRATION_PATH)
        assertNotNull(resource)

        assertTrue(checkNotNull(resource).readText().contains("ADD COLUMN team_size VARCHAR(32)"))
    }

    @Test
    fun `site media relations have an incremental migration`() {
        val resource = javaClass.classLoader.getResource(MEDIA_RELATION_MIGRATION_PATH)
        assertNotNull(resource)
        val sql = checkNotNull(resource).readText()

        listOf(
            "cms_banner" to "image_file_id",
            "cms_partner" to "logo_file_id",
            "cms_company_profile" to "cover_file_id",
            "cms_certificate" to "image_file_id",
            "cms_news" to "cover_file_id",
            "cms_product" to "cover_file_id",
            "cms_solution" to "cover_file_id",
            "cms_site_config" to "wechat_qr_file_id",
        ).forEach { (table, column) ->
            assertTrue(sql.contains("ALTER TABLE $table ADD COLUMN $column BIGINT"))
        }
        assertTrue(sql.contains("DROP TABLE IF EXISTS cms_attachment"))
        assertTrue(sql.contains("DROP TABLE IF EXISTS biz_job_application"))
    }

    @Test
    fun `site media metadata follows the migrated entity model`() {
        val sql = metadataMigrationText(MEDIA_METADATA_MIGRATION_PATH)

        assertTrue(sql.contains("'site.addzero.biz.site.attachment.SiteAttachment'"))
        assertTrue(sql.contains("'site.addzero.biz.site.recruitment.JobApplication'"))
        assertTrue(sql.contains("operation ->> 'operationCode' = 'updateCompany'"))
        assertTrue(sql.contains("'{requestBody,schema,properties,coverFileId}'"))
        assertTrue(sql.contains("operation ->> 'operationCode' = 'updateConfig'"))
        assertTrue(sql.contains("'{requestBody,schema,properties,wechatQrFileId}'"))
        assertTrue(sql.contains("'coverFile'"))
        assertTrue(sql.contains("'MANY_TO_ONE'"))
        assertTrue(sql.contains("\"sourcePath\":\"coverFile.url\""))
        assertTrue(sql.contains("\"sourcePath\":\"coverFileId\""))
    }

    @Test
    fun `job description fields have an incremental migration`() {
        val resource = javaClass.classLoader.getResource(JOB_DESCRIPTION_MIGRATION_PATH)
        assertNotNull(resource)
        val sql = checkNotNull(resource).readText()

        assertTrue(sql.contains("ADD COLUMN responsibilities VARCHAR(255)"))
        assertTrue(sql.contains("ADD COLUMN requirements VARCHAR(255)"))
        assertTrue(sql.contains("ADD COLUMN preferred VARCHAR(255)"))
    }

    @Test
    fun `news contracts are restored after the obsolete contract cleanup`() {
        val sql = metadataMigrationText(NEWS_CONTRACT_RESTORE_MIGRATION_PATH)

        assertTrue(sql.contains("'publicNews'"))
        assertTrue(sql.contains("'adminNews'"))
        assertTrue(sql.contains("to_regclass('public.lowcode_api_contract') IS NOT NULL"))
        assertTrue(sql.contains("ON CONFLICT (contract_code) DO UPDATE"))
        assertTrue(sql.contains("/api/public/news"))
        assertTrue(sql.contains("/api/admin/news"))
    }

    @Test
    fun `site routes are owned by Flyway route bindings`() {
        val sql = metadataMigrationText(ROUTE_BINDING_MIGRATION_PATH)

        val jsonStart = "\$json\$ {"
        assertEquals(11, sql.windowed(jsonStart.length).count { value -> value == jsonStart })
        SITE_ROUTE_BINDINGS.forEach { qualifiedName ->
            assertTrue(sql.contains("'$qualifiedName'"), "Flyway route binding is missing $qualifiedName")
        }
        assertTrue(sql.contains("ON CONFLICT (route_code) DO UPDATE"))
    }

    @Test
    fun `site setting contracts are owned by Flyway`() {
        val sql = metadataMigrationText(SETTINGS_CONTRACT_MIGRATION_PATH)

        assertTrue(sql.contains("'companyProfile'"))
        assertTrue(sql.contains("'siteConfig'"))
        assertTrue(sql.contains("ON CONFLICT (contract_code) DO UPDATE"))
    }

    @Test
    fun `redundant site setting contracts are disabled by an incremental migration`() {
        val contractSql = metadataMigrationText(SETTINGS_CONTRACT_DISABLE_MIGRATION_PATH)
        val bindingSql = metadataMigrationText(SETTINGS_CONTRACT_BINDING_MIGRATION_PATH)

        assertTrue(contractSql.contains("contract_code IN ('companyProfile', 'siteConfig')"))
        assertTrue(contractSql.contains("SET status = 0"))
        assertTrue(bindingSql.contains("code NOT IN ('companyProfile', 'siteConfig')"))
        assertTrue(bindingSql.contains("'{contractCodes}'"))
    }

    @Test
    fun `site entities are owned by versioned lowcode metadata`() {
        val sql = metadataMigrationText(ENTITY_METADATA_MIGRATION_PATH)

        assertTrue(sql.contains("Entity source is generated from versioned lowcode metadata."))
        listOf(
            "siteBanner", "sitePartner", "companyProfile", "companyHistory", "companyCertificate",
            "siteProduct", "siteSolution", "siteJob", "contactLead", "demoBooking", "siteConfig",
        ).forEach { modelCode -> assertTrue(sql.contains("'$modelCode'")) }
        assertTrue(sql.contains("'.generated.'"))
    }

    @Test
    fun `site job metadata uses independent description fields`() {
        val sql = metadataMigrationText(JOB_METADATA_RESTORE_MIGRATION_PATH)

        assertTrue(sql.contains("field_code = 'recruitmentRequirements'"))
        assertTrue(sql.contains("(6, 'summary', '职位摘要', 'summary')"))
        assertTrue(sql.contains("(7, 'responsibilities', '岗位职责', 'responsibilities')"))
        assertTrue(sql.contains("(8, 'requirements', '职位要求', 'requirements')"))
        assertTrue(sql.contains("(9, 'preferred', '加分项', 'preferred')"))
        assertTrue(sql.contains("route_config ->> 'className' = 'SiteJob'"))
    }

    @Test
    fun `site job columns are restored after metadata rollback`() {
        val resource = javaClass.classLoader.getResource(JOB_COLUMN_RESTORE_MIGRATION_PATH)
        assertNotNull(resource)
        val sql = checkNotNull(resource).readText()

        assertTrue(sql.contains("ADD COLUMN IF NOT EXISTS summary VARCHAR(512)"))
        assertTrue(sql.contains("ADD COLUMN IF NOT EXISTS responsibilities VARCHAR(255)"))
        assertTrue(sql.contains("column_name = 'recruitment_requirements'"))
        assertTrue(sql.contains("EXECUTE \$sql\$"))
        assertTrue(sql.contains("recruitment_requirements -> 0 ->> 'summary'"))
        assertTrue(sql.contains("DROP COLUMN IF EXISTS recruitment_requirements"))
    }

    @Test
    fun `site field lengths are owned by versioned metadata`() {
        val sql = metadataMigrationText(FIELD_LENGTH_MIGRATION_PATH)

        assertTrue(sql.contains("('siteNews', 'title', 180)"))
        assertTrue(sql.contains("('siteJob', 'summary', 512)"))
        assertTrue(sql.contains("('contactLead', 'userAgent', 512)"))
        assertTrue(sql.contains("'{inheritedProperties}'"))
        assertTrue(sql.contains("'siteProduct', 'siteSolution'"))
    }

    @Test
    fun `generated site metadata has Chinese OpenAPI descriptions`() {
        val sql = metadataMigrationText(ENTITY_LOCALIZATION_MIGRATION_PATH)

        listOf(
            "首页轮播图", "合作伙伴", "公司简介", "公司发展历程", "公司资质证书",
            "官网产品", "官网解决方案", "招聘职位", "联系咨询线索", "产品演示预约", "官网配置",
        ).forEach { name -> assertTrue(sql.contains("'$name'"), "缺少中文模型名称：$name") }
        listOf("轮播图标题", "成立年份", "招聘说明", "咨询内容", "期望时间段", "公安备案号")
            .forEach { label -> assertTrue(sql.contains("'$label'"), "缺少中文字段名称：$label") }
        assertTrue(sql.contains("'轮播图片文件'"))
        assertTrue(sql.contains("'创建时间'"))
    }

    @Test
    fun `application runtime migrations do not depend on Studio metadata tables`() {
        Files.list(runtimeMigrationDirectory()).use { migrations ->
            migrations.filter { migration -> migration.fileName.toString().endsWith(".sql") }
                .forEach { migration ->
                    val sql = migration.readText()
                    STUDIO_METADATA_TABLES.forEach { tableName ->
                        assertFalse(
                            sql.contains(Regex("\\b$tableName\\b", RegexOption.IGNORE_CASE)),
                            "Runtime migration references Studio metadata table $tableName: ${migration.fileName}",
                        )
                    }
                }
        }
    }

    private fun migrationText(path: String): String =
        checkNotNull(javaClass.classLoader.getResource(path)) { "Missing runtime migration: $path" }.readText()

    private fun metadataMigrationText(path: String): String =
        metadataMigrationDirectory().resolve(path.substringAfterLast('/')).readText()

    private fun studioMetadataMigrationText(path: String): String =
        studioMetadataMigrationDirectory().resolve(path).readText()

    private fun runtimeMigrationDirectory(): Path = moduleRoot().resolve("src/main/resources/db/migration")

    private fun metadataMigrationDirectory(): Path = moduleRoot().resolve("src/main/lowcode-metadata/db/migration")

    private fun studioMetadataMigrationDirectory(): Path =
        moduleRoot().resolve("src/main/lowcode-metadata/db/studio/migration")

    private fun moduleRoot(): Path {
        val current = Path.of("").toAbsolutePath().normalize()
        return generateSequence(current) { path -> path.parent }
            .flatMap { path -> sequenceOf(path, path.resolve(MODULE_PATH)) }
            .firstOrNull { path -> path.resolve("module.yaml").exists() && path.resolve("src/main").exists() }
            ?: error("Corporate site module root not found from $current")
    }
}

private val STUDIO_METADATA_TABLES = listOf(
    "application_definition",
    "lowcode_api_contract",
    "lowcode_dto",
    "lowcode_field",
    "lowcode_model",
    "lowcode_query",
    "lowcode_relation",
    "lowcode_route_binding",
)

private const val MIGRATION_PATH = "db/migration/V20260807_170000__corporate_site.sql"
private const val INFORMATION_RESTORE_MIGRATION_PATH =
    "db/migration/V20260817_081100__restore_industry_information.sql"
private const val AUDIT_FIELD_MIGRATION_PATH =
    "db/migration/V20260815_130000__align_site_audit_fields.sql"
private const val AUDIT_FIELD_METADATA_MIGRATION =
    "V20260815_130000.1__align_site_audit_field_metadata.sql"
private const val AUDIT_NULLABILITY_MIGRATION_PATH =
    "db/migration/V20260815_130100__align_site_update_time_nullability.sql"
private const val PRODUCT_CREATE_TIME_METADATA_MIGRATION_PATH =
    "V20260902_163000__server_manage_site_product_create_time.sql"
private const val AUDIT_METADATA_REALIGNMENT_MIGRATION_PATH =
    "db/migration/V20260817_085000__realign_site_audit_metadata.sql"
private const val CONTRACT_CLEANUP_MIGRATION_PATH =
    "db/migration/V20260810_170000__remove_obsolete_site_lowcode_contracts.sql"
private const val TEAM_SIZE_MIGRATION_PATH =
    "db/migration/V20260811_170000__add_company_profile_team_size.sql"
private const val MEDIA_RELATION_MIGRATION_PATH =
    "db/migration/V20260813_090000__connect_site_media_files.sql"
private const val MEDIA_METADATA_MIGRATION_PATH =
    "db/migration/V20260813_093000__align_site_media_metadata.sql"
private const val NEWS_CONTRACT_RESTORE_MIGRATION_PATH =
    "db/migration/V20260812_150000__restore_news_lowcode_contracts.sql"
private const val JOB_DESCRIPTION_MIGRATION_PATH =
    "db/migration/V20260812_180000__add_job_description_fields.sql"
private const val SETTINGS_CONTRACT_MIGRATION_PATH =
    "db/migration/V20260812_204000__site_settings_lowcode_contracts.sql"
private const val SETTINGS_CONTRACT_DISABLE_MIGRATION_PATH =
    "db/migration/V20260819_142600__prefer_generated_crud_for_site_settings.sql"
private const val SETTINGS_CONTRACT_BINDING_MIGRATION_PATH =
    "db/migration/V20260819_142700__remove_redundant_site_setting_contract_bindings.sql"
private const val ROUTE_BINDING_MIGRATION_PATH =
    "db/migration/V20260812_205000__corporate_site_lowcode_route_bindings.sql"
private const val ENTITY_METADATA_MIGRATION_PATH =
    "db/migration/V20260813_123000__metadata_owned_site_entities.sql"
private const val ENTITY_LOCALIZATION_MIGRATION_PATH =
    "db/migration/V20260813_125000__localize_site_entity_metadata.sql"
private const val JOB_METADATA_RESTORE_MIGRATION_PATH =
    "db/migration/V20260813_126000__restore_site_job_field_metadata.sql"
private const val JOB_COLUMN_RESTORE_MIGRATION_PATH =
    "db/migration/V20260813_127000__restore_site_job_columns.sql"
private const val FIELD_LENGTH_MIGRATION_PATH =
    "db/migration/V20260813_129000__site_field_database_lengths.sql"
private const val BASE_MODEL_METADATA_MIGRATION_PATH =
    "db/migration/V20260821_152000__replace_site_base_models.sql"
private const val DELETED_TIME_MIGRATION_PATH =
    "db/migration/V20260821_152000__align_site_deleted_time.sql"
private const val MODULE_PATH = "lib/biz/offcial"
private val SITE_ROUTE_BINDINGS = setOf(
    "site.addzero.biz.site.home.SiteBanner",
    "site.addzero.biz.site.home.SitePartner",
    "site.addzero.biz.site.about.CompanyHistory",
    "site.addzero.biz.site.about.CompanyCertificate",
    "site.addzero.biz.site.attachment.SiteAttachment",
    "site.addzero.biz.site.content.SiteProduct",
    "site.addzero.biz.site.content.SiteSolution",
    "site.addzero.biz.site.recruitment.SiteJob",
    "site.addzero.biz.site.lead.ContactLead",
    "site.addzero.biz.site.lead.DemoBooking",
    "site.addzero.biz.site.recruitment.JobApplication",
)
private val ENTITY_TABLES = linkedMapOf(
    SiteConfig::class to "cms_site_config",
    SiteBanner::class to "cms_banner",
    SitePartner::class to "cms_partner",
    SiteProduct::class to "cms_product",
    SiteSolution::class to "cms_solution",
    SiteNews::class to "cms_news",
    SiteIndustryInformation::class to "cms_industry_information",
    CompanyProfile::class to "cms_company_profile",
    CompanyHistory::class to "cms_history",
    CompanyCertificate::class to "cms_certificate",
    ContactLead::class to "biz_contact_lead",
    DemoBooking::class to "biz_demo_booking",
    SiteJob::class to "biz_job",
)
private val SOFT_DELETABLE_ENTITIES = setOf(
    SiteBanner::class,
    SitePartner::class,
    SiteProduct::class,
    SiteSolution::class,
    SiteNews::class,
    SiteIndustryInformation::class,
    CompanyHistory::class,
    CompanyCertificate::class,
    SiteJob::class,
)
