-- 设置中心偏好。登录用户按 user_id 隔离；user_id = 0 为未登录共享的默认用户。
-- value 保存完整的 JSON 对象。
CREATE TABLE IF NOT EXISTS system_user_preference (
    user_id INTEGER NOT NULL,
    application TEXT NOT NULL,
    value TEXT NOT NULL,
    update_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, application)
);
