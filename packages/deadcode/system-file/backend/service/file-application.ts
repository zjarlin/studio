/**
 * `/infra/file` 的业务实现：上传（含去重与路径重放）、读元数据、读内容、
 * 按区间读内容、删除。
 *
 * 逐行对齐 Kotlin `FileApplicationServiceImpl.kt`（390 行）。翻译过程中真正需要判断的
 * 只有下面六件事，其余都是直译。
 *
 * ## 一、三条幂等判据，次序不能动
 *
 * ```
 * upload
 *   ① 按 (content_sha256, public_access) 查 → 命中直接回那一行
 *   ② keepOriginalName 为真时再按 path 查 → 命中走「路径重放」
 *   ③ 都没有：事务里 INSERT 元数据 + storage.put；唯一冲突时走「并发重放」
 * ```
 *
 * 顺序调换会改变可观察结果：先按 path 查会让「同一份内容、不同文件名」的第二次上传
 * 变成 `1001003000 文件路径已存在`，而 JVM 回的是 200 + 第一条记录的 url。
 *
 * 唯一的索引有两条（`V20260818_203000__add_file_content_sha256.sql`）：
 * `uk_infra_file_content_sha256_access (content_sha256, public_access)` 与
 * `uk_infra_file_path (path)`。所以 ①② 之外的并发窗口只能靠 ③ 的唯一冲突来兜。
 *
 * ## 二、「路径重放」为什么要读对象字节
 *
 * 命中 ② 时库里那一行的 `content_sha256` 可能是 **NULL**（该列是后来才加的，
 * 老数据没有值）。Kotlin 的做法是：把对象存储里的字节读出来现算一次 SHA-256，
 * 与本次上传比对 —— 相同就把这一列补上（`updateContentSha256`），不同就是
 * `1001003000 文件路径已存在`。`keepOriginalName=true` 且同名不同内容的重传
 * 正是靠这一条给出 400 之外的业务码（`f9.py` 实测）。
 *
 * ## 三、`size` 列是 `Int`，落库时截成 32 位
 *
 * Kotlin `size = contentLength.toInt()`。上界由 `validateFileContentLength()`
 * 卡在 `Int.MAX_VALUE`，所以截断不会丢信息 —— 但这个前提写在两处（校验 + 转换），
 * 改任一处都要回头看另一处。
 *
 * ## 四、删除是**物理删**，`infra_file` 没有 `deleted` 列
 *
 * Kotlin 用 `sqlClient.deleteById()`。本仓用 `db.deletesIn(session, 'StoredFile').where({ id })`
 * —— 理由与 `system-post` 的中间表同一个：这条端口按**描述符**取表名与列名，
 * 条件写属性名，于是功能包里不会出现 `infra_file` / `create_time` 这种字面量。
 *
 * 事务里先删对象再删行（与 Kotlin 的次序一致）。**对象删失败不回滚行删除的意图**：
 * `storage.delete()` 回 `false`（对象本来就不在）不算失败，Kotlin 也忽略它。
 *
 * ## 五、内容端点的 `publicOnly` 恒为 `true`
 *
 * `findContent(id, publicOnly)` 在 `publicOnly && !public_access` 时抛
 * `1001003001 文件不存在`。实测（`f16.py`）：`public_access=false` 的文件，
 * **带令牌**访问 `/infra/file/content/{id}` 也是这个码 —— 那条路由的
 * `publicOnly` 是写死的 `true`，登录态不参与判定。所以这里没有「令牌能看私有文件」
 * 这条分支，加一条就是造一条 JVM 上不存在的通路。
 *
 * ## 六、审计列留 NULL（除登录态存在时）
 *
 * `f13.py` 实测：匿名上传落库 `creator` / `updater` 都是 NULL。Kotlin 那边是 Jimmer
 * 拦截器从环境 `CallContext` 取的，匿名自然为空。本仓没有拦截器，所以由入参的
 * `userId` 显式给（未登录 = `null`），两个列**同值** —— 新建行上 `creator` 与
 * `updater` 相等，与 `system-foundation` 的 `create` 同口径。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { classifyDbWriteFailureOf, GRM_DB } from '@zjarlin/tgm-ext/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { businessError, currentTimestamp, legacyIdGenerator } from '@zjarlin/system-api/backend'
import { calendarDateOf, nowText } from '@zjarlin/date-kit/shared'
import { saveModelOnSession } from '@zjarlin/tgm-ext/backend'
import {
    FILE_NOT_EXISTS,
    FILE_PATH_EXISTS,
    type FileDbConnection,
    type FileUploadInput,
    type StoredFileRow,
    type StoredFileView,
} from '../contract.ts'
import { storedFileTimeText, storedFileView } from '../rows.ts'
import { sha256Hex } from '../digest.ts'
import { completeFileName, resolveContentType } from '../model/content-type.ts'
import { validateFileContentLength } from '../parameters.ts'
import { FileStorageService } from './file-storage.ts'

/** 模型名（`db.modelNamed()` 的口径，不是表名）。 */
const FILE_MODEL = 'StoredFile'

