import { Injectable, Logger } from '@nestjs/common'
import { readFileSync, writeFileSync, existsSync } from 'fs'
import { extname } from 'path'
import type { IToolHandler, ToolOutput } from '../interfaces/tool-handler.interface'

export interface OfficeInput {
  operation: 'read' | 'create' | 'append'
  filePath?: string          // read source / append target
  outputPath?: string        // create destination
  format?: 'docx' | 'xlsx' | 'auto'  // auto-detect from extension
  // For Word (docx)
  content?: string           // plain text content for create/append
  // For Excel (xlsx)
  sheetName?: string         // sheet name, default "Sheet1"
  rows?: Array<Array<string | number | boolean | null>>  // 2D data for xlsx create
  rowData?: Record<string, unknown>[]   // array of objects to append as rows
}

/**
 * OfficeHandler — 读写 Word (docx) 和 Excel (xlsx) 文件
 *
 * 操作：
 *   read   — 读取 docx 文本 / xlsx 数据
 *   create — 从内容创建 docx 或 xlsx
 *   append — 向已有 xlsx 追加行数据
 *
 * 依赖：docx（Word 生成）、xlsx（Excel 读写）、mammoth（Word 读取）
 */
@Injectable()
export class OfficeHandler implements IToolHandler {
  private readonly logger = new Logger(OfficeHandler.name)

  async execute(input: Record<string, unknown>, _config: Record<string, unknown> = {}): Promise<ToolOutput> {
    const { operation, filePath, outputPath, format, content, sheetName, rows, rowData } =
      input as unknown as OfficeInput

    // Determine file format
    const ext = (format === 'auto' || !format)
      ? extname(filePath ?? outputPath ?? '').toLowerCase()
      : `.${format}`

    const isXlsx = ext === '.xlsx' || ext === '.xls' || format === 'xlsx'
    const isDocx = ext === '.docx' || ext === '.doc' || format === 'docx'

    if (!isXlsx && !isDocx) {
      return {
        data: {
          success: false,
          error: 'Cannot determine file format. Set "format" to "docx" or "xlsx", or use a file with .docx/.xlsx extension.',
        },
      }
    }

    switch (operation) {
      case 'read':
        return isXlsx ? this.readXlsx(filePath) : this.readDocx(filePath)
      case 'create':
        return isXlsx ? this.createXlsx(outputPath, rows, sheetName) : this.createDocx(outputPath, content)
      case 'append':
        return isXlsx
          ? this.appendXlsx(filePath ?? outputPath, rowData, sheetName)
          : { data: { success: false, error: 'append is only supported for xlsx format' } }
      default:
        return { data: { success: false, error: `Unknown operation: ${operation}. Supported: read, create, append` } }
    }
  }

  // ── Word (docx) ────────────────────────────────────────────────────────────

  private async readDocx(filePath?: string): Promise<ToolOutput> {
    if (!filePath) return { data: { success: false, error: '"filePath" is required for read operation' } }
    if (!existsSync(filePath)) return { data: { success: false, error: `File not found: ${filePath}` } }

    let mammoth: any
    try {
      mammoth = require('mammoth')
    } catch {
      return { data: { success: false, error: 'mammoth is not installed. Run: pnpm add mammoth' } }
    }

    try {
      const result = await mammoth.extractRawText({ path: filePath })
      this.logger.log(`[office] read docx: ${filePath}`)
      return {
        data: {
          success: true,
          filePath,
          format: 'docx',
          text: result.value,
          warnings: result.messages?.map((m: any) => m.message) ?? [],
        },
      }
    } catch (err: any) {
      this.logger.warn(`[office] read docx failed: ${err.message}`)
      return { data: { success: false, error: err.message, filePath } }
    }
  }

  private async createDocx(outputPath?: string, content?: string): Promise<ToolOutput> {
    if (!outputPath) return { data: { success: false, error: '"outputPath" is required for create operation' } }
    if (!content) return { data: { success: false, error: '"content" is required for docx create operation' } }

    let docxLib: any
    try {
      docxLib = require('docx')
    } catch {
      return { data: { success: false, error: 'docx is not installed. Run: pnpm add docx' } }
    }

    try {
      const { Document, Packer, Paragraph, TextRun } = docxLib

      const paragraphs = content.split('\n').map(
        (line: string) => new Paragraph({ children: [new TextRun(line)] }),
      )

      const doc = new Document({ sections: [{ children: paragraphs }] })
      const buffer = await Packer.toBuffer(doc)
      writeFileSync(outputPath, buffer)

      this.logger.log(`[office] created docx: ${outputPath}`)
      return {
        data: {
          success: true,
          outputPath,
          format: 'docx',
          sizeBytes: buffer.length,
        },
      }
    } catch (err: any) {
      this.logger.warn(`[office] create docx failed: ${err.message}`)
      return { data: { success: false, error: err.message } }
    }
  }

