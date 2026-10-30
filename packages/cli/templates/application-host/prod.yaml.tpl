app:
  profile:
    active: prod
  studio:
    # 生产同样安装 Studio 路由；访问控制由宿主登录态与访问策略负责。
    enabled: "$STUDIO_ENABLED:true"
    # 登录即访问：只校验宿主签发的有效令牌，不要求细粒度 REST 权限。
    loginOnly: "$STUDIO_LOGIN_ONLY:true"
    # 管理员可维护的额外元数据 contributor（逗号分隔）；留空只允许编辑宿主自身。
    editableContributors: "$STUDIO_EDITABLE_CONTRIBUTORS:"
  security:
    # 生产环境默认开启令牌与 REST 权限校验。
    tokenValidation: "$TOKEN_VALIDATION:true"
    restPermissionValidation: "$REST_PERMISSION_VALIDATION:true"