/**
 * 读侧投影。
 *
 * 显式清单而不是整行：`queries()` 的投影决定 `COALESCE`/`CAST` 的生成，编号列
 * （`id`、`updater`、`creator`）只有被声明为 `bigint` 才会 `cast(… as text)`。
 * 这里列出的正是 {@link StoredFileView} 需要的列 —— 视图少一列就少一个键，
 * 「多列一列没用上」不会报错但会多一次绑定。
 */
const FILE_PROPERTIES: readonly string[] = [
    'id',
    'createTime',
    'updateTime',
    'name',
    'path',
    'size',
    'type',
    'publicAccess',
    'contentSha256',
]

/** Kotlin `CONTENT_SHA256_PATTERN`：小写十六进制 64 位。 */
const CONTENT_SHA256_PATTERN = /^[0-9a-f]{64}$/

/**
 * 文件业务服务。
 *
 * 用**抽象类**而不是 `interface`：`@Single(FileApplicationService)` 需要运行期的值，
 * interface 在 TS 里没有运行时身份（与 `FileStorageService`、`FoundationService`
 * 同一处置）。
 */
export abstract class FileApplicationService {
    /** 上传一份内容，返回落库后的记录（含算出来的 `url`）。 */
    abstract upload(input: FileUploadInput): Promise<StoredFileView>

    /** `find(id)`：不存在抛 `1001003001 文件不存在`。 */
    abstract find(id: string): Promise<StoredFileView>

    /** `findContent(id, publicOnly)`：多一道公开访问判定。 */
    abstract findContent(id: string, publicOnly: boolean): Promise<StoredFileView>

    /**
     * 内容端点要的「行 + 毫秒精度的时间基」。
     *
     * 默认实现回落成 {@link findContent}，`modifiedTimeText` 给 `undefined` —— 那时
     * `storedFileResponse()` 用视图里的 `updateTime ?? createTime`（已截到秒），
     * `ETag` 会少最多 999ms。协议测试里的视图替身走的就是这一支。
     *
     * 真实现覆盖它，多带一个**未截秒**的原文出来（见 `rows.ts` 的
     * `storedFileTimeText`）：Kotlin 的 `entityTag()` 用的是内存里带微秒的
     * `LocalDateTime`，`toEpochMilli()` 保留到毫秒。
     */
    async findContentDetail(
        id: string,
        publicOnly: boolean,
    ): Promise<{ readonly file: StoredFileView; readonly modifiedTimeText: string | undefined }> {
        return { file: await this.findContent(id, publicOnly), modifiedTimeText: undefined }
    }

    /** 读整段内容；对象缺失抛 `1001003001 文件内容不存在`。 */
    abstract readContent(id: string, publicOnly: boolean): Promise<Uint8Array>

    /** 读闭区间 `[start, endInclusive]`；区间判据归内容端点，这里只负责取。 */
    abstract readContentRange(
        id: string,
        start: number,
        endInclusive: number,
        publicOnly: boolean,
    ): Promise<Uint8Array>

    /** 删除元数据行与对象；**确实删了一行**才回 `true`。 */
    abstract delete(id: string): Promise<boolean>
}