  // ── Excel (xlsx) ───────────────────────────────────────────────────────────

  private readXlsx(filePath?: string): ToolOutput {
    if (!filePath) return { data: { success: false, error: '"filePath" is required for read operation' } }
    if (!existsSync(filePath)) return { data: { success: false, error: `File not found: ${filePath}` } }

    let XLSX: any
    try {
      XLSX = require('xlsx')
    } catch {
      return { data: { success: false, error: 'xlsx is not installed. Run: pnpm add xlsx' } }
    }

    try {
      const workbook = XLSX.readFile(filePath)
      const sheets: Record<string, unknown> = {}

      for (const sheetName of workbook.SheetNames) {
        const sheet = workbook.Sheets[sheetName]
        sheets[sheetName] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null })
      }

      this.logger.log(`[office] read xlsx: ${filePath} (${workbook.SheetNames.length} sheets)`)
      return {
        data: {
          success: true,
          filePath,
          format: 'xlsx',
          sheetNames: workbook.SheetNames,
          sheets,
        },
      }
    } catch (err: any) {
      this.logger.warn(`[office] read xlsx failed: ${err.message}`)
      return { data: { success: false, error: err.message, filePath } }
    }
  }

  private createXlsx(
    outputPath?: string,
    rows?: Array<Array<string | number | boolean | null>>,
    sheetName = 'Sheet1',
  ): ToolOutput {
    if (!outputPath) return { data: { success: false, error: '"outputPath" is required for create operation' } }
    if (!rows?.length) return { data: { success: false, error: '"rows" is required for xlsx create operation' } }

    let XLSX: any
    try {
      XLSX = require('xlsx')
    } catch {
      return { data: { success: false, error: 'xlsx is not installed. Run: pnpm add xlsx' } }
    }

    try {
      const worksheet = XLSX.utils.aoa_to_sheet(rows)
      const workbook = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(workbook, worksheet, sheetName)
      XLSX.writeFile(workbook, outputPath)

      this.logger.log(`[office] created xlsx: ${outputPath}`)
      return {
        data: {
          success: true,
          outputPath,
          format: 'xlsx',
          sheetName,
          rowCount: rows.length,
        },
      }
    } catch (err: any) {
      this.logger.warn(`[office] create xlsx failed: ${err.message}`)
      return { data: { success: false, error: err.message } }
    }
  }

  private appendXlsx(
    filePath?: string,
    rowData?: Record<string, unknown>[],
    sheetName = 'Sheet1',
  ): ToolOutput {
    if (!filePath) return { data: { success: false, error: '"filePath" is required for append operation' } }
    if (!rowData?.length) return { data: { success: false, error: '"rowData" is required for append operation' } }

    let XLSX: any
    try {
      XLSX = require('xlsx')
    } catch {
      return { data: { success: false, error: 'xlsx is not installed. Run: pnpm add xlsx' } }
    }

    try {
      let workbook: any
      if (existsSync(filePath)) {
        workbook = XLSX.readFile(filePath)
      } else {
        workbook = XLSX.utils.book_new()
        XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([]), sheetName)
      }

      const sheet = workbook.Sheets[sheetName] ?? workbook.Sheets[workbook.SheetNames[0]]
      XLSX.utils.sheet_add_json(sheet, rowData, { skipHeader: !!existsSync(filePath), origin: -1 })
      XLSX.writeFile(workbook, filePath)

      this.logger.log(`[office] appended ${rowData.length} rows to xlsx: ${filePath}`)
      return {
        data: {
          success: true,
          filePath,
          format: 'xlsx',
          rowsAdded: rowData.length,
        },
      }
    } catch (err: any) {
      this.logger.warn(`[office] append xlsx failed: ${err.message}`)
      return { data: { success: false, error: err.message } }
    }
  }
}
