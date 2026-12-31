import { Logger } from '@nestjs/common';
import { SwaggerModule } from '@nestjs/swagger';
import { createApp, openApi } from './app';
import { env } from './common/env';

async function main() {
  const app = await createApp();
  if (env.NODE_ENV !== 'production') SwaggerModule.setup('api/docs', app, openApi(app));
  await app.listen(env.PORT);
  new Logger('Main').log(`API on port ${env.PORT} (${env.NODE_ENV})`);
}
main().catch((e) => { console.error(e); process.exit(1); });
