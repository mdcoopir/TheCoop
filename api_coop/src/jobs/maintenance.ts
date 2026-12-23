import "dotenv/config";
import { pool } from "../db/index.js";
import { processDueBookingPayouts } from "../services/booking-payout.service.js";
import { releaseExpiredPendingBookings } from "../services/bookings.service.js";
import { syncAllExternalCalendars } from "../services/external-calendar.service.js";
import { purgeExpiredArchivedProperties } from "../services/property-retention.service.js";
import { refreshDueAiSeasonalRates } from "../services/ai-seasonal-refresh.service.js";

async function runMaintenanceJob() {
  const startedAt = new Date().toISOString();

  const expiredBookings = await releaseExpiredPendingBookings();
  const payouts = await processDueBookingPayouts();
  const externalCalendars = await syncAllExternalCalendars();
  const archivedProperties = await purgeExpiredArchivedProperties();
  const aiSeasonalRates = await refreshDueAiSeasonalRates();

  const hasItemFailures =
    expiredBookings.failed > 0 ||
    payouts.failed > 0 ||
    externalCalendars.failed > 0 ||
    archivedProperties.failed > 0 ||
    aiSeasonalRates.failed > 0;
  console.log(
    JSON.stringify({
      severity: hasItemFailures ? "WARNING" : "INFO",
      message: "Coop maintenance job completed",
      startedAt,
      completedAt: new Date().toISOString(),
      expiredBookings,
      payouts,
      externalCalendars,
      archivedProperties,
      aiSeasonalRates: {
        checked: aiSeasonalRates.checked,
        rolledOver: aiSeasonalRates.rolledOver,
        refreshed: aiSeasonalRates.refreshed,
        notified: aiSeasonalRates.notified,
        skipped: aiSeasonalRates.skipped,
        failed: aiSeasonalRates.failed,
      },
    })
  );
}

runMaintenanceJob()
  .catch((err: unknown) => {
    console.error(
      JSON.stringify({
        severity: "ERROR",
        message: "Coop maintenance job failed",
        error: err instanceof Error ? err.message : String(err),
      })
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
