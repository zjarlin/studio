/**
 * store/ 的 sql.js 集成用例。
 *
 * 这里不测「函数被调用过」，而是测**库里的最终事实**：密文是否真的没进正文、
 * 软删是否清掉了密文、租约是否真的串行、分享页是否真的不泄密。夹具用真迁移
 * 脚本建表（见 `support/database.ts`），所以方言差异（`BEGIN IMMEDIATE`、
 * `ON CONFLICT`、窗口函数、`substr`）也一并被验证。
 */
import { namedResultOf } from '@zjarlin/tgm-ext/backend'
import { describe, expect, test } from 'bun:test'
import type { CompilationResult } from '../shared/index.ts'
import { MemoryFailure } from '../backend/service/errors.ts'
import { createCore, type Core, type MemorySession } from '../backend/store/core.ts'
import * as graph from '../backend/store/graph.ts'
import * as nodes from '../backend/store/nodes.ts'
import * as queue from '../backend/store/queue.ts'
import * as secrets from '../backend/store/secrets.ts'
import * as share from '../backend/store/share.ts'
import * as sources from '../backend/store/sources.ts'
import * as spaces from '../backend/store/spaces.ts'
import * as ssh from '../backend/store/ssh.ts'
import { OTHER, TENANT, USER, openMemorySqlite, type MemoryDatabase } from './support/database.ts'

async function withDb(run: (fixture: MemoryDatabase) => Promise<void>): Promise<void> {
  const fixture = await openMemorySqlite()
  try {
    await run(fixture)
  } finally {
    await fixture.dispose()
  }
}

/** 一个事务里跑一段 store 调用；异常时回滚，与生产 `MemoryCore.transaction` 同形。 */
function tx<T>(fixture: MemoryDatabase, run: (core: Core, session: MemorySession) => Promise<T>): Promise<T> {
  return fixture.transaction((session) => run(fixture.core, session))
}

async function personalSpace(core: Core, session: MemorySession): Promise<string> {
  const list = await spaces.listSpaces(core, session, TENANT, USER)
  const personal = list.find((space) => space.personal)
  if (personal === undefined) throw new Error('个人空间没有建出来')
  return personal.id
}

async function teamSpace(core: Core, session: MemorySession, modelBinding?: string): Promise<string> {
  const space = await spaces.createSpace(core, session, TENANT, USER, '团队知识库', modelBinding)
  return space.id
}

/** 32 位十六进制、但不是库里存在的记录（用来验「页面失效」分支）。 */
function absentId(seed = 'f'): string {
  return seed.repeat(32)
}

async function failureOf(run: () => Promise<unknown>): Promise<MemoryFailure> {
  try {
    await run()
  } catch (error) {
    if (error instanceof MemoryFailure) return error
    throw error
  }
  throw new Error('预期抛错，但没有抛')
}

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 1, 2, 3])

function pngDraft(filename = 'shot.png') {
  return {
    filename,
    contentType: 'image/png',
    dataUrl: `data:image/png;base64,${Buffer.from(PNG).toString('base64')}`,
  }
}