@Single(FileApplicationService)
export class FileApplicationServiceImpl extends FileApplicationService {
    constructor(
        @inject(GRM_DB) private readonly db: FileDbConnection,
        // 对象存储是**可替换**的实现（Kotlin 侧有 local / minio / pg 三个）。TS 侧目前
        // 只有 `PlatformFileStorageServiceImpl`，但注入点仍是抽象类：换实现是换一个
        // `@Single`，业务代码一行不动。
        @inject(FileStorageService) private readonly storage: FileStorageService,
    ) {
        super()
    }

    override async upload(input: FileUploadInput): Promise<StoredFileView> {
        validateFileContentLength(input.contentLength)
        validateContentSha256(input.contentSha256)
        const contentType = resolveContentType(input.contentType, input.name)
        const fileName = completeFileName(normalizeFileName(input.name), contentType)
        const path = generatePath(fileName, input.directory, input.keepOriginalName)

        // ① 同内容 + 同公开性 → 同一条记录（sha256 去重，`f8.py` 实测两次上传回同一个 url）。
        const byContent = await this.findByContent(input.contentSha256, input.publicAccess)
        if (byContent !== null) {
            return byContent
        }
        // ② 保留原文件名时才按 path 查：随机名字的 path 里带 uuid，查了也必然不命中，
        //    而多一条 SELECT 会让每次上传都多一次往返。
        if (input.keepOriginalName) {
            const byPath = await this.findByPath(path)
            if (byPath !== null) {
                return await this.replayPath(byPath, input.contentSha256, input.publicAccess)
            }
        }

        try {
            // 元数据行与对象字节**同一条连接**（见 `FileStorageService.put` 的注释）：
            // `put` 抛错时元数据行跟着回滚，不会有「行在、字节不在」的孤行。
            return await this.db.transaction(async (session) => {
                const inserted = await this.insertMetadata(session, {
                    fileName,
                    path,
                    contentType,
                    contentLength: input.contentLength,
                    contentSha256: input.contentSha256,
                    publicAccess: input.publicAccess,
                    userId: input.userId,
                })
                await this.storage.put(session, path, input.bytes)
                return inserted
            })
        } catch (error) {
            // ③ 并发窗口：两个请求同时走到这里，一个先提交，另一个撞 `uk_infra_file_path`
            //    或 `uk_infra_file_content_sha256_access`。撞了就按「别人刚写完」重放一次，
            //    重放不出来说明冲突不是这一对索引造成的 —— 原样抛出。
            if (classifyDbWriteFailureOf(error) !== 'conflict') {
                throw error
            }
            const replayed = await this.replayConcurrent(
                path,
                input.contentSha256,
                input.publicAccess,
                input.keepOriginalName,
            )
            if (replayed !== null) {
                return replayed
            }
            throw error
        }
    }

    override async find(id: string): Promise<StoredFileView> {
        const file = await this.findFile(id)
        if (file === null) {
            throw fileNotExists()
        }
        return file
    }

    override async findContent(id: string, publicOnly: boolean): Promise<StoredFileView> {
        const file = await this.find(id)
        requireContentAccess(file, publicOnly)
        return file
    }

    override async findContentDetail(
        id: string,
        publicOnly: boolean,
    ): Promise<{ readonly file: StoredFileView; readonly modifiedTimeText: string | undefined }> {
        // 一次查询同时得到视图与毫秒精度原文：分两次查会让「视图里的 updateTime」
        // 与「ETag 的时间基」来自两个快照，并发改成不同值时 `Last-Modified` 与
        // `updateTime` 会互相矛盾。
        const row = await this.findFileRow(id)
        if (row === null) {
            throw fileNotExists()
        }
        const file = storedFileView(row)
        requireContentAccess(file, publicOnly)
        // `updateTime ?: createTime` —— 与 Kotlin `entityTag()` 同一条取值次序。
        return { file, modifiedTimeText: storedFileTimeText(row.updateTime ?? row.createTime) }
    }

    override async readContent(id: string, publicOnly: boolean): Promise<Uint8Array> {
        const file = await this.findContent(id, publicOnly)
        const bytes = await this.storage.read(file.path)
        if (bytes === null) {
            // 与 Kotlin 逐字相同：行在、对象不在 → `1001003001 文件内容不存在`。
            // 文案与 `文件不存在` 不同，前端据此区分「记录被删了」与「存储丢了」。
            throw businessError(FILE_NOT_EXISTS, '文件内容不存在')
        }
        return bytes
    }

