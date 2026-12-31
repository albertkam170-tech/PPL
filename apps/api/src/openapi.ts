/** Writes docs/openapi.json without starting the server. */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createApp, openApi } from './app';

createApp().then(async (app) => {
  writeFileSync(resolve(__dirname, '../../../docs/openapi.json'), JSON.stringify(openApi(app), null, 2));
  process.exit(0);
});
