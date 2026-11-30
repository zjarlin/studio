import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { preprocessSourceStyles } from './scss-adapter.mjs'
import { requireFrom } from '../lib/packages.mjs'
const root = path.resolve(process.argv[2]), source = path.resolve(process.argv[3]), output = path.resolve(process.argv[4])
const require = requireFrom(root)
const sass = require('sass'), vue = require('@vue/compiler-sfc')
const diagnostics = JSON.parse(fs.readFileSync(path.join(source, 'adapted-compile-report.json')))
const selected = new Set(diagnostics.filter(entry => entry.status === 'compile-blocked' && /不支持 style lang=(scss|sass)/.test(entry.error)).map(entry => entry.id))
const records = JSON.parse(fs.readFileSync(path.join(source, 'adapted-report.json'))).filter(entry => selected.has(entry.id))
fs.mkdirSync(path.join(output, 'adapted'), { recursive: true })
for (const name of ['manifest.json', 'host-api-assets.json']) { fs.copyFileSync(path.join(source, name), path.join(output, name)) }
const report = []
for (const entry of records) {
  try {
    const pack = JSON.parse(fs.readFileSync(path.join(source, 'adapted', `${entry.id}.json`)))
    const result = preprocessSourceStyles(pack, { sass, vue })
    if (!result.transformations.length) { throw new Error('该诊断未找到对应Sass原文') }
    fs.writeFileSync(path.join(output, 'adapted', `${entry.id}.json`), JSON.stringify(result.sourcePackage))
    const proof = `${entry.id}-styles.json`
    fs.writeFileSync(path.join(output, proof), JSON.stringify({ originalSourcePackage: path.join(source, 'adapted', `${entry.id}.json`), transformations: result.transformations }, null, 2))
    report.push({ ...entry, stylePreprocessing: proof, status: 'adapted-awaiting-compile' })
    console.log(JSON.stringify({ id: entry.id, styles: result.transformations.length, status: 'scss-preprocessed-awaiting-compile' }))
  } catch (error) { report.push({ ...entry, blockers: ['scss-preprocess-failed:' + error.message], status: 'adaptation-blocked' }); console.log(JSON.stringify({ id: entry.id, error: error.message })) }
}
fs.writeFileSync(path.join(output, 'adapted-report.json'), JSON.stringify(report, null, 2))
console.log(JSON.stringify({ selected: records.length, prepared: report.filter(entry => !entry.blockers.length).length }))
