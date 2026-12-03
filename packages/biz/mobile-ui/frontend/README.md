# Frontend

路由页面按 `views/<域>/<切片>/` 放置。这里三页都在 `views/mobile/` 下，所以目录 URL 是 `/mobile`、
页面是 `/mobile/{home,edit,me}` —— **URL 取文件位置**，页面锚点只写 `name` + `parentName`，
不写 `path` / `parent`。`views/mobile/me/index.vue` 装配 `mobile/MyPage.vue` 静态展示稿。
