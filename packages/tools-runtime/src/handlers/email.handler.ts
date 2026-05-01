import { Injectable, Logger } from '@nestjs/common'
import type { IToolHandler, ToolOutput } from '../interfaces/tool-handler.interface'

export interface EmailConfig {
  smtp_host: string
  smtp_port?: number
  from_address: string
  password: string
  secure?: boolean       // TLS (default true when port=465)
  proxy?: string         // e.g. "http://proxy:8080"
  // IMAP (receiving)
  imap_host?: string
  imap_port?: number
}

export interface EmailInput {
  operation: 'send' | 'receive'
  // send
  to?: string | string[]
  cc?: string | string[]
  subject?: string
  body?: string
  html?: boolean
  // receive
  folder?: string
  limit?: number
}

/**
 * EmailHandler — 收发邮件
 *
 * 配置（configSchema）由 Person 授权时填写：
 *   smtp_host, smtp_port, from_address, password, proxy（可选）
 *   imap_host, imap_port（接收邮件时填写）
 *
 * 使用 nodemailer 发送，imapflow 接收（需 imap_host 配置）。
 */
@Injectable()
export class EmailHandler implements IToolHandler {
  private readonly logger = new Logger(EmailHandler.name)

  async execute(input: Record<string, unknown>, config: Record<string, unknown> = {}): Promise<ToolOutput> {
    const { operation = 'send', to, cc, subject, body, html, folder = 'INBOX', limit = 10 } = input as unknown as EmailInput
    const cfg = config as unknown as EmailConfig

    if (!cfg.smtp_host || !cfg.from_address || !cfg.password) {
      return {
        data: {
          success: false,
          error: '邮件工具未配置。请在授权时填写 smtp_host、from_address、password。',
        },
      }
    }

    if (operation === 'send') {
      return this.send(cfg, { to, cc, subject, body, html })
    } else if (operation === 'receive') {
      return this.receive(cfg, { folder, limit })
    }

    return { data: { success: false, error: `Unknown operation: ${operation}. Supported: send, receive` } }
  }

  private async send(
    cfg: EmailConfig,
    opts: { to?: string | string[]; cc?: string | string[]; subject?: string; body?: string; html?: boolean },
  ): Promise<ToolOutput> {
    if (!opts.to) return { data: { success: false, error: '"to" is required for send operation' } }
    if (!opts.subject) return { data: { success: false, error: '"subject" is required for send operation' } }
    if (!opts.body) return { data: { success: false, error: '"body" is required for send operation' } }

    let nodemailer: any
    try {
      nodemailer = require('nodemailer')
    } catch {
      return { data: { success: false, error: 'nodemailer is not installed. Run: pnpm add nodemailer' } }
    }

    const port = cfg.smtp_port ?? 587
    const secure = cfg.secure ?? port === 465

    const transportOptions: any = {
      host: cfg.smtp_host,
      port,
      secure,
      auth: { user: cfg.from_address, pass: cfg.password },
    }
    if (cfg.proxy) transportOptions.proxy = cfg.proxy

    const transporter = nodemailer.createTransport(transportOptions)

    try {
      const info = await transporter.sendMail({
        from: cfg.from_address,
        to: Array.isArray(opts.to) ? opts.to.join(', ') : opts.to,
        cc: opts.cc ? (Array.isArray(opts.cc) ? opts.cc.join(', ') : opts.cc) : undefined,
        subject: opts.subject,
        [opts.html ? 'html' : 'text']: opts.body,
      })
      this.logger.log(`[email] sent: ${info.messageId}`)
      return {
        data: {
          success: true,
          messageId: info.messageId,
          accepted: info.accepted,
          rejected: info.rejected,
        },
      }
    } catch (err: any) {
      this.logger.warn(`[email] send failed: ${err.message}`)
      return { data: { success: false, error: err.message } }
    }
  }

  private async receive(cfg: EmailConfig, opts: { folder: string; limit: number }): Promise<ToolOutput> {
    const imapHost = cfg.imap_host ?? cfg.smtp_host
    const imapPort = cfg.imap_port ?? 993

    let ImapFlow: any
    try {
      ImapFlow = require('imapflow').ImapFlow
    } catch {
      return { data: { success: false, error: 'imapflow is not installed. Run: pnpm add imapflow' } }
    }

    const client = new ImapFlow({
      host: imapHost,
      port: imapPort,
      secure: true,
      auth: { user: cfg.from_address, pass: cfg.password },
      logger: false,
      proxy: cfg.proxy,
    })

    try {
      await client.connect()
      const lock = await client.getMailboxLock(opts.folder)
      const messages: any[] = []

      try {
        for await (const msg of client.fetch(
          { seq: `${Math.max(1, (client.mailbox?.exists ?? 1) - opts.limit + 1)}:*` },
          { envelope: true, bodyStructure: true },
        )) {
          messages.push({
            uid: msg.uid,
            seq: msg.seq,
            subject: msg.envelope?.subject,
            from: msg.envelope?.from?.map((a: any) => a.address),
            to: msg.envelope?.to?.map((a: any) => a.address),
            date: msg.envelope?.date,
          })
        }
      } finally {
        lock.release()
      }

      await client.logout()
      this.logger.log(`[email] fetched ${messages.length} messages from ${opts.folder}`)
      return { data: { success: true, folder: opts.folder, count: messages.length, messages } }
    } catch (err: any) {
      this.logger.warn(`[email] receive failed: ${err.message}`)
      try { await client.logout() } catch { /* ignore */ }
      return { data: { success: false, error: err.message } }
    }
  }
}
