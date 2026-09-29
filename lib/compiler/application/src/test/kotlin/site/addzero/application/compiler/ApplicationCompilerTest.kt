package site.addzero.application.compiler

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class ApplicationCompilerTest {
    @Test
    fun `本地对象存储由能力目录生成依赖与目录配置`() {
        val dependency = "//studio/lib/object-storage/impl-object-storage-local"
        val infrastructure = listOf(LsiInfrastructureSelection("object-storage", "local", dependency))
        val catalog = DefaultApplicationCatalog.value
        val descriptors = catalog.resolveBuiltInConfiguration(infrastructure)
        val definition = LsiApplicationDefinition(
            applicationId = "desktop-example",
            displayName = "桌面示例",
            infrastructure = infrastructure,
            configuration = descriptors.map { descriptor ->
                LsiApplicationConfigEntry(
                    path = descriptor.path,
                    profile = descriptor.profile,
                    source = descriptor.source,
                    value = descriptor.value,
                    defaultValue = descriptor.defaultValue,
                    sensitive = descriptor.sensitive,
                )
            },
        )
        val compilation = ApplicationCompiler.compile(definition)
        val module = compilation.files.single { it.filePath.endsWith("module.yaml") }.content
        val configuration = compilation.files.single { it.filePath.endsWith("config/common.yaml") }.content
        assertTrue(module.contains(dependency))
        assertTrue(configuration.contains("type: \"local\""))
        assertTrue(configuration.contains("directory: \"\$OBJECT_STORAGE_DIRECTORY\""))
        assertEquals(emptyList<String>(), catalog.validateBuiltInConfiguration(definition))
        assertEquals(emptyList<String>(), catalog.validateInfrastructure(definition))
    }

    @Test
    fun `应用选择当前 Library 并在内存解析编译定义`() {
        val library = library(
            id = 7,
            code = "equipment",
            dependency = "//studio/lib/biz/equipment",
            scanPackage = "example.equipment",
            features = listOf(feature(1, 7, "device", "设备管理")),
        )

        val definition = LsiApplicationSpec(libraryIds = listOf(library.id)).resolve(
            applicationId = "example",
            displayName = "示例",
            libraries = listOf(library),
        )

        assertEquals(listOf("equipment"), definition.modules.map(LsiApplicationModule::id))
        assertEquals(listOf(":studio:lib:biz:equipment"), definition.features.map(LsiApplicationFeature::targetModule))
        assertEquals(listOf("device"), definition.features.map(LsiApplicationFeature::featureCode))
    }

    @Test
    fun `Library 校验拒绝重复包和非法目标模块`() {
        val invalid = library(
            id = 7,
            code = "equipment",
            dependency = ":lib:biz:equipment",
            scanPackage = "example.equipment",
            features = listOf(
                feature(1, 7, "device", "设备"),
                feature(2, 7, "device", "指令"),
            ),
        )

        val errors = validateLibraries(listOf(invalid))

        assertTrue(errors.any { it.contains("dependency 不合法") })
        assertTrue(errors.any { it.contains("功能标识重复") })
    }

    @Test
    fun `Library 子功能编码由相对包路径确定`() {
        val library = library(
            id = 9,
            code = "iot",
            dependency = "//studio/lib/biz/iot",
            scanPackage = "example.iot",
            features = listOf(
                feature(1, 9, "inspection", "巡检"),
                feature(2, 9, "inspection.task", "巡检任务", parentId = 1),
            ),
        )

        assertTrue(validateLibraries(listOf(library)).isEmpty())
    }

    @Test
    fun `Library 校验拒绝缺少父目录和错误子功能编码`() {
        val library = library(
            id = 10,
            code = "iot",
            dependency = "//studio/lib/biz/iot",
            scanPackage = "example.iot",
            features = listOf(
                feature(2, 10, "inspection.task", "巡检任务"),
            ),
        )

        val errors = validateLibraries(listOf(library))

        assertTrue(errors.any { it.contains("缺少父功能目录") })
    }

    @Test
    fun `Library 根选择全部而功能节点只选择直接归属目录`() {
        val library = LsiLibraryDefinition(
            id = 11,
            code = "iot",
            displayName = "物联网",
            version = 1,
            status = 1,
            spec = LsiLibrarySpec(
                dependency = "//studio/lib/biz/iot",
                scanPackage = "example.iot",
                packagePrefix = "example.iot",
            ),
            features = listOf(
                feature(1, 11, "inspection", "巡检"),
                feature(2, 11, "inspection.task", "巡检任务", parentId = 1),
            ),
        )

        assertEquals(
            listOf("inspection", "inspection.task"),
            library.selectFeatures(null).map(LsiLibraryFeature::featureCode),
        )
        assertEquals(listOf("inspection"), library.selectFeatures(1).map(LsiLibraryFeature::featureCode))
        assertEquals("example.iot.inspection.task", library.features.last().packageName(library.spec))
        assertEquals(":studio:lib:biz:iot", library.spec.targetModule())
    }

    @Test
    fun `拒绝占用 Studio 保留根路径的应用标识`() {
        val definition = LsiApplicationDefinition(
            applicationId = "lowcode",
            displayName = "示例应用",
        )

        assertEquals(
            listOf("应用标识与平台保留路径冲突: lowcode"),
            ApplicationCompiler.validate(definition),
        )
    }

    @Test
    fun `外部 JWT 应用拒绝编入本地身份模块`() {
        val systemUser = library(
            id = 1,
            code = "system-user",
            dependency = "//studio/lib/system/user",
            scanPackage = "example.user",
            supportedIdentityModes = setOf(ApplicationIdentityMode.LOCAL),
        )
        val catalog = DefaultApplicationCatalog.value.copy(libraries = listOf(systemUser))
        val definition = LsiApplicationDefinition(
            applicationId = "external-identity",
            displayName = "外部身份应用",
            modules = listOf(systemUser.toSelection()),
        )

        assertEquals(
            listOf("Library system-user 不支持身份模式 EXTERNAL_JWT"),
            ApplicationCompiler.validate(definition, catalog),
        )
    }

    @Test
    fun `本地身份应用允许编入本地身份模块`() {
        val systemUser = library(
            id = 1,
            code = "system-user",
            dependency = "//studio/lib/system/user",
            scanPackage = "example.user",
            supportedIdentityModes = setOf(ApplicationIdentityMode.LOCAL),
        )
        val catalog = DefaultApplicationCatalog.value.copy(libraries = listOf(systemUser))
        val definition = LsiApplicationDefinition(
            applicationId = "local-identity",
            displayName = "本地身份应用",
            identityMode = ApplicationIdentityMode.LOCAL,
            modules = listOf(systemUser.toSelection()),
        )

        assertTrue(ApplicationCompiler.validate(definition, catalog).isEmpty())
    }

    @Test
    fun `基础设施实现必须来自平台目录且依赖坐标一致`() {
        val definition = LsiApplicationDefinition(
            applicationId = "example",
            displayName = "示例",
            infrastructure = listOf(
                LsiInfrastructureSelection("object-storage", "unknown", "//example/unknown"),
            ),
        )

        assertEquals(
            listOf("基础设施实现不存在: object-storage:unknown"),
            ApplicationCompiler.validate(definition),
        )

        val dependencyMismatch = definition.copy(
            infrastructure = listOf(
                LsiInfrastructureSelection(
                    "object-storage",
                    "minio",
                    "//example/object-storage",
                ),
            ),
        )
        assertEquals(
            listOf("基础设施依赖与平台目录不一致: object-storage:minio"),
            ApplicationCompiler.validate(dependencyMismatch),
        )
    }

    @Test
    fun `功能元数据不生成重复的发行清单`() {
        val definition = LsiApplicationDefinition(
            applicationId = "wu_lian_wang",
            displayName = "物联网",
            features = listOf(
                LsiApplicationFeature(
                    featureCode = "device",
                    name = "设备管理",
                    description = "维护设备档案和指令契约",
                    packageName = "example.device",
                    targetModule = ":lib:biz:device",
                    modelCodes = listOf("deviceCommand", "device"),
                    contractCodes = listOf("deviceControl"),
                ),
            ),
        )

        val compilation = ApplicationCompiler.compile(definition)
        assertTrue(ApplicationCompiler.validate(definition).isEmpty())
        assertTrue(compilation.files.none { file -> file.filePath.startsWith("features/") })
    }

    @Test
    fun `允许功能目录复用已有模型 DTO 和契约`() {
        val feature = LsiApplicationFeature(
            featureCode = "content",
            name = "内容",
            packageName = "example.content",
            targetModule = ":lib:biz:content",
            modelCodes = listOf("article"),
            dtoCodes = listOf("articleStatistics"),
            contractCodes = listOf("publishing"),
        )
        val definition = LsiApplicationDefinition(
            applicationId = "example",
            displayName = "示例",
            features = listOf(
                feature,
                feature.copy(featureCode = "publishing", name = "发布", packageName = "example.publishing"),
            ),
        )

        val compilation = ApplicationCompiler.compile(definition)

        assertTrue(ApplicationCompiler.validate(definition).isEmpty())
        assertTrue(compilation.files.none { file -> file.filePath.startsWith("features/") })
    }

    @Test
    fun `功能标识与源码包名解耦`() {
        val definition = LsiApplicationDefinition(
            applicationId = "example",
            displayName = "示例",
            features = listOf(
                LsiApplicationFeature(
                    featureCode = "she_bei_guan_li",
                    name = "设备管理",
                    packageName = "example.device",
                    targetModule = ":lib:biz:device",
                ),
            ),
        )

        assertTrue(ApplicationCompiler.validate(definition).isEmpty())
    }

    @Test
    fun `确定性生成薄应用和分层配置`() {
        val catalog = repositoryCatalog()
        val definition = LsiApplicationDefinition(
            applicationId = "demo-iot",
            displayName = "示例物联网应用",
            identityMode = ApplicationIdentityMode.LOCAL,
            modules = listOf("iot", "system-file", "system-foundation", "system-user").map { moduleId ->
                catalog.libraries.single { library -> library.code == moduleId }.toSelection()
            },
            infrastructure = listOf(
                LsiInfrastructureSelection("database", "postgresql", "//studio/lib/database/impl-database-ktor"),
            ),
            configuration = listOf(
                LsiApplicationConfigEntry(
                    path = "app.database.jdbcUrl",
                    profile = ApplicationConfigProfile.PRODUCTION,
                    source = ApplicationConfigSource.ENVIRONMENT,
                    value = "DB_JDBC_URL",
                    sensitive = true,
                ),
                LsiApplicationConfigEntry(
                    path = "ktor.deployment.port",
                    source = ApplicationConfigSource.ENVIRONMENT,
                    value = "PORT",
                    defaultValue = "48080",
                ),
                LsiApplicationConfigEntry(
                    path = "app.web.apiPrefix",
                    source = ApplicationConfigSource.ENVIRONMENT,
                    value = "API_PREFIX",
                    defaultValue = "/admin-api",
                ),
                LsiApplicationConfigEntry(
                    path = "app.publicBaseUrl",
                    source = ApplicationConfigSource.ENVIRONMENT,
                    value = "PUBLIC_BASE_URL",
                ),
            ),
        )

        val first = ApplicationCompiler.compile(definition, catalog)
        val second = ApplicationCompiler.compile(definition, catalog)

        assertEquals(first, second)
        val module = first.files.single { file -> file.filePath == "module.yaml" }.content
        assertTrue(module.contains("//studio/lib/biz/iot"))
        assertFalse(module.contains("//studio/lib/starter/starter-file-content"))
        assertEquals(
            1,
            module.lineSequence().count { line -> line.trim() == "- //studio/lib/security/impl-security-ktor" },
        )
        assertEquals(
            1,
            module.lineSequence().count { line -> line.trim() == "- //studio/lib/captcha/impl-captcha-ktor" },
        )
        assertFalse(module.contains("starter-authentication"))
        assertFalse(module.contains("starter-authorization"))
        assertTrue(module.contains("moduleId: \":apps:demo-iot\""))
        val application = first.files.single { file -> file.filePath.endsWith("Application.kt") }.content
        assertTrue(application.contains("@ComponentScan(\"site.addzero\")"))
        assertTrue(application.contains("prepareDevelopmentPort(profile, 48080)"))
        val production = first.files.single { file -> file.filePath.endsWith("prod/application.yaml") }.content
        assertTrue(production.contains("jdbcUrl: \"\$DB_JDBC_URL\""))
        val development = first.files.single { file -> file.filePath.endsWith("dev/application.yaml") }.content
        assertEquals("{}\n", development)
        val common = first.files.single { file -> file.filePath.endsWith("config/common.yaml") }.content
        assertTrue(common.contains("apiPrefix: \"\$API_PREFIX:/admin-api\""))
        assertTrue(common.contains("publicBaseUrl: \"\$PUBLIC_BASE_URL:http://localhost:48080\""))
        assertTrue(common.contains("mode: \"LOCAL\""))
        val dataScopeMigration = first.files.single { file ->
            file.filePath.endsWith("V20260818_020000__application_data_scope.sql")
        }.content
        assertTrue(dataScopeMigration.contains("'infra_file_'"))
        assertTrue(dataScopeMigration.contains("'iot_'"))
        assertTrue(dataScopeMigration.contains("'/infra/file'"))
        assertTrue(dataScopeMigration.contains("'/iot'"))
        assertFalse(dataScopeMigration.contains("crm_"))
        assertFalse(dataScopeMigration.contains("/crm"))
        assertEquals(
            listOf("docker-compose.yml", "pom.xml", "settings.kts"),
            first.teamcityFiles.map(GeneratedApplicationFile::filePath),
        )
        val compose = first.teamcityFiles.single { file -> file.filePath == "docker-compose.yml" }.content
        assertTrue(compose.contains("source: \"${'$'}{APPLICATION_ARTIFACT:?APPLICATION_ARTIFACT must be an absolute executable JAR path}\""))
        assertTrue(compose.contains("- API_PREFIX"))
        assertTrue(compose.contains("- DB_JDBC_URL"))
        assertTrue(compose.contains("- PORT"))
        assertTrue(compose.contains("- PUBLIC_BASE_URL"))
        assertTrue(compose.contains("target: /app/application.jar"))
        assertTrue(compose.contains("read_only: true"))
        val teamcitySettings = first.teamcityFiles.single { file -> file.filePath == "settings.kts" }.content
        val ktsDollar = "\${'$'}"
        assertTrue(teamcitySettings.contains("subProject(ApplicationDevelopment)"))
        assertTrue(teamcitySettings.contains("subProject(ApplicationProduction)"))
        assertTrue(teamcitySettings.contains("id(\"Development\")"))
        assertTrue(teamcitySettings.contains("name = \"dev\""))
        assertTrue(teamcitySettings.contains("id(\"Production\")"))
        assertTrue(teamcitySettings.contains("name = \"prod\""))
        assertTrue(teamcitySettings.contains("id(\"Application_demo_iot_Development_Deploy\")"))
        assertTrue(teamcitySettings.contains("id(\"Application_demo_iot_Production_Deploy\")"))
        assertFalse(teamcitySettings.contains("Application_demo_iot_Development_Build"))
        assertFalse(teamcitySettings.contains("Application_demo_iot_Production_Build"))
        assertTrue(teamcitySettings.contains("buildType(ApplicationDevelopmentDeployment)"))
        assertTrue(teamcitySettings.contains("buildType(ApplicationProductionDeployment)"))
        assertEquals(1, teamcitySettings.lineSequence().count { line -> line.trim() == "paused = false" })
        assertEquals(1, teamcitySettings.lineSequence().count { line -> line.trim() == "paused = true" })
        assertEquals(1, teamcitySettings.lineSequence().count { line -> line.contains("type = \"vcsTrigger\"") })
        assertEquals(1, teamcitySettings.lineSequence().count { line -> line.contains("APPLICATION_PROFILE\", \"dev") })
        assertEquals(1, teamcitySettings.lineSequence().count { line -> line.contains("APPLICATION_PROFILE\", \"prod") })
        assertEquals(
            1,
            teamcitySettings.lineSequence().count { line ->
                line.contains("param(\"env.STUDIO_DB_SCHEMA\", \"teamcity_demo_iot_dev\")")
            },
        )
        assertEquals(
            1,
            teamcitySettings.lineSequence().count { line ->
                line.contains("param(\"env.STUDIO_DB_SCHEMA\", \"teamcity_demo_iot_prod\")")
            },
        )
        val applicationDependencyModules = module.lineSequence()
            .dropWhile { line -> line != "dependencies:" }
            .drop(1)
            .takeWhile { line -> line != "settings:" }
            .map(String::trim)
            .filter { line -> line.startsWith("- //") }
            .map { line -> line.substringAfterLast('/').substringBefore(':') }
            .toSet()
        val testCommand = teamcitySettings.lineSequence()
            .first { line -> line.contains(" test ") && line.contains("./kotlin ") }
        val testedModules = Regex("-m ([A-Za-z0-9_-]+)")
            .findAll(testCommand)
            .map { match -> match.groupValues[1] }
            .toSet()
        assertEquals(applicationDependencyModules + "demo-iot", testedModules)
        assertTrue("impl-application-ktor" in testedModules)
        assertTrue(
            teamcitySettings.contains(
                "./kotlin --shared-cache-dir %teamcity.agent.work.dir%/.teamcity-kotlin-cache package -m demo-iot -f executable-jar",
            ),
        )
        assertTrue(teamcitySettings.contains("revision=\"${ktsDollar}(git rev-parse HEAD)\""))
        assertTrue(
            teamcitySettings.contains(
                "build/tasks/_demo-iot_executableJarJvm/application-revision.txt => .",
            ),
        )
        assertFalse(teamcitySettings.contains("?:application-revision.txt => application"))
        assertEquals(
            2,
            teamcitySettings.lineSequence().count { line ->
                line.contains("revision_file=\"build/tasks/_demo-iot_executableJarJvm/application-revision.txt\"")
            },
        )
        assertTrue(teamcitySettings.contains("##teamcity[setParameter name='env.APPLICATION_REVISION'"))
        assertTrue(teamcitySettings.contains("未找到应用可执行 JAR 制品。"))
        assertTrue(teamcitySettings.contains("未找到应用制品的 VCS revision 文件。"))
        assertTrue(teamcitySettings.contains("未取得应用制品对应的 VCS revision。"))
        assertTrue(teamcitySettings.contains("应用制品的 VCS revision 格式不合法。"))
        assertFalse(teamcitySettings.contains("TEAMCITY_BUILD_PROPERTIES_FILE"))
        assertFalse(teamcitySettings.contains("%dep.Application_demo_iot_Development_Build.build.vcs.number%"))
        assertFalse(teamcitySettings.contains("dependencies {"))
        assertFalse(teamcitySettings.contains("lastSuccessful()"))
        assertTrue(teamcitySettings.contains("验证候选运行时与空库 Schema"))
        assertEquals(
            2,
            teamcitySettings.lineSequence().count { line -> line.trim() == "executionTimeoutMin = 90" },
        )
        assertTrue(teamcitySettings.contains("APPLICATION_CANDIDATE_CHECK_COMMAND"))
        assertFalse(teamcitySettings.contains("APPLICATION_SCHEMA_CHECK_COMMAND"))
        assertTrue(
            teamcitySettings.contains("build/tasks/_demo-iot_executableJarJvm/*-jvm-executable.jar => ."),
        )
        assertTrue(teamcitySettings.contains("sh -c \"${ktsDollar}APPLICATION_DEPLOY_COMMAND\""))
        assertTrue(
            teamcitySettings.contains(
                "param(\"env.APPLICATION_RUNTIME_DB_JDBC_URL\", \"%env.PROD_DB_JDBC_URL%\")",
            ),
        )
        assertFalse(teamcitySettings.contains("%env.DEV_DB_JDBC_URL%"))
        assertTrue(
            teamcitySettings.contains(
                "param(\"env.APPLICATION_DEPLOY_COMMAND\", \"%env.DEV_APPLICATION_DEPLOY_COMMAND%\")",
            ),
        )
        assertTrue(
            teamcitySettings.contains(
                "param(\"env.APPLICATION_DEPLOY_COMMAND\", \"%env.PROD_APPLICATION_DEPLOY_COMMAND%\")",
            ),
        )
        assertTrue(
            teamcitySettings.contains(
                "export DB_JDBC_URL=\"${ktsDollar}APPLICATION_RUNTIME_DB_JDBC_URL\"",
            ),
        )
        assertTrue(teamcitySettings.contains("export PUBLIC_BASE_URL=\"${ktsDollar}gateway/demo-iot\""))
        assertFalse(teamcitySettings.contains("APPLICATION_RUNTIME_PUBLIC_BASE_URL"))
        assertFalse(teamcitySettings.contains("APPLICATION_PUBLIC_BASE_URL"))
        assertTrue(
            teamcitySettings.contains(
                "${ktsDollar}control/internal/application-gateway/upstreams/demo-iot",
            ),
        )
        assertTrue(
            teamcitySettings.contains(
                "${ktsDollar}gateway/demo-iot${ktsDollar}APPLICATION_HEALTH_PATH",
            ),
        )
        assertTrue(teamcitySettings.contains("name = \"输出前端接入地址\""))
        assertTrue(
            teamcitySettings.contains(
                "api_prefix=\"${ktsDollar}{APPLICATION_RUNTIME_API_PREFIX:-/admin-api}\"",
            ),
        )
        assertTrue(teamcitySettings.contains("printf '前端接口基地址: %s\\n'"))
        assertTrue(
            teamcitySettings.contains(
                "printf 'Studio 接口文档入口: %s/studio/?mode=api-docs\\n'",
            ),
        )
        assertFalse(teamcitySettings.contains("printf 'OpenAPI 地址:"))
        assertFalse(teamcitySettings.contains("APPLICATION_GATEWAY_PATH_PREFIX"))
        assertFalse(teamcitySettings.contains("/__apps"))
        assertEquals(
            listOf(
                ".teamcity-demo-iot/docker-compose.yml",
                ".teamcity-demo-iot/pom.xml",
                ".teamcity-demo-iot/settings.kts",
            ),
            first.distributionFiles().drop(first.files.size).map(GeneratedApplicationFile::filePath),
        )
    }

    @Test
    fun `不含本地系统模块的应用不生成数据范围迁移`() {
        val catalog = repositoryCatalog()
        val corporateSite = catalog.libraries.single { library ->
            library.code == "offcial"
        }
        val definition = LsiApplicationDefinition(
            applicationId = "public-site",
            displayName = "公开站点",
            modules = listOf(corporateSite.toSelection()),
        )

        val compilation = ApplicationCompiler.compile(definition, catalog)

        assertTrue(compilation.files.none { file -> file.filePath.contains("application_data_scope") })
    }

    private fun LsiLibraryDefinition.toSelection() = LsiApplicationModule(
        id = code,
        dependency = spec.dependency,
        scanPackage = spec.scanPackage,
        runtimeDependencies = spec.runtimeDependencies,
    )

    @Test
    fun `转义 TeamCity Kotlin DSL 展示名称`() {
        val definition = LsiApplicationDefinition(
            applicationId = "demo",
            displayName = "示例 \"${'$'}name\"\n应用\u0000",
        )

        val settings = ApplicationCompiler.compile(definition).teamcityFiles
            .single { file -> file.filePath == "settings.kts" }
            .content

        assertTrue(settings.contains("部署 示例 \\\"\\\$name\\\"\\n应用\\u0000（demo）应用的开发与生产环境。"))
    }

    @Test
    fun `拒绝敏感配置字面量`() {
        val definition = LsiApplicationDefinition(
            applicationId = "demo",
            displayName = "示例",
            configuration = listOf(
                LsiApplicationConfigEntry(
                    path = "app.jwt.secret",
                    source = ApplicationConfigSource.LITERAL,
                    value = "secret",
                    sensitive = true,
                ),
            ),
        )

        assertEquals(listOf("敏感配置不能保存字面量: app.jwt.secret"), ApplicationCompiler.validate(definition))
    }

    @Test
    fun `PostgreSQL 数据库配置按开发和生产环境分层`() {
        val definition = LsiApplicationDefinition(
            applicationId = "example-app",
            displayName = "示例应用",
            infrastructure = listOf(
                LsiInfrastructureSelection("database", "postgresql", "//studio/lib/database/impl-database-ktor"),
            ),
            configuration = listOf(
                LsiApplicationConfigEntry(
                    path = "app.database.jdbcUrl",
                    profile = ApplicationConfigProfile.DEVELOPMENT,
                    source = ApplicationConfigSource.ENVIRONMENT,
                    value = "DB_JDBC_URL",
                    defaultValue = "jdbc:postgresql://db.example.test:5432/example-app",
                ),
                LsiApplicationConfigEntry(
                    path = "app.database.username",
                    profile = ApplicationConfigProfile.DEVELOPMENT,
                    source = ApplicationConfigSource.ENVIRONMENT,
                    value = "DB_USERNAME",
                    defaultValue = "application",
                ),
                LsiApplicationConfigEntry(
                    path = "app.database.password",
                    profile = ApplicationConfigProfile.DEVELOPMENT,
                    source = ApplicationConfigSource.ENVIRONMENT,
                    value = "DB_PASSWORD",
                    defaultValue = "plain-password",
                ),
                LsiApplicationConfigEntry(
                    path = "app.database.jdbcUrl",
                    profile = ApplicationConfigProfile.PRODUCTION,
                    source = ApplicationConfigSource.ENVIRONMENT,
                    value = "DB_JDBC_URL",
                ),
                LsiApplicationConfigEntry(
                    path = "app.database.username",
                    profile = ApplicationConfigProfile.PRODUCTION,
                    source = ApplicationConfigSource.ENVIRONMENT,
                    value = "DB_USERNAME",
                ),
                LsiApplicationConfigEntry(
                    path = "app.database.password",
                    profile = ApplicationConfigProfile.PRODUCTION,
                    source = ApplicationConfigSource.ENVIRONMENT,
                    value = "DB_PASSWORD",
                ),
            ),
        )

        val compilation = ApplicationCompiler.compile(definition)
        val common = compilation.files.single { file -> file.filePath.endsWith("config/common.yaml") }.content
        val development = compilation.files.single { file -> file.filePath.endsWith("config/dev/application.yaml") }.content
        val production = compilation.files.single { file -> file.filePath.endsWith("config/prod/application.yaml") }.content

        assertFalse(common.contains("database:"))
        assertTrue(development.contains("jdbcUrl: \"\$DB_JDBC_URL:jdbc:postgresql://db.example.test:5432/example-app\""))
        assertTrue(development.contains("username: \"\$DB_USERNAME:application\""))
        assertTrue(development.contains("password: \"\$DB_PASSWORD:plain-password\""))
        assertTrue(production.contains("jdbcUrl: \"\$DB_JDBC_URL\""))
        assertTrue(production.contains("username: \"\$DB_USERNAME\""))
        assertTrue(production.contains("password: \"\$DB_PASSWORD\""))

        val teamcitySettings = compilation.teamcityFiles.single { file -> file.filePath == "settings.kts" }.content
        assertFalse(teamcitySettings.contains("%env.DEV_DB_JDBC_URL%"))
        assertFalse(teamcitySettings.contains("%env.DEV_DB_USERNAME%"))
        assertFalse(teamcitySettings.contains("%env.DEV_DB_PASSWORD%"))
        assertTrue(teamcitySettings.contains("%env.PROD_DB_JDBC_URL%"))
        assertTrue(teamcitySettings.contains("%env.PROD_DB_USERNAME%"))
        assertTrue(teamcitySettings.contains("%env.PROD_DB_PASSWORD%"))

        val withoutDatabaseProvider = ApplicationCompiler.compile(
            definition.copy(
                infrastructure = emptyList(),
                configuration = definition.configuration.map { entry ->
                    if (entry.profile == ApplicationConfigProfile.DEVELOPMENT) {
                        entry.copy(defaultValue = null)
                    } else {
                        entry
                    }
                },
            ),
        )
        val configWithoutConvention = withoutDatabaseProvider.files
            .single { file -> file.filePath.endsWith("config/dev/application.yaml") }
            .content
        assertTrue(configWithoutConvention.contains("jdbcUrl: \"\$DB_JDBC_URL\""))
    }

    @Test
    fun `MinIO 默认桶名遵循应用标识并自动创建`() {
        val infrastructure = listOf(
            LsiInfrastructureSelection("object-storage", "minio", "//studio/lib/object-storage/impl-object-storage-minio"),
        )
        val descriptors = DefaultApplicationCatalog.value.resolveBuiltInConfiguration(infrastructure)
        val definition = LsiApplicationDefinition(
            applicationId = "example_service",
            displayName = "示例应用",
            infrastructure = infrastructure,
            configuration = descriptors.map { descriptor ->
                LsiApplicationConfigEntry(
                    path = descriptor.path,
                    profile = descriptor.profile,
                    source = descriptor.source,
                    value = descriptor.value,
                    defaultValue = descriptor.defaultValue,
                    sensitive = descriptor.sensitive,
                )
            },
        )

        val common = ApplicationCompiler.compile(definition).files
            .single { file -> file.filePath.endsWith("config/common.yaml") }
            .content

        assertTrue(common.contains("bucket: \"\$MINIO_BUCKET:example-service\""))
        assertTrue(common.contains("createBucket: \"\$MINIO_CREATE_BUCKET:true\""))

        val overriddenDefinition = definition.copy(
            configuration = definition.configuration.map { entry ->
                when (entry.path) {
                    "app.objectStorage.minio.bucket" -> entry.copy(defaultValue = "shared-files")
                    "app.objectStorage.minio.createBucket" -> entry.copy(defaultValue = "false")
                    else -> entry
                }
            },
        )
        val overriddenCommon = ApplicationCompiler.compile(overriddenDefinition).files
            .single { file -> file.filePath.endsWith("config/common.yaml") }
            .content

        assertTrue(overriddenCommon.contains("bucket: \"\$MINIO_BUCKET:shared-files\""))
        assertTrue(overriddenCommon.contains("createBucket: \"\$MINIO_CREATE_BUCKET:false\""))
    }

    @Test
    fun `拒绝敏感配置默认值`() {
        val definition = LsiApplicationDefinition(
            applicationId = "demo",
            displayName = "示例",
            configuration = listOf(
                LsiApplicationConfigEntry(
                    path = "app.jwt.secret",
                    source = ApplicationConfigSource.ENVIRONMENT,
                    value = "JWT_SECRET",
                    defaultValue = "unsafe-default",
                    sensitive = true,
                ),
            ),
        )

        assertEquals(listOf("敏感配置不能保存默认值: app.jwt.secret"), ApplicationCompiler.validate(definition))
    }

    @Test
    fun `平台目录只在开发配置中展开固定 JWT 默认值`() {
        val catalog = DefaultApplicationCatalog.value
        val jwtConfiguration = catalog.resolveBuiltInConfiguration(emptyList())
            .filter { descriptor -> descriptor.path == "app.jwt.secret" }
        val definition = LsiApplicationDefinition(
            applicationId = "demo",
            displayName = "示例",
            configuration = jwtConfiguration.map { descriptor ->
                LsiApplicationConfigEntry(
                    path = descriptor.path,
                    profile = descriptor.profile,
                    source = descriptor.source,
                    value = descriptor.value,
                    defaultValue = descriptor.defaultValue,
                    sensitive = descriptor.sensitive,
                )
            },
        )

        val compilation = ApplicationCompiler.compile(definition, catalog)
        val common = compilation.files
            .single { file -> file.filePath.endsWith("config/common.yaml") }
            .content
        val teamcitySettings = compilation.teamcityFiles
            .single { file -> file.filePath == "settings.kts" }
            .content
        val development = compilation.files
            .single { file -> file.filePath.endsWith("config/dev/application.yaml") }
            .content
        val production = compilation.files
            .single { file -> file.filePath.endsWith("config/prod/application.yaml") }
            .content

        assertTrue(ApplicationCompiler.validate(definition, catalog).isEmpty())
        assertFalse(common.contains("jwt:"))
        assertTrue(development.contains("secret: \"\$JWT_SECRET:local-jwt-secret-change-before-production\""))
        assertTrue(production.contains("secret: \"\$JWT_SECRET\""))
        assertFalse(teamcitySettings.contains("%env.DEV_JWT_SECRET%"))
        assertTrue(teamcitySettings.contains("%env.PROD_JWT_SECRET%"))
    }

    @Test
    fun `开发环境拒绝自定义敏感默认值`() {
        val definition = LsiApplicationDefinition(
            applicationId = "demo",
            displayName = "示例",
            configuration = listOf(
                LsiApplicationConfigEntry(
                    path = "app.external.secret",
                    profile = ApplicationConfigProfile.DEVELOPMENT,
                    source = ApplicationConfigSource.ENVIRONMENT,
                    value = "EXTERNAL_SECRET",
                    defaultValue = "unsafe-default",
                    sensitive = true,
                ),
            ),
        )

        assertEquals(
            listOf("敏感配置不能保存默认值: app.external.secret"),
            ApplicationCompiler.validate(definition),
        )
    }

    @Test
    fun `生成配置在对应键上方输出注释`() {
        val definition = LsiApplicationDefinition(
            applicationId = "demo",
            displayName = "示例",
            configuration = listOf(
                LsiApplicationConfigEntry(
                    path = "app.feature.enabled",
                    source = ApplicationConfigSource.LITERAL,
                    value = "true",
                    description = "是否启用功能\n修改后需要重启",
                ),
            ),
        )

        val common = ApplicationCompiler.compile(definition).files
            .single { file -> file.filePath.endsWith("config/common.yaml") }
            .content

        assertTrue(common.contains("    # 是否启用功能\n    # 修改后需要重启\n    enabled: \"true\""))
    }

    @Test
    fun `Studio 管理员密码以摘要默认值进入生成配置`() {
        val passwordHash = "\$2a\$12\$generated-password-hash"
        val definition = LsiApplicationDefinition(
            applicationId = "demo",
            displayName = "示例",
            configuration = listOf(
                LsiApplicationConfigEntry(
                    path = "app.admin.passwordHash",
                    source = ApplicationConfigSource.ENVIRONMENT,
                    value = "ADMIN_PASSWORD_HASH",
                    sensitive = true,
                ),
            ),
        )

        val compilation = ApplicationCompiler.compile(
            definition,
            resolvedSecrets = ApplicationResolvedSecrets(
                mapOf("COMMON:app.admin.passwordHash" to passwordHash),
            ),
        )
        val common = compilation.files.single { file -> file.filePath.endsWith("config/common.yaml") }.content

        assertTrue(common.contains("passwordHash: \"\$ADMIN_PASSWORD_HASH:$passwordHash\""))
    }

    @Test
    fun `目录解析内置配置并只允许覆盖默认值`() {
        val catalog = repositoryCatalog()
        val systemAgent = catalog.libraries.single { library -> library.code == "system-agent" }
        val infrastructure = listOf(
            LsiInfrastructureSelection("database", "postgresql", "//studio/lib/database/impl-database-ktor"),
            LsiInfrastructureSelection("object-storage", "minio", "//studio/lib/object-storage/impl-object-storage-minio"),
        )
        val descriptors = catalog.resolveBuiltInConfiguration(infrastructure)
        val port = descriptors.single { descriptor -> descriptor.path == "ktor.deployment.port" }
        val apiPrefix = descriptors.single { descriptor -> descriptor.path == "app.web.apiPrefix" }
        val adminPassword = descriptors.single { descriptor -> descriptor.path == "app.admin.passwordHash" }
        val adminUsername = descriptors.single { descriptor -> descriptor.path == "app.admin.username" }
        val minioBucket = descriptors.single { descriptor -> descriptor.path == "app.objectStorage.minio.bucket" }
        val minioCreateBucket = descriptors.single { descriptor -> descriptor.path == "app.objectStorage.minio.createBucket" }
        val captchaEnabled = descriptors.single { descriptor -> descriptor.path == "app.captcha.enabled" }
        val captchaType = descriptors.single { descriptor -> descriptor.path == "app.captcha.type" }
        val captchaWaterMark = descriptors.single { descriptor -> descriptor.path == "app.captcha.waterMark" }
        val developmentJdbcUrl = descriptors.single { descriptor ->
            descriptor.profile == ApplicationConfigProfile.DEVELOPMENT &&
                descriptor.path == "app.database.jdbcUrl"
        }
        val productionJdbcUrl = descriptors.single { descriptor ->
            descriptor.profile == ApplicationConfigProfile.PRODUCTION &&
                descriptor.path == "app.database.jdbcUrl"
        }
        val databaseCredentials = descriptors.filter { descriptor ->
            descriptor.path == "app.database.username" || descriptor.path == "app.database.password"
        }
        val developmentRestPermissionValidation = descriptors.single { descriptor ->
            descriptor.profile == ApplicationConfigProfile.DEVELOPMENT &&
                descriptor.path == "app.security.restPermissionValidation"
        }
        val productionRestPermissionValidation = descriptors.single { descriptor ->
            descriptor.profile == ApplicationConfigProfile.PRODUCTION &&
                descriptor.path == "app.security.restPermissionValidation"
        }
        val developmentTokenValidation = descriptors.single { descriptor ->
            descriptor.profile == ApplicationConfigProfile.DEVELOPMENT &&
                descriptor.path == "app.security.tokenValidation"
        }
        val productionTokenValidation = descriptors.single { descriptor ->
            descriptor.profile == ApplicationConfigProfile.PRODUCTION &&
                descriptor.path == "app.security.tokenValidation"
        }
        val developmentJwtSecret = descriptors.single { descriptor ->
            descriptor.profile == ApplicationConfigProfile.DEVELOPMENT &&
                descriptor.path == "app.jwt.secret"
        }
        val productionJwtSecret = descriptors.single { descriptor ->
            descriptor.profile == ApplicationConfigProfile.PRODUCTION &&
                descriptor.path == "app.jwt.secret"
        }

        assertEquals(listOf("48080", "8080", "8081"), port.defaultValueSuggestions)
        assertEquals("HTTP 服务监听端口", port.description)
        assertEquals("//studio/lib/system/agent", systemAgent.spec.dependency)
        assertEquals("site.addzero.biz.system.agent", systemAgent.spec.scanPackage)
        assertEquals("/", apiPrefix.defaultValue)
        assertEquals(listOf("/", "/api", "/admin-api"), apiPrefix.defaultValueSuggestions)
        assertEquals(ApplicationSecretTransform.BCRYPT, adminPassword.secretInput?.transform)
        assertEquals("ADMIN_USERNAME", adminUsername.value)
        assertEquals("admin", adminUsername.defaultValue)
        assertEquals("{applicationIdKebab}", minioBucket.defaultValueTemplate)
        assertEquals("true", minioCreateBucket.defaultValue)
        assertEquals("false", captchaEnabled.defaultValue)
        assertEquals("blockPuzzle", captchaType.defaultValue)
        assertEquals(listOf("blockPuzzle", "clickWord"), captchaType.defaultValueSuggestions)
        assertEquals("{applicationDisplayName}", captchaWaterMark.defaultValueTemplate)
        assertEquals("jdbc:postgresql://localhost:5432/{applicationId}", developmentJdbcUrl.defaultValueTemplate)
        assertFalse(developmentJdbcUrl.sensitive)
        assertEquals(null, productionJdbcUrl.defaultValueTemplate)
        assertFalse(productionJdbcUrl.sensitive)
        assertTrue(databaseCredentials.all { descriptor -> !descriptor.sensitive })
        assertTrue(descriptors.all { descriptor -> descriptor.description.isNotBlank() })
        assertEquals("false", developmentRestPermissionValidation.defaultValue)
        assertEquals("true", productionRestPermissionValidation.defaultValue)
        assertEquals("REST_PERMISSION_VALIDATION", developmentRestPermissionValidation.value)
        assertEquals("false", developmentTokenValidation.defaultValue)
        assertEquals("true", productionTokenValidation.defaultValue)
        assertEquals("TOKEN_VALIDATION", developmentTokenValidation.value)
        assertEquals(null, developmentJwtSecret.defaultValue)
        assertEquals("local-jwt-secret-change-before-production", developmentJwtSecret.defaultValueTemplate)
        assertEquals(null, productionJwtSecret.defaultValue)
        assertEquals(null, productionJwtSecret.defaultValueTemplate)
        assertTrue(developmentJwtSecret.sensitive)
        assertTrue(productionJwtSecret.sensitive)
        assertTrue(descriptors.any { descriptor -> descriptor.path == "app.objectStorage.minio.endpoint" })
        assertTrue(descriptors.zipWithNext().all { (left, right) ->
            "${left.profile}:${left.path}" < "${right.profile}:${right.path}"
        })

        val validDefinition = LsiApplicationDefinition(
            applicationId = "demo",
            displayName = "示例",
            infrastructure = infrastructure,
            configuration = descriptors.map { descriptor ->
                LsiApplicationConfigEntry(
                    path = descriptor.path,
                    profile = descriptor.profile,
                    source = descriptor.source,
                    value = descriptor.value,
                    defaultValue = if (descriptor.path == "ktor.deployment.port") "8080" else descriptor.defaultValue,
                    sensitive = descriptor.sensitive,
                )
            },
        )
        assertTrue(catalog.validateBuiltInConfiguration(validDefinition).isEmpty())

        val changed = validDefinition.copy(
            configuration = validDefinition.configuration.map { entry ->
                if (entry.path == "ktor.deployment.port") entry.copy(value = "CUSTOM_PORT") else entry
            },
        )
        assertEquals(
            listOf("内置配置元数据与平台目录不一致: ktor.deployment.port"),
            catalog.validateBuiltInConfiguration(changed),
        )

        val compilation = ApplicationCompiler.compile(validDefinition)
        val development = compilation.files
            .single { file -> file.filePath.endsWith("config/dev/application.yaml") }
            .content
        val production = compilation.files
            .single { file -> file.filePath.endsWith("config/prod/application.yaml") }
            .content
        val common = compilation.files
            .single { file -> file.filePath.endsWith("config/common.yaml") }
            .content
        val application = compilation.files
            .single { file -> file.filePath.endsWith("Application.kt") }
            .content
        assertTrue(common.contains("enabled: \"\$CAPTCHA_ENABLED:false\""))
        assertTrue(common.contains("type: \"\$CAPTCHA_TYPE:blockPuzzle\""))
        assertTrue(common.contains("waterMark: \"\$CAPTCHA_WATER_MARK:示例\""))
        assertTrue(common.contains("    # HTTP 服务监听端口\n    port: \"\$PORT:8080\""))
        assertTrue(application.contains("prepareDevelopmentPort(profile, 8080)"))
        assertFalse(common.contains("database:"))
        assertTrue(development.contains("jdbcUrl: \"\$DB_JDBC_URL:jdbc:postgresql://localhost:5432/demo\""))
        assertTrue(development.contains("username: \"\$DB_USERNAME\""))
        assertTrue(development.contains("password: \"\$DB_PASSWORD\""))
        assertTrue(production.contains("jdbcUrl: \"\$DB_JDBC_URL\""))
        assertTrue(production.contains("username: \"\$DB_USERNAME\""))
        assertTrue(production.contains("password: \"\$DB_PASSWORD\""))
        assertTrue(development.contains("restPermissionValidation: \"\$REST_PERMISSION_VALIDATION:false\""))
        assertTrue(development.contains("tokenValidation: \"\$TOKEN_VALIDATION:false\""))
        assertTrue(development.contains("secret: \"\$JWT_SECRET:local-jwt-secret-change-before-production\""))
        assertTrue(production.contains("restPermissionValidation: \"\$REST_PERMISSION_VALIDATION:true\""))
        assertTrue(production.contains("tokenValidation: \"\$TOKEN_VALIDATION:true\""))
        assertTrue(production.contains("secret: \"\$JWT_SECRET\""))
        assertFalse(common.contains("jwt:"))
    }
}

