app:
  profile:
    active: dev
  security:
    # 开发环境默认关闭令牌与 REST 权限校验。
    tokenValidation: "$TOKEN_VALIDATION:false"
    restPermissionValidation: "$REST_PERMISSION_VALIDATION:false"
