-- 设置中心偏好。登录用户按 user_id 隔离；user_id = 0 为未登录共享的默认用户。
-- value 保存完整的 JSON 对象。
CREATE TABLE IF NOT EXISTS system_user_preference (
    user_id BIGINT NOT NULL,
    application VARCHAR(128) NOT NULL,
    value TEXT NOT NULL,
    update_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, application)
);

COMMENT ON TABLE system_user_preference IS '按应用保存的设置中心偏好：登录用户按 user_id 隔离，user_id = 0 为匿名共享默认用户。';
COMMENT ON COLUMN system_user_preference.user_id IS '用户编号，来自已验证令牌；未登录为 0（匿名共享默认用户）；不接受客户端传入。';
COMMENT ON COLUMN system_user_preference.application IS '应用标识，用于隔离同一用户在不同应用的偏好。';
COMMENT ON COLUMN system_user_preference.value IS '设置 JSON 对象，由服务端原样保存。';
