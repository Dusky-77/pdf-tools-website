#!/usr/bin/env node
/**
 * Keep only the container image used by the live Vercel production deployment.
 *
 * Vercel pushes a new container image (~0.5-0.8 GB for this app) to the
 * project's Vercel Container Registry (VCR) repository on every deployment, and
 * does not delete older images automatically. This script waits for the
 * deployment created by the current commit (when run from the push workflow),
 * then removes every image except the one tagged with the live production
 * deployment's commit SHA.
 *
 * Authentication:
 *   - In GitHub Actions, the job's OIDC token is exchanged for a short-lived
 *     Vercel CLI access token (requires `id-token: write` and an OIDC policy
 *     allowing `vcr image ls` / `vcr image rm` for this repository/branch).
 *   - Locally or for manual runs, set VERCEL_TOKEN to a Vercel access token.
 *
 * Usage:
 *   node scripts/prune-vcr-images.mjs            # dry run (prints the plan)
 *   node scripts/prune-vcr-images.mjs --apply    # delete old images
 *
 * Environment:
 *   VERCEL_PROJECT_ID      (required) project ID (prj_...)
 *   VERCEL_TEAM_ID         (recommended) team ID (team_...)
 *   VCR_REPOSITORY         registry repository name (default: dockerfile)
 *   VERCEL_TOKEN           static access token; omit to use GitHub OIDC
 *   VERCEL_OIDC_AUDIENCE   override GitHub OIDC audience
 *                          (default: https://github.com/$GITHUB_REPOSITORY_OWNER)
 *   EXPECTED_SHA           commit SHA whose deployment to wait for (push runs)
 *   WAIT_FOR_DEPLOYMENT    set to "1" to wait for EXPECTED_SHA
 *   WAIT_TIMEOUT_SECONDS   max wait for the deployment (default: 1500)
 *   WAIT_POLL_SECONDS      poll interval (default: 15)
 *
 * Note: old deployments remain listed in Vercel, but rolling back to them will
 * fail once their images are removed. Roll forward with a new commit instead.
 */

const API_ORIGIN = "https://api.vercel.com";
// Built-in Vercel CLI OIDC app client ID (used only for the token exchange).
const VERCEL_CLI_OIDC_CLIENT_ID = "cl_HYyOPBNtFMfHhaUn9L4QPfTZz6TP47bp";

const TERMINAL_DEPLOYMENT_STATES = new Set(["READY", "ERROR", "CANCELED", "DELETED"]);

const argv = new Set(process.argv.slice(2));
if (argv.has("--help") || argv.has("-h")) {
  console.log(
    [
      "Usage: node scripts/prune-vcr-images.mjs [--apply]",
      "",
      "Without --apply the script only prints which Vercel Container Registry images",
      "would be deleted. With --apply it deletes every image in VCR_REPOSITORY except",
      "the one used by the live Vercel production deployment.",
      "",
      "Required env: VERCEL_PROJECT_ID, plus either VERCEL_TOKEN (manual runs) or",
      "GitHub Actions OIDC env (ACTIONS_ID_TOKEN_REQUEST_URL/TOKEN).",
      "Optional env: VERCEL_TEAM_ID, VCR_REPOSITORY (default dockerfile),",
      "EXPECTED_SHA, WAIT_FOR_DEPLOYMENT=1, WAIT_TIMEOUT_SECONDS, WAIT_POLL_SECONDS,",
      "VERCEL_OIDC_AUDIENCE.",
    ].join("\n"),
  );
  process.exit(0);
}

