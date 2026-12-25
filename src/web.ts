import { serve } from "@hono/node-server";
import { config } from "./config.js";
import { log } from "./log.js";
import { app } from "./web/app.js";

serve({ fetch: app.fetch, port: config.PORT }, (info) => {
  log.info(`DevPulse web chạy tại :${info.port} (${config.PUBLIC_URL})`);
});