private fun repositoryCatalog(): ApplicationCatalog = DefaultApplicationCatalog.value.copy(
    libraries = listOf(
        library(
            1,
            "iot",
            "//studio/lib/biz/iot",
            "site.addzero.biz.iot",
            supportedIdentityModes = setOf(ApplicationIdentityMode.LOCAL),
            dataScope = ApplicationDataScopeDescriptor(
                dictionaryTypePrefixes = setOf("iot_"),
                menuPathPrefixes = setOf("/iot"),
            ),
        ),
        library(
            2,
            "system-file",
            "//studio/lib/system/file",
            "site.addzero.biz.system.file",
            dataScope = ApplicationDataScopeDescriptor(
                dictionaryTypePrefixes = setOf("infra_file_"),
                menuPathPrefixes = setOf("/infra/file"),
            ),
        ),
        library(3, "system-foundation", "//studio/lib/system/foundation", "site.addzero.biz.system"),
        library(
            4,
            "system-user",
            "//studio/lib/system/user",
            "site.addzero.biz.system.user",
            supportedIdentityModes = setOf(ApplicationIdentityMode.LOCAL),
        ),
        library(5, "offcial", "//studio/lib/biz/offcial", "site.addzero.biz.site"),
        library(6, "system-agent", "//studio/lib/system/agent", "site.addzero.biz.system.agent"),
    ),
)

private fun library(
    id: Long,
    code: String,
    dependency: String,
    scanPackage: String,
    runtimeDependencies: List<String> = emptyList(),
    supportedIdentityModes: Set<ApplicationIdentityMode> = ApplicationIdentityMode.entries.toSet(),
    dataScope: ApplicationDataScopeDescriptor = ApplicationDataScopeDescriptor(),
    features: List<LsiLibraryFeature> = emptyList(),
): LsiLibraryDefinition = LsiLibraryDefinition(
    id = id,
    code = code,
    displayName = code,
    version = 1,
    status = 1,
    spec = LsiLibrarySpec(
        dependency = dependency,
        scanPackage = scanPackage,
        packagePrefix = scanPackage,
        runtimeDependencies = runtimeDependencies,
        supportedIdentityModes = supportedIdentityModes,
        dataScope = dataScope,
    ),
    features = features,
)

private fun feature(
    id: Long,
    libraryId: Long,
    featureCode: String,
    name: String,
    parentId: Long? = null,
) = LsiLibraryFeature(
    id = id,
    libraryId = libraryId,
    parentId = parentId,
    featureCode = featureCode,
    name = name,
)
