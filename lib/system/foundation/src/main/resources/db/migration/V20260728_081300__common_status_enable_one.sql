UPDATE system_dict_data
SET status = 1
WHERE status = 0;

UPDATE system_dict_type
SET status = 1
WHERE status = 0;

UPDATE system_dict_data
SET label = CASE value
                WHEN '0' THEN '关闭'
                WHEN '1' THEN '开启'
            END,
    remark = CASE value
                 WHEN '0' THEN '关闭状态'
                 WHEN '1' THEN '开启状态'
             END,
    sort = CASE value
               WHEN '0' THEN 2
               WHEN '1' THEN 1
           END,
    color_type = CASE value
                     WHEN '0' THEN 'info'
                     WHEN '1' THEN 'primary'
                 END
WHERE dict_type = 'common_status'
  AND value IN ('0', '1');