    override async readContentRange(
        id: string,
        start: number,
        endInclusive: number,
        publicOnly: boolean,
    ): Promise<Uint8Array> {
        const file = await this.findContent(id, publicOnly)
        const bytes = await this.storage.readRange(file.path, start, endInclusive)
        if (bytes === null) {
            throw businessError(FILE_NOT_EXISTS, '文件内容不存在')
        }
        return bytes
    }

    override async delete(id: string): Promise<boolean> {
        const file = await this.find(id)
        return await this.db.transaction(async (session) => {
            // 先删对象再删行（Kotlin 同一次序）。对象不在不算失败：`storage.delete()` 回
            // `false` 时继续删行 —— 否则「存储丢过一个对象」会让那条元数据永远删不掉。
            await this.storage.delete(session, file.path)
            const affected = await this.db.deletesIn(session, FILE_MODEL).where({ id })
            return affected > 0
        })
    }

    /**
     * 落一行元数据，并把**刚写进去的值**投影成视图。
     *
     * 不回读：`modifiedEntity` 在 Kotlin 侧就是「草稿 ∪ 拦截器补的列」，不含没提交的列
     * 的旧值。这里的草稿是完整的（每个标量都显式给了值），所以直接投影与回读逐字节相同，
     * 而少一条 SELECT。
     */
    private async insertMetadata(
        session: Parameters<Parameters<FileDbConnection['transaction']>[0]>[0],
        values: {
            readonly fileName: string
            readonly path: string
            readonly contentType: string
            readonly contentLength: number
            readonly contentSha256: string
            readonly publicAccess: boolean
            readonly userId: string | null
        },
    ): Promise<StoredFileView> {
        // 编号在**应用层**生成：`infra_file.id` 是 `bigint` 且没有 DEFAULT
        // （`V1000.1121106881__model_jimmer_generated.sql`），Kotlin 侧由
        // `BaseSnowflakeId` 的生成器给。理由与位布局见 `system-api` 的 `legacy-ids.ts`。
        const id = legacyIdGenerator.next()
        const now = currentTimestamp()
        const row: Record<string, unknown> = {
            id,
            createTime: now,
            updateTime: now,
            updater: values.userId,
            creator: values.userId,
            name: values.fileName,
            path: values.path,
            // `size` 是 32 位列。上界已被 `validateFileContentLength()` 卡在
            // `MAX_FILE_SIZE_BYTES`（= `Int.MAX_VALUE`），所以这里不会截断。
            size: values.contentLength,
            type: values.contentType,
            publicAccess: values.publicAccess,
            contentSha256: values.contentSha256,
        }
        await saveModelOnSession(this.db, session)(
            this.db.modelNamed(FILE_MODEL),
            row,
            { root: 'INSERT' },
        )
        // `row` 是 `Record<string, unknown>`：`saveModelOnSession` 的入参就是那个形状，
        // 而 `storedFileView()` 收 `StoredFileRow`（每个字段都是 `unknown`，形状更窄）。
        // 直接 `as` 会被 TS2352 拒（两组键没有足够重叠），所以穿一次 `unknown`。
        return storedFileView(row as unknown as StoredFileRow)
    }

    /** ③ 并发冲突后的重放：先看内容去重，再看路径重放。 */
    private async replayConcurrent(
        path: string,
        contentSha256: string,
        publicAccess: boolean,
        keepOriginalName: boolean,
    ): Promise<StoredFileView | null> {
        const byContent = await this.findByContent(contentSha256, publicAccess)
        if (byContent !== null) {
            return byContent
        }
        if (!keepOriginalName) {
            return null
        }
        const byPath = await this.findByPath(path)
        if (byPath === null) {
            return null
        }
        return await this.replayPath(byPath, contentSha256, publicAccess)
    }

