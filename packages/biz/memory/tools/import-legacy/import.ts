/**
 * 旧插件库 → 本仓 `memory_*` 表的一次性导入器（可重复执行）。
 *
 * ```bash
 * bun studio/packages/biz/memory/tools/import-legacy/import.ts \
 *   --legacy-url 'postgresql://…/aio_plugin_components' \
 *   --legacy-schema p_876d8a95… \
 *   --plugin-source 790cf06f-… --legacy-tenant 71d108ca-… \
 *   --keyring /data/aio-idea/data/component-storage/keyring.json \
 *   --target-url 'postgresql://…/aio_studio_dev' \
 *   --tenant 2002 --user 1 --space 389f5d5d…
 * ```
 *
 * ## 四条设计判据
 *
 * - **原文搬、密文不搬**：`legacy-envelope.ts` 解旧宿主信封 → 本包 `Vault` 用
 *   `NOTE_VAULT_KEY` 重封。所以这个脚本必须能读到旧宿主主密钥（0600 文件），
 *   并且要设 `NOTE_VAULT_KEY`（与后端同一份）。
 * - **节点 / 来源 / 秘密的 ID 保留**：旧分享链接、`[[wiki 链接]]`、图谱边都按 ID 对齐。
 *   空间 ID 会变（多租户模型不同）—— 旧空间统一映射到 `--space` 指定的本仓空间，
 *   这一点在计划里显式写出来，不做「猜哪个空间最像」。
 * - **幂等**：全部写入 `ON CONFLICT DO NOTHING`。重复执行不加行、不覆盖已有数据。
 * - **先计划后写**：`--dry-run` 不连目标库、不读密钥，只打印将写入多少行；
 *   `--verify-only` 只比对行数并抽样解密。
 *
 * 这是**迁移工具**，不是运行期代码：宿主不会加载它（`files` 白名单里没有 `tools/`）。
 */
import { readFileSync } from 'node:fs'
import { Client } from 'pg'
import '../../backend/environment.ts'
import { Vault } from '../../backend/cipher.ts'
import { bunEnv } from '@zjarlin/config-center/backend/env'
import { keyFromKeyring, legacyAad, openLegacyEnvelope } from './legacy-envelope.ts'
import {
  planMigration,
  type LegacyEdgeRow,
  type LegacyEvidenceRow,
  type LegacyNodeRow,
  type LegacyOwnershipRow,
  type LegacyRevisionRow,
  type LegacySecretRow,
  type LegacySourceRow,
  type LegacySpaceRow,
  type LegacyTaskRow,
  type MigrationPlan,
  type PlanInput,
} from './plan.ts'

interface Options {
  readonly legacyUrl: string
  readonly legacySchema: string
  readonly pluginSource: string
  readonly legacyTenant: string
  readonly keyring: string
  readonly targetUrl: string
  readonly tenant: string
  readonly user: string
  readonly space: string
  readonly dryRun: boolean
  readonly verifyOnly: boolean
}

const USAGE = `用法：
  bun import.ts --legacy-url <URL> --legacy-schema <schema> --plugin-source <uuid> \\
    --legacy-tenant <id> --keyring <keyring.json> --target-url <URL> \\
    --tenant <tenant_id> --user <target_user_id> --space <target_space_id> \\
    [--dry-run] [--verify-only]

开关：
  --legacy-url       旧库连接串（只读；本工具只对它做 SELECT）
  --legacy-schema    旧库里的插件 schema，形如 p_876d8a95…（见 aio_plugin_host.database_bindings）
  --plugin-source    旧插件实例的 source UUID（AAD 第一段；同 database_bindings.source_id）
  --legacy-tenant    旧插件实例的租户 ID（AAD 第二段）
  --keyring          旧宿主主密钥文件（component-storage/keyring.json，32 字节 JSON 数组）
  --target-url       本仓数据库连接串（写 memory_* 表）
  --tenant           本仓租户 ID（memory_spaces.tenant_id）
  --user             本仓用户 ID（旧库所有 created_by 都映射到它）
  --space            目标空间 ID（必须是该租户下已存在的空间）
  --dry-run          只打印计划，不连目标库、不读密钥
  --verify-only      只比对行数并抽样解密，不写
`

