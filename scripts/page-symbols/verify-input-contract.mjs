import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { inspectInputContract } from './input-contract.mjs'
import { requireFrom } from '../lib/packages.mjs'
const root = path.resolve(process.argv[2])
const require = requireFrom(root)
const ts = require('typescript')
const vue = require('@vue/compiler-sfc')
const inspect = source => inspectInputContract({ entry: 'Input.vue', files: [{ path: 'Input.vue', content: `<script setup lang="ts">${source}</script><template><div/></template>` }] }, ts, vue)
assert.deepEqual(inspect('defineProps<{address: object; label?: string}>()').required, ['address'])
assert.deepEqual(inspect("withDefaults(defineProps<{label: string; address: object}>(),{label:'x'})").required, ['address'])
assert.deepEqual(inspect('interface Props { address: object }; defineProps<Props>()').required, ['address'])
assert.deepEqual(inspect('defineProps({address:{type:Object,required:true},label:{type:String,required:true,default:"x"}})').required, ['address'])
assert.equal(inspect("import type {Props} from './types'; defineProps<Props>()").status, 'requires-contract-resolution')
assert.equal(inspect('interface Props extends Base { address: object }; defineProps<Props>()').status, 'requires-contract-resolution')
assert.deepEqual(inspect('defineProps<{ save: (value: string) => Promise<void>; load(id: string): string }>()').callable, ['save', 'load'])
assert.deepEqual(inspect('defineProps({save:{type:Function,required:true}})').callable, ['save'])
assert.deepEqual(inspect('const open=()=>{}; defineExpose({open})').exposed, ['open'])
assert.deepEqual(inspect('defineModel<string>({required:true})').required, ['modelValue'])
assert.deepEqual(inspect("defineModel<string>('document',{required:true}); defineModel<boolean>('visible',{default:false})").required, ['document'])
const slots = inspectInputContract({ entry: 'Slots.vue', files: [{ path: 'Slots.vue', content: '<template><slot/><slot name="footer">fallback</slot><slot :name="selected"/></template>' }] }, ts, vue).slots
assert.deepEqual(slots.map(slot => [slot.name, slot.hasFallback]), [['default', false], ['footer', true], [null, false]])
const file = 'studio/packages/biz/iot/iot-assembly/frontend/views/iot/assembly/modbus/ModbusOffsetInput.vue'
const actual = inspectInputContract({ entry: file, files: [{ path: file, content: fs.readFileSync(path.join(root, file), 'utf8') }] }, ts, vue)
assert.deepEqual(actual.required, ['address', 'dialect', 'label'])
assert.equal(actual.status, 'requires-runtime-inputs')
console.log(JSON.stringify({ checks: 13, passed: true, actual }))
