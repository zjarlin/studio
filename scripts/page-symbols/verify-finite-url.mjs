import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { analyzeFiniteUrl, finiteCodeExpression } from './finite-url.mjs'

const root = path.resolve(process.argv[2])
const output = path.resolve(process.argv[3])
const ts = createRequire(path.join(root, 'ui/package.json'))('typescript')
const file = 'studio/packages/biz/iot/iot-assembly/frontend/views/iot/ingestion/useIngestionConfiguration.ts'
const source = fs.readFileSync(path.join(root, file), 'utf8')
const calls = JSON.parse(fs.readFileSync(path.join(output, 'migration-plans.json'), 'utf8')).apiMappings.filter((mapping) => mapping.source.path === file && /`\$\{base\}\/(?:create|update|delete)`/.test(mapping.source.call))
assert.equal(calls.length, 3)
const evidence = []
for (const mapping of calls) {
  const result = analyzeFiniteUrl(ts, source, mapping.source.offset)
  const suffix = mapping.source.call.match(/\$\{base\}(\/(?:create|update|delete))/)[1]
  assert.deepEqual([...result.values].sort(), [`/iot/driver-binding${suffix}`, `/iot/thing-binding${suffix}`])
  const choices = Object.fromEntries(result.values.map((url, index) => [url, `api_${index}`]))
  const select = new Function('base', `return ${finiteCodeExpression(result.expression, choices)}`)
  assert.equal(select('/iot/driver-binding'), choices[`/iot/driver-binding${suffix}`])
  assert.throws(() => select('/unproven'), /URL不在已证明/)
  evidence.push({ source: mapping.source, values: result.values, proof: result.proof })
}
const update = calls.find((mapping) => mapping.source.call.includes('/update'))
const addedUnknownCall = source.replace('async function save() {', 'async function save() { await persist({} as any, {}, externalBase);')
assert.throws(() => analyzeFiniteUrl(ts, addedUnknownCall, addedUnknownCall.indexOf(update.source.call)), /finite-url-ambiguous-binding/)
const escapedFunction = source.replace('async function save() {', 'const escaped = persist; async function save() {')
assert.throws(() => analyzeFiniteUrl(ts, escapedFunction, escapedFunction.indexOf(update.source.call)), /finite-url-escaped-function-reference/)
fs.writeFileSync(path.join(output, 'finite-url-checks.json'), JSON.stringify({ checks: ['all-three-real-call-sites-covered', 'unknown-runtime-base-rejected', 'additional-unproven-call-rejects-whole-mapping', 'escaped-function-rejected'], evidence }, null, 2))
console.log('PASS finite URL closure, unknown base, omitted call and escaped function negatives')
