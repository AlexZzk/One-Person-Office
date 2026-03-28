import { NestFactory } from '@nestjs/core'
import { ValidationPipe } from '@nestjs/common'
import { AppModule } from './app.module'

async function bootstrap() {
  const app = await NestFactory.create(AppModule)

  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }))
  app.enableCors()

  const port = process.env.EMPLOYEE_PORT || 8081
  await app.listen(port)
  console.log(`[employee-service] running on port ${port}`)
}

bootstrap()
