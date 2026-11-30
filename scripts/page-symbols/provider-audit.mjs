import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { providerNeeds } from './provider-needs.mjs'
import { requireFrom } from '../lib/packages.mjs'

const root = path.resolve(process.argv[2])
const output = path.resolve(process.argv[3])
const require = requireFrom(root)
const ts = require('typescript')
const vue = require('@vue/compiler-sfc')
const report = JSON.parse(fs.readFileSync(path.join(output, 'adapted-report.json'), 'utf8'))
const entries = report.map((entry) => {
  const pack = JSON.parse(fs.readFileSync(path.join(output, 'adapted', `${entry.id}.json`), 'utf8'))
  return { id: entry.id, entry: entry.entry, blockers: entry.blockers, ...providerNeeds(pack.files, ts, vue) }
})
const summary = { total: entries.length, dict: entries.filter((entry) => entry.dict).length, user: entries.filter((entry) => entry.user).length, readyDict: entries.filter((entry) => entry.dict && !entry.blockers.length).length, readyUser: entries.filter((entry) => entry.user && !entry.blockers.length).length }
fs.writeFileSync(path.join(output, 'provider-consumers.json'), JSON.stringify({ summary, entries: entries.filter((entry) => entry.dict || entry.user) }, null, 2))
console.log(JSON.stringify(summary))
