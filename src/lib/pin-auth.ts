import crypto from "crypto";
import { NextRequest } from "next/server";

export type PinVerificationResult =
  | { ok: true }
  | { ok: false; status: number; error: string };

export function verifyDashboardPin(req: NextRequest): PinVerificationResult {
  const expected = (process.env.DASHBOARD_PIN || "").trim();
  if (!expected) {
    return {
      ok: false,
      status: 503,
      error: "PIN non configurato sul server",
    };
  }

  const provided = (req.headers.get("x-dashboard-pin") || "").trim();
  if (!provided) {
    return {
      ok: false,
      status: 401,
      error: "PIN richiesto",
    };
  }

  const expectedDigest = crypto.createHash("sha256").update(expected, "utf8").digest();
  const providedDigest = crypto.createHash("sha256").update(provided, "utf8").digest();

  if (!crypto.timingSafeEqual(expectedDigest, providedDigest)) {
    return {
      ok: false,
      status: 401,
      error: "PIN non valido",
    };
  }

  return { ok: true };
}
