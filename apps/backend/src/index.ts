import { serve } from "@hono/node-server";
import cron from "node-cron";
import { config } from "./config";
import { prisma } from "./db";
import { createApp } from "./api";
import { seedPaperBook } from "./seed";
import { tick } from "./jobs/tick";

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    process.env.DATABASE_URL = config.databaseUrl;
  }
  if (config.executionMode === "paper") {
    await seedPaperBook();
  }
  const app = createApp();
  serve({ fetch: app.fetch, port: config.port }, () => {
    console.log(`dao-bet backend listening on ${config.port} (${config.executionMode})`);
  });
  cron.schedule("* * * * *", () => {
    void tick();
  });
  void tick();
}

main().catch(async (error: unknown) => {
  console.error(error);
  await prisma.$disconnect();
  process.exit(1);
});
