package site.addzero.platform.crud

import tools.jackson.databind.ObjectMapper
import org.apache.poi.hssf.usermodel.HSSFRichTextString
import org.apache.poi.ss.usermodel.BorderStyle
import org.apache.poi.ss.usermodel.DataValidationConstraint
import org.apache.poi.ss.usermodel.DataFormatter
import org.apache.poi.ss.usermodel.HorizontalAlignment
import org.apache.poi.ss.usermodel.IndexedColors
import org.apache.poi.ss.usermodel.VerticalAlignment
import org.apache.poi.ss.usermodel.WorkbookFactory
import org.apache.poi.xssf.usermodel.XSSFSheet
import org.apache.poi.xssf.usermodel.XSSFRichTextString
import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.crud.excel.adapter.IMPORT_DROPDOWN_OPTION_SHEET
import site.addzero.platform.crud.excel.adapter.writeExcelWorkbook
import site.addzero.platform.crud.excel.assist.CrudExcelCodec
import site.addzero.platform.crud.excel.assist.CrudExcelDictionarySnapshot
import site.addzero.platform.crud.excel.assist.readCrudExcelRows
import site.addzero.platform.crud.excel.assist.resolveRows
import site.addzero.platform.crud.excel.assist.toExportSheetColumns
import site.addzero.platform.crud.excel.assist.toImportSheetColumns
import site.addzero.platform.crud.excel.assist.writeWorkbook
import site.addzero.platform.crud.excel.model.CrudExcelColumn
import site.addzero.platform.crud.excel.model.CrudExcelDictionaryOption
import site.addzero.platform.crud.excel.model.CrudExcelExportData
import site.addzero.platform.crud.excel.model.CrudExcelSheetColumn
import site.addzero.platform.crud.excel.model.CrudExcelSpec
import site.addzero.platform.crud.excel.model.CrudExcelTemplate
import site.addzero.platform.crud.excel.model.CrudExcelTemplateColumn
import site.addzero.platform.web.platformObjectMapper
import java.io.ByteArrayInputStream

class CrudExcelOperationsTest {
    private val codec = CrudExcelCodec(
        entityClass = UniqueEntity::class,
        objectMapper = platformObjectMapper(),
        spec = CrudExcelSpec(
            importEnabled = true,
            exportEnabled = true,
            fileName = "unique-entity.xlsx",
            templateFileName = "unique-entity-template.xlsx",
            sheetName = "data",
            importColumns = listOf(
                CrudExcelColumn("code", "业务编码", required = true, type = "string"),
                CrudExcelColumn(
                    "tenant",
                    "租户编码",
                    required = true,
                    type = "string",
                    dictionaryCode = "tenant_code",
                    description = "数据所属租户。",
                ),
            ),
            exportColumns = listOf(
                CrudExcelColumn("code", "业务编码", required = true, type = "string"),
                CrudExcelColumn(
                    "tenant",
                    "租户编码",
                    required = true,
                    type = "string",
                    dictionaryCode = "tenant_code",
                    description = "数据所属租户。",
                ),
            ),
        ),
    )

    @Test
    fun `custom export projection follows metadata columns`() {
        val columns = listOf(
            CrudExcelColumn("code", "业务编码", required = true, type = "string"),
            CrudExcelColumn("statusLabel", "状态", required = false, type = "string"),
        )
        val data = CrudExcelExportData(
            rows = listOf(
                mapOf(
                    "statusLabel" to "启用",
                    "code" to "POST-001",
                ),
            ),
        )

        assertEquals(listOf(listOf("POST-001", "启用")), data.resolveRows(columns))
    }

    @Test
    fun `custom export rejects projection drift from metadata`() {
        val data = CrudExcelExportData(rows = listOf(mapOf("legacyCode" to "POST-001")))

        val error = assertThrows(IllegalArgumentException::class.java) {
            data.resolveRows(
                listOf(CrudExcelColumn("code", "业务编码", required = true, type = "string")),
            )
        }

        assertTrue(error.message.orEmpty().contains("缺少：code"))
        assertTrue(error.message.orEmpty().contains("多余：legacyCode"))
    }

