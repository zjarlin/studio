import { babelParse, parse } from 'vue/compiler-sfc'

export const STARTER_SOURCE = `<script setup lang="ts">
defineProps<{ color: string; running: boolean }>()
</script>

<template>
  <Group>
    <Cylinder :radius="1.2" :height="3" :color="color" />
    <Cylinder :radius="1.24" :height="0.12" :position="[0, 1.4, 0]" color="#cbd5e1" />
    <Cylinder :radius="1.24" :height="0.12" :position="[0, -1.4, 0]" color="#475569" />
    <Motor :position="[0, 1.73, 0]" :running="running" />
    <Port name="inlet" direction="in" :position="[-1.2, 1, 0]" />
    <Port name="outlet" direction="out" :position="[1.2, -1, 0]" />
  </Group>
</template>`

const attributes = {
  Box: ['size'], Sphere: ['radius'], Cylinder: ['radius', 'height'], Motor: ['size', 'running'],
  Port: ['name', 'direction', 'diameter']
}

function checkScript(block) {
  if (!block) { return }
  const { program } = babelParse(block.content, { sourceType: 'module', plugins: ['typescript'] })
  const call = program.body[0]?.expression
  if (block.src || !['ts', 'js', undefined].includes(block.lang) || program.body.length !== 1 || program.directives.length ||
    call?.type !== 'CallExpression' || call.callee.name !== 'defineProps' || call.arguments.length ||
    call.typeParameters?.params.length !== 1 || call.typeParameters.params[0].type !== 'TSTypeLiteral') {
    throw new Error('script setup 只支持 defineProps<{ color: string; running: boolean }>()')
  }
  for (const member of call.typeParameters.params[0].members) {
    const expected = { color: 'TSStringKeyword', running: 'TSBooleanKeyword' }[member.key?.name]
    if (!expected || member.computed || member.type !== 'TSPropertySignature' || member.typeAnnotation?.typeAnnotation.type !== expected) {
      throw new Error('仅支持 color: string 和 running: boolean')
    }
  }
}

function readAttribute(prop) {
  if (prop.type === 6 && prop.value) { return [prop.name, prop.value.content] }
  if (prop.name !== 'bind' || !prop.arg?.isStatic || !prop.exp || prop.modifiers.length) {
    throw new Error(`不支持的指令：${prop.loc.source}`)
  }
  const key = prop.arg.content
  const expression = prop.exp.content.trim()
  if (key === expression && ['color', 'running'].includes(key)) { return [key, key] }
  try {
    return [key, JSON.parse(expression)]
  } catch {
    throw new Error(`仅支持常量、color 和 running：${prop.loc.source}`)
  }
}

function readNode(node) {
  const tag = node.tag
  if (node.type !== 1 || !Object.hasOwn(attributes, tag) || node.children.length) {
    throw new Error(`不支持的节点：${tag ?? node.loc.source}`)
  }
  const fields = [...attributes[tag], 'position']
  if (tag !== 'Port') { fields.push('color', 'rotation') }
  const input = Object.create(null)
  for (const prop of node.props) {
    const [key, value] = readAttribute(prop)
    if (!fields.includes(key) || value === null || key in input) { throw new Error(`${tag}.${key} 无效`) }
    if (['height', 'radius', 'diameter'].includes(key) && !['number', 'string'].includes(typeof value)) {
      throw new Error(`${tag}.${key} 必须是数字`)
    }
    input[key] = value
  }
  return input
}

function shapeSize(tag, input) {
  if (tag === 'Box') { return input.size ?? [1, 1, 1] }
  if (tag === 'Motor') { return input.size ?? [1.4, 0.4, 0.44] }
  const diameter = Number(input.radius ?? 0.5) * 2
  return [diameter, tag === 'Sphere' ? diameter : Number(input.height ?? 1), diameter]
}

export function compileIndustrialSource(source, size, running = true) {
  if (!source?.trim() || source.length > 32768) { throw new Error('Vue SFC 需要 1 到 32768 个字符') }
  const { descriptor, errors } = parse(source, { filename: 'IndustrialSymbol.vue' })
  if (errors.length) { throw errors[0] }
  if (descriptor.script || descriptor.styles.length || descriptor.customBlocks.length ||
    descriptor.template?.src || descriptor.template?.lang) {
    throw new Error('仅支持 template 和声明属性的 script setup')
  }
  checkScript(descriptor.scriptSetup)
  const roots = descriptor.template?.ast?.children.filter(node => node.type !== 3) ?? []
  if (roots.length !== 1 || roots[0].tag !== 'Group' || roots[0].props.length) {
    throw new Error('请用 <Group> 包裹三维图形和端口')
  }
  const shapes = []
  const ports = []
  for (const node of roots[0].children) {
    if (node.type === 3) { continue }
    const input = readNode(node)
    const position = input.position ?? [0, 0, 0]
    if (node.tag === 'Port') {
      const direction = input.direction ?? ({ inlet: 'in', outlet: 'out' }[input.name] ?? 'both')
      ports.push({ id: input.name, at: position, direction, diameter: Number(input.diameter ?? 0.2) })
      continue
    }
    if (input.running !== undefined && input.running !== 'running') { throw new Error('请使用 :running="running"') }
    shapes.push({ type: node.tag, size: shapeSize(node.tag, input), position, rotation: input.rotation ?? [0, 0, 0],
      color: input.color ?? 'color', spin: input.running === 'running' })
  }
  if (!shapes.length) { throw new Error('请添加 Box、Cylinder、Sphere 或 Motor') }
  return { source, ports, visual: { kind: 'sfc', shapes, size: [...size], running } }
}
