import { createApplication } from "./app";
import { loadEnv } from "./env";

const env = loadEnv();
const application = createApplication(env);

application.server.listen(env.PORT, () => process.stdout.write(`StateSync API listening on :${env.PORT} (auth: ${env.AUTH_MODE}, ai: ${application.context.ai.configured ? env.GEMINI_MODEL : "fallback"})\n`));

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => void application.close().then(() => process.exit(0)));
}
