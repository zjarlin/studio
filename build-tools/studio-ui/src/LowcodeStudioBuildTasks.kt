package site.addzero.toolchain.lowcode

import org.jetbrains.amper.plugins.Input
import org.jetbrains.amper.plugins.Output
import org.jetbrains.amper.plugins.TaskAction
import java.nio.file.Path
import site.addzero.toolchain.web.copyDirectory
import site.addzero.toolchain.web.installPnpmDependencies
import site.addzero.toolchain.web.packageCatalog
import site.addzero.toolchain.web.pnpmCommand
import site.addzero.toolchain.web.runCommand
import kotlin.io.path.ExperimentalPathApi
import kotlin.io.path.createDirectories
import kotlin.io.path.deleteRecursively
import kotlin.io.path.isDirectory
import kotlin.io.path.isRegularFile

@TaskAction
@OptIn(ExperimentalPathApi::class)
fun buildLowcodeStudio(
    @Input consolePackageJson: Path,
    @Input lockFile: Path,
    @Input consoleTsConfig: Path,
    @Input consoleViteConfig: Path,
    @Input consoleSourceDirectory: Path,
    @Input consoleUiSourceDirectory: Path,
    @Output generatedResourcesDirectory: Path,
) {
    require(consolePackageJson.isRegularFile()) { "React Studio 工作台缺少 package.json: $consolePackageJson" }
    require(lockFile.isRegularFile()) { "低代码工作台缺少 pnpm-lock.yaml: $lockFile" }
    require(consoleTsConfig.isRegularFile()) { "React Studio 工作台缺少 tsconfig.json: $consoleTsConfig" }
    require(consoleViteConfig.isRegularFile()) { "React Studio 工作台缺少 vite.config.ts: $consoleViteConfig" }
    require(consoleSourceDirectory.isDirectory()) { "React Studio 工作台缺少源码目录: $consoleSourceDirectory" }
    require(consoleUiSourceDirectory.isDirectory()) { "React Studio 页面包缺少源码目录: $consoleUiSourceDirectory" }

    val consoleDirectory = consolePackageJson.parent
    val consoleOutputDirectory = generatedResourcesDirectory.resolve("console")

    generatedResourcesDirectory.deleteRecursively()
    consoleOutputDirectory.createDirectories()

    installPnpmDependencies(lockFile.parent)
    runCommand(
        workingDirectory = consoleDirectory,
        command = pnpmCommand("run", "build"),
    )
    copyDirectory(consoleDirectory.resolve("dist/client"), consoleOutputDirectory)
    packageCatalog(listOf(consoleSourceDirectory, consoleUiSourceDirectory), generatedResourcesDirectory)
}
