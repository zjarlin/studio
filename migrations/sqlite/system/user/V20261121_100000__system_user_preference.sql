-- 用户级设置中心偏好。按用户与应用隔离，value 保存完整的 JSON 对象。
CREATE TABLE IF NOT EXISTS system_user_preference (
    user_id INTEGER NOT NULL,
    application TEXT NOT NULL,
    value TEXT NOT NULL,
    update_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, application)
);
