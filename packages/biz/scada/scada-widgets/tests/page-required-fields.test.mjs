import test from 'node:test'
import assert from 'node:assert/strict'
import {
  assetFormFieldGroups,
  assetFormFields,
  assetFormWriteBody,
  descriptorFromResourceOption,
  formDefaults,
  validateFormValues
} from '../frontend/plugins/page-widgets/page-widgets.mjs'

// 画布表单的必填星号与前端校验都从登记里来：
// `runtime_resource.definition.option.column[].rules[].required`
// → `descriptorFromResourceOption()` → `fields[].required` → `AssetForm.vue`。
//
// 2026-12-09 的实际故障：`system_role` 登记的 `name` 列没有 `rules`，
// 画布「新建角色」只填角色标识就能点保存，后端回 `400 名称不能为空`。
// 这条用例守的是「同一条规则在两个入口给出同一个判据」：
//   - 后端 `role-write.ts` 对空名称回 `名称不能为空`；
//   - 手搓页 `RoleForm.vue` 早已声明 `name: [{ required: true }]`；
//   - 画布这条必须同样把 `name` 标成必填，且空值时在本地就报错。

const ROLE_OPTION = {
  title: '角色管理',
  column: [
    { prop: 'id', label: '编号', type: 'input' },
    {
      prop: 'code',
      label: '角色标识',
      type: 'input',
      rules: [{ required: true, message: '角色标识不能为空', trigger: 'blur' }]
    },
    {
      prop: 'name',
      label: '角色名称',
      type: 'input',
      rules: [{ required: true, message: '角色名称不能为空', trigger: 'blur' }]
    },
    {
      prop: 'status',
      label: '状态',
      type: 'select',
      value: 0,
      dicData: [{ label: '开启', value: 1 }, { label: '关闭', value: 0 }],
      rules: [{ required: true, message: '状态不能为空', trigger: 'change' }]
    }
  ]
}

test('角色名称：登记里 required:true 时画布表单标必填并在本地拦住空值', () => {
  const descriptor = descriptorFromResourceOption(ROLE_OPTION, 'system_role')
  assert.deepEqual(descriptor.requiredFields, ['code', 'name', 'status'])

  const fields = assetFormFields('system_role', { sourceDescriptor: descriptor }, 'create')
  assert.equal(fields.find((field) => field.key === 'name')?.required, true)

  // 与后端 `名称不能为空` 同一判据：trim 后为空就是必填错误。
  assert.deepEqual(
    validateFormValues('system_role', { code: 'ops', name: '   ', status: 0 }, { sourceDescriptor: descriptor }, 'create'),
    ['角色名称不能为空']
  )
  assert.deepEqual(
    validateFormValues('system_role', { code: 'ops', name: '运维', status: 0 }, { sourceDescriptor: descriptor }, 'create'),
    []
  )
})

test('规则不是 required:true 时不产生必填：不把别的校验误当必填', () => {
  const descriptor = descriptorFromResourceOption({
    title: '角色管理',
    column: [
      {
        prop: 'name',
        label: '角色名称',
        rules: [{ max: 30, message: '角色名称长度不能超过 30' }]
      },
      {
        prop: 'code',
        label: '角色标识',
        rules: [{ required: 'true', message: '字符串 true 不算' }]
      }
    ]
  }, 'system_role')
  assert.deepEqual(descriptor.requiredFields, [])
  assert.equal(descriptor.fields.find((field) => field.key === 'name')?.required, undefined)
  // `required: 'true'`（字符串）是脏值：必须是布尔 true 才认。
  assert.equal(descriptor.fields.find((field) => field.key === 'code')?.required, undefined)
})

test('requiredOnly 打开时必填项在主区、非必填项进「更多字段」，展开后仍可填写', () => {
  const descriptor = descriptorFromResourceOption(ROLE_OPTION, 'system_role')
  const config = { sourceDescriptor: descriptor, requiredOnly: true }

  const groups = assetFormFieldGroups('system_role', config, 'create')
  for (const mode of ['create', 'edit']) {
    const perMode = assetFormFieldGroups('system_role', config, mode)
    assert.deepEqual(perMode.fields.map((field) => field.key), ['code', 'name', 'status'], `${mode} 主区只放三项必填`)
    assert.deepEqual(perMode.moreFields.map((field) => field.key), ['id'], `${mode} 其余字段进折叠区`)
    for (const field of perMode.fields) {
      assert.equal(field.required, true, `${mode} 的 ${field.key} 必须带必填（红星）`)
    }
  }

  // 分组只影响渲染；数据契约始终按全量字段算，展开后填的非必填值必须能提交。
  const values = { id: 7, code: 'ops', name: '运维', status: 0 }
  assert.deepEqual(
    Object.keys(formDefaults('system_role', config)).sort(),
    ['code', 'id', 'name', 'status']
  )
  assert.deepEqual(
    assetFormWriteBody('system_role', values, config, 'edit'),
    // 文本控件一律出字符串；`status` 走 legacy 接口的字符串数字（后端按 int 解析）。
    { id: '7', code: 'ops', name: '运维', status: '0' }
  )

  // 非必填字段归一后是 `required: false`，不会拿到红星。
  assert.equal(groups.moreFields.find((field) => field.key === 'id')?.required, false)
})

test('requiredOnly 不开时行为不变：没有折叠区，部门 / 岗位的表单不被收窄', () => {
  // 部门登记里只有 status 必填；默认配置下 name 仍然在主区，否则部门表单只剩状态。
  const dept = descriptorFromResourceOption({
    title: '部门管理',
    column: [
      { prop: 'id', label: '编号', addDisplay: false },
      { prop: 'name', label: '部门名称' },
      { prop: 'status', label: '状态', rules: [{ required: true }] }
    ]
  }, 'system_dept')
  const plain = assetFormFieldGroups('system_dept', { sourceDescriptor: dept }, 'create')
  assert.deepEqual(plain.fields.map((field) => field.key), ['name', 'status'])
  assert.deepEqual(plain.moreFields, [])

  const folded = assetFormFieldGroups('system_dept', { sourceDescriptor: dept, requiredOnly: true }, 'create')
  assert.deepEqual(folded.fields.map((field) => field.key), ['status'])
  assert.deepEqual(folded.moreFields.map((field) => field.key), ['name'])
})

test('requiredOnly 只认布尔 true：字符串 / false 都不打开折叠', () => {
  const descriptor = descriptorFromResourceOption(ROLE_OPTION, 'system_role')
  const plain = assetFormFieldGroups('system_role', { sourceDescriptor: descriptor }, 'create')
  assert.ok(plain.fields.length > 3, '默认平铺全部字段')
  assert.deepEqual(plain.moreFields, [])
  // 字符串 `'true'` 是脏值：与 `descriptorFromResourceOption` 对 `required` 的口径一致，
  // 只认布尔 true，避免「配置写错也悄悄生效」。
  for (const value of ['true', false, 1]) {
    const groups = assetFormFieldGroups('system_role', { sourceDescriptor: descriptor, requiredOnly: value }, 'create')
    assert.deepEqual(groups.moreFields, [], `requiredOnly=${JSON.stringify(value)} 不应折叠`)
  }
})
