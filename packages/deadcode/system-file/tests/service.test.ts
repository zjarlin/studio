/**
 * `/infra/file` 的**服务层**契约：上传（含三条幂等判据）、读、删，全部跑在真 sql.js 上。
 *
 * 与 `route.test.ts` 的分工：那一份证明「HTTP 怎么翻成语义」，这一份证明「语义怎么落库」。
 * 两份分开之后，改 SQL 不必动协议用例，改文案不必动落库用例 —— 混在一起时，
 * 一次「索引名写错」会让一半的断言红在文案上。
 *
 * DDL 与两条唯一索引见 `support/database.ts`；判据的依据全部来自 182 上的实测
 * （`/root/wt-probe/f8.py` … `f19.py`），逐条在断言旁标注脚本名。
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { classifyDbWriteFailureOf } from '@zjarlin/tgm-ext/backend'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import { isBusinessError } from '@zjarlin/system-api/backend'
import {
  FILE_PATH_EXISTS,
  FileApplicationServiceImpl,
  PlatformFileStorageServiceImpl,
  sha256Hex,
  type FileUploadInput,
  type StoredFileView,
} from '../backend/index.ts'
import { openFileSqlite, query, type FileDatabase } from './support/database.ts'

/** `hello` 的 SHA-256 —— 外部常量，不用被测的 `sha256Hex()` 自证。 */
const HELLO_SHA256 = '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'
const HELLO = new TextEncoder().encode('hello')
const WORLD = new TextEncoder().encode('world')

let database: FileDatabase
let service: FileApplicationServiceImpl
let storage: PlatformFileStorageServiceImpl

beforeEach(async () => {
  database = await openFileSqlite()
  storage = new PlatformFileStorageServiceImpl(database.db)
  service = new FileApplicationServiceImpl(database.db, storage)
})

afterEach(async () => {
  await database.dispose()
})

/** 一次上传的输入；只覆盖用例关心的位，其余取「单文件端点」的缺省。 */
async function uploadOf(overrides: Partial<FileUploadInput> = {}): Promise<StoredFileView> {
  const bytes = overrides.bytes ?? HELLO
  return await service.upload({
    name: 'hello.txt',
    directory: null,
    contentType: 'text/plain',
    contentLength: bytes.byteLength,
    contentSha256: await sha256Hex(bytes),
    keepOriginalName: false,
    publicAccess: true,
    bytes,
    userId: null,
    ...overrides,
  })
}

/** 抛出的平台错误的 `{kind, message}`；不是平台错误就当场炸。 */
async function platformFailureOf(run: Promise<unknown>): Promise<{ kind: string; message: string }> {
  const caught = await run.catch((error: unknown) => error)
  if (!isPlatformError(caught)) {
    throw new Error(`期待平台错误，实际是：${String(caught)}`)
  }
  return { kind: caught.kind, message: caught.message }
}

/** 抛出的业务码错误的 `{code, message}`。 */
async function businessFailureOf(run: Promise<unknown>): Promise<{ code: number; message: string }> {
  const caught = await run.catch((error: unknown) => error)
  if (!isBusinessError(caught)) {
    throw new Error(`期待业务码错误，实际是：${String(caught)}`)
  }
  return { code: caught.code, message: caught.message }
}

/** `infra_file` 的全部行（按 id 升序），用来断言「确实只写了一行」。 */
async function rows(): Promise<readonly Record<string, unknown>[]> {
  const result = await query(database.db, 'SELECT * FROM infra_file ORDER BY id')
  return result.rows
}

/** 对象存储里的全部键。 */
async function keys(): Promise<readonly string[]> {
  const result = await query<{ object_key: string }>(
    database.db,
    'SELECT object_key FROM platform_object_storage ORDER BY object_key',
  )
  return result.rows.map((row) => row.object_key)
}

