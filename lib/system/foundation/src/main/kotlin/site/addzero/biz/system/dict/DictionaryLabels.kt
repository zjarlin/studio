package site.addzero.biz.system.dict


import site.addzero.biz.system.dict.generated.entity.*
import tools.jackson.databind.ObjectMapper
import io.ktor.server.application.Application
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.valueIn
import org.koin.core.annotation.Named
import org.koin.core.annotation.Single
import site.addzero.dictionary.translation.DictionaryLabelProvider
import site.addzero.dictionary.translation.DictionaryLookup
import site.addzero.dictionary.translation.DictionaryObjectTranslator
import site.addzero.dictionary.translation.configureDictionaryTranslation
import site.addzero.platform.lowcode.StoredDictionaryCatalog
import site.addzero.platform.lowcode.StoredDictionaryLookup
import site.addzero.starter.AppStarter
import site.addzero.starter.web.WebStarter

@Single
class DictionaryLabelProviderImpl(
    private val sqlClient: KSqlClient,
    private val catalogs: List<StoredDictionaryCatalog>,
) : DictionaryLabelProvider {
    override suspend fun findLabels(lookups: Set<DictionaryLookup>): Map<DictionaryLookup, String> {
        if (lookups.isEmpty()) {
            return emptyMap()
        }
        val staticLabels = catalogs
            .asSequence()
            .flatMap { catalog ->
                catalog.findLabels(lookups.map { lookup -> StoredDictionaryLookup(lookup.code, lookup.value) }.toSet()).asSequence()
            }
            .associate { (lookup, label) -> DictionaryLookup(lookup.code, lookup.value) to label }
        return withContext(Dispatchers.IO) {
            val codes = lookups.mapTo(linkedSetOf(), DictionaryLookup::code)
            val values = lookups.mapTo(linkedSetOf(), DictionaryLookup::value)
            val databaseLabels = sqlClient.createQuery(DictData::class) {
                where(table.get<String>("dictType") valueIn codes)
                where(table.get<String>("value") valueIn values)
                select(table)
            }.execute()
                .associate { item -> DictionaryLookup(item.dictType, item.value) to item.label }
                .filterKeys(lookups::contains)
            staticLabels + databaseLabels
        }
    }
}

@Named("dictionaryTranslationStarter")
@Single
class DictionaryTranslationStarter(
    private val objectMapper: ObjectMapper,
    private val provider: DictionaryLabelProvider,
    private val translators: List<DictionaryObjectTranslator>,
) : AppStarter {
    override val order: Int = 80
    override val dependsOn = setOf(WebStarter::class)

    override fun install(target: Application) {
        target.configureDictionaryTranslation(objectMapper, provider, translators)
    }
}
