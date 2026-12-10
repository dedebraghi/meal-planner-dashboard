import { NextResponse } from "next/server";
import { WeeklyPlanData } from "@/types/meal-plan";
import { readGitHubOrLocalJson } from "@/lib/github-cms";

export const dynamic = "force-dynamic";

const FILE_PATH = "src/data/current-week.json";

export async function GET() {
  const { source, data } = await readGitHubOrLocalJson<WeeklyPlanData>(
    FILE_PATH,
    {} as WeeklyPlanData
  );
  return NextResponse.json({ ok: true, source, data });
}