/** 本地墙钟的 `yyyy/MM/dd`（`generatePath()` 用 `LocalDate.now()`，与迁移一致）。 */
function todayPath(): string {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}/${pad(now.getMonth() + 1)}/${pad(now.getDate())}`
}

describe('上传：落库的那一行', () => {
  test('不保留原名时路径是 `<yyyy/MM/dd>/<32 位十六进制><扩展名>`', async () => {
    const file = await uploadOf()
    // `f8.py` 实测：`probe/2026/11/24/5e1d…bin` —— 随机名是 uuid 去横线（32 位），
    // 扩展名取自原文件名。
    expect(file.path).toMatch(new RegExp(`^${todayPath()}/[0-9a-f]{32}\\.txt$`))
    // 19 位雪花编号：用字符串承载，`BigInt` 能读回来（写成 number 会在 2^53 之后丢精度）。
    expect(BigInt(file.id)).toBeGreaterThan(0n)
    expect(file.url).toBe(`/infra/file/content/${file.id}`)
    // `name` 是**补全扩展名之后的原始文件名**，随机名只出现在 `path` 的末段
    // （Kotlin `insertMetadata` 写的是 `name = fileName`、`path = generatePath(...)`）。
    expect(file.name).toBe('hello.txt')
    expect(file.type).toBe('text/plain')
    expect(file.size).toBe(5)
    expect(file.publicAccess).toBe(true)
    expect(file.contentSha256).toBe(HELLO_SHA256)
    // 时间列是 `yyyy-MM-dd HH:mm:ss` 的本地墙钟文本（不是 ISO，也不带 `Z`）。
    expect(file.createTime).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
    expect(file.updateTime).toBe(file.createTime)
  })

  test('匿名上传把 `creator` / `updater` 落成 NULL，登录落主体编号', async () => {
    const anonymous = await uploadOf()
    const signed = await uploadOf({ bytes: WORLD, userId: '42' })
    const result = await query<{ id: number | string; creator: unknown; updater: unknown }>(
      database.db,
      'SELECT id, creator, updater FROM infra_file ORDER BY id',
    )
    expect(result.rows).toHaveLength(2)
    // `f13.py` 实测：匿名上传的 creator / updater 都是 NULL。
    expect(result.rows[0]?.creator).toBeNull()
    expect(result.rows[0]?.updater).toBeNull()
    expect(String(result.rows[1]?.creator)).toBe('42')
    expect(String(result.rows[1]?.updater)).toBe('42')
    expect([anonymous.id, signed.id]).not.toEqual([signed.id, anonymous.id])
  })

  test('对象存储里的字节就是上传的字节，键是 `path`', async () => {
    const file = await uploadOf()
    expect(await keys()).toEqual([file.path])
    const stored = await query<{ content: Uint8Array; content_length: number }>(
      database.db,
      'SELECT content, content_length FROM platform_object_storage',
    )
    expect(new Uint8Array(stored.rows[0]?.content ?? new Uint8Array())).toEqual(HELLO)
    expect(stored.rows[0]?.content_length).toBe(5)
    expect(await storage.read(file.path)).toEqual(HELLO)
  })

  test('`contentType` 缺省时按扩展名猜；非法串原样落库（读侧再兜底）', async () => {
    const guessed = await uploadOf({ bytes: new TextEncoder().encode('a'), contentType: null })
    expect(guessed.type).toBe('text/plain')
    // 写侧不校验 MIME 合法性：JVM 侧 `resolveContentType()` 只做「显式 → 猜 → 兜底」，
    // 非法的串是到**读侧**（`storedContentTypeOf()`）才回落 `application/octet-stream`
    // （`f16.py` 实测 `not-a-mime` 的响应头）。
    const illegal = await uploadOf({
      bytes: new TextEncoder().encode('b'),
      contentType: 'not-a-mime',
    })
    expect(illegal.type).toBe('not-a-mime')
  })

  test('没有扩展名时按 MIME 补一个（`f16.py`：`no-ext` + `text/plain` → `no-ext.txt`）', async () => {
    const file = await uploadOf({ name: 'no-ext', keepOriginalName: true })
    expect(file.path).toBe(`${todayPath()}/no-ext.txt`)
  })

  test('目录归一：反斜杠、`.`、重复斜杠都折掉', async () => {
    const file = await uploadOf({ directory: ' a\\b//./c/ ' })
    // trim、反斜杠归一、`.` 与重复斜杠丢掉 —— 三件事都发生在 `normalizeDirectory()` 里。
    expect(file.path).toMatch(new RegExp(`^a/b/c/${todayPath()}/[0-9a-f]{32}\\.txt$`))
  })

  test('目录里出现 `..` 是 400，且**一行都没写**', async () => {
    // `f9.py` 实测 `directory=../etc` → 文件目录不能包含上级路径。
    expect(await platformFailureOf(uploadOf({ directory: '../etc' })))
      .toEqual({ kind: 'validation', message: '文件目录不能包含上级路径' })
    expect(await rows()).toHaveLength(0)
    expect(await keys()).toHaveLength(0)
  })
})

describe('上传：三条幂等判据（次序不能动）', () => {
  test('① 同内容 → 同一条记录，只落一行', async () => {
    const first = await uploadOf({ bytes: HELLO })
    const second = await uploadOf({ bytes: HELLO })
    // `f8.py` 实测：两次上传同一份内容回同一个 url。
    expect(second.id).toBe(first.id)
    expect(second.url).toBe(first.url)
    expect(await rows()).toHaveLength(1)
  })

  test('① 在 ② 之前：同内容不同文件名也是同一条记录（不会报「路径已存在」）', async () => {
    const first = await uploadOf({ name: 'a.txt', keepOriginalName: true })
    const second = await uploadOf({ name: 'b.txt', keepOriginalName: true })
    // 次序调换（先按 path 查）会让这一次变成 1001003000 —— 见 `file-application.ts` 第一节。
    expect(second.id).toBe(first.id)
    expect(second.name).toBe('a.txt')
    expect(await rows()).toHaveLength(1)
  })

  test('`public_access` 不同则不去重（唯一索引是 `(sha256, public_access)`）', async () => {
    const open = await uploadOf({ publicAccess: true })
    const secret = await uploadOf({ publicAccess: false })
    expect(secret.id).not.toBe(open.id)
    expect(await rows()).toHaveLength(2)
  })

  test('② 同名不同内容是 `1001003000 文件路径已存在`', async () => {
    await uploadOf({ name: 'a.txt', keepOriginalName: true, bytes: HELLO })
    expect(await businessFailureOf(uploadOf({
      name: 'a.txt',
      keepOriginalName: true,
      bytes: WORLD,
    }))).toEqual({ code: FILE_PATH_EXISTS, message: '文件路径已存在' })
    // 拒绝发生在事务之前：第二行没有落库，对象也没被覆盖。
    expect(await rows()).toHaveLength(1)
  })

  test('② 路径重放：老数据 `content_sha256` 是 NULL 时补上这一列，`update_time` 不动', async () => {
    const file = await uploadOf({ name: 'a.txt', keepOriginalName: true })
    // 造一条「该列是后来才加的」老数据：把 sha 清空、时间戳改成一个显眼的值。
    await query(
      database.db,
      "UPDATE infra_file SET content_sha256 = NULL, update_time = '2020-01-01 00:00:00'",
    )
    const replayed = await uploadOf({ name: 'a.txt', keepOriginalName: true })
    expect(replayed.id).toBe(file.id)
    expect(replayed.contentSha256).toBe(HELLO_SHA256)
    const [row] = await rows()
    expect(row?.content_sha256).toBe(HELLO_SHA256)
    // `updateContentSha256()` 只改那一列 —— 一次上传不该改这条记录的时间戳。
    expect(row?.update_time).toBe('2020-01-01 00:00:00')
  })

  test('② 老数据的对象字节与本次不同 → 仍是 `1001003000`', async () => {
    await uploadOf({ name: 'a.txt', keepOriginalName: true, bytes: HELLO })
    await query(database.db, 'UPDATE infra_file SET content_sha256 = NULL')
    expect(await businessFailureOf(uploadOf({
      name: 'a.txt',
      keepOriginalName: true,
      bytes: WORLD,
    }))).toEqual({ code: FILE_PATH_EXISTS, message: '文件路径已存在' })
  })

  test('③ 的入口判据：真撞唯一索引时 `classifyDbWriteFailureOf()` 认得出 conflict', async () => {
    // ③（并发重放）在单线程夹具里造不出来：它要求「① 没查到、② 没查到、然后在
    // INSERT 那一刻被别人抢先提交」。但这条分支的**入口判据**可以单独守：
    // 如果这个方言的冲突错误认不出来，③ 就会静默退化成「原样抛 500」，
    // 而表面症状与「并发确实罕见」一模一样。
    await uploadOf({ bytes: HELLO })
    const blocked = await query(
      database.db,
      'INSERT INTO infra_file (create_time, id, path, size, public_access, content_sha256)'
      + ' VALUES (?, ?, ?, ?, ?, ?)',
      ['2026-11-24 22:49:52', '999', 'dup.txt', 5, 1, HELLO_SHA256],
    ).catch((error: unknown) => error)
    expect(classifyDbWriteFailureOf(blocked)).toBe('conflict')
  })
})

describe('读：内容与公开性', () => {
  test('整段与闭区间都读得到，越界区间由调用方保证不传', async () => {
    const file = await uploadOf()
    expect(await service.readContent(file.id, true)).toEqual(HELLO)
    expect(await service.readContentRange(file.id, 1, 3, true)).toEqual(
      new TextEncoder().encode('ell'),
    )
  })

  test('行在、对象不在 → `1001003001 文件内容不存在`（与「文件不存在」不是同一句）', async () => {
    const file = await uploadOf()
    await query(database.db, 'DELETE FROM platform_object_storage')
    expect(await businessFailureOf(service.readContent(file.id, true)))
      .toEqual({ code: 1001003001, message: '文件内容不存在' })
  })

  test('id 不存在 → `1001003001 文件不存在`', async () => {
    expect(await businessFailureOf(service.find('123'))).toEqual({
      code: 1001003001, message: '文件不存在',
    })
  })

  test('`publicOnly` 命中 `public_access = 0` 的记录时当作不存在', async () => {
    const file = await uploadOf({ publicAccess: false })
    // `f16.py` 实测：`public_access=false` 的文件带令牌访问也是 `1001003001`。
    expect(await businessFailureOf(service.findContent(file.id, true)))
      .toEqual({ code: 1001003001, message: '文件不存在' })
    // 不判公开时照样读得到（`find` 不看这一列）。
    expect((await service.findContent(file.id, false)).id).toBe(file.id)
  })
})

describe('删除是物理删', () => {
  test('行与对象一起没了，第二次删是 `1001003001`', async () => {
    const file = await uploadOf()
    expect(await service.delete(file.id)).toBe(true)
    expect(await rows()).toHaveLength(0)
    expect(await keys()).toHaveLength(0)
    // `f8.py` 实测：再删同一条回 1001003001。
    expect(await businessFailureOf(service.delete(file.id))).toEqual({
      code: 1001003001, message: '文件不存在',
    })
  })

  test('对象已经丢了也能删掉那一行（否则那条元数据永远删不掉）', async () => {
    const file = await uploadOf()
    await query(database.db, 'DELETE FROM platform_object_storage')
    expect(await service.delete(file.id)).toBe(true)
    expect(await rows()).toHaveLength(0)
  })
})
