import { Injectable, Logger } from '@nestjs/common'
import type { IToolHandler, ToolOutput } from '../interfaces/tool-handler.interface'

export interface BrowserConfig {
  headless?: boolean   // default true
  proxy?: string       // e.g. "http://proxy:8080"
  timeout?: number     // ms, default 30000
}

export interface BrowserAction {
  type: 'click' | 'type' | 'wait' | 'scroll' | 'select' | 'press'
  selector?: string
  text?: string
  key?: string
  duration?: number
  value?: string
}

export interface BrowserInput {
  url: string
  actions?: BrowserAction[]
  screenshot?: boolean       // capture screenshot after actions
  extractText?: boolean      // extract page text content
  extractHtml?: boolean      // extract page HTML
  waitFor?: string           // CSS selector to wait for after navigation
  timeout?: number
}

/**
 * BrowserAutomationHandler — 使用 Playwright 控制浏览器
 *
 * 依赖：playwright（需手动安装）
 *   pnpm add playwright
 *   npx playwright install chromium
 *
 * 配置（configSchema）由 Person 授权时填写：
 *   headless, proxy（可选）
 *
 * 输入：url（必填）+ 可选的 actions 序列 + 截图/文本提取选项
 */
@Injectable()
export class BrowserAutomationHandler implements IToolHandler {
  private readonly logger = new Logger(BrowserAutomationHandler.name)

  async execute(input: Record<string, unknown>, config: Record<string, unknown> = {}): Promise<ToolOutput> {
    const {
      url,
      actions = [],
      screenshot = false,
      extractText = true,
      extractHtml = false,
      waitFor,
      timeout = 30000,
    } = input as unknown as BrowserInput

    if (!url) {
      return { data: { success: false, error: '"url" is required' } }
    }

    const cfg = config as unknown as BrowserConfig
    const headless = cfg.headless ?? true

    let playwright: any
    try {
      playwright = require('playwright')
    } catch {
      return {
        data: {
          success: false,
          error: 'playwright is not installed. Run: pnpm add playwright && npx playwright install chromium',
        },
      }
    }

    const launchOptions: any = { headless }
    if (cfg.proxy) {
      launchOptions.proxy = { server: cfg.proxy }
    }

    this.logger.log(`[browser] navigating to ${url}`)
    const browser = await playwright.chromium.launch(launchOptions)
    const context = await browser.newContext({ ignoreHTTPSErrors: true })
    const page = await context.newPage()
    page.setDefaultTimeout(timeout)

    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout })

      if (waitFor) {
        await page.waitForSelector(waitFor, { timeout })
      }

      // Execute actions
      for (const action of actions as BrowserAction[]) {
        switch (action.type) {
          case 'click':
            if (action.selector) await page.click(action.selector)
            break
          case 'type':
            if (action.selector && action.text) await page.fill(action.selector, action.text)
            break
          case 'press':
            if (action.key) await page.keyboard.press(action.key)
            break
          case 'wait':
            await page.waitForTimeout(action.duration ?? 1000)
            break
          case 'scroll':
            await page.evaluate('window.scrollBy(0, 500)')
            break
          case 'select':
            if (action.selector && action.value) await page.selectOption(action.selector, action.value)
            break
        }
      }

      const result: Record<string, unknown> = { success: true, url }

      if (extractText) {
        result.text = await page.evaluate('document.body?.innerText ?? ""')
      }
      if (extractHtml) {
        result.html = await page.content()
      }
      result.title = await page.title()
      result.finalUrl = page.url()

      if (screenshot) {
        const screenshotBuffer = await page.screenshot({ fullPage: false })
        result.screenshot = screenshotBuffer.toString('base64')
        result.screenshotMimeType = 'image/png'
      }

      this.logger.log(`[browser] done: ${result.finalUrl}`)
      return { data: result }
    } catch (err: any) {
      this.logger.warn(`[browser] error: ${err.message}`)
      return { data: { success: false, error: err.message, url } }
    } finally {
      await browser.close()
    }
  }
}
