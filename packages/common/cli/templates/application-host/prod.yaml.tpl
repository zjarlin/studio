app:
  profile:
    active: prod
  security:
    # 生产环境默认开启令牌与 REST 权限校验。
    tokenValidation: "$TOKEN_VALIDATION:true"
    restPermissionValidation: "$REST_PERMISSION_VALIDATION:true"
