import type { Request, Response, NextFunction } from "express";

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  // PostgreSQL 23P01: exclusion_violation (thrown by no_overlapping_property_dates)
  if (err?.code === "23P01") {
    return res.status(409).json({
      error: "Selected dates are no longer available. Please choose different dates.",
    });
  }

  const statusCode = err.statusCode || 500;
  if (statusCode === 500) {
    console.error("Unhandled API error:", err);
  }
  res.status(statusCode).json({
    error: statusCode === 500 ? "Internal server error" : err.message,
  });
}