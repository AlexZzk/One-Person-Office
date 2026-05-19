import { Controller, Get, Inject, NotFoundException, Param, Req, Res } from '@nestjs/common'
import type { Request, Response } from 'express'
import { AssetResolver } from './asset-resolver'

export const ASSET_RESOLVER = 'ASSET_RESOLVER'

/**
 * 资产读取端点 — 静态文件服务 + 包清单查询.
 *
 *   GET /office/scenes               → 列所有场景包 (用于"选场景"下拉)
 *   GET /office/scenes/:id           → 单个场景包 manifest
 *   GET /office/avatars              → 列所有头像包
 *   GET /office/avatars/:id          → 单个头像包 manifest
 *   GET /office/asset-file/:packId/* → 静态文件 (background.svg, body.svg, preview.png 等)
 */
@Controller('office')
export class AssetController {
  constructor(@Inject(ASSET_RESOLVER) private readonly resolver: AssetResolver) {}

  @Get('scenes')
  async listScenes() {
    return this.resolver.listPacks('scene')
  }

  @Get('scenes/:id')
  async getScene(@Param('id') id: string) {
    const pack = await this.resolver.getPack(id)
    if (!pack || pack.kind !== 'scene') throw new NotFoundException(`Scene pack ${id} not found`)
    return pack
  }

  @Get('avatars')
  async listAvatars() {
    return this.resolver.listPacks('avatar')
  }

  @Get('avatars/:id')
  async getAvatar(@Param('id') id: string) {
    const pack = await this.resolver.getPack(id)
    if (!pack || pack.kind !== 'avatar') throw new NotFoundException(`Avatar pack ${id} not found`)
    return pack
  }

  @Get('furniture')
  async listFurniture() {
    return this.resolver.listPacks('furniture')
  }

  @Get('furniture/:id')
  async getFurniture(@Param('id') id: string) {
    const pack = await this.resolver.getPack(id)
    if (!pack || pack.kind !== 'furniture') throw new NotFoundException(`Furniture pack ${id} not found`)
    return pack
  }

  /**
   * 静态文件: /office/asset-file/<packId>/<...path>
   *
   * 用通配匹配剩余 path. Express 兼容: req.params 里 0 是通配剩余部分.
   */
  @Get('asset-file/:packId/*')
  async getFile(
    @Param('packId') packId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    // 取通配部分: req.params[0] 在 Express 通配下是匹配的余下路径
    const rest = (req.params as any)['0'] as string | undefined
    if (!rest) throw new NotFoundException('missing file path')
    const file = await this.resolver.readAssetFile(packId, rest)
    if (!file) throw new NotFoundException(`Asset ${packId}/${rest} not found`)
    res.setHeader('Content-Type', file.contentType)
    res.setHeader('Cache-Control', 'public, max-age=3600')
    res.end(file.buffer)
  }
}