    @Test
    fun `writes xlsx template and round trips jimmer entities`() {
        val dictionary = CrudExcelDictionarySnapshot(
            mapOf(
                "tenant_code" to listOf(
                    CrudExcelDictionaryOption("TIANJIN", "天津"),
                    CrudExcelDictionaryOption("BEIJING", "北京"),
                ),
            ),
        )
        val template = codec.writeTemplate(dictionary)
        val exported = codec.writeEntities(
            listOf(
                UniqueEntity {
                    code = "POST-001"
                    tenant = "TIANJIN"
                },
            ),
            dictionary,
        )

        assertArrayEquals(byteArrayOf('P'.code.toByte(), 'K'.code.toByte()), template.copyOfRange(0, 2))
        assertArrayEquals(byteArrayOf('P'.code.toByte(), 'K'.code.toByte()), exported.copyOfRange(0, 2))
        assertTrue(codec.readEntities(template, dictionary).isEmpty())
        val imported = codec.readEntities(exported, dictionary).single()
        assertEquals("POST-001", imported.code)
        assertEquals("TIANJIN", imported.tenant)
        WorkbookFactory.create(ByteArrayInputStream(template)).use { workbook ->
            assertEquals("天津", workbook.getSheet(IMPORT_DROPDOWN_OPTION_SHEET).getRow(0).getCell(0).stringCellValue)
            assertEquals("北京", workbook.getSheet(IMPORT_DROPDOWN_OPTION_SHEET).getRow(1).getCell(0).stringCellValue)
        }
        WorkbookFactory.create(ByteArrayInputStream(exported)).use { workbook ->
            val sheet = workbook.getSheetAt(0)
            assertEquals("天津", sheet.getRow(1).getCell(1).stringCellValue)
            assertEquals(2, sheet.dataValidations.size)
            assertTrue(workbook.isSheetHidden(workbook.getSheetIndex(IMPORT_DROPDOWN_OPTION_SHEET)))
        }
    }

    @Test
    fun `writes real xls content when contract keeps xls file name`() {
        val xlsCodec = CrudExcelCodec(
            entityClass = UniqueEntity::class,
            objectMapper = platformObjectMapper(),
            spec = CrudExcelSpec(
                importEnabled = true,
                exportEnabled = true,
                fileName = "legacy.xls",
                templateFileName = "legacy-template.xls",
                sheetName = "export-data",
                templateSheetName = "import-data",
                importColumns = listOf(
                    CrudExcelColumn(
                        "tenant",
                        "租户编码",
                        required = true,
                        type = "string",
                        dictionaryCode = "tenant_code",
                    ),
                ),
                exportColumns = listOf(CrudExcelColumn("code", "业务编码", required = true, type = "string")),
            ),
        )
        val dictionary = CrudExcelDictionarySnapshot(
            mapOf("tenant_code" to listOf(CrudExcelDictionaryOption("TIANJIN", "天津"))),
        )

        val template = xlsCodec.writeTemplate(dictionary)
        val exported = xlsCodec.writeEntities(listOf(UniqueEntity { code = "POST-001" }))

        assertArrayEquals(XLS_MAGIC, template.copyOfRange(0, XLS_MAGIC.size))
        assertArrayEquals(
            XLS_MAGIC,
            exported.copyOfRange(0, XLS_MAGIC.size),
        )
        WorkbookFactory.create(ByteArrayInputStream(template)).use { workbook ->
            assertEquals(1, workbook.getSheet("import-data").dataValidations.size)
            assertEquals(1, workbook.getSheetIndex(IMPORT_DROPDOWN_OPTION_SHEET))
            assertTrue(workbook.isSheetHidden(1))
            assertEquals(
                "天津",
                workbook.getSheet(IMPORT_DROPDOWN_OPTION_SHEET).getRow(0).getCell(0).stringCellValue,
            )
        }
        WorkbookFactory.create(ByteArrayInputStream(exported)).use { workbook ->
            assertEquals("export-data", workbook.getSheetAt(0).sheetName)
        }
    }

    @Test
    fun `uses independent import and export columns`() {
        val asymmetricCodec = CrudExcelCodec(
            entityClass = UniqueEntity::class,
            objectMapper = platformObjectMapper(),
            spec = CrudExcelSpec(
                importEnabled = true,
                exportEnabled = true,
                fileName = "asymmetric.xlsx",
                templateFileName = "asymmetric-template.xlsx",
                sheetName = "data",
                importColumns = listOf(
                    CrudExcelColumn("code", "业务编码", required = true, type = "string"),
                    CrudExcelColumn("tenant", "租户编码", required = true, type = "string"),
                ),
                exportColumns = listOf(
                    CrudExcelColumn("tenant", "租户编码", required = true, type = "string"),
                ),
            ),
        )

        val templateHeaders = readHeaders(asymmetricCodec.writeTemplate())
        val exportHeaders = readHeaders(
            asymmetricCodec.writeEntities(
                listOf(
                    UniqueEntity {
                        code = "POST-001"
                        tenant = "TIANJIN"
                    },
                ),
            ),
        )

        assertEquals(listOf("*业务编码", "*租户编码"), templateHeaders)
        assertEquals(listOf("*租户编码"), exportHeaders)
    }

