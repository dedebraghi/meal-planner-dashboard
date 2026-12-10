import { NextRequest, NextResponse } from "next/server";
import { HouseholdInventoryData } from "@/types/meal-plan";
import {
  applyInventoryAction,
  EDITABLE_SECTION_IDS,
  InventoryActionPayload,
} from "@/lib/pantry-reconciler";
import { mutateGitHubOrLocalJson, readGitHubOrLocalJson } from "@/lib/github-cms";
import { verifyDashboardPin } from "@/lib/pin-auth";

export const dynamic = "force-dynamic";

const FILE_PATH = "src/data/inventory.json";

const EMPTY_INVENTORY: HouseholdInventoryData = {
  last_updated: new Date().toISOString(),
  last_source: "Inizializzato",
  pending_deliveries: [],
  sections: [],
};

export async function GET() {
  const { source, data } = await readGitHubOrLocalJson<HouseholdInventoryData>(
    FILE_PATH,
    EMPTY_INVENTORY
  );
  return NextResponse.json({ ok: true, source, data });
}

interface PostBody {
  payload: InventoryActionPayload;
  clientState?: HouseholdInventoryData;
}

export async function POST(req: NextRequest) {
  const pinCheck = verifyDashboardPin(req);
  if (!pinCheck.ok) {
    return NextResponse.json(
      { ok: false, error: pinCheck.error },
      { status: pinCheck.status }
    );
  }

  let body: PostBody;
  try {
    body = (await req.json()) as PostBody;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Payload JSON non valido" },
      { status: 400 }
    );
  }

  const payload = body?.payload;
  if (!payload || !payload.action || !payload.sectionId) {
    return NextResponse.json(
      { ok: false, error: "Azione o sezione mancante" },
      { status: 400 }
    );
  }

  if (payload.sectionId === "riservati" || !EDITABLE_SECTION_IDS.has(payload.sectionId)) {
    return NextResponse.json(
      { ok: false, error: "Questa sezione della dispensa è protetta e non modificabile" },
      { status: 403 }
    );
  }

  try {
    const result = await mutateGitHubOrLocalJson<HouseholdInventoryData>({
      filePath: FILE_PATH,
      fallback: EMPTY_INVENTORY,
      mutate: (current) => applyInventoryAction(current, payload, new Date()),
      commitMessage: `chore(inventory): ${payload.action} [skip ci]`,
      clientFallbackState: body.clientState,
    });

    return NextResponse.json({
      ok: true,
      persistedTo: result.persistedTo,
      data: result.data,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Errore aggiornamento dispensa";
    const status = message.includes("non trovato") ? 404 : 400;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