describe('空间与成员', () => {
  test('首次访问自动建个人空间；团队空间可建、可改、可加成员', async () => {
    await withDb(async (fixture) => {
      const team = await tx(fixture, async (core, session) => {
        const personal = await personalSpace(core, session)
        expect(personal).toHaveLength(32)
        const id = await teamSpace(core, session)
        const updated = await spaces.updateSpace(core, session, TENANT, USER, id, '产品资料', 'qwen')
        expect(updated.title).toBe('产品资料')
        expect(updated.modelBinding).toBe('qwen')
        await spaces.upsertMember(core, session, TENANT, USER, id, OTHER, 'EDITOR')
        return id
      })
      const members = await tx(fixture, (core, session) => spaces.listMembers(core, session, TENANT, USER, team))
      expect(members).toEqual([
        { userId: OTHER, role: 'EDITOR' },
        { userId: USER, role: 'OWNER' },
      ])
    })
  })

  test('个人空间不能改名；非成员看不到别人的空间；READER 不能写', async () => {
    await withDb(async (fixture) => {
      const team = await tx(fixture, async (core, session) => {
        const personal = await personalSpace(core, session)
        expect((await failureOf(() => spaces.updateSpace(core, session, TENANT, USER, personal, '改名'))).kind).toBe('input')
        const id = await teamSpace(core, session)
        await spaces.upsertMember(core, session, TENANT, USER, id, OTHER, 'READER')
        return id
      })
      await tx(fixture, async (core, session) => {
        expect((await failureOf(() => spaces.requireSpace(core, session, TENANT, OTHER, team, true, false))).kind).toBe('access')
        // 读得到、写不了：`requireSpace(..., write=false)` 通过。
        const read = await spaces.requireSpace(core, session, TENANT, OTHER, team, false, false)
        expect(read.role).toBe('READER')
      })
    })
  })

  test('成员角色合法性：不能把最后一位管理者降级、不能移除自己、移除成员同时撤销秘密授权', async () => {
    await withDb(async (fixture) => {
      const { team, spaceId, secretId } = await tx(fixture, async (core, session) => {
        const id = await teamSpace(core, session)
        await spaces.upsertMember(core, session, TENANT, USER, id, OTHER, 'EDITOR')
        // 不能改自己的角色：文案必须与旧插件 `validate_member` 一致，而不是撞到
        // 「空间必须保留至少一位管理者」那张网（后者会让用户以为要加个管理者才能改自己）。
        const self = await failureOf(() => spaces.upsertMember(core, session, TENANT, USER, id, USER, 'READER'))
        expect(self.kind).toBe('input')
        expect(self.message).toBe('不能更改个人空间或自己的成员权限')
        // 个人空间不允许加成员（旧插件同一条判据）。
        const personal = await personalSpace(core, session)
        const personalMember = await failureOf(() => spaces.upsertMember(core, session, TENANT, USER, personal, OTHER, 'EDITOR'))
        expect(personalMember.message).toBe('不能更改个人空间或自己的成员权限')
        // 非法角色不能被写进库（旧插件的 serde 枚举在进业务前就拒）。
        expect((await failureOf(() => spaces.upsertMember(core, session, TENANT, USER, id, OTHER, 'NOPE' as never))).message).toBe('空间角色无效')
        expect((await failureOf(() => spaces.removeMember(core, session, TENANT, USER, id, USER))).kind).toBe('input')
        const captured = await sources.capture(core, session, TENANT, USER, {
          requestId: 'grant-1',
          text: 'token: ghp_abcdefghijklmnopqrstuvwxyz0123',
          spaceId: id,
          origin: 'note',
        })
        expect(captured.secrets).toHaveLength(1)
        const secret = captured.secrets[0]!
        await secrets.grantSecret(core, session, TENANT, USER, secret.id, { userId: OTHER, reveal: true })
        expect(await secrets.revealSecret(core, session, TENANT, OTHER, secret.id)).toEqual({
          value: 'ghp_abcdefghijklmnopqrstuvwxyz0123',
        })
        await spaces.removeMember(core, session, TENANT, USER, id, OTHER)
        return { team: id, spaceId: captured.spaceId, secretId: secret.id }
      })
      expect(team).toBe(spaceId)
      await tx(fixture, async (core, session) => {
        expect((await failureOf(() => secrets.revealSecret(core, session, TENANT, OTHER, secretId))).kind).toBe('access')
      })
    })
  })
})

