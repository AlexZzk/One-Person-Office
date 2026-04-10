import { Injectable, Logger } from '@nestjs/common'
import { readFileSync, writeFileSync, existsSync } from 'fs'
import type { IToolHandler, ToolOutput } from '../interfaces/tool-handler.interface'

export interface PdfInput {
  operation: 'read' | 'create' | 'merge'
  filePath?: string       // read / merge source
  outputPath?: string     // create / merge destination
  content?: string        // text content for create
  title?: string          // document title for create
  sourcePaths?: string[]  // list of PDFs to merge
  pageRange?: string      // e.g. "1-3" for partial read (future)
}

/**
 * PdfHandler — 读取与创建 PDF
 *
 * 操作：
 *   read   — 读取 PDF 文件，提取文本内容（使用 pdf-parse）
 *   create — 从文本生成新 PDF（使用 pdf-lib）
 *   merge  — 合并多个 PDF 文件（使用 pdf-lib）
 */
@Injectable()
export class PdfHandler implements IToolHandler {
  private readonly logger = new Logger(PdfHandler.name)

  async execute(input: Record<string, unknown>, _config: Record<string, unknown> = {}): Promise<ToolOutput> {
    const { operation, filePath, outputPath, content, title, sourcePaths } = input as unknown as PdfInput

    switch (operation) {
      case 'read':   return this.readPdf(filePath)
      case 'create': return this.createPdf(outputPath, content, title)
      case 'merge':  return this.mergePdf(sourcePaths, outputPath)
      default:
        return { data: { success: false, error: `Unknown operation: ${operation}. Supported: read, create, merge` } }
    }
  }

  private async readPdf(filePath?: string): Promise<ToolOutput> {
    if (!filePath) return { data: { success: false, error: '"filePath" is required for read operation' } }
    if (!existsSync(filePath)) return { data: { success: false, error: `File not found: ${filePath}` } }

    let pdfParse: any
    try {
      pdfParse = require('pdf-parse')
    } catch {
      return { data: { success: false, error: 'pdf-parse is not installed. Run: pnpm add pdf-parse' } }
    }

    try {
      const buffer = readFileSync(filePath)
      const data = await pdfParse(buffer)
      this.logger.log(`[pdf] read: ${filePath} (${data.numpages} pages)`)
      return {
        data: {
          success: true,
          filePath,
          pages: data.numpages,
          text: data.text,
          info: data.info,
        },
      }
    } catch (err: any) {
      this.logger.warn(`[pdf] read failed: ${err.message}`)
      return { data: { success: false, error: err.message, filePath } }
    }
  }

  private async createPdf(outputPath?: string, content?: string, title?: string): Promise<ToolOutput> {
    if (!outputPath) return { data: { success: false, error: '"outputPath" is required for create operation' } }
    if (!content) return { data: { success: false, error: '"content" is required for create operation' } }

    let pdfLib: any
    try {
      pdfLib = require('pdf-lib')
    } catch {
      return { data: { success: false, error: 'pdf-lib is not installed. Run: pnpm add pdf-lib' } }
    }

    try {
      const { PDFDocument, rgb, StandardFonts } = pdfLib
      const pdfDoc = await PDFDocument.create()
      if (title) pdfDoc.setTitle(title)

      const font = await pdfDoc.embedFont(StandardFonts.Helvetica)
      const fontSize = 12
      const margin = 50
      const lineHeight = fontSize * 1.5

      const lines = content.split('\n')
      let page = pdfDoc.addPage()
      let { width, height } = page.getSize()
      let y = height - margin

      for (const line of lines) {
        if (y < margin) {
          page = pdfDoc.addPage()
          ;({ width, height } = page.getSize())
          y = height - margin
        }
        // Simple word wrap (rough approximation)
        const maxWidth = width - margin * 2
        const words = line.split(' ')
        let currentLine = ''
        for (const word of words) {
          const testLine = currentLine ? `${currentLine} ${word}` : word
          const testWidth = font.widthOfTextAtSize(testLine, fontSize)
          if (testWidth > maxWidth && currentLine) {
            page.drawText(currentLine, { x: margin, y, size: fontSize, font, color: rgb(0, 0, 0) })
            y -= lineHeight
            currentLine = word
            if (y < margin) {
              page = pdfDoc.addPage()
              ;({ width, height } = page.getSize())
              y = height - margin
            }
          } else {
            currentLine = testLine
          }
        }
        if (currentLine) {
          page.drawText(currentLine, { x: margin, y, size: fontSize, font, color: rgb(0, 0, 0) })
        }
        y -= lineHeight
      }

      const pdfBytes = await pdfDoc.save()
      writeFileSync(outputPath, pdfBytes)
      this.logger.log(`[pdf] created: ${outputPath}`)
      return {
        data: {
          success: true,
          outputPath,
          pages: pdfDoc.getPageCount(),
          sizeBytes: pdfBytes.length,
        },
      }
    } catch (err: any) {
      this.logger.warn(`[pdf] create failed: ${err.message}`)
      return { data: { success: false, error: err.message } }
    }
  }

  private async mergePdf(sourcePaths?: string[], outputPath?: string): Promise<ToolOutput> {
    if (!sourcePaths?.length) return { data: { success: false, error: '"sourcePaths" is required for merge operation' } }
    if (!outputPath) return { data: { success: false, error: '"outputPath" is required for merge operation' } }

    let pdfLib: any
    try {
      pdfLib = require('pdf-lib')
    } catch {
      return { data: { success: false, error: 'pdf-lib is not installed. Run: pnpm add pdf-lib' } }
    }

    try {
      const { PDFDocument } = pdfLib
      const mergedDoc = await PDFDocument.create()

      for (const src of sourcePaths) {
        if (!existsSync(src)) return { data: { success: false, error: `Source file not found: ${src}` } }
        const srcBytes = readFileSync(src)
        const srcDoc = await PDFDocument.load(srcBytes)
        const pages = await mergedDoc.copyPages(srcDoc, srcDoc.getPageIndices())
        pages.forEach((p: any) => mergedDoc.addPage(p))
      }

      const mergedBytes = await mergedDoc.save()
      writeFileSync(outputPath, mergedBytes)
      this.logger.log(`[pdf] merged ${sourcePaths.length} files → ${outputPath}`)
      return {
        data: {
          success: true,
          outputPath,
          pages: mergedDoc.getPageCount(),
          sourceCount: sourcePaths.length,
          sizeBytes: mergedBytes.length,
        },
      }
    } catch (err: any) {
      this.logger.warn(`[pdf] merge failed: ${err.message}`)
      return { data: { success: false, error: err.message } }
    }
  }
}
