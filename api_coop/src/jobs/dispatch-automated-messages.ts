import { processScheduledAutomatedMessages } from "../services/messaging.service.js";
import { pool } from "../db/index.js";

async function main() {
  const summary = await processScheduledAutomatedMessages();
  console.log(
    `Automated guest messaging run complete: checked=${summary.checked}, dispatched=${summary.dispatched}, skipped=${summary.skipped}`
  );
}

main()
  .catch((err) => {
    console.error("Failed to process scheduled automated messages:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
