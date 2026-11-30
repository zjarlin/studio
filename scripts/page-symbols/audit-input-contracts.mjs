import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { inspectInputContract } from './input-contract.mjs'
import { requireFrom } from '../lib/packages.mjs'
const root = path.resolve(process.argv[2])
const output = path.resolve(process.argv[3])
const require = requireFrom(root)
const ts = require('typescript')
const vue = require('@vue/compiler-sfc')
const manifest = JSON.parse(fs.readFileSync(path.join(output, 'manifest.json')))
const reports = manifest.entries.map(entry => {
  const file = path.join(output, 'adapted', `${entry.id}.json`)
  if (!fs.existsSync(file)) { return { id: entry.id, entry: entry.entry, status: 'source-unavailable', required: [] } }
  return { id: entry.id, entry: entry.entry, ...inspectInputContract(JSON.parse(fs.readFileSync(file)), ts, vue) }
})
fs.writeFileSync(path.join(output, 'input-contract-report.json'), JSON.stringify(reports, null, 2))
const counts = Object.fromEntries([...new Set(reports.map(report => report.status))].map(status => [status, reports.filter(report => report.status === status).length]))
console.log(JSON.stringify({ total: reports.length, counts }))
