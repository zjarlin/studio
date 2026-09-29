package site.addzero.biz.site.about.generated.service

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.fetcher.impl.FetcherImpl
import org.babyfish.jimmer.sql.kt.ast.expression.asc
import org.babyfish.jimmer.sql.kt.ast.expression.desc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.isNull
import org.koin.core.annotation.Single
import site.addzero.biz.site.about.generated.dto.CertificateOutput
import site.addzero.biz.site.about.generated.dto.HistoryOutput
import site.addzero.biz.site.about.generated.entity.*
import site.addzero.biz.site.about.generated.service.AboutService
import site.addzero.biz.system.file.generated.entity.StoredFile
import site.addzero.platform.web.PublicApiUrlResolver

@Single
class AboutServiceImpl(
    private val sqlClient: KSqlClient,
    private val publicApiUrlResolver: PublicApiUrlResolver,
) : AboutService {
    /** 查询公司发展历程。 */
    override suspend fun history(publicOnly: Boolean): List<HistoryOutput> = withContext(Dispatchers.IO) {
        sqlClient.createQuery(CompanyHistory::class) {
            where(table.deletedTime.isNull())
            if (publicOnly) where(table.enabled eq true)
            orderBy(table.sortOrder.asc(), table.id.desc())
            select(table)
        }.execute().map(CompanyHistory::toView)
    }

    /** 查询公司资质证书。 */
    override suspend fun certificates(publicOnly: Boolean): List<CertificateOutput> = withContext(Dispatchers.IO) {
        sqlClient.createQuery(CompanyCertificate::class) {
            where(table.deletedTime.isNull())
            if (publicOnly) where(table.enabled eq true)
            orderBy(table.sortOrder.asc(), table.id.desc())
            select(table.fetch(COMPANY_CERTIFICATE_FILE_FETCHER))
        }.execute().map { certificate ->
            certificate.toView().let { view ->
                if (!publicOnly || view.imageUrl.isBlank()) {
                    return@let view
                }
                view.copy(imageUrl = publicApiUrlResolver.resolve(view.imageUrl))
            }
        }
    }
}

/** 将实体转换为响应模型。 */
private fun CompanyHistory.toView() = HistoryOutput(id, yearLabel, title, description, sortOrder, enabled)

/** 将实体转换为响应模型。 */
private fun CompanyCertificate.toView() = CertificateOutput(id, name, imageFile?.url.orEmpty(), description, sortOrder, enabled)

private val ABOUT_STORED_FILE_FETCHER: Fetcher<StoredFile> = FetcherImpl<StoredFile>(StoredFile::class.java)
    .add("id")
    .add("url")
    .add("name")
    .add("type")
private val COMPANY_CERTIFICATE_FILE_FETCHER = newFetcher(CompanyCertificate::class).by {
    allScalarFields()
    imageFile(ABOUT_STORED_FILE_FETCHER)
}