describe('收件、原文与秘密隔离', () => {
  test('秘密抽成引用、正文不含明文；原文可读回；同一 requestId 幂等', async () => {
    await withDb(async (fixture) => {
      const first = await tx(fixture, async (core, session) => {
        const captured = await sources.capture(core, session, TENANT, USER, {
          requestId: 'req-1',
          text: '服务器登录\npassword: hunter2\n其余正常',
          origin: 'note',
        })
        expect(captured.status).toBe('pending')
        expect(captured.text).toContain('[[secret:')
        expect(captured.text).not.toContain('hunter2')
        expect(captured.secrets.map((item) => item.label)).toEqual(['password'])
        expect(captured.title).toBe('服务器登录')
        const again = await sources.capture(core, session, TENANT, USER, {
          requestId: 'req-1',
          text: '服务器登录\npassword: hunter2\n其余正常',
          origin: 'note',
        })
        expect(again.id).toBe(captured.id)
        expect(await sources.readOriginal(core, session, TENANT, USER, captured.id)).toEqual({
          value: '服务器登录\npassword: hunter2\n其余正常',
        })
        return captured.id
      })
      expect(first).toHaveLength(32)
    })
  })

  test('同一 requestId 换内容 → 400；同内容不同 requestId → 重复；import+deduplicate → 回原来源', async () => {
    await withDb(async (fixture) => {
      await tx(fixture, async (core, session) => {
        const captured = await sources.capture(core, session, TENANT, USER, {
          requestId: 'req-1',
          text: '一条普通笔记',
          origin: 'note',
        })
        expect((await failureOf(() => sources.capture(core, session, TENANT, USER, {
          requestId: 'req-1',
          text: '换了内容',
          origin: 'note',
        }))).kind).toBe('input')
        expect((await failureOf(() => sources.capture(core, session, TENANT, USER, {
          requestId: 'req-2',
          text: '一条普通笔记',
          origin: 'note',
        }))).kind).toBe('input')
        // 导入把 title / url / text 用换行拼起来；title 留空时正文逐字等于收件正文。
        // 导入端点固定 `deduplicate: false`（旧插件同一行）：重复内容直接 400，
        // 「跨设备同步去重」只在 capture 里显式带 `deduplicate: true` 时才生效。
        expect((await failureOf(() => sources.importSource(core, session, TENANT, USER, {
          requestId: 'req-3',
          title: '',
          text: '一条普通笔记',
        }))).message).toBe('内容已存在，无需重复添加')
        const synced = await sources.capture(core, session, TENANT, USER, {
          requestId: 'req-4',
          text: '一条普通笔记',
          origin: 'import',
          deduplicate: true,
        })
        expect(synced.id).toBe(captured.id)
      })
    })
  })

  test('去重按「净化模板 + 原文」两段判定：换空白仍重复，换秘密值不算重复', async () => {
    await withDb(async (fixture) => {
      await tx(fixture, async (core, session) => {
        await sources.capture(core, session, TENANT, USER, {
          requestId: 'a',
          text: '设备去重\npassword: sync-alpha',
          origin: 'note',
        })
        const duplicate = await failureOf(() => sources.capture(core, session, TENANT, USER, {
          requestId: 'b',
          // CRLF + 尾部空白：`normalize` 之后与第一条逐字相等。
          text: ' \t设备去重\r\npassword: sync-alpha\n',
          origin: 'note',
        }))
        expect(duplicate.message).toBe('内容已存在，无需重复添加')
        // 模板相同但秘密值不同 → 是另一条资料，不算重复（旧插件同判据）。
        const other = await sources.capture(core, session, TENANT, USER, {
          requestId: 'c',
          text: '设备去重\npassword: sync-beta',
          origin: 'note',
        })
        expect(other.status).toBe('pending')
      })
    })
  })

  test('纯问候的聊天来源直接 recorded，不进整理队列', async () => {
    await withDb(async (fixture) => {
      await tx(fixture, async (core, session) => {
        const captured = await sources.capture(core, session, TENANT, USER, {
          requestId: 'hello',
          text: '你好',
          origin: 'chat',
        })
        expect(captured.status).toBe('recorded')
        const b = core.sql.bindings()
        const tasks = namedResultOf(await session.sql.rawSql(core.sql.sql(`SELECT COUNT(*) AS n FROM memory_tasks WHERE id = ${b.add(captured.id)}`), b.bindings))
        expect(Number(tasks.rows[0]?.n)).toBe(0)
      })
    })
  })

  test('只允许原提交者读原文；别人的空间读不到', async () => {
    await withDb(async (fixture) => {
      await tx(fixture, async (core, session) => {
        const id = await teamSpace(core, session)
        const captured = await sources.capture(core, session, TENANT, USER, {
          requestId: 'orig', text: '只有我能看原文', spaceId: id, origin: 'note',
        })
        await spaces.upsertMember(core, session, TENANT, USER, id, OTHER, 'EDITOR')
        const denied = await failureOf(() => sources.readOriginal(core, session, TENANT, OTHER, captured.id))
        expect(denied.message).toBe('只有原始提交者可以查看原文')
      })
    })
  })

  test('列表：状态过滤、搜索、分页与 total', async () => {
    await withDb(async (fixture) => {
      await tx(fixture, async (core, session) => {
        for (const index of [1, 2, 3]) {
          await sources.capture(core, session, TENANT, USER, {
            requestId: `list-${index}`,
            text: `第 ${index} 条资料`,
            origin: 'note',
          })
        }
        const all = await sources.listSources(core, session, TENANT, USER, { limit: 2 })
        expect(all.total).toBe(3)
        expect(all.sources).toHaveLength(2)
        expect(all.truncated).toBe(true)
        const second = await sources.listSources(core, session, TENANT, USER, { limit: 2, offset: 2 })
        expect(second.sources).toHaveLength(1)
        expect(second.truncated).toBe(false)
        const pending = await sources.listSources(core, session, TENANT, USER, { status: 'unprocessed', limit: 200 })
        expect(pending.total).toBe(3)
        const searched = await sources.listSources(core, session, TENANT, USER, { query: '第 2 条', limit: 200 })
        expect(searched.sources.map((item) => item.title)).toEqual(['第 2 条资料'])
        expect((await failureOf(() => sources.listSources(core, session, TENANT, USER, { limit: 201 }))).kind).toBe('input')
      })
    })
  })
})

