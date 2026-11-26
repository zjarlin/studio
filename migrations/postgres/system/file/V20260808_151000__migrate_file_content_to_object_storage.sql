INSERT INTO platform_object_storage(object_key, content, content_length, created_at, updated_at)
SELECT path, content, octet_length(content), create_time, update_time
FROM infra_file_content
WHERE deleted = 0
ON CONFLICT (object_key) DO NOTHING;
