#!/usr/bin/env node
// 第二批的固定入口：保留旧调用点（文档、CI、人工脚本都写的是这个名字）。
// 实现只有一份 —— audit-batch-canvas-export.mjs；这里只负责钉住 `--batch 2`。
import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const result = spawnSync(
  process.execPath,
  [resolve(here, 'audit-batch-canvas-export.mjs'), '--batch', '2', ...process.argv.slice(2)],
  { stdio: 'inherit' }
)
process.exit(result.status ?? 1)
