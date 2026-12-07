#!/usr/bin/env node
// THE STATUS WATCH: THE TEAM HEARS WHEN THE STATUS PAGE'S CHECKS GO QUIET, BEFORE A TRADER SEES IT. Run by
// .github/workflows/status-watch.yml.
//
//   node status/src/watch.mjs <state-file> --history <checks.jsonl>   judge the history the workflow read
//   node status/src/watch.mjs <state-file> --never-checked            the history branch does not exist yet
//   add --drill to label any knock DRILL and keep its state apart; --pretend-last <ISO> replaces the last check's time
//
// The page itself tells visitors "quiet" once its last check is 45 minutes old (status/src/build.mjs, STALE_MS).
// This tells the team first: one knock when the checks go quiet, one when they run again.
//
// IT NEVER GOES RED, ON PURPOSE. A fault (a history that could not be read, a knock that did not land) exits 1 here;
// the workflow turns that into a warning, and the next watch tries again. The knock is how a person hears, so a knock
// owed and not landed is remembered and retried, never forgotten. "Delivered" means the alarm door says it landed on
// a routed channel: accepted and routed nowhere is a knock owed, and is retried.
//
// The checks are started by status-relay.yml in this repository, so the watch only reads and tells; it never starts
// them itself. The knock goes to the alarm door at KNOCK_API_BASE with the KNOCK_KEY secret, both repository secrets,
// and until the key is set the watch says so on every run, as a warning. The key never appears in anything this
// prints.
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * A quiet page raises a knock after 30 minutes, so it is caught before a trader sees it. The checks run every ten minutes, so 30 is three missed checks; the page says "quiet" at 45,
 * so the knock comes first.
 */
export const QUIET_MINUTES = 30;

/** The page's own threshold (status/src/build.mjs STALE_MS, 45 minutes). The knock must come before it. */
export const PAGE_QUIET_MINUTES = 45;

/** The class this knock rides, and the family it keeps (one item id, retried as one). */
export const KNOCK_CLASS = 'blocking_proposal';
export const ITEM_ID = 'status-quiet';

/** Where a person looks: the relay starts the checks; the checks workflow writes the history. */
export const ACTIONS_PAGE = 'https://github.com/tradebecause/status/actions/workflows/status-relay.yml';

/** The time of the last check in the history (checks.jsonl: one JSON line per check, oldest first), or null. */
export function lastCheckAt(text) {
  const lines = String(text ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const at = JSON.parse(lines[i])?.at;
      if (typeof at === 'string' && Number.isFinite(Date.parse(at))) return at;
    } catch {
      /* a torn last line: read the one before it */
    }
  }
  return null;
}

/** Have the checks gone quiet? `lastAt` is an ISO time, or null (never checked). */
export function judge(lastAt, now, minutes = QUIET_MINUTES) {
  if (!lastAt) return { quiet: true, minutes: null, lastAt: null };
  const age = Math.round((now.getTime() - Date.parse(lastAt)) / 60000);
  return { quiet: age > minutes, minutes: age, lastAt };
}

/**
 * Once at onset, once at recovery. `prev` is the stored state, or null the first time. A knock that did not land
 * (knocked: false) is retried on the next watch, never forgotten and never repeated once it lands.
 */
export function decide(prev, verdict, now) {
  const at = now.toISOString();
  if (verdict.quiet) {
    if (!prev || prev.state !== 'quiet') return { next: { state: 'quiet', since: at, lastAt: verdict.lastAt ?? null, knocked: false }, knock: 'onset' };
    if (!prev.knocked) return { next: { ...prev, lastAt: verdict.lastAt ?? null }, knock: 'onset' };
    return { next: { ...prev, lastAt: verdict.lastAt ?? null }, knock: null };
  }
  if (prev && prev.state === 'quiet') return { next: { state: 'ok', since: at, quietSince: prev.since, knocked: false }, knock: 'recovery' };
  if (prev && prev.state === 'ok' && prev.knocked === false && prev.quietSince) return { next: prev, knock: 'recovery' };
  return { next: { state: 'ok', since: prev?.state === 'ok' ? prev.since : at, knocked: true }, knock: null };
}

/** The knock's words, in plain words. */
export function knockText(kind, verdict, prev) {
  const last = verdict.lastAt ? `${verdict.lastAt.slice(11, 16)} UTC, ${verdict.minutes} minutes ago` : 'never, or the history could not be read';
  if (kind === 'onset') {
    return {
      headline: `tradebecause's status page has gone quiet: its last check ran at ${last}`,
      why:
        `The page checks the website, connecting your agent, signing in and your scorecard page every ten minutes, and nothing has run for over ${QUIET_MINUTES} minutes. ` +
        `At ${PAGE_QUIET_MINUTES} minutes the page tells traders its checks have not reported recently. ` +
        "Look at the latest run of status-relay.yml in tradebecause/status: it starts the checks, and its schedule only restarts it.",
    };
  }
  return {
    headline: "tradebecause's status page is checking again",
    why: `It had been quiet since ${String(prev?.quietSince ?? prev?.since ?? '').slice(11, 16)} UTC. The last check ran at ${last}. Nothing to do.`,
  };
}

