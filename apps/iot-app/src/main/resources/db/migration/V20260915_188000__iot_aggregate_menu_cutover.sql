-- Preserve configured menu rows/permissions and record the four superseded entry points.
INSERT INTO iot_import_note(source_type,source_id,reason,document)
SELECT 'system_menu',id,'Entry moved to product/device assembly; previous menu settings retained',to_jsonb(m)
FROM system_menu m WHERE component IN ('generated/IotDriverBinding/index','generated/IotProtocol/index','generated/IotThingModel/index','iot/collection/index');
UPDATE system_menu SET visible=false,status=0
WHERE component IN ('generated/IotDriverBinding/index','generated/IotProtocol/index','generated/IotThingModel/index','iot/collection/index');