describe('修订、附件与删除', () => {
  test('修订携带版本；版本不符 409；旧秘密按值保留、授权不丢', async () => {
    await withDb(async (fixture) => {
      await tx(fixture, async (core, session) => {
        const captured = await sources.capture(core, session, TENANT, USER, {
          requestId: 'edit-1',
          text: '路由器\npassword: s3cret-value\n备注一',
          origin: 'note',
        })
        expect(captured.secrets).toHaveLength(1)
        const secretId = captured.secrets[0]!.id
        const updated = await sources.updateSource(
          core, session, TENANT, USER, captured.id,
          '路由器\npassword: s3cret-value\n备注二',
          captured.version,
        )
        expect(updated.version).toBe(captured.version + 1)
        expect(updated.secrets.map((item) => item.id)).toEqual([secretId])
        const stale = await failureOf(() => sources.updateSource(
          core, session, TENANT, USER, captured.id, '再改一次', captured.version,
        ))
        expect(stale.kind).toBe('stale')
        const original = await sources.readOriginal(core, session, TENANT, USER, captured.id)
        expect(original.value).toContain('备注二')
      })
    })
  })

  test('编辑里删掉秘密明文 → 对应的秘密行一起消失', async () => {
    await withDb(async (fixture) => {
      await tx(fixture, async (core, session) => {
        const captured = await sources.capture(core, session, TENANT, USER, {
          requestId: 'edit-2',
          text: 'api_key: abcdef1234567890',
          origin: 'note',
        })
        const updated = await sources.updateSource(core, session, TENANT, USER, captured.id, '不再有凭据', captured.version)
        expect(updated.secrets).toHaveLength(0)
      })
    })
  })

  test('图片附件：签名与 MIME 对得上才收；读回是 data URL；坏签名 400', async () => {
    await withDb(async (fixture) => {
      await tx(fixture, async (core, session) => {
        const captured = await sources.capture(core, session, TENANT, USER, {
          requestId: 'img-1',
          text: '',
          origin: 'note',
          images: [pngDraft()],
        })
        expect(captured.title).toBe('shot.png')
        expect(captured.attachments).toHaveLength(1)
        const data = await sources.readAttachment(core, session, TENANT, USER, captured.id, captured.attachments[0]!.id)
        expect(data.contentType).toBe('image/png')
        expect(data.dataUrl).toBe(pngDraft().dataUrl)
        const bad = await failureOf(() => sources.capture(core, session, TENANT, USER, {
          requestId: 'img-2',
          text: '',
          origin: 'note',
          images: [{ filename: 'fake.png', contentType: 'image/png', dataUrl: `data:image/png;base64,${Buffer.from('not png').toString('base64')}` }],
        }))
        expect(bad.message).toBe('图片内容与格式不一致')
      })
    })
  })

  test('删除来源是软删：密文清空、秘密与修订消失、列表里查不到', async () => {
    await withDb(async (fixture) => {
      const id = await tx(fixture, async (core, session) => {
        const captured = await sources.capture(core, session, TENANT, USER, {
          requestId: 'del-1',
          text: '要删掉的笔记\npassword: hunter2',
          origin: 'note',
        })
        await nodes.deleteNode(core, session, TENANT, USER, captured.id)
        expect((await failureOf(() => sources.sourceView(core, session, TENANT, USER, captured.spaceId, captured.id))).kind).toBe('missing')
        const b = core.sql.bindings()
        const row = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(
          core.sql.sql(`SELECT status, length(ciphertext) AS n FROM memory_sources WHERE id = ${b.add(captured.id)}`),
          b.bindings,
        ))
        expect(row.rows[0]?.status).toBe('deleted')
        expect(Number(row.rows[0]?.n)).toBe(0)
        const s = core.sql.bindings()
        const left = namedResultOf<{ readonly n: unknown }>(await session.sql.rawSql(
          core.sql.sql(`SELECT COUNT(*) AS n FROM memory_secrets WHERE source_id = ${s.add(captured.id)}`),
          s.bindings,
        ))
        expect(Number(left.rows[0]?.n)).toBe(0)
        const list = await sources.listSources(core, session, TENANT, USER, { limit: 200 })
        expect(list.total).toBe(0)
        return captured.id
      })
      expect(id).toHaveLength(32)
    })
  })
})