    /**
     * 「同一个 path 上已经有记录了」的三条分支。
     *
     * | 情况 | 结果 |
     * | --- | --- |
     * | `public_access` 不同 | `1001003000 文件路径已存在` |
     * | 库里 `content_sha256` 有值且与本次不同 | 同上 |
     * | 库里 `content_sha256` 有值且相同 | 直接回那一行 |
     * | 库里 `content_sha256` 是 NULL、对象字节的 SHA-256 相同 | 补上这一列，回那一行 |
     * | 库里 `content_sha256` 是 NULL、对象字节的 SHA-256 不同 | `1001003000` |
     *
     * 补列那一步也可能撞 `uk_infra_file_content_sha256_access`（另一个请求刚好补了
     * 同一对值）—— 那时再按内容查一次，查到就是它，查不到说明冲突另有原因，原样抛。
     */
    private async replayPath(
        file: StoredFileView,
        contentSha256: string,
        publicAccess: boolean,
    ): Promise<StoredFileView> {
        if (file.publicAccess !== publicAccess) {
            throw pathExists()
        }
        const storedSha256 = file.contentSha256 ?? await this.storedContentSha256(file.path)
        if (storedSha256 !== contentSha256) {
            throw pathExists()
        }
        if (file.contentSha256 !== null) {
            return file
        }
        try {
            // UPDATE 的赋值集只有这一列：`saveModelOnSession` 的 `{ root: 'UPDATE' }`
            // 按 `obj` 里出现过的键生成 SET，所以 `updateTime` 不动 —— 与 Kotlin 的
            // `updateContentSha256()` 一致（那一行的时间戳不该因为一次上传而变）。
            await this.db.transaction(async (session) => {
                await saveModelOnSession(this.db, session)(
                    this.db.modelNamed(FILE_MODEL),
                    { id: file.id, contentSha256 },
                    { root: 'UPDATE' },
                )
            })
            return { ...file, contentSha256 }
        } catch (error) {
            if (classifyDbWriteFailureOf(error) !== 'conflict') {
                throw error
            }
            const existing = await this.findByContent(contentSha256, publicAccess)
            if (existing === null) {
                throw error
            }
            return existing
        }
    }

    /** 把对象存储里的整份内容读出来现算 SHA-256（只在老数据 `content_sha256 IS NULL` 时用到）。 */
    private async storedContentSha256(path: string): Promise<string> {
        const bytes = await this.storage.read(path)
        if (bytes === null) {
            throw businessError(FILE_NOT_EXISTS, '文件内容不存在')
        }
        return await sha256Hex(bytes)
    }

    /** `(content_sha256, public_access)` 精确匹配 —— 与那条唯一索引同一对列。 */
    private async findByContent(contentSha256: string, publicAccess: boolean): Promise<StoredFileView | null> {
        const rows = await this.port().list({
            filters: [
                { kind: 'equals', property: 'contentSha256', value: contentSha256 },
                // 布尔值直接绑参：`tgm-ext` 的 `equals` 对布尔列接受 `true`/`false`
                // （两种方言都吃），比写 `1` / `0` 安全。
                { kind: 'equals', property: 'publicAccess', value: publicAccess },
            ],
        })
        const [row] = rows
        return row === undefined ? null : storedFileView(row)
    }

    private async findByPath(path: string): Promise<StoredFileView | null> {
        const rows = await this.port().list({
            filters: [{ kind: 'equals', property: 'path', value: path }],
        })
        const [row] = rows
        return row === undefined ? null : storedFileView(row)
    }

    private async findFile(id: string): Promise<StoredFileView | null> {
        const row = await this.findFileRow(id)
        return row === null ? null : storedFileView(row)
    }

    /**
     * 按 id 取**原始行**（时间列还是 `Date` / `TEXT` 的形状，没截秒）。
     *
     * `id` 是 `bigint`：判据值用**字符串**（19 位编号过 `Number` 会丢精度），
     * 端口把它绑到 `cast(id as text) = ?` 上，两种方言都精确。
     */
    private async findFileRow(id: string): Promise<StoredFileRow | null> {
        const rows = await this.port().list({
            filters: [{ kind: 'equals', property: 'id', value: id }],
        })
        const [row] = rows
        return row === undefined ? null : row
    }

    /** 三处查找共用一个投影（于是「某个查找忘了一列」不可能发生）。 */
    private port() {
        return this.db.queries<StoredFileRow>(FILE_MODEL, FILE_PROPERTIES)
    }
}