function parseArgs(argv: readonly string[]): Options {
  const map = new Map<string, string>()
  const flags = new Set<string>()
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!
    if (arg === '--help' || arg === '-h') {
      process.stdout.write(USAGE)
      process.exit(0)
    }
    if (!arg.startsWith('--')) continue
    const key = arg.slice(2)
    if (key === 'dry-run' || key === 'verify-only') {
      flags.add(key)
      continue
    }
    const value = argv[index + 1]
    if (value === undefined || value.startsWith('--')) throw new Error(`${arg} 需要一个值`)
    map.set(key, value)
    index += 1
  }
  const need = (key: string): string => {
    const value = map.get(key)
    if (value === undefined || value === '') throw new Error(`缺少 --${key}\n\n${USAGE}`)
    return value
  }
  return {
    legacyUrl: need('legacy-url'),
    legacySchema: need('legacy-schema'),
    pluginSource: need('plugin-source'),
    legacyTenant: need('legacy-tenant'),
    keyring: need('keyring'),
    targetUrl: need('target-url'),
    tenant: need('tenant'),
    user: need('user'),
    space: need('space'),
    dryRun: flags.has('dry-run'),
    verifyOnly: flags.has('verify-only'),
  }
}

/** 只允许安全标识符拼进 SQL（schema 名来自运维，不是用户输入）。 */
function identOf(value: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) throw new Error(`非法的 schema 名：${value}`)
  return `"${value}"`
}

async function readLegacy(options: Options): Promise<PlanInput> {
  const client = new Client({ connectionString: options.legacyUrl })
  await client.connect()
  const t = (name: string) => `${identOf(options.legacySchema)}.${name}`
  try {
    const spaces = await client.query(`SELECT id, title, personal_owner, created_by FROM ${t('plugin_memory_spaces')}`) as unknown as { rows: LegacySpaceRow[] }
    const nodes = await client.query(`SELECT id, title, kind, content, url, tags, version, updated_at FROM ${t('plugin_memory_nodes')}`) as unknown as { rows: Array<Omit<LegacyNodeRow, 'tags'> & { tags: unknown }> }
    const ownership = await client.query(`SELECT node_id, space_id, created_by, author_type FROM ${t('plugin_memory_ownership')}`) as unknown as { rows: LegacyOwnershipRow[] }
    const sources = await client.query(`SELECT id, space_id, created_by, request_id, reference, status, origin, error, updated_at FROM ${t('plugin_memory_sources')}`) as unknown as { rows: LegacySourceRow[] }
    const secrets = await client.query(`SELECT id, source_id, space_id, label, owner_id FROM ${t('plugin_memory_secrets')}`) as unknown as { rows: LegacySecretRow[] }
    const tasks = await client.query(`SELECT id, space_id, actor_id, state, attempts, available_at, result, error FROM ${t('plugin_memory_tasks')}`) as unknown as { rows: LegacyTaskRow[] }
    const revisions = await client.query(`SELECT id, node_id, version, draft, author_id, author_type, source_id, updated_at FROM ${t('plugin_memory_revisions')}`) as unknown as { rows: LegacyRevisionRow[] }
    const edges = await client.query(`SELECT id, source, target, relation, evidence FROM ${t('plugin_memory_edges')}`) as unknown as { rows: LegacyEdgeRow[] }
    const evidence = await client.query(`SELECT node_id, source_id FROM ${t('plugin_memory_evidence')}`) as unknown as { rows: LegacyEvidenceRow[] }
    return {
      spaces: spaces.rows,
      nodes: nodes.rows.map((row) => ({ ...row, tags: Array.isArray(row.tags) ? row.tags as string[] : [] })),
      ownership: ownership.rows,
      sources: sources.rows,
      secrets: secrets.rows,
      tasks: tasks.rows,
      revisions: revisions.rows,
      edges: edges.rows,
      evidence: evidence.rows,
    }
  } finally {
    await client.end()
  }
}

interface Ciphertexts {
  readonly sources: ReadonlyMap<string, { space_id: string; ciphertext: Buffer }>
  readonly secrets: ReadonlyMap<string, { space_id: string; ciphertext: Buffer }>
}

async function readCiphertexts(options: Options): Promise<Ciphertexts> {
  const client = new Client({ connectionString: options.legacyUrl })
  await client.connect()
  const t = (name: string) => `${identOf(options.legacySchema)}.${name}`
  try {
    const sources = await client.query(`SELECT id, space_id, ciphertext FROM ${t('plugin_memory_sources')}`) as unknown as { rows: Array<{ id: string; space_id: string; ciphertext: Buffer }> }
    const secrets = await client.query(`SELECT id, space_id, ciphertext FROM ${t('plugin_memory_secrets')}`) as unknown as { rows: Array<{ id: string; space_id: string; ciphertext: Buffer }> }
    return {
      sources: new Map(sources.rows.map((row) => [row.id, row])),
      secrets: new Map(secrets.rows.map((row) => [row.id, row])),
    }
  } finally {
    await client.end()
  }
}

