module.exports = {
  root: true,
  env: { browser: true, node: true, es2022: true },
  extends: [
    'eslint:recommended',
    'plugin:vue/vue3-recommended',
    'plugin:@typescript-eslint/recommended',
    'prettier'
  ],
  parser: 'vue-eslint-parser',
  parserOptions: {
    parser: '@typescript-eslint/parser',
    sourceType: 'module',
    ecmaVersion: 'latest'
  },
  rules: {
    'vue/multi-word-component-names': 'off',
    // 弃用：v-hasPermi / v-hasRole 是运行期指令，只能把 DOM 藏起来；组件已经 setup/mounted，
    // onMounted 里的接口照发。存量由构建期的 demotePermissionDirectives() 降级成 v-if 兜底，
    // 新代码请写 <Auth permi="..."> / <Auth role="...">，或 v-if="$hasPermi([...])"。
    // 选择器必须忽略大小写：vue-eslint-parser 会把指令名转成小写（hasPermi -> haspermi）。
    'vue/no-restricted-syntax': [
      'error',
      {
        selector: 'VAttribute[directive=true][key.name.name=/^(haspermi|hasrole)$/i]',
        message:
          'v-hasPermi / v-hasRole 已弃用：运行期指令不会阻止组件挂载，被隐藏组件的接口仍会被调用。' +
          '请改用 <Auth permi="..."> / <Auth role="...">，或 v-if="$hasPermi([...])"。'
      }
    ]
  },
  // 生成页面使用 Vite 自动导入的 Vue API；与复制的公共页面一样交给类型检查和构建校验。
  ignorePatterns: [
    'dist',
    'node_modules',
    'pnpm-lock.yaml',
    'src/page-packages',
    'src/api',
    'src/views/generated'
  ]
}
