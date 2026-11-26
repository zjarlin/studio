-- URL 由 StoredFile.id 计算，数据库只保留对象存储相对路径。
ALTER TABLE IF EXISTS infra_file
    DROP COLUMN IF EXISTS url;