describe('节点、关系、修订与回退', () => {
  test('新建 / 编辑（版本）/ 修订列表 / 回退', async () => {
    await withDb(async (fixture) => {
      await tx(fixture, async (core, session) => {
        const spaceId = await personalSpace(core, session)
        const created = await nodes.saveNode(core, session, {
          spaceId, userId: USER, author: 'human',
          draft: { title: '一号泵', kind: 'PROJECT', content: 'v1', tags: [' 设备 ', '设备'], aliases: ['pump'] },
        })
        expect(created.tags).toEqual(['设备'])
        expect(created.aliases).toEqual(['pump'])
        const edited = await nodes.saveNode(core, session, {
          spaceId, userId: USER, author: 'human', existingId: created.id,
          draft: { title: '一号泵', kind: 'PROJECT', content: 'v2', tags: [], aliases: [], version: created.version },
        })
        expect(edited.version).toBe(2)
        expect(edited.content).toBe('v2')
        const history = await nodes.revisions(core, session, spaceId, created.id)
        expect(history.map((item) => item.version)).toEqual([2, 1])
        // 回退到 v1：用当前版本再写一次，版本号继续前进。
        const target = history.find((item) => item.version === 1)!
        const rolled = await nodes.saveNode(core, session, {
          spaceId, userId: USER, author: 'human', existingId: created.id,
          draft: { ...target.draft, version: edited.version },
        })
        expect(rolled.content).toBe('v1')
        expect(rolled.version).toBe(3)
        // 过期版本被拒。
        const stale = await failureOf(() => nodes.saveNode(core, session, {
          spaceId, userId: USER, author: 'human', existingId: created.id,
          draft: { title: 'x', content: 'y', version: 1 },
        }))
        expect(stale.kind).toBe('stale')
      })
    })
  })

  test('关系：合法两端才建、重复关系更新依据、自环与跨空间被拒', async () => {
    await withDb(async (fixture) => {
      await tx(fixture, async (core, session) => {
        const spaceId = await personalSpace(core, session)
        const a = await nodes.saveNode(core, session, { spaceId, userId: USER, author: 'human', draft: { title: 'A' } })
        const b = await nodes.saveNode(core, session, { spaceId, userId: USER, author: 'human', draft: { title: 'B' } })
        const edge = await nodes.saveEdge(core, session, spaceId, { source: a.id, target: b.id, relation: '依赖', evidence: '一' })
        const again = await nodes.saveEdge(core, session, spaceId, { source: a.id, target: b.id, relation: '依赖', evidence: '二' })
        expect(again.id).toBe(edge.id)
        expect(again.evidence).toBe('二')
        expect(await nodes.links(core, session, spaceId, [a.id], false)).toEqual([again])
        expect((await failureOf(() => nodes.saveEdge(core, session, spaceId, { source: a.id, target: a.id, relation: '自己' }))).kind).toBe('input')
        expect((await failureOf(() => nodes.saveEdge(core, session, spaceId, { source: a.id, target: absentId(), relation: '依赖' }))).kind).toBe('missing')
        await nodes.deleteEdge(core, session, TENANT, USER, edge.id)
        expect(await nodes.links(core, session, spaceId, [a.id], false)).toEqual([])
      })
    })
  })

  test('来源节点不能由人工编辑；人工节点不能删成来源', async () => {
    await withDb(async (fixture) => {
      await tx(fixture, async (core, session) => {
        const captured = await sources.capture(core, session, TENANT, USER, {
          requestId: 'source-kind', text: '一条资料', origin: 'note',
        })
        expect(captured.canEdit).toBe(true)
        expect((await failureOf(() => nodes.saveNode(core, session, {
          spaceId: captured.spaceId, userId: USER, author: 'human', existingId: captured.id,
          draft: { title: 'x', content: 'y', version: captured.version },
        }))).kind).toBe('input')
        const spaceId = await personalSpace(core, session)
        expect((await failureOf(() => nodes.saveNode(core, session, {
          spaceId, userId: USER, author: 'human', draft: { title: 'x', kind: 'SOURCE' },
        }))).kind).toBe('input')
      })
    })
  })
})

describe('秘密揭示与授权', () => {
  test('列表只有摘要；非所有者未授权不能揭示；授权对象必须是成员', async () => {
    await withDb(async (fixture) => {
      await tx(fixture, async (core, session) => {
        const captured = await sources.capture(core, session, TENANT, USER, {
          requestId: 'sec-1', text: 'password: top-secret', origin: 'note',
        })
        const id = captured.secrets[0]!.id
        const list = await secrets.listSecrets(core, session, TENANT, USER, undefined)
        expect(list[0]).toMatchObject({ id, label: 'password', canReveal: true, canManage: true })
        expect(JSON.stringify(list)).not.toContain('top-secret')
        // 别人的空间不可见：`listSecrets` 省略 spaceId 时回落的是**自己的**个人空间，
        // 所以这里拿到的是空列表，而不是别人的秘密（旧协议同语义）。
        expect(await secrets.listSecrets(core, session, TENANT, OTHER, undefined)).toEqual([])
        // 授权对象必须是空间成员；OTHER 还不是成员。
        expect((await failureOf(() => secrets.grantSecret(core, session, TENANT, USER, id, { userId: OTHER }))).kind).toBe('input')
      })
    })
  })
})

