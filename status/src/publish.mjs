#!/usr/bin/env node
// publish: hand this run's page to the host as a deployment of its own, and wait until it is the one being served.
// Nothing calls it unless STATUS_PAGE_PUBLISH is on (.github/workflows/status.yml).
//
// WHY THIS IS NOT THE STOCK DEPLOY STEP. The host knows a deployment by its build version, and the stock step sends
// the commit the workflow ran from as that version. That commit changes a few times a year while the page is rebuilt
// every ten minutes, so every publish asks for a deployment that already exists and is told at once that it
// succeeded, while the page people see can stay an old copy for hours, telling them the checks have gone quiet when
// they have not.
//
// WHAT THE VERSION IS. The host accepts a commit this repository holds and refuses any other string (404), and a
// version it has not seen before is deployed and served within a minute. Every check adds one commit to the history
// branch, so the commit THIS run saved is the version: new for every check, and a commit the host can find. A run
// that saved nothing has no version of its own and publishes nothing.
//
// The job is green only when the host says THAT deployment is live. A version the host already holds, a refusal, a
// failed deployment and a wait that runs out each fail by name: a page that silently stops updating is the fault
// this file exists to close.
//
// The functions are pure and take what they need (tested in test.mjs with a stand-in for the host). The job token
// goes into a header and is never printed.

const API = "https://api.github.com";
const DONE = "succeed";
const FAILED = {
  deployment_failed: "the host could not deploy the page",
  deployment_content_failed: "the host refused the page's files",
  deployment_cancelled: "the deployment was cancelled",
  deployment_lost: "the host lost track of the deployment",
};

/** The commit this run added to the history: a version no other run has, and one the host can find. */
export function buildVersion(env) {
  const v = String(env.PUBLISH_VERSION ?? "").trim();
  if (!v) throw new Error("publish: this run saved no check to the history, so it has no version of its own to publish under (the next run publishes)");
  if (!/^[0-9a-f]{40}$/.test(v)) throw new Error("publish: the version must be a commit this repository holds; the host refuses anything else");
  return v;
}

async function ask(fetchFn, url, options, what, { missingIsFine = false } = {}) {
  let res;
  try { res = await fetchFn(url, options); } catch (e) { throw new Error(`publish: ${what} did not answer (${e?.name ?? "error"})`); }
  let body = null;
  try { body = await res.json(); } catch { /* an empty or non-JSON answer is judged on its status alone */ }
  if (res.status === 404 && missingIsFine) return null;
  if (!res.ok) throw new Error(`publish: ${what} was refused (HTTP ${res.status}${body?.message ? `, ${String(body.message).slice(0, 120)}` : ""})`);
  return body ?? {};
}

/**
 * Publish the page artifact this run built. Resolves with { version, id, page } once the host reports the
 * deployment live; rejects, naming what happened, on a repeated version, a refusal, a failed deployment or a wait
 * that runs out.
 */
export async function publish({ env, fetchFn = fetch, wait = (ms) => new Promise((r) => setTimeout(r, ms)), log = console.log, every = 5000, patience = 9 * 60 * 1000 }) {
  const repo = env.GITHUB_REPOSITORY, token = env.GITHUB_TOKEN;
  if (!repo || !token) throw new Error("publish: the repository and the job's token are needed");
  if (!env.ACTIONS_ID_TOKEN_REQUEST_URL || !env.ACTIONS_ID_TOKEN_REQUEST_TOKEN) throw new Error("publish: this job was not given a sign-in token to ask for (id-token: write)");
  const version = buildVersion(env);
  const gh = { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "tradebecause-status-publish" };
  const deployment = `${API}/repos/${repo}/pages/deployments`;

  // The host answers a version it already holds with that old deployment and calls it success. Asked first, so a
  // repeat is refused here by name and never reported as a fresh page. Measured on 6 November: for a version it does
  // not hold the host answers 200 with an empty state, not a 404, so only a real state counts as held.
  const held = await ask(fetchFn, `${deployment}/${version}`, { headers: gh }, "the look for an earlier deployment", { missingIsFine: true });
  if (held?.status) throw new Error(`publish: version ${version} was already published (${held.status}), so sending it again would serve nothing new`);

  const found = await ask(fetchFn, `${API}/repos/${repo}/actions/runs/${env.GITHUB_RUN_ID}/artifacts?name=github-pages&per_page=100`, { headers: gh }, "the list of this run's artifacts");
  const pages = (found.artifacts ?? []).filter((a) => a?.name === "github-pages" && !a.expired).sort((a, b) => b.id - a.id);
  if (!pages.length) throw new Error("publish: this run built no page to publish (no github-pages artifact)");

  const signIn = await ask(fetchFn, env.ACTIONS_ID_TOKEN_REQUEST_URL, { headers: { Authorization: `Bearer ${env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}`, Accept: "application/json" } }, "the sign-in token");
  if (!signIn.value) throw new Error("publish: the sign-in token came back empty");

  const made = await ask(fetchFn, deployment, {
    method: "POST", headers: { ...gh, "Content-Type": "application/json" },
    body: JSON.stringify({ artifact_id: pages[0].id, pages_build_version: version, oidc_token: signIn.value }),
  }, "the deployment");
  const id = made.id ?? version;
  log(`publish: asked for deployment ${version} of artifact ${pages[0].id}`);

  let waited = 0, last = "";
  for (;;) {
    const state = (await ask(fetchFn, `${deployment}/${id}`, { headers: gh }, "the deployment's state")).status ?? "";
    if (state !== last) { log(`publish: ${state || "no state yet"}`); last = state; }
    if (state === DONE) return { version, id, page: made.page_url ?? "" };
    if (FAILED[state]) throw new Error(`publish: ${FAILED[state]} (${state})`);
    if (waited >= patience) throw new Error(`publish: the host did not report deployment ${version} live within ${Math.round(patience / 60000)} minutes (last state: ${state || "none"})`);
    await wait(every); waited += every;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  publish({ env: process.env }).then(
    (r) => console.log(`publish: live as ${r.version}${r.page ? ` at ${r.page}` : ""}`),
    (e) => { console.error(`::error::${e.message}`); process.exit(1); },
  );
}