const APPLY = argv.has("--apply");
const PROJECT_ID = (process.env.VERCEL_PROJECT_ID || "").trim();
const TEAM_ID = (process.env.VERCEL_TEAM_ID || "").trim();
const REPOSITORY = (process.env.VCR_REPOSITORY || "dockerfile").trim();
const STATIC_TOKEN = (process.env.VERCEL_TOKEN || "").trim();
const EXPECTED_SHA = (process.env.EXPECTED_SHA || "").trim().toLowerCase();
const WAIT_FOR_DEPLOYMENT = process.env.WAIT_FOR_DEPLOYMENT === "1" && EXPECTED_SHA.length > 0;
const WAIT_TIMEOUT_MS = Math.max(5, Number(process.env.WAIT_TIMEOUT_SECONDS) || 1500) * 1000;
const WAIT_POLL_MS = Math.max(5, Number(process.env.WAIT_POLL_SECONDS) || 15) * 1000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const toMillis = (value) => {
  if (typeof value === "number") return value;
  const parsed = Date.parse(String(value || ""));
  return Number.isFinite(parsed) ? parsed : 0;
};
const formatBytes = (bytes) => {
  const n = Number(bytes) || 0;
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024).toFixed(1)} KB`;
};
const shortSha = (sha) => (sha ? sha.slice(0, 12) : "unknown");

function requireProjectId() {
  if (!PROJECT_ID) {
    throw new Error("VERCEL_PROJECT_ID is required (prj_...).");
  }
}

async function fetchJson(url, options, label) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(30_000),
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!response.ok) {
    const detail = typeof data === "string" ? data : JSON.stringify(data);
    const error = new Error(`${label} failed: HTTP ${response.status} ${String(detail).slice(0, 500)}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

let cachedAccessToken = null;