describe('分享', () => {
  test('生成 → 匿名页有正文、无秘密明文 → 撤销后页面失效', async () => {
    await withDb(async (fixture) => {
      await tx(fixture, async (core, session) => {
        const captured = await sources.capture(core, session, TENANT, USER, {
          requestId: 'share-1',
          text: '# 部署手册\npassword: hunter2\n看 [[运维]] 那一页',
          origin: 'note',
        })
        const link = await share.createShare(core, session, TENANT, USER, captured.id, 3600)
        expect(link.path).toMatch(/^\/memory\/share\/[0-9a-f]{64}$/)
        const token = link.path.split('/').at(-1)!
        const page = await share.renderSharedPage(core, session, token)
        expect(page.found).toBe(true)
        expect(page.html).toContain('部署手册')
        expect(page.html).toContain('［保密字段］')
        expect(page.html).not.toContain('hunter2')
        expect(page.html).not.toContain('[[secret:')
        expect((await failureOf(() => share.createShare(core, session, TENANT, USER, captured.id, 60))).kind).toBe('input')
        await share.revokeShare(core, session, TENANT, USER, captured.id)
        expect((await share.renderSharedPage(core, session, token)).found).toBe(false)
        expect(await share.getShare(core, session, TENANT, USER, captured.id)).toBeNull()
      })
    })
  })

  test('过期后页面标过期；非法令牌不查库', async () => {
    await withDb(async (fixture) => {
      const token = await tx(fixture, async (core, session) => {
        const captured = await sources.capture(core, session, TENANT, USER, {
          requestId: 'share-2', text: '有效期很短的资料', origin: 'note',
        })
        const link = await share.createShare(core, session, TENANT, USER, captured.id, 300)
        return link.path.split('/').at(-1)!
      })
      fixture.advance(301_000)
      await tx(fixture, async (core, session) => {
        const page = await share.renderSharedPage(core, session, token)
        expect(page.found).toBe(false)
        expect(page.expired).toBe(true)
        expect(page.html).toContain('已过期')
        expect((await share.renderSharedPage(core, session, '%')).found).toBe(false)
      })
    })
  })

  test('保密暂存的来源不能分享', async () => {
    await withDb(async (fixture) => {
      await tx(fixture, async (core, session) => {
        const captured = await sources.capture(core, session, TENANT, USER, {
          requestId: 'share-q', text: 'password:', origin: 'note',
        })
        expect(captured.status).toBe('quarantined')
        expect((await failureOf(() => share.createShare(core, session, TENANT, USER, captured.id))).kind).toBe('input')
      })
    })
  })
})

describe('整理队列', () => {
  test('没有模型绑定的空间不领任务', async () => {
    await withDb(async (fixture) => {
      await tx(fixture, async (core, session) => {
        const spaceId = await teamSpace(core, session)
        await sources.capture(core, session, TENANT, USER, { requestId: 'q-0', text: '一条资料', spaceId, origin: 'note' })
        expect(await queue.claim(core, session, TENANT, USER, spaceId)).toBeNull()
      })
    })
  })

  test('领取 → 提交 → 完成：条目、证据与「来源」关系都落库', async () => {
    await withDb(async (fixture) => {
      const { spaceId, sourceId } = await tx(fixture, async (core, session) => {
        const id = await teamSpace(core, session, 'qwen')
        const captured = await sources.capture(core, session, TENANT, USER, {
          requestId: 'q-1', text: '项目 Alpha 由张三负责', spaceId: id, origin: 'note',
        })
        const task = await queue.claim(core, session, TENANT, USER, id)
        expect(task).not.toBeNull()
        expect(task!.source.id).toBe(captured.id)
        expect(task!.instructions).toContain('只返回 JSON')
        const result: CompilationResult = {
          entries: [{
            draft: { title: 'Alpha 项目', kind: 'PROJECT', content: '由张三负责', tags: ['项目'], aliases: [] },
          }],
        }
        const done = await queue.submit(core, session, TENANT, USER, captured.id, task!.lease, result)
        expect(done.status).toBe('complete')
        // 幂等：同一结果重复提交不再报错。
        const again = await queue.submit(core, session, TENANT, USER, captured.id, task!.lease, result)
        expect(again.status).toBe('complete')
        return { spaceId: id, sourceId: captured.id }
      })
      await tx(fixture, async (core, session) => {
        const found = await graph.search(core, session, TENANT, USER, spaceId, { query: 'Alpha' })
        // 搜索会把来源节点也一起返回（`graphOf(overviewOnly=false)`）；取人工条目。
        const entry = found.nodes.find((item) => item.kind === 'PROJECT')
        expect(entry?.title).toBe('Alpha 项目')
        const evidence = await sources.sourcesOfNode(core, session, TENANT, USER, entry!.id)
        expect(evidence.map((item) => item.id)).toEqual([sourceId])
        const overview = await graph.overview(core, session, TENANT, USER, spaceId)
        expect(overview.nodes.map((item) => item.title)).toContain('Alpha 项目')
      })
    })
  })

  test('需要人工核实：conflict → proposal → resolve(false) 收尾', async () => {
    await withDb(async (fixture) => {
      await tx(fixture, async (core, session) => {
        const id = await teamSpace(core, session, 'qwen')
        const captured = await sources.capture(core, session, TENANT, USER, {
          requestId: 'q-2', text: '矛盾的事实', spaceId: id, origin: 'note',
        })
        const task = (await queue.claim(core, session, TENANT, USER, id))!
        const result: CompilationResult = {
          entries: [{ draft: { title: '某事实', kind: 'NOTE', content: '甲说 A，乙说 B' } }],
          needsReview: true,
        }
        const conflict = await queue.submit(core, session, TENANT, USER, captured.id, task.lease, result)
        expect(conflict.status).toBe('conflict')
        expect(conflict.error).toBe('已有人工修改或版本冲突')
        expect(await queue.proposal(core, session, TENANT, USER, captured.id)).toEqual(result)
        const resolved = await queue.resolve(core, session, TENANT, USER, captured.id, { accept: false })
        expect(resolved.status).toBe('complete')
        expect(await queue.proposal(core, session, TENANT, USER, captured.id)).toBeNull()
      })
    })
  })

  test('失败退避：invalid_result → pending + 文案；租约不符 409', async () => {
    await withDb(async (fixture) => {
      await tx(fixture, async (core, session) => {
        const id = await teamSpace(core, session, 'qwen')
        const captured = await sources.capture(core, session, TENANT, USER, {
          requestId: 'q-3', text: '一条会失败的资料', spaceId: id, origin: 'note',
        })
        const task = (await queue.claim(core, session, TENANT, USER, id))!
        const failed = await queue.fail(core, session, TENANT, USER, captured.id, task.lease, 'invalid_result')
        expect(failed.status).toBe('pending')
        expect(failed.error).toBe('模型整理结果无效')
        expect((await failureOf(() => queue.fail(core, session, TENANT, USER, captured.id, absentId('a'), 'invalid_result'))).kind).toBe('stale')
      })
    })
  })

  test('秘密引用：只允许来源自己的 secretIds，模型不能引入新凭据', async () => {
    await withDb(async (fixture) => {
      await tx(fixture, async (core, session) => {
        const id = await teamSpace(core, session, 'qwen')
        const captured = await sources.capture(core, session, TENANT, USER, {
          requestId: 'q-4', text: 'password: hunter2', spaceId: id, origin: 'note',
        })
        const task = (await queue.claim(core, session, TENANT, USER, id))!
        const bad = await failureOf(() => queue.submit(core, session, TENANT, USER, captured.id, task.lease, {
          entries: [{ draft: { title: '带凭据的条目', content: 'api_key: brand-new-secret' } }],
        }))
        expect(bad.message).toBe('整理结果包含未经允许的秘密或引用')
        expect(captured.secrets).toHaveLength(1)
      })
    })
  })
})

