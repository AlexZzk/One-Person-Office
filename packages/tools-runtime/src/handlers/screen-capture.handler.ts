import { Injectable, Logger } from '@nestjs/common'
import { exec, execFile, spawn } from 'child_process'
import { promisify } from 'util'
import { mkdtempSync, readFileSync, existsSync, statSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { IToolHandler, ToolOutput } from '../interfaces/tool-handler.interface'

const execAsync = promisify(exec)
const execFileAsync = promisify(execFile)

export interface ScreenCaptureInput {
  /**
   * 'screenshot' = 单帧截图（默认）
   * 'record'     = 录制视频，需要 ffmpeg 在 PATH
   */
  mode?: 'screenshot' | 'record'
  /** 录制秒数（mode=record 才生效），默认 5 */
  durationSec?: number
  /**
   * 输出路径；不指定时落到 OS 临时目录并以 base64 形式返回（不超过 ~6MB）。
   * 录像建议显式指定。
   */
  outputPath?: string
  /** 是否在 data 里返回 base64 (默认 mode=screenshot 时 true，record 时 false 以免太大) */
  returnBase64?: boolean
}

interface PlatformCmd {
  cmd: string
  args: (out: string) => string[]
}

/**
 * 检测平台对应的截图命令。返回 null 表示未发现可用工具。
 */
function findScreenshotCmd(): PlatformCmd | null {
  const plat = process.platform
  if (plat === 'darwin') {
    return { cmd: 'screencapture', args: (out) => ['-x', out] }
  }
  if (plat === 'linux') {
    // 偏好顺序：grim (Wayland) > scrot > gnome-screenshot > maim > import (ImageMagick)
    const candidates = [
      { cmd: 'grim', args: (out: string) => [out] },
      { cmd: 'scrot', args: (out: string) => ['-o', out] },
      { cmd: 'gnome-screenshot', args: (out: string) => ['-f', out] },
      { cmd: 'maim', args: (out: string) => [out] },
      { cmd: 'import', args: (out: string) => ['-window', 'root', out] },
    ]
    for (const c of candidates) {
      if (binaryExists(c.cmd)) return c
    }
    return null
  }
  if (plat === 'win32') {
    // PowerShell + System.Windows.Forms 截图脚本（无需第三方）
    return {
      cmd: 'powershell',
      args: (out) => [
        '-NoProfile', '-Command',
        `Add-Type -AssemblyName System.Windows.Forms; ` +
        `Add-Type -AssemblyName System.Drawing; ` +
        `$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; ` +
        `$bitmap = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height; ` +
        `$g = [System.Drawing.Graphics]::FromImage($bitmap); ` +
        `$g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size); ` +
        `$bitmap.Save('${out.replace(/\\/g, '\\\\')}', [System.Drawing.Imaging.ImageFormat]::Png); ` +
        `$g.Dispose(); $bitmap.Dispose();`,
      ],
    }
  }
  return null
}

function binaryExists(bin: string): boolean {
  try {
    if (process.platform === 'win32') {
      // best-effort: skip on win
      return true
    }
    require('child_process').execSync(`command -v ${bin}`, { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

/**
 * ScreenCaptureHandler — 跨平台截屏 / 录屏
 *
 * 实现策略（轻量版，2026-05-12 引入）：
 *   - screenshot: 调用 OS 自带二进制 (screencapture / scrot / grim / PowerShell)
 *   - record:     需要 ffmpeg；x11grab(Linux)、avfoundation(macOS)、gdigrab(Windows)
 *   - 未检测到对应二进制时返回 NOT_AVAILABLE，错误里写清楚安装方法
 *
 * 不假装成功：所有失败都以 success=false 返回。
 */
@Injectable()
export class ScreenCaptureHandler implements IToolHandler {
  private readonly logger = new Logger(ScreenCaptureHandler.name)

  async execute(input: Record<string, unknown>, _config: Record<string, unknown> = {}): Promise<ToolOutput> {
    const {
      mode = 'screenshot',
      durationSec = 5,
      outputPath,
      returnBase64,
    } = (input ?? {}) as ScreenCaptureInput

    if (mode !== 'screenshot' && mode !== 'record') {
      return { data: { success: false, error: `mode must be 'screenshot' | 'record', got '${mode}'` } }
    }

    if (mode === 'screenshot') {
      return this.screenshot(outputPath, returnBase64 ?? true)
    }
    return this.record(durationSec, outputPath, returnBase64 ?? false)
  }

  // ── screenshot ───────────────────────────────────────────────────────────

  private async screenshot(outputPath?: string, returnBase64 = true): Promise<ToolOutput> {
    const cmd = findScreenshotCmd()
    if (!cmd) {
      return {
        data: {
          success: false,
          code: 'NOT_AVAILABLE',
          error: `No screenshot binary available on ${process.platform}. ` +
            `Install: linux→scrot/grim/gnome-screenshot/maim/imagemagick; macOS→screencapture (system built-in); windows→powershell (built-in).`,
        },
      }
    }

    const target = outputPath ?? join(mkdtempSync(join(tmpdir(), 'claw-shot-')), 'screenshot.png')

    try {
      await execFileAsync(cmd.cmd, cmd.args(target), { timeout: 15_000 })
    } catch (err: any) {
      return {
        data: { success: false, code: 'CAPTURE_FAILED', error: err?.message ?? String(err), tool: cmd.cmd, path: target },
      }
    }

    if (!existsSync(target)) {
      return {
        data: { success: false, code: 'OUTPUT_MISSING', error: `${cmd.cmd} returned 0 but ${target} was not produced.` },
      }
    }

    const size = statSync(target).size
    const result: Record<string, unknown> = {
      success: true,
      mode: 'screenshot',
      tool: cmd.cmd,
      path: target,
      sizeBytes: size,
      mimeType: 'image/png',
    }

    if (returnBase64 && size <= 6 * 1024 * 1024) {
      result.base64 = readFileSync(target).toString('base64')
    } else if (returnBase64) {
      result.note = `image too large for inline base64 (${size} bytes); read it from path.`
    }

    return { data: result }
  }

  // ── record ──────────────────────────────────────────────────────────────

  private async record(durationSec: number, outputPath?: string, returnBase64 = false): Promise<ToolOutput> {
    if (!Number.isFinite(durationSec) || durationSec <= 0 || durationSec > 120) {
      return { data: { success: false, error: 'durationSec must be a number in (0, 120].' } }
    }
    if (!binaryExists('ffmpeg')) {
      return {
        data: {
          success: false,
          code: 'NOT_AVAILABLE',
          error: 'ffmpeg not found in PATH. Install ffmpeg (apt/brew/choco) to enable screen recording.',
        },
      }
    }

    const target = outputPath ?? join(mkdtempSync(join(tmpdir(), 'claw-rec-')), 'screen.mp4')
    const args = this.ffmpegArgsFor(durationSec, target)
    if (!args) {
      return { data: { success: false, code: 'UNSUPPORTED_PLATFORM', error: `Screen recording is not configured for ${process.platform}.` } }
    }

    this.logger.log(`[screen-capture] ffmpeg ${args.join(' ')}`)
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] })
    const stderr: string[] = []
    child.stderr.on('data', (chunk: Buffer) => { stderr.push(chunk.toString()) })

    const exitCode: number = await new Promise((resolve) => {
      child.on('close', (code) => resolve(code ?? -1))
    })

    if (exitCode !== 0 || !existsSync(target)) {
      return {
        data: {
          success: false,
          code: 'RECORD_FAILED',
          exitCode,
          stderr: stderr.join('').slice(-2000),
          error: `ffmpeg exited with ${exitCode}; recording was not produced.`,
        },
      }
    }

    const size = statSync(target).size
    const result: Record<string, unknown> = {
      success: true,
      mode: 'record',
      tool: 'ffmpeg',
      path: target,
      sizeBytes: size,
      durationSec,
      mimeType: 'video/mp4',
    }
    if (returnBase64 && size <= 6 * 1024 * 1024) {
      result.base64 = readFileSync(target).toString('base64')
    } else if (returnBase64) {
      result.note = `video too large for inline base64 (${size} bytes); read it from path.`
    }
    return { data: result }
  }

  private ffmpegArgsFor(durationSec: number, target: string): string[] | null {
    if (process.platform === 'linux') {
      const display = process.env.DISPLAY ?? ':0.0'
      return ['-y', '-f', 'x11grab', '-framerate', '15', '-i', display, '-t', String(durationSec), '-pix_fmt', 'yuv420p', target]
    }
    if (process.platform === 'darwin') {
      return ['-y', '-f', 'avfoundation', '-framerate', '15', '-i', '1:none', '-t', String(durationSec), '-pix_fmt', 'yuv420p', target]
    }
    if (process.platform === 'win32') {
      return ['-y', '-f', 'gdigrab', '-framerate', '15', '-i', 'desktop', '-t', String(durationSec), '-pix_fmt', 'yuv420p', target]
    }
    return null
  }
}
