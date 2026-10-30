app:
  profile:
    active: dev
  studio:
    enabled: "$STUDIO_ENABLED:true"
    # 开发环境默认放行应用伴生业务库，便于本地直接编辑元数据。
    editableContributors: "$STUDIO_EDITABLE_CONTRIBUTORS:{{APPLICATION_LIBRARY_ID}}"
  security:
    # 开发环境默认关闭令牌与 REST 权限校验。
    tokenValidation: "$TOKEN_VALIDATION:false"
    restPermissionValidation: "$REST_PERMISSION_VALIDATION:false"
