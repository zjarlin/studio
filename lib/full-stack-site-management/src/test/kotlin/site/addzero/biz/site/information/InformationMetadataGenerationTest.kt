package site.addzero.biz.site.information

import org.babyfish.jimmer.meta.ImmutableType
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.site.readCorporateSiteMetadataMigration
import site.addzero.biz.site.information.generated.dto.InformationRequest
import site.addzero.biz.site.information.generated.entity.SiteIndustryInformation

class InformationMetadataGenerationTest {
    @Test
    fun `migration owns information entity dto relation contract and CRUD metadata`() {
        val runtimeSql = checkNotNull(javaClass.classLoader.getResource(RUNTIME_MIGRATION_PATH)).readText()
        val sql = runtimeSql +
            readCorporateSiteMetadataMigration(METADATA_MIGRATION) +
            readCorporateSiteMetadataMigration(LATEST_INFORMATION_MIGRATION) +
            readCorporateSiteMetadataMigration(LATEST_INFORMATION_TYPE_REPAIR_MIGRATION) +
            readCorporateSiteMetadataMigration(INFORMATION_OPENAPI_TAG_MIGRATION)

        assertTrue(sql.contains("CREATE TABLE IF NOT EXISTS cms_industry_information"))
        assertTrue(sql.contains("'siteIndustryInformation'"))
        assertTrue(sql.contains("'SiteIndustryInformation'"))
        assertTrue(sql.contains("'coverFile'"))
        assertTrue(sql.contains("target.model_code = 'storedFile'"))
        assertTrue(sql.contains("\"path\":\"/site/information\""))
        assertTrue(sql.contains("/api/public/information/featured"))
        assertTrue(sql.contains("/api/public/information/latest"))
        assertTrue(sql.contains("\"description\": \"最新一条行业动态；没有符合条件的数据时 data 为 null。\""))
        assertTrue(sql.contains("\"enabledOperations\":[\"CREATE\",\"UPDATE\",\"DELETE\",\"DELETE_LIST\",\"GET\",\"PAGE\"]"))
    }

    @Test
    fun `generated information entity and input expose file id and publishing fields`() {
        val type = ImmutableType.get(SiteIndustryInformation::class.java)
        val input = InformationRequest(title = "Industry update")

        assertEquals("id", type.idProp.name)
        assertTrue("createTime" in type.props)
        assertTrue("updateTime" in type.props)
        assertTrue("updater" in type.props)
        assertTrue("creator" in type.props)
        assertTrue("coverFile" in type.props)
        assertEquals("Industry update", input.title)
        assertEquals(null, input.coverFileId)
        assertEquals(null, input.featured)
        assertEquals(null, input.status)
    }

    @Test
    fun `public transport and internal query service have separate metadata ownership`() {
        val sql = readCorporateSiteMetadataMigration(INFORMATION_CONTRACT_SPLIT_MIGRATION)

        assertTrue(sql.contains("'publicIndustryInformation'"))
        assertTrue(sql.contains("'EXISTING_REST'"))
        assertTrue(sql.contains("'informationQueries'"))
        assertTrue(sql.contains("'InformationQueryService'"))
        assertTrue(sql.contains("'SERVICE_ONLY'"))
        assertTrue(sql.contains("'INTERNAL'"))
        assertTrue(sql.contains("'responseEnvelope', false"))
        assertTrue(sql.contains("query_contract.feature_id"))
        assertTrue(sql.contains("jsonb_array_elements(public_contract.operations)"))
        assertTrue(sql.contains("feature_id = EXCLUDED.feature_id"))
    }
}

private const val RUNTIME_MIGRATION_PATH =
    "db/migration/V20260817_081100__restore_industry_information.sql"
private const val METADATA_MIGRATION =
    "V20260817_081100.1__restore_industry_information_metadata.sql"
private const val LATEST_INFORMATION_MIGRATION =
    "V20260824_165600__generate_latest_information_endpoint.sql"
private const val LATEST_INFORMATION_TYPE_REPAIR_MIGRATION =
    "V20260824_170500__repair_latest_information_response_type.sql"
private const val INFORMATION_OPENAPI_TAG_MIGRATION =
    "V20260824_170700__name_information_openapi_tag.sql"
private const val INFORMATION_CONTRACT_SPLIT_MIGRATION =
    "V20260826_140000__split_information_transport_and_queries.sql"