    @Test
    fun `writes and reads custom import template`() {
        val template = CrudExcelTemplate(
            columns = listOf(
                CrudExcelTemplateColumn("设备名称", required = true, example = "1号PLC"),
                CrudExcelTemplateColumn(
                    "启用状态",
                    required = true,
                    example = "开启",
                    options = listOf("开启", "关闭"),
                ),
            ),
        )

        val bytes = template.writeWorkbook("data", "device-template.xls")
        val row = readCrudExcelRows(bytes, template).single()

        assertEquals(2, row.rowNumber)
        assertEquals(mapOf("设备名称" to "1号PLC", "启用状态" to "开启"), row.values)
        WorkbookFactory.create(ByteArrayInputStream(bytes)).use { workbook ->
            assertEquals(2, workbook.getSheet("data").dataValidations.size)
            assertTrue(workbook.isSheetHidden(workbook.getSheetIndex(IMPORT_DROPDOWN_OPTION_SHEET)))
        }
    }

    @Test
    fun `applies shared workbook decorations to xls and xlsx`() {
        listOf("decorated.xls", "decorated.xlsx").forEach { fileName ->
            val bytes = writeExcelWorkbook(
                columns = listOf(
                    CrudExcelSheetColumn("设备编码", required = true, description = "设备唯一编码。"),
                    CrudExcelSheetColumn("设备地址", required = false),
                    CrudExcelSheetColumn("设备类型", required = false, options = listOf("配电柜", "PLC")),
                ),
                rows = listOf(listOf("DEVICE-001", "一号车间", "PLC")),
                sheetName = "数据",
                fileName = fileName,
            )

            WorkbookFactory.create(ByteArrayInputStream(bytes)).use { workbook ->
                val sheet = workbook.getSheet("数据")
                val header = sheet.getRow(0).getCell(0)
                assertEquals(IndexedColors.DARK_BLUE.index, header.cellStyle.fillForegroundColor)
                assertEquals(IndexedColors.WHITE.index, workbook.getFontAt(header.cellStyle.fontIndex).color)
                assertTrue(workbook.getFontAt(header.cellStyle.fontIndex).bold)
                assertEquals(HorizontalAlignment.CENTER, header.cellStyle.alignment)
                assertEquals(VerticalAlignment.CENTER, header.cellStyle.verticalAlignment)
                assertTrue(header.cellStyle.wrapText)
                assertEquals(BorderStyle.THIN, header.cellStyle.borderBottom)
                assertEquals(28f, sheet.getRow(0).heightInPoints)
                assertEquals("必填\n字段说明：设备唯一编码。", header.cellComment.string.string)
                assertTrue(header.richStringCellValue.numFormattingRuns() > 0)
                val requiredStarColor = when (val richText = header.richStringCellValue) {
                    is HSSFRichTextString -> workbook.getFontAt(richText.getFontAtIndex(0).toInt()).color
                    is XSSFRichTextString -> richText.getFontAtIndex(0).color
                    else -> error("不支持的必填标题富文本类型")
                }
                assertEquals(IndexedColors.RED.index, requiredStarColor)
                val requiredTitleColor = when (val richText = header.richStringCellValue) {
                    is HSSFRichTextString -> workbook.getFontAt(richText.getFontAtIndex(1).toInt()).color
                    is XSSFRichTextString -> richText.getFontAtIndex(1).color
                    else -> error("不支持的必填标题富文本类型")
                }
                assertEquals(IndexedColors.WHITE.index, requiredTitleColor)
                assertEquals(IndexedColors.LIGHT_YELLOW.index, sheet.getRow(1).getCell(0).cellStyle.fillForegroundColor)
                assertEquals(IndexedColors.WHITE.index, sheet.getRow(1).getCell(1).cellStyle.fillForegroundColor)
                assertEquals(IndexedColors.LIGHT_GREEN.index, sheet.getRow(1).getCell(2).cellStyle.fillForegroundColor)
                assertTrue(sheet.paneInformation.isFreezePane)
                assertTrue(sheet.getColumnWidth(0) >= 12 * 256)
                if (sheet is XSSFSheet) {
                    assertEquals("A1:C1", sheet.ctWorksheet.autoFilter.ref)
                }
            }
        }
    }