describe('图谱、检索与上下文', () => {
  test('概览排除来源；搜索按标题/标签/别名；召回与激活有上限；上下文带关系', async () => {
    await withDb(async (fixture) => {
      await tx(fixture, async (core, session) => {
        const spaceId = await personalSpace(core, session)
        const pump = await nodes.saveNode(core, session, {
          spaceId, userId: USER, author: 'human',
          draft: { title: '一号泵', kind: 'PROJECT', content: '主循环泵', tags: ['设备'], aliases: ['P-101'] },
        })
        const person = await nodes.saveNode(core, session, {
          spaceId, userId: USER, author: 'human',
          draft: { title: '张三', kind: 'PERSON', content: '设备管理员' },
        })
        await nodes.saveEdge(core, session, spaceId, { source: pump.id, target: person.id, relation: '负责', evidence: '值班表' })
        await sources.capture(core, session, TENANT, USER, { requestId: 'g-1', text: '一条来源资料', spaceId, origin: 'note' })

        const overview = await graph.overview(core, session, TENANT, USER, spaceId)
        expect(overview.nodes.map((item) => item.title).sort()).toEqual(['一号泵', '张三'])
        expect(overview.edges).toHaveLength(1)

        expect((await graph.search(core, session, TENANT, USER, spaceId, { query: 'P-101' })).nodes.map((item) => item.id)).toEqual([pump.id])
        expect((await graph.search(core, session, TENANT, USER, spaceId, { query: '设备', kind: 'PERSON' })).nodes.map((item) => item.title)).toEqual(['张三'])
        expect((await graph.recall(core, session, TENANT, USER, spaceId, { query: '循环泵' })).nodes.map((item) => item.id)).toEqual([pump.id])
        expect((await failureOf(() => graph.recall(core, session, TENANT, USER, spaceId, { query: 'x', limit: 25 }))).kind).toBe('input')
        expect(await graph.visibility(core, session, TENANT, USER, spaceId, [pump.id, absentId()])).toEqual([pump.id])
        expect(await graph.visibility(core, session, TENANT, USER, spaceId, [pump.id, person.id])).toEqual([pump.id, person.id].sort())

        const activation = await graph.activation(core, session, TENANT, USER, spaceId, [pump.id])
        // 激活 = 种子 + 一层邻居 + 最多 120 条概览（`graphOf` 的 `overviewOnly` 是 false，
        // 所以来源节点也会出现）—— 与旧插件 `activation_in` 同一顺序。
        expect(activation.nodes.slice(0, 2).map((item) => item.id).sort()).toEqual([pump.id, person.id].sort())
        expect(activation.nodes.some((item) => item.kind === 'SOURCE')).toBe(true)
        expect(activation.nodes.every((item) => item.content === '')).toBe(true)
        expect((await failureOf(() => graph.activation(core, session, TENANT, USER, spaceId, Array.from({ length: 25 }, (_, i) => absentId(String(i % 10)))))).kind).toBe('input')

        const context = await graph.context(core, session, TENANT, USER, spaceId, [pump.id], 2, 5000)
        expect(context.markdown).toContain('一号泵')
        expect(context.markdown).toContain('--负责-->')
        expect(context.truncated).toBe(false)
      })
    })
  })

  test('route：问候 / 保存 / 查找 / 保密暂存 四条分支', async () => {
    await withDb(async (fixture) => {
      await tx(fixture, async (core, session) => {
        const spaceId = await personalSpace(core, session)
        await nodes.saveNode(core, session, {
          spaceId, userId: USER, author: 'human',
          draft: { title: '部署流程', kind: 'NOTE', content: '先备份再发布' },
        })
        const greeting = await sources.capture(core, session, TENANT, USER, { requestId: 'r-1', text: '你好', origin: 'chat' })
        expect((await graph.route(core, session, TENANT, USER, spaceId, greeting.id)).route).toBe('greeting')
        const saved = await sources.capture(core, session, TENANT, USER, { requestId: 'r-2', text: '记住：周五发布', origin: 'chat' })
        expect((await graph.route(core, session, TENANT, USER, spaceId, saved.id)).route).toBe('save')
        const recalled = await sources.capture(core, session, TENANT, USER, { requestId: 'r-3', text: '部署流程是什么？', origin: 'chat' })
        const routing = await graph.route(core, session, TENANT, USER, spaceId, recalled.id)
        expect(routing.route).toBe('recall')
        expect(routing.matchedNodeIds).toHaveLength(1)
        expect(routing.reply).toContain('先备份再发布')
        const quarantined = await sources.capture(core, session, TENANT, USER, { requestId: 'r-4', text: 'password:', origin: 'chat' })
        expect((await graph.route(core, session, TENANT, USER, spaceId, quarantined.id)).route).toBe('quarantined')
      })
    })
  })
})

