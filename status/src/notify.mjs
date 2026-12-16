#!/usr/bin/env node
// THE EMAIL NOTICES. After each check, the page's own incidents decide what is told: one email when an incident opens
// and one when it is resolved, never one per check. Subscribers are held by Resend in the "tradebecause status
// updates" segment and opted in to the topic of the same name; they join through a confirm-by-email door, and every
// email carries Resend's own one-click unsubscribe.
//
// WHY HERE AND NOT ON THE CONNECTOR. An email saying tradebecause is down has to be sent by something that is not
// tradebecause, so it goes from these checks with the RESEND_API_KEY secret.
//
// WHAT HAS BEEN TOLD is kept in <data>/notified.json beside checks.jsonl, keyed by incident, so a notice is sent once
// even though the checks run every ten minutes. It is written only after Resend accepted the send, so a failed send
// is tried again on the next run. The first run with no file records every incident already on the page as told
// without sending anything: nobody is emailed about the past.
//
// A REHEARSAL (--rehearse) plays one incident on a test part that is not on the page, opened then recovered, to the
// "tradebecause status rehearsal" segment only. It never reads or writes notified.json and never sends to the public list.
//
//   · The page's address and the sender are given as repository variables: STATUS_PAGE_URL (https) and
//     STATUS_EMAIL_FROM. Without either, nothing is judged and nothing is sent (exit 2).
//   · The parts are made from the two addresses (STATUS_CONNECTOR_ORIGIN, STATUS_SITE_ORIGIN), as the probe's and
//     the build's are, so a notice names a part exactly as the page does.
//   · A notice is held to the page's own list of words to keep off it (STATUS_BANNED_WORDS): a notice that would
//     name one is not sent. An email is read as the page is. The page's address and the unsubscribe placeholder are
//     taken out first, so a page served on a host whose name is on the list does not stop every notice.
//   · The lists have tradebecause's own names, never generic ones ("Status updates", "Status rehearsal"). Resend
//     finds a segment and a topic by name in whatever account the key belongs to, so a generic name could reach
//     another list in the same account. A test holds them apart.
//
// Usage: STATUS_PAGE_URL=<https://…> STATUS_EMAIL_FROM=<"tradebecause status <…>"> STATUS_BANNED_WORDS=<a,b>
//        STATUS_CONNECTOR_ORIGIN=<https://…> STATUS_SITE_ORIGIN=<https://…>
//        node status/src/notify.mjs <data-dir>     (after probe.mjs; needs RESEND_API_KEY)
//        node status/src/notify.mjs --rehearse     (needs RESEND_API_KEY)
//        add --dry to print what would be sent, sending nothing
import { existsSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { partsFromEnv, STATES, deriveIncidents, clock, bannedOnPage } from "./lib.mjs";

export const STATUS_SEGMENT = "tradebecause status updates";
export const REHEARSAL_SEGMENT = "tradebecause status rehearsal";
export const STATUS_TOPIC = "tradebecause status updates";
/** Generic list names another product in the same email account could hold, which tradebecause's must never be. */
export const GENERIC_LIST_NAMES = ["Status updates", "Status rehearsal"];

/** Which list a notice goes to: a rehearsal to the rehearsal list only, never the public one. Pure. */
export const segmentFor = (rehearsal) => (rehearsal ? REHEARSAL_SEGMENT : STATUS_SEGMENT);

/** The test part a rehearsal plays on. Never one of the page's parts, so never on the page. */
export const REHEARSAL_PART = { key: "rehearsal", name: "A test part", checks: [] };

export const incidentKey = (inc) => `${inc.component}@${inc.startedAt}`;

/** The page's address, as a notice links it: https only, no sign-in in it. A missing or other value throws. */
export function pageAddress(value) {
  let u;
  try { u = new URL(String(value ?? "")); } catch { throw new Error("STATUS_PAGE_URL is not set, so no notice can say where the page is; nothing is sent"); }
  if (u.protocol !== "https:" || u.username || u.password) throw new Error("STATUS_PAGE_URL must be an https address");
  return u.href;
}

/** The sender, as Resend takes it. A missing value throws: who sends for tradebecause is a repository variable. */
export function sender(value) {
  const from = String(value ?? "").trim();
  if (!/^[^<>]*<[^<>@\s]+@[^<>@\s]+>$|^[^<>@\s]+@[^<>@\s]+$/.test(from)) throw new Error("STATUS_EMAIL_FROM is not set to an address, so nobody can send a notice; nothing is sent");
  return from;
}

/** Which notices are due, oldest first, given what has been told. Pure. */
export function noticesDue(incidents, told) {
  const due = [];
  for (const inc of [...incidents].sort((a, b) => a.startedAt.localeCompare(b.startedAt))) {
    const t = told[incidentKey(inc)] ?? {};
    if (!t.opened) due.push({ kind: "opened", inc });
    if (inc.resolvedAt && !t.resolved) due.push({ kind: "resolved", inc });
  }
  return due;
}

/** The first run: every incident already known is recorded as told, so nothing about the past is sent. Pure. */
export function baseline(incidents) {
  return Object.fromEntries(incidents.map((i) => [incidentKey(i), { opened: true, resolved: !!i.resolvedAt }]));
}

const nameOf = (key, parts) => parts.find((c) => c.key === key)?.name ?? key;
const longDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

// The white-and-ivory look every tradebecause email has (desk brief 982241b2; Neil, 16 Dec 2026: "this email needs to
// be html white with ivory like the others"). The values are the website's light theme, as tradebecause's own emails
// hold them (tradebecause/tradebecause, src/connector/sign-in-email.ts EMAIL_COLOURS). White only, whatever the reader's
// mail app is set to; amber is the wordmark's full stop and nothing else. Tables and inline styles, no script, no image.
const INK = { ground: "#FFFFFF", line: "#D5D5D8", fg: "#11131A", fg2: "#3A404D", mute: "#5E6573", accent: "#A46007", button: "#DEC89C", onButton: "#07080C" };
const DISPLAY = "'Space Grotesk', 'Helvetica Neue', Helvetica, Arial, sans-serif";
const BODY = "'Instrument Sans', 'Helvetica Neue', Helvetica, Arial, sans-serif";

/** The notice as HTML: the subject as its heading, its lines, the page as a button, and the way to stop. Pure. */
function noticeHtml(subject, lines, at) {
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const row = (inner, top, colour = INK.fg2, size = 15) =>
    `<tr><td style="padding:${top}px 36px 0 36px;font-family:${BODY};font-size:${size}px;line-height:1.55;color:${colour};">${inner}</td></tr>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:${INK.ground};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${INK.ground};">
<tr><td align="center" style="padding:40px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;background-color:${INK.ground};border:1px solid ${INK.line};border-radius:14px;">
<tr><td style="padding:32px 36px 0 36px;font-family:${DISPLAY};font-size:22px;letter-spacing:-0.02em;color:${INK.fg};"><span style="font-weight:300;">trade</span><span style="font-weight:800;">because</span><span style="font-weight:800;color:${INK.accent};">.</span></td></tr>
<tr><td style="padding:28px 36px 0 36px;font-family:${DISPLAY};font-size:26px;line-height:1.2;font-weight:700;letter-spacing:-0.02em;color:${INK.fg};">${esc(subject)}</td></tr>
${lines.map((l) => row(esc(l), 16)).join("\n")}
<tr><td style="padding:20px 36px 0 36px;"><a href="${esc(at)}" style="display:inline-block;padding:12px 20px;border-radius:10px;background-color:${INK.button};border:1px solid ${INK.line};color:${INK.onButton};font-family:${BODY};font-size:15px;font-weight:600;text-decoration:none;">See every part now</a></td></tr>
${row(`You asked for these emails on the tradebecause status page. <a href="{{{RESEND_UNSUBSCRIBE_URL}}}" style="color:${INK.fg2};">Unsubscribe</a> to stop them.`, 24, INK.mute, 13)}
<tr><td style="height:32px;line-height:32px;font-size:0;">&nbsp;</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

/** One notice in the page's own plain words. Pure. */
export function noticeFor(kind, inc, { parts, page, rehearsal = false }) {
  if (!Array.isArray(parts)) throw new Error("a notice names a part, so it is given the parts; there is no default list");
  const at = pageAddress(page);
  const part = nameOf(inc.component, parts);
  const tag = rehearsal ? "Rehearsal. " : "";
  const when = (iso) => `${longDate(iso)}, ${clock(iso)} UTC`;
  const subject = kind === "opened"
    ? `${tag}${part} is ${STATES[inc.worst].label.toLowerCase()}`
    : `${tag}${part} is working again`;
  const lines = kind === "opened"
    ? [`${part} is ${STATES[inc.worst].label.toLowerCase()}. Our checks found it twice in a row, first at ${when(inc.startedAt)}.`, `We are looking into it, and you will get one more email when it is working again.`]
    : [`${part} is working again. Our checks have found it working twice in a row, at ${when(inc.resolvedAt)}.`, `It was not working from ${when(inc.startedAt)}.`];
  if (rehearsal) lines.unshift("This is a rehearsal on a test part. Nothing is wrong with tradebecause.");
  const text = [...lines, `See every part now at ${at}`, `You asked for these emails on the tradebecause status page. To stop them, unsubscribe here {{{RESEND_UNSUBSCRIBE_URL}}}`].join("\n\n");
  const html = noticeHtml(subject, lines, at);
  return { subject, text, html };
}

/** The first listed word a notice would name, or null. An email is held to the page's own list. Pure. */
export function bannedInNotice(notice, banned) {
  const words = `${notice.subject}\n${notice.text}`.replace(/https?:\/\/\S+|\{\{\{[A-Z_]+\}\}\}/g, " ");
  const m = words.match(banned);
  return m ? m[0] : null;
}

/** The rehearsal's own history: the test part down twice, then working twice. Pure. */
export function rehearsalIncident(now = new Date()) {
  const at = (min) => new Date(now.getTime() - (40 - min) * 60000).toISOString();
  const recs = [0, 10, 20, 30].map((m, i) => ({ at: at(m), components: { rehearsal: i < 2 ? "major" : "operational" } }));
  return deriveIncidents(recs, [REHEARSAL_PART]);
}

// ── Resend ──
async function resend(key, method, path, body) {
  const r = await fetch(`https://api.resend.com${path}`, {
    method, headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let j = null; try { j = await r.json(); } catch {}
  if (!r.ok) throw new Error(`resend ${method} ${path.split("/")[1]} ${r.status}`);
  return j;
}
async function idByName(key, kind, name) {
  const j = await resend(key, "GET", `/${kind}`);
  return (j?.data ?? []).find((x) => x?.name === name)?.id ?? null;
}
async function broadcast(key, from, segmentName, notice) {
  const segment = await idByName(key, "segments", segmentName);
  const topic = await idByName(key, "topics", STATUS_TOPIC);
  // No list yet means nobody has subscribed: nothing to send, which is not a fault.
  if (!segment || !topic) return "no list yet";
  await resend(key, "POST", "/broadcasts", { segment_id: segment, topic_id: topic, from, subject: notice.subject, text: notice.text, html: notice.html, name: notice.subject, send: true });
  return "sent";
}

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry");
  const rehearse = args.includes("--rehearse");
  const dir = args.find((a) => !a.startsWith("--"));
  if (!rehearse && !dir) { console.error("usage: notify.mjs <data-dir> | --rehearse [--dry]"); process.exit(2); }

  let page, from, banned, parts;
  try {
    page = pageAddress(process.env.STATUS_PAGE_URL);
    from = sender(process.env.STATUS_EMAIL_FROM);
    banned = bannedOnPage();
    if (!rehearse) parts = partsFromEnv();
  } catch (e) { console.error(`FAULT: ${e.message}`); process.exit(2); }

  const key = String(process.env.RESEND_API_KEY ?? "").trim();
  if (!key && !dry) { console.log("FAULT: no RESEND_API_KEY, so no notice can be sent"); process.exit(1); }
  const refuseBanned = (n) => {
    const word = bannedInNotice(n, banned);
    if (word) { console.log(`FAULT: a notice would name "${word}", which is kept off the page; nothing is sent`); process.exit(1); }
  };

  if (rehearse) {
    const [inc] = rehearsalIncident();
    for (const kind of ["opened", "resolved"]) {
      const n = noticeFor(kind, inc, { parts: [REHEARSAL_PART], page, rehearsal: true });
      refuseBanned(n);
      console.log(`rehearsal ${kind}: ${dry ? "would send" : await broadcast(key, from, segmentFor(true), n)} · ${n.subject}`);
    }
    return;
  }

  const file = join(dir, "checks.jsonl");
  const records = existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).sort((a, b) => a.at.localeCompare(b.at)) : [];
  const incidents = deriveIncidents(records, parts);
  const store = join(dir, "notified.json");
  if (!existsSync(store)) {
    if (dry) { console.log(`first run: would record ${incidents.length} known incident(s) as told, sending nothing`); return; }
    writeFileSync(store, JSON.stringify({ _why: "What the email notices have told, by incident. See src/notify.mjs.", told: baseline(incidents) }, null, 2) + "\n");
    console.log(`first run: ${incidents.length} known incident(s) recorded as told, nothing sent`);
    return;
  }
  const saved = JSON.parse(readFileSync(store, "utf8"));
  const told = saved.told ?? {};
  const due = noticesDue(incidents, told);
  if (!due.length) { console.log("no notice due"); return; }
  for (const { kind, inc } of due) {
    const n = noticeFor(kind, inc, { parts, page });
    refuseBanned(n);
    if (dry) { console.log(`would send ${kind}: ${n.subject}`); continue; }
    const outcome = await broadcast(key, from, segmentFor(false), n);
    (told[incidentKey(inc)] ??= {})[kind] = true;
    writeFileSync(store, JSON.stringify({ ...saved, told }, null, 2) + "\n");
    console.log(`${kind}: ${outcome} · ${n.subject}`);
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  main().catch((e) => { console.log(`FAULT: ${e?.message ?? e}`); process.exit(1); });
}
