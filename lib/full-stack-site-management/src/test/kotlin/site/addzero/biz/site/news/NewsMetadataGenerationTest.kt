package site.addzero.biz.site.news

import org.babyfish.jimmer.meta.ImmutableType
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.site.readCorporateSiteMetadataMigration
import site.addzero.biz.site.news.generated.dto.NewsInput
import site.addzero.biz.site.news.generated.dto.toNewsDetailView
import site.addzero.biz.site.news.generated.dto.toNewsListView
import site.addzero.biz.site.news.generated.entity.SiteNews
import java.time.LocalDateTime

class NewsMetadataGenerationTest {
    @Test
    fun `migration owns news file relation and dto projections`() {
        val sql = readCorporateSiteMetadataMigration(MEDIA_METADATA_MIGRATION)

        assertTrue(sql.contains("source.model_code = 'siteNews'"))
        assertTrue(sql.contains("target.model_code = 'storedFile'"))
        assertTrue(sql.contains("'coverFile'"))
        assertTrue(sql.contains("\"name\":\"coverUrl\",\"sourcePath\":\"coverFile.url\""))
        assertTrue(sql.contains("\"name\":\"coverFileId\",\"sourcePath\":\"coverFileId\""))
        assertFalse(sql.contains("\"name\":\"coverUrl\",\"sourcePath\":\"coverUrl\""))
    }

    @Test
    fun `generated dto keeps typed time and nullable input defaults`() {
        val publishedAt = LocalDateTime.of(2026, 8, 10, 12, 30)
        val entity = SiteNews {
            id = 1
            title = "News"
            category = null
            summary = null
            coverFileId = null
            author = null
            this.publishedAt = publishedAt
            contentHtml = null
            status = "PUBLISHED"
            sortOrder = 0
            enabled = true
            createTime = publishedAt
            updateTime = publishedAt
            deletedTime = null
        }
        val input = NewsInput(title = "News")

        assertEquals(publishedAt, entity.toNewsListView().publishedAt)
        assertEquals(publishedAt, entity.toNewsDetailView().createTime)
        assertNull(input.status)
        assertNull(input.sortOrder)
        assertNull(input.enabled)
        assertNull(input.coverFileId)
        assertEquals("id", ImmutableType.get(SiteNews::class.java).idProp.name)
    }

    @Test
    fun `news input validation is owned by versioned metadata`() {
        val sql = readCorporateSiteMetadataMigration(INPUT_VALIDATION_MIGRATION)

        assertTrue(sql.contains("class_name = 'NewsInput'"))
        assertTrue(sql.contains("\"code\":\"notBlank\""))
        assertTrue(sql.contains("\"code\":\"maxLength\""))
        assertTrue(sql.contains("\"value\":\"180\""))
    }
}

private const val MEDIA_METADATA_MIGRATION = "V20260813_093000__align_site_media_metadata.sql"
private const val INPUT_VALIDATION_MIGRATION = "V20260820_181000__news_input_validation.sql"
