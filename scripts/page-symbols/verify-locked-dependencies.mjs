import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { createLockedDependencyResolver } from './locked-dependencies.mjs'
const root = path.resolve(process.argv[2])
const require = createRequire(path.join(root, 'ui/package.json'))
const yaml = require('js-yaml')
const semver = require('semver')
const resolver = createLockedDependencyResolver(root, { yaml, semver })
const source = module => [{ path: 'studio/packages/common/ui-kit/src/components/Cropper/src/CropperAvatar.vue', imports: [{ module, target: null, typeOnly: false }] }]
const cropper = resolver('cropperjs', source('cropperjs'))
assert.equal(cropper.version, '1.7.0')
assert.equal(cropper.proofs[0].declared, '^1.6.1')
assert.equal(resolver('virtual:page-catalog', source('virtual:page-catalog')), null)
assert.equal(resolver('@missing/undeclared', source('@missing/undeclared')), null)
assert.equal(resolver('@zjarlin/config-center', source('@zjarlin/config-center')), null)
const directory = fs.mkdtempSync(path.join(root, 'output/.lock-proof-'))
fs.mkdirSync(path.join(directory, 'studio/packages/a'), { recursive: true })
fs.writeFileSync(path.join(directory, 'studio/packages/a/package.json'), JSON.stringify({ dependencies: { example: '^1.0.0' } }))
const lock = { importers: { 'packages/a': { dependencies: { example: { specifier: '^1.0.0', version: '2.0.0' } } } }, packages: { 'example@2.0.0': { resolution: { integrity: 'sha512-proof' } } } }
fs.writeFileSync(path.join(directory, 'studio/pnpm-lock.yaml'), yaml.dump(lock))
const fixture = [{ path: 'studio/packages/a/Input.vue', imports: [{ module: 'example', target: null, typeOnly: false }] }]
assert.equal(createLockedDependencyResolver(directory, { yaml, semver })('example', fixture), null)
lock.importers['packages/a'].dependencies.example.version = '1.0.1'
lock.packages = { 'example@1.0.1': { resolution: { integrity: 'sha512-proof' } } }
fs.writeFileSync(path.join(directory, 'studio/pnpm-lock.yaml'), yaml.dump(lock))
assert.equal(createLockedDependencyResolver(directory, { yaml, semver })('example', fixture).version, '1.0.1')
fs.rmSync(directory, { recursive: true })
console.log(JSON.stringify({ checks: 6, passed: true, cropper }))
