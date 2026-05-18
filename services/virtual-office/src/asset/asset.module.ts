import { Module } from '@nestjs/common'
import { AssetController, ASSET_RESOLVER } from './asset.controller'
import { LocalAssetResolver } from './local-asset.resolver'

@Module({
  controllers: [AssetController],
  providers: [
    LocalAssetResolver,
    { provide: ASSET_RESOLVER, useExisting: LocalAssetResolver },
  ],
  exports: [ASSET_RESOLVER],
})
export class AssetModule {}
