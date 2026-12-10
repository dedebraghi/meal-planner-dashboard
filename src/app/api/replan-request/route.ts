import { NextRequest, NextResponse } from "next/server";
import { ReplanRequestData, WeeklyPlanData } from "@/types/meal-plan";
import { getRomeDateString } from "@/lib/pantry-reconciler";
import { mutateGitHubOrLocalJson, readGitHubOrLocalJson } from "@/lib/github-cms";
import { verifyDashboardPin } from "@/lib/pin-auth";

export const dynamic = "force-dynamic";

const FILE_PATH = "src/data/replan-request.json";
const PLAN_PATH = "src/data/current-week.json";
const COOLDOWN_MS = 5 * 60 * 1000;
const STALE_RUNNING_MS = 20 * 60 * 1000;

const IDLE_REPLAN: ReplanRequestData = {
  id: "",
  status: "idle",
  requested_at: "",
  from_date: "",
  only_pantry: true,
};

function sanitizeUserNote(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const cleaned = raw
    .replace(/[\x00-\x1F\x7F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
  return cleaned.length > 0 ? cleaned : undefined;
}

export async function GET() {
  const { source, data } = await readGitHubOrLocalJson<ReplanRequestData>(
    FILE_PATH,
    IDLE_REPLAN
  );
  return NextResponse.json({ ok: true, source, data });
}

interface PostBody {
  userNote?: string;
}

export async function POST(req: NextRequest) {
  const pinCheck = verifyDashboardPin(req);
  if (!pinCheck.ok) {
    return NextResponse.json(
      { ok: false, error: pinCheck.error },
      { status: pinCheck.status }
    );
  }

  let body: PostBody = {};
  try {
    body = (await req.json()) as PostBody;
  } catch {
    body = {};
  }

  const now = new Date();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const fromDate = getRomeDateString(now);
  const sanitizedNote = sanitizeUserNote(body?.userNote);

  // Read current state first to enforce active-job & cooldown guardrails cleanly
  const { data: currentReq } = await readGitHubOrLocalJson<ReplanRequestData>(
    FILE_PATH,
    IDLE_REPLAN
  );

  if (currentReq.status === "pending" || currentReq.status === "running") {
    const reqTs = Date.parse(currentReq.requested_at || "");
    if (!Number.isFinite(reqTs) || nowMs - reqTs < STALE_RUNNING_MS) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Una rigenerazione su Antigravity è già in corso o in coda. Attendi il completamento.",
        },
        { status: 429 }
      );
    }
  }

  const lastActivityIso = currentReq.completed_at || currentReq.requested_at || "";
  const lastActivityMs = Date.parse(lastActivityIso);
  if (
    currentReq.status !== "failed" &&
    Number.isFinite(lastActivityMs) &&
    nowMs - lastActivityMs < COOLDOWN_MS
  ) {
    const remainingMin = Math.ceil((COOLDOWN_MS - (nowMs - lastActivityMs)) / 60000);
    return NextResponse.json(
      {
        ok: false,
        error: `Attendi ancora ${remainingMin} min prima di lanciare una nuova rigenerazione.`,
      },
      { status: 429 }
    );
  }

  // Fetch current week_id for metadata traceability
  const { data: planData } = await readGitHubOrLocalJson<Partial<WeeklyPlanData>>(
    PLAN_PATH,
    {}
  );

  const nextReq: ReplanRequestData = {
    id: `replan-${nowMs}`,
    status: "pending",
    requested_at: nowIso,
    from_date: fromDate,
    week_id: planData.week_id,
    only_pantry: true,
    ...(sanitizedNote ? { user_note: sanitizedNote } : {}),
  };

  const result = await mutateGitHubOrLocalJson<ReplanRequestData>({
    filePath: FILE_PATH,
    fallback: IDLE_REPLAN,
    mutate: () => nextReq,
    commitMessage: "chore(replan): queue Antigravity replan [skip ci]",
    clientFallbackState: nextReq,
  });

  return NextResponse.json({
    ok: true,
    persistedTo: result.persistedTo,
    data: result.data,
  });
}