function report(label: string, plan: MigrationPlan) {
  const lines = [
    `${label}：`,
    `  空间映射       ${plan.spaceIds.join(', ')}`,
    `  节点           ${plan.nodes.length}`,
    `  归属           ${plan.ownership.length}`,
    `  来源           ${plan.sources.length}（其中 deleted ${plan.sources.filter((row) => row.status === 'deleted').length}）`,
    `  秘密           ${plan.secrets.length}`,
    `  任务           ${plan.tasks.length}`,
    `  修订           ${plan.revisions.length}`,
    `  边             ${plan.edges.length}`,
    `  证据           ${plan.evidence.length}`,
    `  跳过           ${plan.skipped.length}`,
  ]
  for (const item of plan.skipped.slice(0, 20)) lines.push(`    - ${item.table}/${item.id}：${item.reason}`)
  process.stdout.write(`${lines.join('\n')}\n`)
}

async function writePlan(
  options: Options,
  plan: MigrationPlan,
  vault: Vault,
  key: Buffer,
  ciphertexts: Ciphertexts,
): Promise<Record<string, number>> {
  const client = new Client({ connectionString: options.targetUrl })
  await client.connect()
  const written: Record<string, number> = {}
  const bump = (name: string, n: number) => { written[name] = (written[name] ?? 0) + n }
  try {
    await client.query('BEGIN')
    const space = await client.query('SELECT id FROM memory_spaces WHERE id = $1 AND tenant_id = $2', [options.space, options.tenant])
    if (space.rowCount === 0) throw new Error(`目标空间 ${options.space} 不存在或不属于租户 ${options.tenant}`)

    for (const node of plan.nodes) {
      const result = await client.query(
        `INSERT INTO memory_nodes (id, title, kind, content, url, tags, version, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8) ON CONFLICT (id) DO NOTHING`,
        [node.id, node.title, node.kind, node.content, node.url, JSON.stringify(node.tags), node.version, node.updated_at],
      )
      bump('nodes', result.rowCount ?? 0)
    }
    for (const row of plan.ownership) {
      const result = await client.query(
        `INSERT INTO memory_ownership (node_id, space_id, created_by, author_type)
         VALUES ($1,$2,$3,$4) ON CONFLICT (node_id) DO NOTHING`,
        [row.nodeId, row.spaceId, row.createdBy, row.authorType],
      )
      bump('ownership', result.rowCount ?? 0)
    }

    for (const source of plan.sources) {
      const legacyCipher = ciphertexts.sources.get(source.id)
      if (legacyCipher === undefined) throw new Error(`旧库缺少来源 ${source.id} 的密文行`)
      // `deleted` 的旧行密文已被清空；新库同样保存空密文（软删语义）。
      const sealed = source.status === 'deleted'
        ? Buffer.alloc(0)
        : sealSource(vault, key, options, source.space_id, source.id, legacyCipher.ciphertext, options.space)
      const result = await client.query(
        `INSERT INTO memory_sources (id, space_id, created_by, request_id, reference, ciphertext, status, origin, error, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (id) DO NOTHING`,
        [source.id, options.space, options.user, source.request_id, source.reference, sealed, source.status, source.origin, source.error, source.updated_at],
      )
      bump('sources', result.rowCount ?? 0)
    }

    for (const secret of plan.secrets) {
      const legacyCipher = ciphertexts.secrets.get(secret.id)
      if (legacyCipher === undefined) throw new Error(`旧库缺少秘密 ${secret.id} 的密文行`)
      const plaintext = openLegacyEnvelope(
        legacyCipher.ciphertext, key,
        legacyAad(options.pluginSource, options.legacyTenant, `${secret.space_id}/secret/${secret.id}`),
      )
      const sealed = vault.sealText(`${options.space}/secret/${secret.id}`, plaintext.toString('utf8'))
      const result = await client.query(
        `INSERT INTO memory_secrets (id, source_id, space_id, label, ciphertext, owner_id)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`,
        [secret.id, secret.source_id, options.space, secret.label, sealed, options.user],
      )
      bump('secrets', result.rowCount ?? 0)
    }

    for (const task of plan.tasks) {
      const result = await client.query(
        `INSERT INTO memory_tasks (id, space_id, actor_id, state, attempts, available_at, lease, lease_until, worker_id, result, error)
         VALUES ($1,$2,$3,$4,$5,$6,NULL,NULL,NULL,$7,$8) ON CONFLICT (id) DO NOTHING`,
        [task.id, options.space, options.user, task.state, task.attempts, task.available_at, task.result, task.error],
      )
      bump('tasks', result.rowCount ?? 0)
    }

    for (const revision of plan.revisions) {
      const result = await client.query(
        `INSERT INTO memory_revisions (id, node_id, version, draft, author_id, author_type, source_id, updated_at)
         VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8) ON CONFLICT (node_id, version) DO NOTHING`,
        [revision.id, revision.node_id, revision.version, JSON.stringify(revision.draft), options.user, revision.author_type, revision.source_id, revision.updated_at],
      )
      bump('revisions', result.rowCount ?? 0)
    }

    for (const edge of plan.edges) {
      const result = await client.query(
        `INSERT INTO memory_edges (id, source, target, relation, evidence)
         VALUES ($1,$2,$3,$4,$5) ON CONFLICT (source, target, relation) DO NOTHING`,
        [edge.id, edge.source, edge.target, edge.relation, edge.evidence],
      )
      bump('edges', result.rowCount ?? 0)
    }

    for (const row of plan.evidence) {
      const result = await client.query(
        `INSERT INTO memory_evidence (node_id, source_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
        [row.node_id, row.source_id],
      )
      bump('evidence', result.rowCount ?? 0)
    }

    await client.query('COMMIT')
    return written
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    await client.end()
  }
}

function sealSource(
  vault: Vault,
  key: Buffer,
  options: Options,
  legacySpaceId: string,
  sourceId: string,
  envelope: Buffer,
  targetSpaceId: string,
): Buffer {
  const plaintext = openLegacyEnvelope(
    envelope, key,
    legacyAad(options.pluginSource, options.legacyTenant, `${legacySpaceId}/source/${sourceId}`),
  )
  return Buffer.from(vault.sealText(`${targetSpaceId}/source/${sourceId}`, plaintext.toString('utf8')))
}

async function verify(options: Options, plan: MigrationPlan, vault: Vault) {
  const client = new Client({ connectionString: options.targetUrl })
  await client.connect()
  try {
    const counts = await client.query(
      `SELECT
         (SELECT count(*) FROM memory_nodes WHERE id = ANY($1::text[]))::int AS nodes,
         (SELECT count(*) FROM memory_sources WHERE id = ANY($2::text[]))::int AS sources,
         (SELECT count(*) FROM memory_secrets WHERE id = ANY($3::text[]))::int AS secrets,
         (SELECT count(*) FROM memory_edges WHERE id = ANY($4::text[]))::int AS edges`,
      [
        plan.nodes.map((node) => node.id),
        plan.sources.map((row) => row.id),
        plan.secrets.map((row) => row.id),
        plan.edges.map((row) => row.id),
      ],
    ) as unknown as { rows: Array<{ nodes: number; sources: number; secrets: number; edges: number }> }
    const sample = await client.query(
      `SELECT id, space_id, ciphertext FROM memory_sources
        WHERE id = ANY($1::text[]) AND status <> 'deleted' ORDER BY updated_at DESC LIMIT 5`,
      [plan.sources.map((item) => item.id)],
    ) as unknown as { rows: Array<{ id: string; space_id: string; ciphertext: Buffer }> }
    let opened = 0
    for (const item of sample.rows) {
      vault.openText(`${item.space_id}/source/${item.id}`, item.ciphertext)
      opened += 1
    }
    return { actual: counts.rows[0]!, sampled: opened }
  } finally {
    await client.end()
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const legacy = await readLegacy(options)
  const plan = planMigration(legacy, {
    // 旧空间统一映射到 `--space`：多租户模型的差异不靠猜，靠显式参数。
    spaceOf: () => options.space,
    actorOf: () => options.user,
  })
  report(options.dryRun ? '迁移计划（dry-run，不写库）' : '迁移计划', plan)
  if (options.dryRun) return

  const vault = Vault.of(bunEnv({ ...Bun.env }).get('NOTE_VAULT_KEY'))
  if (options.verifyOnly) {
    const result = await verify(options, plan, vault)
    const expected = {
      nodes: plan.nodes.length,
      sources: plan.sources.length,
      secrets: plan.secrets.length,
      edges: plan.edges.length,
    }
    process.stdout.write(`校验：目标 ${JSON.stringify(result.actual)} / 计划 ${JSON.stringify(expected)}，抽样解密 ${String(result.sampled)} 条\n`)
    const mismatch = Object.entries(expected).filter(([key, value]) => result.actual[key as keyof typeof expected] !== value)
    if (mismatch.length > 0) throw new Error(`行数不一致：${mismatch.map(([key]) => key).join(', ')}`)
    return
  }

  const key = keyFromKeyring(readFileSync(options.keyring, 'utf8'))
  const ciphertexts = await readCiphertexts(options)
  const written = await writePlan(options, plan, vault, key, ciphertexts)
  process.stdout.write(`写入完成：${JSON.stringify(written)}\n`)
}

await main()