/** Kotlin `StoredFile.requireContentAccess(publicOnly)`。 */
function requireContentAccess(file: StoredFileView, publicOnly: boolean): void {
    if (publicOnly && !file.publicAccess) {
        throw fileNotExists()
    }
}

function fileNotExists(): Error {
    return businessError(FILE_NOT_EXISTS, '文件不存在')
}

function pathExists(): Error {
    return businessError(FILE_PATH_EXISTS, '文件路径已存在')
}

/** Kotlin `validateContentSha256()`：格式不对是**校验错误**（400），不是业务码。 */
function validateContentSha256(contentSha256: string): void {
    if (!CONTENT_SHA256_PATTERN.test(contentSha256)) {
        throw platformError('validation', '文件内容 SHA-256 不合法')
    }
}

/**
 * Kotlin `normalizeFileName()`：取最后一个 `/` 或 `\` 之后的部分，trim，
 * 空的就给一个去横线的 uuid。
 *
 * `?name=`（空串）是**合法**输入，落库名退化成 uuid（`f12.py` 实测）——
 * 所以这里「空 → uuid」而不是报错。
 */
function normalizeFileName(name: string | null | undefined): string {
    const trimmed = name?.trim()
    const normalized = trimmed
        ?.slice(Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\')) + 1)
        .trim()
    if (normalized === undefined || normalized.length === 0) {
        return randomId()
    }
    return normalized
}

/**
 * Kotlin `normalizeDirectory()`。
 *
 * 反斜杠归一成正斜杠、丢掉空段与 `.`，**任何一段是 `..` 就拒绝**（
 * `f9.py` 实测 `directory=../etc` → `文件目录不能包含上级路径`）。返回 `null`
 * 表示「没有目录」，而空串也算没有 —— `takeIf(String::isNotBlank)`。
 */
function normalizeDirectory(directory: string | null | undefined): string | null {
    const segments = (directory ?? '')
        .trim()
        .replace(/\\/g, '/')
        .split('/')
        .filter((segment) => segment.length > 0 && segment !== '.')
    if (segments.includes('..')) {
        throw platformError('validation', '文件目录不能包含上级路径')
    }
    const joined = segments.join('/')
    return joined.length === 0 ? null : joined
}

/**
 * Kotlin `generatePath()`：`<directory>/<yyyy/MM/dd>/<storedName>`。
 *
 * `keepOriginalName` 时用原名，否则用「去横线 uuid + 原扩展名」（`f8.py` 实测路径形如
 * `probe/2026/11/24/5e1d…bin`）。日期是**服务器本地时区**的今天
 * （Kotlin `LocalDate.now()`）。
 */
function generatePath(name: string, directory: string | null | undefined, keepOriginalName: boolean): string {
    const normalizedDirectory = normalizeDirectory(directory)
    const storedName = keepOriginalName ? name : randomNameWithExtensionOf(name)
    return [normalizedDirectory, todayPath(), storedName]
        .filter((segment): segment is string => segment !== null)
        .join('/')
}

/**
 * `yyyy/MM/dd`，本地墙钟。
 *
 * 日期部分由 `@zjarlin/date-kit` 的 `calendarDateOf(nowText())` 给出（本地 getter，
 * 东八区不会退一天），这里只把分隔符换成存储路径用的斜杠。
 */
function todayPath(): string {
    return calendarDateOf(nowText()).replaceAll('-', '/')
}

/** `uuid 去横杠 + 原扩展名`；没有扩展名就只留 uuid（Kotlin 的 `extension == null` 分支）。 */
function randomNameWithExtensionOf(name: string): string {
    const dot = name.lastIndexOf('.')
    const extension = dot >= 0 ? name.slice(dot + 1) : ''
    const id = randomId()
    return extension.length === 0 ? id : `${id}.${extension}`
}

/**
 * 去横线的随机标识。
 *
 * Kotlin 用 `UUID.randomUUID().toString().replace("-", "")`（32 位十六进制）。
 * `crypto.randomUUID()` 在 Bun 与浏览器里都有，形状与 Kotlin 一致 —— 落库的
 * `path` 长度因此也一致（36 - 4 = 32）。
 */
function randomId(): string {
    return globalThis.crypto.randomUUID().replace(/-/g, '')
}