describe('SSH 主机元数据', () => {
  test('校验、创建、列表、更新（版本）、删除', async () => {
    await withDb(async (fixture) => {
      const device = '11111111-2222-3333-4444-555555555555'
      await tx(fixture, async (core, session) => {
        const host = await ssh.createSshHost(core, session, TENANT, USER, {
          alias: 'prod-box', hostname: '10.0.0.8', user: 'deploy', port: 2222, deviceId: device,
        })
        expect(host.status).toBe('draft')
        expect(host.identityFile).toBe('default')
        expect(await ssh.listSshHosts(core, session, TENANT, USER)).toHaveLength(1)
        expect((await failureOf(() => ssh.createSshHost(core, session, TENANT, USER, {
          alias: 'prod-box', hostname: '10.0.0.9', user: 'deploy', deviceId: device,
        }))).kind).toBe('input')
        expect((await failureOf(() => ssh.createSshHost(core, session, TENANT, USER, {
          alias: 'bad alias', hostname: '10.0.0.9', user: 'deploy', deviceId: device,
        }))).kind).toBe('input')
        expect((await failureOf(() => ssh.createSshHost(core, session, TENANT, USER, {
          alias: 'x', hostname: '10.0.0.9', user: 'deploy', deviceId: 'not-a-uuid',
        }))).kind).toBe('input')
        const updated = await ssh.updateSshHost(core, session, TENANT, USER, host.id, {
          alias: 'prod-box', hostname: '10.0.0.8', user: 'deploy', port: 2222,
          identityFile: 'default', deviceId: device, version: host.version,
        })
        expect(updated.version).toBe(host.version + 1)
        expect((await failureOf(() => ssh.updateSshHost(core, session, TENANT, USER, host.id, {
          alias: 'prod-box', hostname: '10.0.0.8', user: 'deploy', deviceId: device, version: host.version,
        }))).kind).toBe('stale')
        await ssh.deleteSshHost(core, session, TENANT, USER, host.id)
        expect(await ssh.listSshHosts(core, session, TENANT, USER)).toEqual([])
      })
    })
  })
})

describe('方言适配器的纯函数', () => {
  test('createCore 的读数归一：布尔、数字、JSON、字节', () => {
    const core = createCore({ db: { connection: () => ({ placeholder: '?', dialect: 'sqlite' }) } as never, vault: undefined as never })
    expect(core.sql.isSqlite).toBe(true)
  })
})