/** Exchange the GitHub Actions OIDC token for a short-lived Vercel token. */
async function exchangeOidcToken() {
  const requestUrl = process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const requestToken = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!requestUrl || !requestToken) {
    throw new Error(
      "No Vercel credentials available. Set VERCEL_TOKEN for a dry run/manual run, " +
        "or run from GitHub Actions with `permissions: id-token: write`.",
    );
  }

  const owner = process.env.GITHUB_REPOSITORY_OWNER;
  const audience =
    process.env.VERCEL_OIDC_AUDIENCE || (owner ? `https://github.com/${owner}` : "");
  if (!audience) {
    throw new Error(
      "VERCEL_OIDC_AUDIENCE is not set and GITHUB_REPOSITORY_OWNER is unavailable.",
    );
  }

  const oidcUrl = new URL(requestUrl);
  oidcUrl.searchParams.set("audience", audience);
  const oidcData = await fetchJson(
    oidcUrl,
    { headers: { Authorization: `Bearer ${requestToken}`, Accept: "application/json" } },
    "GitHub OIDC token request",
  );
  if (!oidcData || !oidcData.value) {
    throw new Error("GitHub did not return an OIDC token.");
  }

  const form = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
    client_id: VERCEL_CLI_OIDC_CLIENT_ID,
    subject_token_type: "urn:ietf:params:oauth:token-type:id_token",
    requested_token_type: "urn:ietf:params:oauth:token-type:access_token",
    subject_token: oidcData.value,
  });
  if (TEAM_ID) form.set("team_id_or_slug", TEAM_ID);

  const data = await fetchJson(
    `${API_ORIGIN}/login/oauth/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
    },
    "Vercel OIDC token exchange",
  );
  if (!data || !data.access_token) {
    throw new Error("Vercel token exchange did not return an access token.");
  }

  const lifetimeSeconds = Number(data.expires_in) || 600;
  cachedAccessToken = {
    value: data.access_token,
    expiresAt: Date.now() + lifetimeSeconds * 1000,
  };
  console.log(`Authenticated with Vercel via GitHub OIDC (token valid ${lifetimeSeconds}s).`);
  return cachedAccessToken.value;
}

async function getAccessToken(forceRefresh = false) {
  if (STATIC_TOKEN) return STATIC_TOKEN;
  if (
    !forceRefresh &&
    cachedAccessToken &&
    Date.now() < cachedAccessToken.expiresAt - 60_000
  ) {
    return cachedAccessToken.value;
  }
  return exchangeOidcToken();
}

async function hasFreshOidcToken() {
  if (STATIC_TOKEN) return true;
  // Make sure the delete phase starts with a fresh token even if the wait
  // phase consumed most of the previous token's lifetime.
  if (!cachedAccessToken || Date.now() >= cachedAccessToken.expiresAt - 120_000) {
    await exchangeOidcToken();
  }
  return true;
}

async function api(path, { query = {}, method = "GET", body } = {}) {
  const url = new URL(API_ORIGIN + path);
  if (TEAM_ID) url.searchParams.set("teamId", TEAM_ID);
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  const perform = async (token) =>
    fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
    });

  let response = await perform(await getAccessToken());
  if (response.status === 401 && !STATIC_TOKEN) {
    response = await perform(await getAccessToken(true));
  }

  const text = await response.text();
  if (!response.ok) {
    const error = new Error(
      `${method} ${url.pathname} failed: HTTP ${response.status} ${text.slice(0, 500)}`,
    );
    error.status = response.status;
    throw error;
  }
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function listProductionDeployments(query = {}) {
  const data = await api("/v7/deployments", {
    query: { projectId: PROJECT_ID, target: "production", limit: 20, ...query },
  });
  const deployments = Array.isArray(data?.deployments) ? data.deployments : [];
  return deployments.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
}

/**
 * Wait until the pushed commit has a READY production deployment.
 * Returns false when the deployment ended in ERROR/CANCELED (nothing to prune).
 */
async function waitForExpectedDeployment() {
  const deadline = Date.now() + WAIT_TIMEOUT_MS;
  let lastLog = 0;
  console.log(
    `Waiting for Vercel production deployment of ${shortSha(EXPECTED_SHA)} ` +
      `(timeout ${Math.round(WAIT_TIMEOUT_MS / 1000)}s)...`,
  );

  while (true) {
    const deployments = await listProductionDeployments({
      sha: EXPECTED_SHA,
      limit: 20,
    });
    const matching = deployments.filter(
      (d) => String(d.meta?.githubCommitSha || "").toLowerCase() === EXPECTED_SHA,
    );

    const ready = matching.find((d) => d.state === "READY");
    if (ready) {
      console.log(
        `Deployment ${ready.id || ready.uid} for ${shortSha(EXPECTED_SHA)} is READY.`,
      );
      return true;
    }

    const failed = matching.find((d) => d.state === "ERROR" || d.state === "CANCELED");
    if (failed) {
      console.log(
        `Deployment for ${shortSha(EXPECTED_SHA)} ended in ${failed.state}; ` +
          "skipping image cleanup.",
      );
      return false;
    }

    if (Date.now() >= deadline) {
      throw new Error(
        `Timed out waiting for Vercel production deployment of ${shortSha(EXPECTED_SHA)}.`,
      );
    }
    if (Date.now() - lastLog >= 60_000) {
      const state = matching[0]?.state || "not created yet";
      console.log(
        `Still waiting for ${shortSha(EXPECTED_SHA)} (${state}, ` +
          `${Math.round((deadline - Date.now()) / 1000)}s left)...`,
      );
      lastLog = Date.now();
    }
    await sleep(WAIT_POLL_MS);
  }
}

async function listImages() {
  const images = [];
  let cursor = "";
  for (let page = 0; page < 100; page += 1) {
    const data = await api(`/v1/vcr/repository/${encodeURIComponent(REPOSITORY)}/images`, {
      query: { projectId: PROJECT_ID, limit: 100, cursor },
    });
    images.push(...(Array.isArray(data?.images) ? data.images : []));
    cursor = data?.nextCursor || "";
    if (!cursor) break;
  }
  return images;
}

function tagsFor(image) {
  return Array.isArray(image?.tags) ? image.tags.filter(Boolean) : [];
}

function tagMatchesSha(tag, sha) {
  const t = String(tag || "").toLowerCase();
  return t.length >= 7 && (t === sha || sha.startsWith(t));
}

async function main() {
  requireProjectId();

  if (WAIT_FOR_DEPLOYMENT) {
    const deployed = await waitForExpectedDeployment();
    if (!deployed) return;
  }

  // Never delete while another production deployment is still building: its
  // image may appear in the registry during this run, and the next push run
  // will prune once that deployment is live.
  const recent = await listProductionDeployments({ limit: 10 });
  const active = recent.find((d) => d.state && !TERMINAL_DEPLOYMENT_STATES.has(d.state));
  if (active) {
    console.log(
      `Production deployment ${active.id || active.uid} is ${active.state}; ` +
        "skipping cleanup until it finishes (the next push run will prune).",
    );
    return;
  }

  // `targets.production` is the deployment currently serving production
  // traffic, which is the only deployment whose image we must keep.
  const project = await api(`/v9/projects/${encodeURIComponent(PROJECT_ID)}`);
  const live = project?.targets?.production;
  if (!live) {
    console.log("No live production deployment found for this project; skipping cleanup.");
    return;
  }
  if (live.readyState && live.readyState !== "READY") {
    console.log(
      `Live production deployment ${live.id} is ${live.readyState}; skipping cleanup.`,
    );
    return;
  }

  const liveSha = String(live.meta?.githubCommitSha || "").toLowerCase();
  const images = await listImages();
  if (images.length === 0) {
    console.log(`Repository ${REPOSITORY} has no images; nothing to prune.`);
    return;
  }
  if (images.some((image) => image.kind === "index")) {
    throw new Error(
      "Multi-platform image indexes are present; refusing to prune automatically.",
    );
  }

  const sorted = [...images].sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  const matches = liveSha
    ? sorted.filter((image) =>
        tagsFor(image).some((tag) => tagMatchesSha(tag, liveSha)),
      )
    : [];

  let keep = matches[0];
  if (keep) {
    if (matches.length > 1) {
      console.log(
        `Found ${matches.length} images tagged for ${shortSha(liveSha)}; ` +
          `keeping the newest (${keep.id}).`,
      );
    }
  } else {
    // Fallback for deployments without GitHub commit metadata: the newest
    // ready image is the one just built for the live deployment.
    keep = sorted.find((image) => image.status === "ready") || sorted[0];
    console.log(
      `WARN: no image tag matched live commit ${shortSha(liveSha)}; ` +
        `falling back to newest image ${keep.id}.`,
    );
  }

  const toDelete = sorted.filter((image) => image.id !== keep.id);
  const totalBytes = images.reduce((sum, image) => sum + (Number(image.sizeInBytes) || 0), 0);
  const reclaimableBytes = toDelete.reduce(
    (sum, image) => sum + (Number(image.sizeInBytes) || 0),
    0,
  );

  console.log(
    `Repository ${REPOSITORY}: ${images.length} image(s), ${formatBytes(totalBytes)} total.`,
  );
  console.log(
    `Live production deployment ${live.id || "(unknown)"} ` +
      `(commit ${shortSha(liveSha)}).`,
  );
  console.log(
    `Keeping ${keep.id} tags=[${tagsFor(keep).join(", ")}] ` +
      `created=${keep.createdAt} size=${formatBytes(keep.sizeInBytes)}.`,
  );

  if (toDelete.length === 0) {
    console.log("No older images to delete.");
    return;
  }

  console.log(
    `${APPLY ? "Deleting" : "Would delete"} ${toDelete.length} image(s), ` +
      `reclaiming ${formatBytes(reclaimableBytes)}:`,
  );
  for (const image of toDelete) {
    console.log(
      `  - ${image.id} tags=[${tagsFor(image).join(", ")}] ` +
        `created=${image.createdAt} size=${formatBytes(image.sizeInBytes)}`,
    );
  }

  if (!APPLY) {
    console.log("Dry run only. Re-run with --apply to delete these images.");
    return;
  }

  await hasFreshOidcToken();

  let failures = 0;
  for (const image of toDelete) {
    try {
      await api(
        `/v1/vcr/repository/${encodeURIComponent(REPOSITORY)}/images/${encodeURIComponent(image.id)}`,
        { method: "DELETE", query: { projectId: PROJECT_ID } },
      );
      console.log(`Deleted ${image.id}`);
    } catch (error) {
      if (error.status === 404) {
        console.log(`Already gone ${image.id}`);
        continue;
      }
      failures += 1;
      console.error(`Failed to delete ${image.id}: ${error.message}`);
    }
  }

  const remaining = await listImages();
  const remainingBytes = remaining.reduce(
    (sum, image) => sum + (Number(image.sizeInBytes) || 0),
    0,
  );
  console.log(
    `Registry now lists ${remaining.length} image(s), ${formatBytes(remainingBytes)}. ` +
      "Vercel reclaims the storage asynchronously.",
  );
  if (failures > 0) {
    throw new Error(`${failures} image deletion(s) failed.`);
  }
}

main().catch((error) => {
  console.error(error?.message || error);
  process.exitCode = 1;
});
