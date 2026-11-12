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
    fun `job description fields have an incremental migration`() {
        val resource = javaClass.classLoader.getResource(JOB_DESCRIPTION_MIGRATION_PATH)
        assertNotNull(resource)
        val sql = checkNotNull(resource).readText()

        assertTrue(sql.contains("ADD COLUMN responsibilities VARCHAR(255)"))
        assertTrue(sql.contains("ADD COLUMN requirements VARCHAR(255)"))
        assertTrue(sql.contains("ADD COLUMN preferred VARCHAR(255)"))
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

    private fun runtimeMigrationDirectory(): Path = moduleRoot().resolve("src/main/resources/db/migration")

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
private const val TEAM_SIZE_MIGRATION_PATH =
    "db/migration/V20260811_170000__add_company_profile_team_size.sql"
private const val MEDIA_RELATION_MIGRATION_PATH =
    "db/migration/V20260813_090000__connect_site_media_files.sql"
private const val JOB_DESCRIPTION_MIGRATION_PATH =
    "db/migration/V20260812_180000__add_job_description_fields.sql"
private const val JOB_COLUMN_RESTORE_MIGRATION_PATH =
    "db/migration/V20260813_127000__restore_site_job_columns.sql"
private const val MODULE_PATH = "lib/biz/site"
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
