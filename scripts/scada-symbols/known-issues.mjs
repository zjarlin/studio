// 工业图元库的「已知问题台账」+ 它与种子迁移的一致性判据。
//
// 拆成独立模块（而不是留在 audit-symbol-library.mjs 里）的原因有两个：
//   1. 判据本体是纯函数，负样本自证可以直接喂人造台账，不必真去跑一遍 Chrome 量包围盒；
//   2. 台账是**给人看的结论**（要不要修、由谁修），它不该跟测量代码混在一份文件里 ——
//      只有结论与会话记录分开，才能一眼看出「这条到底是设计如此，还是没修完」。
//
// **只收「迁移已应用、按仓纪律不能回改」的历史缺陷**，不收「懒得修」。
// 每条必须有：
//   `where`       —— 点位（`batchN/code`），与 finding 的 where 逐字相同才命中；
//   `rule`        —— 哪条判据，命中必须同 rule，防止「同名但更严重的新问题」被吞掉；
//   `match`       —— finding 消息里的特征片段，再收窄一层；
//   `disposition` —— 处置结论：已由哪个修订批次修好、不修的理由；
//   `note`        —— 为什么这不是「顺手改夹具」能解决的事；
//   `revision`    —— 可选：声明「由修订批次覆盖」，会与实际修订表对账（见下）。
//
// 纪律：条目不再复现时 `audit-symbol-library.mjs` 会报 `stale-baseline`，必须删掉；
// 台账不许长毛，也不许拿它当白名单吞新问题。

export const KNOWN_ISSUES = [
  {
    where: 'batch1/orp-meter',
    rule: 'text-baseline-drift',
    match: 'pH',
    // 台账点名的修订迁移必须真实存在且真的覆盖这条图元，否则「已修」只是纸上的一句话。
    revision: { code: 'orp-meter' },
    disposition: '已由修订批次修复（库内 y=68；夹具保持冻结）',
    note: 'ORP 计与 pH 计共用同一个分析仪表壳（ISA-5.1 惯例：分析仪都是同一个圈，靠位号区分），所以「几何相同」本身不是缺陷；真缺陷是两者的位号基线差了 1px（pH y=68 / ORP y=67），排版不齐。批 1 迁移已应用不可回改，由 V20261120_010000__revise_industrial_symbols.sql 把它 UPDATE 成 y=68。**夹具仍是 y=67 是故意的**：改夹具会让已上线的批 1 迁移与夹具永久不一致，所以这条已知项会一直复现——它标记的是「冻结夹具里的历史状态」，不是「还没修」。'
  },
  {
    where: 'batch4/multi-disc-screw-press',
    rule: 'name-dup',
    match: '叠螺脱水机',
    revision: { code: 'multi-disc-screw-press' },
    disposition: '已由修订批次修复（库内改名「多盘式叠螺脱水机」；夹具保持冻结）',
    note: '批 2 的 screw-press-dewatering 与批 4 的 multi-disc-screw-press 同名「叠螺脱水机」且同分类 machines。两者画法不同（16 部件螺杆挤压 vs 8 部件多盘），不是重复条目，是批 4 起名时撞了既有名字。批 4 迁移已应用不可回改，由 V20261120_010000__revise_industrial_symbols.sql 把批 4 那条改名。'
  },
  {
    where: 'batch2/fine-bubble-aeration',
    rule: 'part-dup',
    match: 's1 与 s3',
    disposition: '不修（无视觉后果，不开修订批次）',
    note: 's3 与 s1 同 d / 同配色 / 同线宽，叠画两遍；后画的完全覆盖前画的，像素级幂等。批 2 迁移已应用，为一个字节都不影响渲染的重复部件开修订批次不划算。'
  },
]

/**
 * 台账 ↔ 修订批次对账（纯函数，返回 problem 列表）。
 *
 * 两个方向都要查，缺一半就没意义：
 * - 台账说「已由修订批次修复」→ 修订表里必须有这条，且 rule 一致（否则是空头承诺）；
 * - 修订表改了某条图元 → 台账必须登记（否则有人偷偷改图元、追溯链上没有理由）。
 *
 * @param {Array<object>} knownIssues 台账条目
 * @param {Array<object>} revisionBatches `seed-format.mjs` 的 REVISION_BATCHES
 * @returns {Array<{where: string, rule: string, message: string}>}
 */
export function revisionCoverageProblems(knownIssues, revisionBatches) {
  const problems = []
  const covered = new Map()
  for (const batch of revisionBatches ?? []) {
    for (const entry of batch.entries ?? []) {
      covered.set(entry.code, { batch: batch.migration, rule: entry.rule })
    }
  }
  for (const entry of knownIssues ?? []) {
    if (!entry.revision) continue
    const actual = covered.get(entry.revision.code)
    if (!actual) {
      problems.push({
        where: entry.where,
        rule: 'revision-missing',
        message: `台账声称已由修订批次修复，但修订表里没有 ${entry.revision.code} 这一条`
      })
      continue
    }
    if (actual.rule !== entry.rule) {
      problems.push({
        where: entry.where,
        rule: 'revision-rule-mismatch',
        message: `修订批次对 ${entry.revision.code} 记的规则是 ${actual.rule}，台账写的是 ${entry.rule}`
      })
    }
  }
  for (const [code, entry] of covered) {
    if (!(knownIssues ?? []).some((known) => known.revision?.code === code)) {
      problems.push({
        where: `revision/${code}`,
        rule: 'revision-unlogged',
        message: `修订批次改了 ${code}（${entry.batch}）却没有登记到 KNOWN_ISSUES`
      })
    }
  }
  return problems
}