    @Test
    fun `styles example row and configures required and dropdown validations`() {
        val template = CrudExcelTemplate(
            columns = listOf(
                CrudExcelTemplateColumn("设备编码", required = true, example = "DEVICE-001"),
                CrudExcelTemplateColumn("设备类型", required = true, options = listOf("PLC", "PLC", " ")),
                CrudExcelTemplateColumn("设备状态", options = listOf("启用", "停用")),
                CrudExcelTemplateColumn("导出备注"),
            ),
        )
        val bytes = template.writeWorkbook(
            sheetName = "数据",
            fileName = "validations.xlsx",
            metadataColumns = listOf(
                CrudExcelColumn("设备编码", "设备编码", true, "string", description = "设备唯一编码。"),
            ),
        )

        WorkbookFactory.create(ByteArrayInputStream(bytes)).use { workbook ->
            val sheet = workbook.getSheet("数据")
            val exampleCell = sheet.getRow(1).getCell(0)
            assertEquals(IndexedColors.GREY_25_PERCENT.index, exampleCell.cellStyle.fillForegroundColor)
            assertEquals(IndexedColors.BLUE.index, workbook.getFontAt(exampleCell.cellStyle.fontIndex).color)
            val validations = sheet.dataValidations.associateBy { validation ->
                validation.regions.cellRangeAddresses.single().firstColumn
            }
            val requiredText = requireNotNull(validations[0])
            assertEquals(DataValidationConstraint.ValidationType.FORMULA, requiredText.validationConstraint.validationType)
            assertEquals("LEN(TRIM(A2))>0", requiredText.validationConstraint.formula1)
            assertFalse(requiredText.emptyCellAllowed)
            val requiredDropdown = requireNotNull(validations[1])
            assertEquals(DataValidationConstraint.ValidationType.LIST, requiredDropdown.validationConstraint.validationType)
            assertFalse(requiredDropdown.emptyCellAllowed)
            assertTrue(requiredDropdown.showPromptBox)
            assertTrue(requiredDropdown.promptBoxText.contains("下拉选择"))
            assertEquals(1000, requiredDropdown.regions.cellRangeAddresses.single().lastRow)
            val optionalDropdown = requireNotNull(validations[2])
            assertTrue(optionalDropdown.emptyCellAllowed)
            assertFalse(validations.containsKey(3))
            val optionSheet = workbook.getSheet(IMPORT_DROPDOWN_OPTION_SHEET)
            assertEquals("PLC", optionSheet.getRow(0).getCell(0).stringCellValue)
            assertEquals("启用", optionSheet.getRow(0).getCell(1).stringCellValue)
            assertTrue(workbook.isSheetHidden(workbook.getSheetIndex(optionSheet)))
        }
    }

    @Test
    fun `reuses typed import options for exact matching export titles only`() {
        val importColumns = CrudExcelTemplate(
            columns = listOf(
                CrudExcelTemplateColumn("设备类型", required = true, example = "PLC", options = listOf("PLC", "配电柜")),
                CrudExcelTemplateColumn("所属产品", options = listOf("产品A")),
            ),
        ).toImportSheetColumns()
        val exportColumns = listOf(
            CrudExcelColumn("categoryNames", "设备类型", false, "string"),
            CrudExcelColumn("productName", "所属产品", false, "string"),
            CrudExcelColumn("categoryLabel", "设备类型名称", false, "string"),
        ).toExportSheetColumns(importColumns)

        assertTrue(exportColumns[0].required)
        assertEquals(listOf("PLC", "配电柜"), exportColumns[0].options)
        assertEquals(listOf("产品A"), exportColumns[1].options)
        assertTrue(exportColumns[2].options.isEmpty())
        assertFalse(exportColumns[2].required)
    }
}

private val XLS_MAGIC = byteArrayOf(
    0xD0.toByte(),
    0xCF.toByte(),
    0x11,
    0xE0.toByte(),
    0xA1.toByte(),
    0xB1.toByte(),
    0x1A,
    0xE1.toByte(),
)

private fun readHeaders(bytes: ByteArray): List<String> {
    return WorkbookFactory.create(ByteArrayInputStream(bytes)).use { workbook ->
        val row = workbook.getSheetAt(0).getRow(0)
        val formatter = DataFormatter()
        (0 until row.lastCellNum.toInt()).map { columnIndex ->
            formatter.formatCellValue(row.getCell(columnIndex))
        }
    }
}
