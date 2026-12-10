import { promises as fs } from "fs";
import path from "path";

const DEFAULT_REPO = "dedebraghi/meal-planner-dashboard";

export interface GitHubConfig {
  token?: string;
  repo: string;
  branch: string;
}

export function getGitHubConfig(): GitHubConfig {
  const token = (
    process.env.GITHUB_TOKEN ||
    process.env.GHITHUB_TOKEN ||
    ""
  ).trim() || undefined;
  const repo = (process.env.GITHUB_REPO || DEFAULT_REPO).trim();
  const branch = (process.env.GITHUB_BRANCH || "main").trim();
  return { token, repo, branch };
}

function getLocalFilePath(filePath: string): string {
  return path.join(process.cwd(), filePath);
}

export async function readLocalJson<T>(filePath: string, fallback: T): Promise<T> {
  try {
    const raw = await fs.readFile(getLocalFilePath(filePath), "utf-8");
    return JSON.parse(raw) as T;
  } catch {
    return structuredClone(fallback);
  }
}

export async function writeLocalJson<T>(filePath: string, data: T): Promise<void> {
  const fullPath = getLocalFilePath(filePath);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, JSON.stringify(data, null, 2) + "\n", "utf-8");
}

export async function fetchJsonFromGitHub<T>(
  filePath: string,
  fallback: T,
  config: GitHubConfig = getGitHubConfig()
): Promise<{ data: T; sha?: string }> {
  if (!config.token) {
    throw new Error("GitHub token not configured");
  }
  const url = `https://api.github.com/repos/${config.repo}/contents/${filePath}?ref=${config.branch}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${config.token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
  });

  if (res.status === 404) {
    return { data: structuredClone(fallback) };
  }

  if (!res.ok) {
    throw new Error(`GitHub GET ${filePath} failed (${res.status})`);
  }

  const json = (await res.json()) as { content: string; sha: string };
  const decoded = Buffer.from(json.content.replace(/\n/g, ""), "base64").toString("utf-8");
  return {
    data: JSON.parse(decoded) as T,
    sha: json.sha,
  };
}

export async function commitJsonToGitHub<T>(
  filePath: string,
  data: T,
  commitMessage: string,
  sha?: string,
  config: GitHubConfig = getGitHubConfig()
): Promise<void> {
  if (!config.token) {
    throw new Error("GitHub token not configured");
  }
  const url = `https://api.github.com/repos/${config.repo}/contents/${filePath}`;
  const contentBase64 = Buffer.from(
    JSON.stringify(data, null, 2) + "\n",
    "utf-8"
  ).toString("base64");

  const res = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${config.token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: JSON.stringify({
      message: commitMessage,
      content: contentBase64,
      branch: config.branch,
      ...(sha ? { sha } : {}),
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub PUT ${filePath} failed (${res.status}): ${errText}`);
  }
}

export async function readGitHubOrLocalJson<T>(
  filePath: string,
  fallback: T
): Promise<{ source: "github" | "local"; data: T }> {
  const cfg = getGitHubConfig();
  if (cfg.token) {
    try {
      const { data } = await fetchJsonFromGitHub<T>(filePath, fallback, cfg);
      return { source: "github", data };
    } catch (err) {
      console.error(`GitHub GET fallback to local for ${filePath}:`, err);
    }
  }
  const localData = await readLocalJson<T>(filePath, fallback);
  return { source: "local", data: localData };
}

export async function mutateGitHubOrLocalJson<T>(options: {
  filePath: string;
  fallback: T;
  mutate: (current: T) => T;
  commitMessage: string;
  clientFallbackState?: T;
}): Promise<{ persistedTo: "github" | "local" | "client_only"; data: T }> {
  const cfg = getGitHubConfig();
  if (cfg.token) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const { data: current, sha } = await fetchJsonFromGitHub<T>(
          options.filePath,
          options.fallback,
          cfg
        );
        const updated = options.mutate(current);
        await commitJsonToGitHub(
          options.filePath,
          updated,
          options.commitMessage,
          sha,
          cfg
        );
        return { persistedTo: "github", data: updated };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (attempt === 0 && msg.includes("409")) {
          continue;
        }
        console.error(`GitHub POST failed for ${options.filePath}:`, msg);
        break;
      }
    }
  }

  if (process.env.VERCEL !== "1") {
    try {
      const current = await readLocalJson<T>(options.filePath, options.fallback);
      const updated = options.mutate(current);
      await writeLocalJson(options.filePath, updated);
      return { persistedTo: "local", data: updated };
    } catch (err) {
      console.error(`Local write failed for ${options.filePath}:`, err);
    }
  }

  const base = options.clientFallbackState ?? (await readLocalJson<T>(options.filePath, options.fallback));
  const updated = options.mutate(base);
  return { persistedTo: "client_only", data: updated };
}