/** The body sent to the knock door. A drill says so first. */
export function knockPayload(kind, verdict, prev, { drill }) {
  const { headline, why } = knockText(kind, verdict, prev);
  return {
    class: KNOCK_CLASS,
    headline: drill ? `DRILL: ${headline}` : headline,
    why: drill ? `This is a drill of tradebecause's status watch. ${why}` : why,
    link: ACTIONS_PAGE,
    item_id: drill ? `${ITEM_ID}:drill` : ITEM_ID,
  };
}

/**
 * Send the knock and say whether it LANDED. Accepted and routed nowhere is not delivered. The key never appears in a
 * reason.
 */
export async function sendKnock(payload, { base, key, fetchImpl = fetch }) {
  const k = typeof key === 'string' ? key.trim() : '';
  const b = typeof base === 'string' ? base.trim().replace(/\/+$/, '') : '';
  if (!k) return { ok: false, reason: 'KNOCK_KEY is not set yet, so the knock cannot be sent' };
  if (!/^https:\/\/[^\s/]+$/i.test(b)) return { ok: false, reason: 'KNOCK_API_BASE is not given as an https address with no path, so there is no door to knock on' };
  const hide = (s) => String(s).split(k).join('[the key]');
  try {
    const res = await fetchImpl(`${b}/api/v1/knock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${k}` },
      body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, reason: `the knock door refused (${res.status}): ${hide(body?.error ?? body?.detail ?? 'no detail').slice(0, 200)}` };
    if (body?.delivered !== true) return { ok: false, reason: `the door accepted it but it landed nowhere: no channel is routed to '${payload.class}'` };
    return { ok: true, reason: 'delivered' };
  } catch (err) {
    return { ok: false, reason: `the knock did not leave: ${hide(err?.message ?? err)}` };
  }
}

/**
 * One watch. `history` is the text of checks.jsonl, or null when the history branch does not exist yet (never checked).
 * `state` is the remembered state object (mutated copy returned). Returns the exit code (0 judged, 1 a fault) and the
 * state to remember; it never exits by itself and does no I/O but the knock it is given.
 */
export async function runWatch({ history, state = {}, now = new Date(), drill = false, pretendLast = null, knock = {}, fetchImpl = fetch, log = console.log }) {
  const lastAt = pretendLast ?? (history === null ? null : lastCheckAt(history));
  const verdict = judge(lastAt, now);
  log(`status checks: last ran ${lastAt ?? 'never'}; ${verdict.quiet ? `QUIET (${verdict.minutes ?? 'no check yet'} min)` : `running (${verdict.minutes} min ago)`}`);
  const key = drill ? 'status:drill' : 'status';
  const prev = state[key] ?? null;
  const { next, knock: due } = decide(prev, verdict, now);
  let faults = 0;
  if (due) {
    const payload = knockPayload(due, verdict, prev, { drill });
    log(`knock (${due}): ${payload.headline}\n  ${payload.why}`);
    const sent = await sendKnock(payload, { base: knock.base, key: knock.key, fetchImpl });
    next.knocked = sent.ok;
    if (sent.ok) log(`${drill ? '[drill] ' : ''}DELIVERED`);
    else {
      log(`the ${due} knock did not land (${sent.reason}); it is retried on the next watch`);
      faults++;
    }
  }
  return { exitCode: faults ? 1 : 0, state: { ...state, [key]: next }, knock: due };
}

async function main() {
  const args = process.argv.slice(2);
  const stateFile = args[0];
  const hi = args.indexOf('--history');
  const pi = args.indexOf('--pretend-last');
  const neverChecked = args.includes('--never-checked');
  if (!stateFile || stateFile.startsWith('--') || (hi < 0 && !neverChecked)) {
    console.log('usage: status-watch.mjs <state-file> (--history <checks.jsonl> | --never-checked) [--drill] [--pretend-last <ISO>]');
    process.exit(2);
  }
  let history = null;
  if (!neverChecked) {
    const file = args[hi + 1];
    // Unreadable is not quiet: a fault says so and the next watch retries, rather than knocking on a read that failed.
    if (!file || !existsSync(file)) {
      console.log(`FAULT: the status history could not be read (${file ?? 'no file given'}); not judged`);
      process.exit(1);
    }
    history = readFileSync(file, 'utf8');
  }
  const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : {};
  const r = await runWatch({
    history,
    state,
    drill: args.includes('--drill'),
    pretendLast: pi >= 0 ? args[pi + 1] || null : null,
    knock: { base: process.env.KNOCK_API_BASE, key: process.env.KNOCK_KEY },
  });
  writeFileSync(stateFile, JSON.stringify(r.state, null, 2) + '\n');
  process.exit(r.exitCode);
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.log(`FAULT: the status watch could not run: ${e?.message ?? e}. Never an all-clear.`);
    process.exit(1);
  });
}
