import { NestFactory } from '@nestjs/core'
import { AppModule } from './app.module'

async function bootstrap() {
  const app = await NestFactory.create(AppModule)
  app.enableCors()

  const port = process.env.WORKER_ENGINE_PORT || 8082
  await app.listen(port)
  console.log(`[worker-engine] running on port ${port}`)
}

bootstrap()
