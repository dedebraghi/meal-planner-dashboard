import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import { MealFeedbackData } from "@/types/meal-plan";
import {
  applyFeedbackAction,
  FeedbackAction,
  MinimalMealPayload,
} from "@/lib/combination-normalizer";

export const dynamic = "force-dynamic";

const DEFAULT_REPO = "dedebraghi/meal-planner-dashboard";
const FILE_PATH = "src/data/meal-feedback.json";

const EMPTY_FEEDBACK: MealFeedbackData = {
  last_updated: new Date().toISOString(),
  eaten_meals: {},
  disliked_combinations: [],
  disliked_meal_ids: {},
  meal_notes: {},
};

function getLocalFilePath(): string {
  return path.join(process.cwd(), FILE_PATH);
}

async function readLocalFeedback(): Promise<MealFeedbackData> {
  try {
    const raw = await fs.readFile(getLocalFilePath(), "utf-8");
    return JSON.parse(raw) as MealFeedbackData;
  } catch {
    return { ...EMPTY_FEEDBACK };
  }
}

async function writeLocalFeedback(data: MealFeedbackData): Promise<void> {
  await fs.writeFile(
    getLocalFilePath(),
    JSON.stringify(data, null, 2) + "\n",
    "utf-8"
  );
}

async function fetchFromGitHub(
  token: string,
  repo: string,
  branch: string
): Promise<{ data: MealFeedbackData; sha?: string }> {
  const url = `https://api.github.com/repos/${repo}/contents/${FILE_PATH}?ref=${branch}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
  });

  if (res.status === 404) {
    return { data: { ...EMPTY_FEEDBACK } };
  }

  if (!res.ok) {
    throw new Error(`GitHub GET failed (${res.status})`);
  }

  const json = (await res.json()) as { content: string; sha: string };
  const decoded = Buffer.from(json.content.replace(/\n/g, ""), "base64").toString(
    "utf-8"
  );
  return {
    data: JSON.parse(decoded) as MealFeedbackData,
    sha: json.sha,
  };
}

async function commitToGitHub(
  token: string,
  repo: string,
  branch: string,
  data: MealFeedbackData,
  sha?: string,
  commitMessage = "chore(feedback): update meal feedback"
): Promise<void> {
  const url = `https://api.github.com/repos/${repo}/contents/${FILE_PATH}`;
  const contentBase64 = Buffer.from(
    JSON.stringify(data, null, 2) + "\n",
    "utf-8"
  ).toString("base64");

  const res = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: JSON.stringify({
      message: commitMessage,
      content: contentBase64,
      branch,
      ...(sha ? { sha } : {}),
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub PUT failed (${res.status}): ${errText}`);
  }
}

export async function GET() {
  const token = process.env.GITHUB_TOKEN || process.env.GHITHUB_TOKEN;
  const repo = process.env.GITHUB_REPO || DEFAULT_REPO;
  const branch = process.env.GITHUB_BRANCH || "main";

  if (token) {
    try {
      const { data } = await fetchFromGitHub(token, repo, branch);
      return NextResponse.json({ ok: true, source: "github", data });
    } catch (err) {
      console.error("GitHub GET fallback to local:", err);
    }
  }

  const localData = await readLocalFeedback();
  return NextResponse.json({ ok: true, source: "local", data: localData });
}

interface PostBody {
  action: FeedbackAction;
  meal: MinimalMealPayload;
  ingredientName?: string;
  noteText?: string;
  clientState?: MealFeedbackData;
}

export async function POST(req: NextRequest) {
  let body: PostBody;
  try {
    body = (await req.json()) as PostBody;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  if (
    !body ||
    (body.action !== "toggle_eaten" &&
      body.action !== "toggle_dislike" &&
      body.action !== "toggle_ingredient" &&
      body.action !== "set_note") ||
    !body.meal?.id ||
    (body.action === "toggle_ingredient" && !body.ingredientName) ||
    (body.action === "set_note" && typeof body.noteText !== "string")
  ) {
    return NextResponse.json(
      { ok: false, error: "Invalid action, meal.id, ingredientName, or noteText" },
      { status: 400 }
    );
  }

  const token = process.env.GITHUB_TOKEN || process.env.GHITHUB_TOKEN;
  const repo = process.env.GITHUB_REPO || DEFAULT_REPO;
  const branch = process.env.GITHUB_BRANCH || "main";

  if (token) {
    // Retry once on 409 SHA conflict
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const { data: current, sha } = await fetchFromGitHub(
          token,
          repo,
          branch
        );
        const updated = applyFeedbackAction(
          current,
          body.action,
          body.meal,
          new Date(),
          body.ingredientName,
          body.noteText
        );
        await commitToGitHub(
          token,
          repo,
          branch,
          updated,
          sha,
          `chore(feedback): ${body.action} ${body.meal.id} [skip ci]`
        );
        return NextResponse.json({
          ok: true,
          persistedTo: "github",
          data: updated,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (attempt === 0 && msg.includes("409")) {
          continue;
        }
        console.error("GitHub POST failed:", msg);
        break;
      }
    }
  }

  // Local dev filesystem persistence when not on Vercel read-only FS
  if (process.env.VERCEL !== "1") {
    try {
      const current = await readLocalFeedback();
      const updated = applyFeedbackAction(
        current,
        body.action,
        body.meal,
        new Date(),
        body.ingredientName,
        body.noteText
      );
      await writeLocalFeedback(updated);
      return NextResponse.json({
        ok: true,
        persistedTo: "local",
        data: updated,
      });
    } catch (err) {
      console.error("Local write failed:", err);
    }
  }

  // Fallback for Vercel without GITHUB_TOKEN configured yet
  const base = body.clientState || (await readLocalFeedback());
  const updated = applyFeedbackAction(
    base,
    body.action,
    body.meal,
    new Date(),
    body.ingredientName,
    body.noteText
  );
  return NextResponse.json({
    ok: true,
    persistedTo: "client_only",
    data: updated,
  });
}
