UPDATE lowcode_api_contract
SET package_name = regexp_replace(package_name, '\.contract$', ''),
    version = version + 1,
    update_time = TIMESTAMP '2026-08-19 00:10:00'
WHERE target_module = ':lib:biz:iot'
  AND package_name LIKE '%.contract';
