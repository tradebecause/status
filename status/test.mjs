#!/usr/bin/env node
// THE STATUS PAGE'S RULES CAN FAIL: the sections for the rules in src/lib.mjs and src/probe.mjs, the page's build and look in src/build.mjs and src/brand.mjs, and the email
// notices in src/notify.mjs, and the publish in src/publish.mjs with the workflows that run it.
//
// The page exists to be believed when tradebecause is down, so each rule it keeps is driven red on a planted case
// before it is believed: a failed check is never green; a part with no checks has no state; a day nobody checked is
// never drawn green; one blip opens no incident but two failures in a row do, and two working checks close it; the
// top line says so when checks have gone quiet; a vendor or stack name on the page stops the build; a probe not
// told where to look checks nothing; and the email notices tell each incident once when it opens and once when it is
// resolved, never the past, and never without being told where the page is and who sends.
//
// Pure: no network. The notices are run as the workflows will run them, and every case ends before Resend is asked.
import { execFileSync } from "child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { SLOW_MS, statusParts, partsFromEnv, judgeCheck, componentState, dayBars, uptime, deriveIncidents, headline, bannedOnPage } from "./src/lib.mjs";

// Planted words for the test only: the real list is a repository variable and never lives in this code.
process.env.STATUS_BANNED_WORDS = "acmehost,widgetdb,internal engine";
const BANNED_ON_PAGE = bannedOnPage();

const HERE = dirname(fileURLToPath(import.meta.url));
let fails = 0;
const check = (name, ok, detail = "") => { console.log(`  ${ok ? "✓" : "✗ FAIL"} ${name}${!ok && detail ? ` — ${detail}` : ""}`); if (!ok) fails++; };
const throws = (fn) => { try { fn(); return ""; } catch (e) { return e.message; } };

// Planted addresses: what the parts are made from in a test.
const COMPONENTS = statusParts({ connector: "https://connect.example", site: "https://site.example" });
const part = (key) => COMPONENTS.find((c) => c.key === key);

console.log("\n── the parts are tradebecause's, in trader words, made only from addresses it was given ──");
check("four parts: the website, connecting your agent, signing in, the scorecard page", COMPONENTS.map((c) => c.name).join("|") === "The website|Connecting your agent|Signing in|Your scorecard page");
check("every check asks the address it was given, and no other", COMPONENTS.every((c) => c.checks.length > 0 && c.checks.every((k) => k.url.startsWith((c.key === "website" || c.key === "scorecard") ? "https://site.example/" : "https://connect.example/"))));
check("RED: with no connector address, no part is made", /connector's address is not set/.test(throws(() => statusParts({ site: "https://site.example" }))));
check("RED: with no website address, no part is made", /website's address is not set/.test(throws(() => statusParts({ connector: "https://connect.example" }))));
check("RED: the scorecard page is checked where traders open it, on the website, not the connector's redirect to it", JSON.stringify(COMPONENTS.find((p) => p.key === "scorecard").checks.map((c) => c.url)) === JSON.stringify(["https://site.example/scorecard"]));
check("RED: an address that is not https is refused", /https origin/.test(throws(() => statusParts({ connector: "http://connect.example", site: "https://site.example" }))));
check("RED: an address with a path after the host is refused", /https origin/.test(throws(() => statusParts({ connector: "https://connect.example/mcp", site: "https://site.example" }))));
check("RED: an address with a query after the host is refused", /https origin/.test(throws(() => statusParts({ connector: "https://connect.example?x=1", site: "https://site.example" }))));
check("RED: an address with a fragment after the host is refused", /https origin/.test(throws(() => statusParts({ connector: "https://connect.example#x", site: "https://site.example" }))));
check("RED: an address carrying a user and password is refused", /https origin/.test(throws(() => statusParts({ connector: "https://u:p@connect.example", site: "https://site.example" }))));
const unread = throws(() => statusParts({ connector: "connect.example", site: "https://site.example" }));
check("RED: an address that is set but cannot be read is not reported as unset", /https origin/.test(unread) && !/not set/.test(unread), unread);
check("the addresses come from the two repository variables", partsFromEnv({ STATUS_CONNECTOR_ORIGIN: "https://connect.example", STATUS_SITE_ORIGIN: "https://site.example" }).length === 4);

console.log("\n── a check is judged on what came back ──");
const web = part("website").checks[0];
check("a 200 with the page is a pass", judgeCheck(web, { status: 200, bytes: 50000, body: 'x name="tradebecause-build" y', ms: 300 }).ok);
check("RED: a 502 is a fail", !judgeCheck(web, { status: 502, bytes: 50000, body: 'name="tradebecause-build"' }).ok);
check("RED: no answer is a fail", !judgeCheck(web, { error: "TimeoutError" }).ok);
check("RED: a 200 with the build's name but too little page is a fail (the size floor)", !judgeCheck(web, { status: 200, bytes: 300, body: 'name="tradebecause-build"' }).ok);
check("a pass slower than the limit is marked slow", judgeCheck(web, { status: 200, bytes: 50000, body: 'name="tradebecause-build"', ms: SLOW_MS + 1 }).slow === true);
check("RED: a pass at the limit is not marked slow", judgeCheck(web, { status: 200, bytes: 50000, body: 'name="tradebecause-build"', ms: SLOW_MS }).slow === false);
check("RED: a 200 holding an error page is a fail", !judgeCheck(web, { status: 200, bytes: 300, body: "oops" }).ok);
const mcp = part("connect").checks.find((k) => k.method === "POST");
check("RED: an open door (200) where the sign-in handshake belongs is a fail", !judgeCheck(mcp, { status: 200, headers: {} }).ok);
check("RED: a 401 without the sign-in handshake is a fail", !judgeCheck(mcp, { status: 401, headers: {} }).ok);
check("RED: a 401 whose handshake names no resource metadata is a fail", !judgeCheck(mcp, { status: 401, headers: { "www-authenticate": 'Bearer realm="tradebecause"' } }).ok);
check("a 401 carrying the handshake is a pass", judgeCheck(mcp, { status: 401, headers: { "www-authenticate": 'Bearer realm="tradebecause", resource_metadata="x"' } }).ok);
const health = part("connect").checks[0];
check("RED: a health check answering 503 is a fail", !judgeCheck(health, { status: 503, body: "" }).ok);
const authorize = part("sign-in").checks[1];
check("the sign-in page drawn with no agent's request (400, its own page) is a pass", judgeCheck(authorize, { status: 400, bytes: 50000, body: "<title>This sign-in cannot go ahead · tradebecause" }).ok);
check("RED: a sign-in page that answers 500 is a fail", !judgeCheck(authorize, { status: 500, bytes: 50000, body: "tradebecause" }).ok);
check("RED: a sign-in that answers a short 400 with no page is a fail", !judgeCheck(authorize, { status: 400, bytes: 40, body: "bad request" }).ok);
const score = part("scorecard").checks[0];
check("RED: a scorecard page without the scorecard on it is a fail", !judgeCheck(score, { status: 200, bytes: 50000, body: "<title>Something went wrong" }).ok);
// A part can be checked by its JSON fields (its pulse); tradebecause has no such check yet, and the rule is kept and held.
const planted = { url: "https://connect.example/x", expect: { status: [200], json: { alive: true, store: "reachable" } } };
check("RED: a JSON answer reporting a part of itself not ready is a fail", !judgeCheck(planted, { status: 200, body: JSON.stringify({ alive: true, store: "unreachable" }) }).ok);
check("RED: a JSON answer that cannot be read is a fail", !judgeCheck(planted, { status: 200, body: "<html>" }).ok);

console.log("\n── a part's state comes from its checks, never a default ──");
check("all pass → working", componentState([{ ok: true }, { ok: true }]) === "operational");
check("all pass, one slow → slower than normal", componentState([{ ok: true, slow: true }, { ok: true }]) === "degraded");
check("RED: some fail → partly down", componentState([{ ok: true }, { ok: false }]) === "partial");
check("RED: all fail → down", componentState([{ ok: false }]) === "major");
check("RED: a part with no checks has no state (never green by default)", throws(() => componentState([])) !== "");

console.log("\n── no backfilled green ──");
const recs = [
  { at: "2026-10-08T10:00:00Z", components: { website: "operational" } },
  { at: "2026-10-09T10:00:00Z", components: { website: "major" } },
];
const bars = dayBars(recs, "website", "2026-10-09");
check("90 bars are drawn", bars.length === 90);
check("RED: a day before monitoring began is 'none', not working", bars[0].state === "none" && bars[87].state === "none");
check("a checked day carries its worst state", bars[88].state === "operational" && bars[89].state === "major");
check("uptime counts checked days only", uptime(bars) === 50);
check("RED: no checks at all is no uptime, not 100%", uptime(dayBars([], "website", "2026-10-09")) === null);

console.log("\n── incidents come from the checks ──");
const t = (m) => `2026-10-09T10:${String(m).padStart(2, "0")}:00Z`;
const series = (states) => states.map((s, i) => ({ at: t(i * 10 % 60), components: { website: s } }));
check("RED: one failed check alone opens nothing", deriveIncidents(series(["operational", "major", "operational", "operational"]), COMPONENTS).length === 0);
const two = deriveIncidents(series(["operational", "major", "major", "operational", "operational"]), COMPONENTS);
check("two failures in a row open one incident, two working checks resolve it", two.length === 1 && !!two[0].resolvedAt && two[0].updates.length === 2);
check("RED: one working check between failures does not resolve it", deriveIncidents(series(["major", "major", "operational", "major"]), COMPONENTS)[0]?.resolvedAt === null);
check("RED: two failures apart, with a working check between them, open nothing (in a row, not in total)", deriveIncidents(series(["major", "operational", "major", "operational"]), COMPONENTS).length === 0);
check("RED: two working checks apart, with a failure between them, do not resolve it (in a row, not in total)", deriveIncidents(series(["major", "major", "operational", "major", "operational"]), COMPONENTS)[0]?.resolvedAt === null);
check("an incident starts at its first failed check", deriveIncidents(series(["operational", "major", "major"]), COMPONENTS)[0]?.startedAt === t(10));
const worse = deriveIncidents(series(["partial", "partial", "major"]), COMPONENTS)[0];
check("RED: an open incident that gets worse says so", worse?.worst === "major" && worse.updates.length === 2 && /is now down/.test(worse.updates[1].text));
const still = deriveIncidents(series(["major", "major", "major"]), COMPONENTS);
check("an incident still failing stays open", still.length === 1 && still[0].resolvedAt === null);
check("an incident is named in trader words", two[0].title === "The website, down");
check("RED: incidents are never derived for a default list of parts", /no default list/.test(throws(() => deriveIncidents(series(["major", "major"])))));

console.log("\n── the top line ──");
check("all working → everything is working", headline(["operational", "operational"], false).text === "Everything is working");
check("RED: one part down is said", headline(["operational", "major"], false).tone === "major");
check("RED: quiet checks are said, not shown as current", headline(["operational"], true).tone === "unknown");

console.log("\n── the page names parts in trader words ──");
check("RED: a listed vendor name is caught", BANNED_ON_PAGE.test("Hosted on AcmeHost"));
check("RED: a listed two-word internal name is caught", BANNED_ON_PAGE.test("the internal engine is down"));
check("RED: with no list the build refuses rather than checking nothing", throws(() => bannedOnPage("")) !== "");
check("every part's name passes", COMPONENTS.every((c) => !BANNED_ON_PAGE.test(c.name)));
const past = JSON.parse(readFileSync(join(HERE, "past-incidents.json"), "utf8")).incidents;
check("every past incident names its source", Array.isArray(past) && past.every((i) => typeof i.source === "string" && i.source.length > 10));

console.log("\n── a probe not told where to look checks nothing ──");
const dir = mkdtempSync(join(tmpdir(), "tb-status-"));
let code = 0, said = "";
try {
  execFileSync(process.execPath, [join(HERE, "src", "probe.mjs"), dir], { env: { PATH: process.env.PATH }, stdio: ["ignore", "pipe", "pipe"] });
} catch (e) { code = e.status; said = String(e.stderr); }
check("RED: with no addresses the probe exits 2, says why, and records no reading", code === 2 && /address is not set/.test(said) && !existsSync(join(dir, "checks.jsonl")), `exit ${code}`);
rmSync(dir, { recursive: true, force: true });

console.log("\n── the real build, from planted records ──");
const bdir = mkdtempSync(join(tmpdir(), "tb-status-build-"));
const ADDRESSES = { STATUS_CONNECTOR_ORIGIN: "https://connect.example", STATUS_SITE_ORIGIN: "https://site.example" };
const buildEnv = (extra = {}) => ({ PATH: process.env.PATH, STATUS_BANNED_WORDS: process.env.STATUS_BANNED_WORDS, ...ADDRESSES, ...extra });
const build = (out, nowIso, extra = {}) => execFileSync(process.execPath, [join(HERE, "src", "build.mjs"), bdir, out, "--now", nowIso], { env: buildEnv(extra), stdio: ["ignore", "pipe", "pipe"] });
const buildFails = (extra) => { try { build(join(bdir, "never"), "2026-10-09T10:25:00Z", extra); return { code: 0, said: "" }; } catch (e) { return { code: e.status, said: String(e.stderr) }; } };
writeFileSync(join(bdir, "checks.jsonl"), [
  { at: "2026-10-09T10:00:00Z", components: { website: "operational", connect: "operational", "sign-in": "operational", scorecard: "operational" } },
  { at: "2026-10-09T10:10:00Z", components: { website: "operational", connect: "major", "sign-in": "operational", scorecard: "operational" } },
  { at: "2026-10-09T10:20:00Z", components: { website: "operational", connect: "major", "sign-in": "operational", scorecard: "operational" } },
].map((r) => JSON.stringify(r)).join("\n") + "\n");
const out = join(bdir, "out");
build(out, "2026-10-09T10:25:00Z");
const page = readFileSync(join(out, "index.html"), "utf8");
const json = JSON.parse(readFileSync(join(out, "status.json"), "utf8"));
const feedXml = readFileSync(join(out, "feed.xml"), "utf8");
check("the top line says a part is down", /Some parts are down/.test(page) && json.status.tone === "major");
check("the open incident is on the page and in the feed", /Connecting your agent, down/.test(page) && /Connecting your agent, down/.test(feedXml));
check("the page says when checks began", /Our checks began on October 9, 2026/.test(page));
check("the page no longer explains the days before checks began", !/Days before that have no bars/.test(page) && /Our checks began on October 9, 2026\. /.test(page));
// The site is written in American (US) English, the status page with it:
// no British spelling, and written-out dates as "October 9, 2026".
const BRITISH = /(?<![\w/\-_.#])(judgement|behaviour|colour|organis|favourite|centre|cancelled|licence|defence|towards|afterwards|whilst|amongst|recognis|analyse)(?:e|ed|es|s|ing)?(?![\w\-/])/i;
const DAY_FIRST = /\b\d{1,2} (January|February|March|April|May|June|July|August|September|October|November|December) \d{4}\b/;
const read = (html) => html.replace(/<(style|script)[\s\S]*?<\/\1>/g, " ").replace(/\shref="[^"]*"/g, "");
check("RED: the page and the feed spell the US way", !BRITISH.test(read(page)) && !BRITISH.test(read(feedXml)), (read(page) + read(feedXml)).match(BRITISH)?.[0]);
check("RED: the page and the feed write each date in US order", !DAY_FIRST.test(page) && !DAY_FIRST.test(feedXml), (page + feedXml).match(DAY_FIRST)?.[0]);
check("every part is on the page and in status.json, in trader words", COMPONENTS.every((c) => page.includes(`<b>${c.name}</b>`)) && json.parts.map((p) => p.name).join("|") === COMPONENTS.map((c) => c.name).join("|"));
check("RED: a build not told where to look builds nothing", (() => { const r = buildFails({ STATUS_CONNECTOR_ORIGIN: "" }); return r.code === 2 && /address is not set/.test(r.said) && !existsSync(join(bdir, "never")); })());
check("RED: a build with no list of words to keep off the page builds nothing", (() => { const r = buildFails({ STATUS_BANNED_WORDS: "" }); return r.code === 2 && /STATUS_BANNED_WORDS is empty/.test(r.said) && !existsSync(join(bdir, "never")); })());
check("RED: a listed word on the page stops the build", (() => { const r = buildFails({ STATUS_BANNED_WORDS: "scorecard" }); return r.code === 1 && /would name "scorecard"/i.test(r.said) && !existsSync(join(bdir, "never")); })());

console.log("\n── the page wears tradebecause's look and carries it with it ──");
check("the lockup is the logo pack, in the header and the footer, both themes, its ids kept apart", (page.match(/class="logo-dark"/g) ?? []).length === 2 && (page.match(/class="logo-light"/g) ?? []).length === 2 && /id="hdd_/.test(page) && /id="ftl_/.test(page) && /aria-label="tradebecause"/.test(page));
check("RED: the amber avatar sits above the wordmark in the header and the footer, and the sign's spheres are cropped out", (page.match(/<svg[^>]*class="av"/g) ?? []).length === 2 && /id="hda_/.test(page) && /id="fta_/.test(page) && (page.match(/viewBox="109\.59 236\.75 682\.29 77"/g) ?? []).length === 4);
check("the lockup links to the website it was given", /<a href="https:\/\/site\.example\/" class="logo"/.test(page));

console.log("\n── the bar and the footer are the website's own, read from it ──");
const FRAME = await import("./src/frame.mjs").catch(() => null);
const savedFrameText = readFileSync(join(HERE, "site-frame.html"), "utf8");
const headerOf = (html) => (/<header class="site-bar"[\s\S]*?<\/header>/.exec(html) ?? [""])[0];
const footerOf = (html) => (/<footer>[\s\S]*?<\/footer>/.exec(html) ?? [""])[0];
const linksOf = (html) => [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].filter((m) => !/class="logo"/.test(m[1])).map((m) => [m[2].replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(), /href="([^"]*)"/.exec(m[1])?.[1] ?? ""]).filter(([t]) => t !== "");
const onSite = (href) => (href.startsWith("/") ? `https://site.example${href}` : href.startsWith("#") ? `https://site.example/pricing${href}` : href);
check("RED: the page opens with the website's own bar, Product, Resources and Pricing, every page in the same order, each leading to the website", ((headerOf(page).match(/class="navdd-btn"[^>]*>([^<]+)</g) ?? []).map((h) => h.slice(h.indexOf(">") + 1, -1)).join("|")) === "Product|Resources" && JSON.stringify(linksOf((/<nav aria-label="Main">[\s\S]*?<\/nav>/.exec(headerOf(page)) ?? [""])[0]).map(([, h]) => h)) === JSON.stringify(["/judgement", "/how-it-works", "/features", "/scorecard", "/questions", "/support", "/trust", "/security", "/about", "https://status.tradebecause.com", "/pricing"].map(onSite)));
check("RED: the bar carries Sign in, the phone menu and the one action, as the website's does", /<a class="in" href="https:\/\/site\.example\/sign-in">Sign in<\/a>/.test(headerOf(page)) && /class="navmenu-btn"[^>]*aria-controls="navmenu-panel"/.test(headerOf(page)) && /<div id="navmenu-panel" class="navmenu-panel" hidden="">/.test(headerOf(page)) && /<a class="btn" href="https:\/\/site\.example\/sign-up">Join the free beta<\/a>/.test(headerOf(page)));
check("RED: the footer is the website's: Product, Resources, Company and Legal, the company line under the wordmark, the copyright and the base line", ((footerOf(page).match(/class="foot-h">([^<]+)</g) ?? []).map((h) => h.slice(15, -1)).join("|")) === "Product|Resources|Company|Legal" && /class="foot-company"><span><span class="nm">trade<span class="b">because<\/span><\/span>, Inc\., a Delaware corporation\.<\/span>/.test(footerOf(page)) && /© 2026 <span class="nm">trade<span class="b">because<\/span><\/span>, Inc\./.test(footerOf(page)) && /The only financial advice in it is your own\./.test(footerOf(page)) && /you can lose some or all of what you trade\./.test(footerOf(page)));
// The company line carries the wordmark as two nested spans, so a block rule for its two lines must reach only its own
// spans, as the website's does (web/app/company-line.css). Without the ">" the name broke as "trade / because / , Inc."
check("RED: the company line's block rule reaches only its two lines, never the spans inside the wordmark", /footer \.foot-company>span\{display:block/.test(page) && !/footer \.foot-company span\{/.test(page));
check("RED: one source, every link the website's bar and footer carry is on the page, in the same order, and no other", JSON.stringify(linksOf(headerOf(page) + footerOf(page))) === JSON.stringify(linksOf(savedFrameText).map(([t, h]) => [t, onSite(h)])));
check("RED: the page's own mini footer is gone: no 'This page' column, no retired line under the wordmark, no second sign-off", !/This page</.test(page) && !/Autonomy with your judgement/.test(page) && !/class="sign-off"/.test(page) && !/class="foot-line"/.test(page));
check("the updates feed and status.json stay as small links on the page itself", /<p class="told" id="told">[\s\S]*href="feed\.xml"[\s\S]*href="status\.json"/.test(page) && !/href="feed\.xml"/.test(footerOf(page)));
check("the wordmark in the bar and the footer is the page's own lockup, so nothing is loaded from the website", !/<img\b/.test(headerOf(page) + footerOf(page)) && (headerOf(page).match(/class="logo-dark"/g) ?? []).length === 1 && (footerOf(page).match(/class="logo-dark"/g) ?? []).length === 1 && !/data-pk|data-k/.test(page));
check("the phone menu opens and closes without the website's code: its script is on the page", /\.navmenu-btn/.test(page.replace(/<style>[\s\S]*?<\/style>/, "")) && /aria-expanded",o\?"true":"false"/.test(page) && /e\.key==="Escape"/.test(page));
check("RED: the Product and Resources menus open without the website's code: their script and their rules are on the page", /querySelectorAll\("\.navdd"\)/.test(page) && /addEventListener\("pointerenter"/.test(page) && /\.navdd-panel\{position:absolute/.test(page) && /\.navmenu-group\[open\]>summary::after/.test(page) && /\.nm \.b\{font-weight:700\}/.test(page));
check("a small Status label still names the page above the top line", /<p class="page-tag">Status<\/p>\s*<h1 class="sr">/.test(page));
check("RED: the build draws the frame the run read, not one written here: a planted frame's link reaches the page", (() => {
  const planted = join(bdir, "planted-frame.html");
  writeFileSync(planted, savedFrameText.replaceAll(">Support</a>", ">Help desk</a>").replaceAll("<b>Support</b>", "<b>Help desk</b>"));
  const pout = join(bdir, "planted");
  build(pout, "2026-10-09T10:25:00Z", { STATUS_SITE_FRAME: planted });
  const p = readFileSync(join(pout, "index.html"), "utf8");
  return /<a href="https:\/\/site\.example\/support">Help desk<\/a>/.test(p) && /class="navmenu-item"><b>Help desk<\/b>/.test(p) && !/>Support</.test(p);
})());
check("RED: a saved frame that is not the website's bar and footer builds nothing", (() => {
  const bad = join(bdir, "bad-frame.html");
  writeFileSync(bad, savedFrameText.replace("<nav aria-label=\"Main\">", "<nav><script>alert(1)</script>"));
  const r = buildFails({ STATUS_SITE_FRAME: bad });
  return r.code === 2 && /frame/.test(r.said) && !existsSync(join(bdir, "never"));
})());
if (!FRAME) check("RED: src/frame.mjs reads the website's frame", false, "no src/frame.mjs");
else {
  const { extractFrame, checkFrame, frameOnPage, pull } = FRAME;
  const t = (fn) => { try { fn(); return ""; } catch (e) { return e.message; } };
  check("the frame is read out of a whole website page", extractFrame(`<html><body>${savedFrameText}<main>x</main></body></html>`) === savedFrameText);
  check("RED: a page with no shared bar gives no frame", /no shared bar/.test(t(() => extractFrame("<html><footer><div class=\"foot-cols\"></div></footer></html>"))));
  check("RED: a script, a style, an event handler or a javascript: link in the frame is refused", [
    savedFrameText.replace("</nav>", "<script>x()</script></nav>"),
    savedFrameText.replace("</nav>", "<style>a{}</style></nav>"),
    savedFrameText.replace('<a href="/trust">', '<a href="/trust" onclick="x()">'),
    savedFrameText.replace('<a href="/trust">', '<a href="javascript:x()">'),
    savedFrameText.replace('<a href="/trust">', '<a href="/trust" style="color:red">'),
  ].every((f) => /frame/.test(t(() => checkFrame(f)))));
  check("RED: an image left in the frame after the lockups are placed is refused, since it would load from the website", /image would be loaded/.test(t(() => frameOnPage(savedFrameText.replace("</nav>", '<img src="/x.png"/></nav>'), "https://site.example", () => "<a>L</a>"))));
  check("RED: the current bar's menus and stroked chevrons are allowed, and a handler on one of them is still refused", t(() => checkFrame(savedFrameText)) === "" && /<details class="navmenu-group">/.test(savedFrameText) && /stroke-width=/.test(savedFrameText) && /onload is not allowed/.test(t(() => checkFrame(savedFrameText.replace("<svg ", '<svg onload="x()" ')))));
  const pullRun = (env) => { try { execFileSync(process.execPath, [join(HERE, "src/frame.mjs"), "pull", "http://site.example"], { env: { ...process.env, ...env }, encoding: "utf8", stdio: "pipe" }); return { code: 0, out: "" }; } catch (e) { return { code: e.status, out: e.stdout, err: e.stderr }; } };
  check("RED: a failed pull inside the workflow puts a warning on the run, since the step itself is let pass", (() => { const r = pullRun({ GITHUB_ACTIONS: "true" }); return r.code === 1 && /^::warning title=The status page kept its old bar and footer::frame: the website's address must be https$/m.test(r.out) && /FAULT: frame/.test(r.err); })());
  check("a failed pull by hand prints no workflow command", !/::warning/.test(pullRun({ GITHUB_ACTIONS: "" }).out));
  const kept = join(bdir, "kept-frame.html");
  writeFileSync(kept, savedFrameText);
  const pullSays = async (site, fetchFn) => { try { await pull(site, kept, fetchFn); return ""; } catch (e) { return e.message; } };
  check("RED: a pull from a website that is down fails by name and keeps the saved frame", /did not answer/.test(await pullSays("https://site.example", async () => { throw new TypeError("fetch failed"); })) && readFileSync(kept, "utf8") === savedFrameText);
  check("RED: a pull that answers without the bar keeps the saved frame", /no shared bar/.test(await pullSays("https://site.example", async () => ({ ok: true, status: 200, text: async () => "<html>maintenance</html>" }))) && readFileSync(kept, "utf8") === savedFrameText);
  check("RED: a pull from an address that is not https is refused", /must be https/.test(await pullSays("http://site.example", async () => { throw new Error("asked"); })));
  check("a pull that reads the frame saves it", (await pullSays("https://site.example", async (u) => ({ ok: u === "https://site.example/pricing", status: 200, text: async () => `<html>${savedFrameText.replace(">Pricing</a></li>", ">Prices</a></li>")}</html>` }))) === "" && /<a href="\/pricing">Prices<\/a><\/li>/.test(readFileSync(kept, "utf8")));
}
check("RED: the page is white with ivory and amber whatever the device asks for", /--ink:#FFFFFF/.test(page) && /--flip:hsl\(40 50% 74%\)/.test(page) && /--accent:hsl\(40 82% 26%\)/.test(page) && /color-scheme:light/.test(page) && !/prefers-color-scheme/.test(page) && /--site-line:rgba\(20,24,40,\.10\)/.test(page) && /\.logo \.logo-dark\{display:none\}/.test(page));
check("RED: nothing is loaded from another host when the page opens", !/<link[^>]+stylesheet|<script[^>]+src=|url\(\s*["']?https?:|<img[^>]+src="https?:/i.test(page) && !/fonts\.(googleapis|gstatic)/.test(page));
check("the faces ship beside the page, with their licences", ["space-grotesk.woff2", "instrument-sans.woff2", "space-mono-400.woff2", "space-mono-700.woff2", "OFL-spacegrotesk.txt", "OFL-instrumentsans.txt", "OFL-spacemono.txt"].every((f) => existsSync(join(out, "fonts", f))));
const prose = page.replace(/<style>[\s\S]*?<\/style>/, "").replace(/<script>[\s\S]*?<\/script>/g, "").replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, " ").replace(/\b\d{2}:\d{2}\b/g, "");
check("RED: no colon or em dash in what a reader reads", !/[:—]/.test(prose), (prose.match(/.{0,30}[:—].{0,30}/) ?? [""])[0]);
check("checks are counted, not turned into a percentage of days nobody checked", /3 checks so far, 2 found a problem/.test(page) && /3 checks so far, every one found it working/.test(page) && !/% of checks/.test(page));
check("'Get updates' does not point at a raw feed from the header", !/Get updates/.test(page) && !/feed\.xml/.test(headerOf(page)) && /href="feed\.xml">updates feed</.test(page));
check("RED: no visible page heading repeats the header's name; the banner comes first under the header", !/<h1(?![^>]*class="sr")/.test(page) && /<h1 class="sr">tradebecause status<\/h1>\s*<div class="top /.test(page) && /<title>tradebecause status<\/title>/.test(page));
check("the page re-asks how old the last check is when it is opened, with the same window", /data-last="2026-10-09T10:20:00Z"/.test(page) && /Date\.now\(\)-Date\.parse\(l\)>2700000/.test(page) && /not reported recently/.test(page));
check("the feed's ids are its own, not an address nobody has chosen", /<id>tag:tradebecause\.com,2026:status<\/id>/.test(feedXml) && !/<link /.test(feedXml));

build(out, "2026-10-09T12:00:00Z");
check("RED: an hour and a half of silence turns the top line to 'not reported recently'", JSON.parse(readFileSync(join(out, "status.json"), "utf8")).stale === true);

console.log("\n── the subscribe box, only where there is a door and the switch is on, and the tab icon ──");
check("RED: with no door to confirm an email, no box is drawn and the page says emails are not offered", !/<form/.test(page) && /Emails are not offered yet/.test(page) && /id="told"[^>]*>[^<]*<a href="feed\.xml">updates feed<\/a>/.test(page) && /href="status\.json"/.test(page));
const sout = join(bdir, "with-door");
// The box is hidden for now: a door alone draws nothing until the one switch,
// STATUS_SUBSCRIBE_SHOWN, says true, so emails come back after launch by one variable and the door is kept.
const hout = join(bdir, "door-hidden");
build(hout, "2026-10-09T10:25:00Z", { STATUS_SUBSCRIBE_URL: "https://connect.example/status/subscribe" });
const hpage = readFileSync(join(hout, "index.html"), "utf8");
check("RED: given a door but the switch not on, no box is drawn, nothing says subscribe, and the status still shows", !/<form/.test(hpage) && !/subscribe/i.test(hpage.replace(/<style>[\s\S]*?<\/style>/, "")) && /Emails are not offered yet/.test(hpage) && /class="top /.test(hpage) && /href="feed\.xml">updates feed<\/a>/.test(hpage));
for (const v of ["false", "", "yes", "TRUE"]) {
  build(hout, "2026-10-09T10:25:00Z", { STATUS_SUBSCRIBE_URL: "https://connect.example/status/subscribe", STATUS_SUBSCRIBE_SHOWN: v });
  check(`RED: the switch set to ${JSON.stringify(v)} draws no box; only "true" does`, !/<form/.test(readFileSync(join(hout, "index.html"), "utf8")));
}
check("RED: the switch on with no door draws no box", (() => { build(hout, "2026-10-09T10:25:00Z", { STATUS_SUBSCRIBE_SHOWN: "true" }); return !/<form/.test(readFileSync(join(hout, "index.html"), "utf8")); })());
build(sout, "2026-10-09T10:25:00Z", { STATUS_SUBSCRIBE_URL: "https://connect.example/status/subscribe", STATUS_SUBSCRIBE_SHOWN: "true" });
const spage = readFileSync(join(sout, "index.html"), "utf8");
check("given a door, the box posts to it and works as a plain form", /<form class="sub" id="sub" action="https:\/\/connect\.example\/status\/subscribe" method="post">/.test(spage) && /name="email" type="email" required/.test(spage));
check("given a door, the page says every email can be stopped", /Every email has a link to stop them/.test(spage) && !/Emails are not offered yet/.test(spage));
check("RED: a door that is not https is refused, and nothing is built", (() => { const r = buildFails({ STATUS_SUBSCRIBE_URL: "http://connect.example/status/subscribe" }); return r.code === 2 && /must be an https address/.test(r.said); })());
check("the tab and home-screen icons are linked and ship beside the page", /rel="icon" href="favicon\.png"/.test(page) && /rel="apple-touch-icon" href="apple-icon\.png"/.test(page) && ["favicon.png", "icon.png", "apple-icon.png"].every((f) => existsSync(join(out, f))));
rmSync(bdir, { recursive: true, force: true });

console.log("\n── the email notices: one when an incident opens, one when it is resolved, never one per check ──");
const { noticesDue, baseline, noticeFor, bannedInNotice, rehearsalIncident, incidentKey, REHEARSAL_PART, pageAddress, sender } = await import("./src/notify.mjs");
const PAGE = "https://status.example/";
const nrecs = (states) => states.map((st, i) => ({ at: new Date(Date.parse("2026-10-11T10:00:00Z") + i * 600000).toISOString(), components: { website: st } }));
const openInc = deriveIncidents(nrecs(["operational", "major", "major", "major"]), COMPONENTS);
const due1 = noticesDue(openInc, {});
check("an open incident is due one problem notice", due1.length === 1 && due1[0].kind === "opened");
const told = { [incidentKey(openInc[0])]: { opened: true } };
check("RED: once told, more failed checks send nothing more", noticesDue(deriveIncidents(nrecs(["operational", "major", "major", "major", "major", "major"]), COMPONENTS), told).length === 0);
const closed = deriveIncidents(nrecs(["operational", "major", "major", "operational", "operational"]), COMPONENTS);
const due2 = noticesDue(closed, told);
check("a resolved incident is due exactly one recovery notice", due2.length === 1 && due2[0].kind === "resolved");
check("RED: one failed check opens nothing, so it emails nobody", noticesDue(deriveIncidents(nrecs(["operational", "major", "operational"]), COMPONENTS), {}).length === 0);
check("RED: the first run records the past as told and sends nothing", noticesDue(closed, baseline(closed)).length === 0);
const n = noticeFor("opened", openInc[0], { parts: COMPONENTS, page: PAGE });
check("a notice names the part in trader words, carries the page it was given and the one-click unsubscribe", /^The website is down$/.test(n.subject) && n.text.includes(PAGE) && n.html.includes(`href="${PAGE}"`) && n.text.includes("{{{RESEND_UNSUBSCRIBE_URL}}}") && n.html.includes("{{{RESEND_UNSUBSCRIBE_URL}}}") && /tradebecause status page/.test(n.text));
// Every notice is in the look every tradebecause email has: white only, a
// white card, the wordmark with its amber full stop, and the link to the page as the ivory button.
for (const [kind, rehearsal] of [["opened", false], ["resolved", false], ["opened", true]]) {
  const m = noticeFor(kind, openInc[0].resolvedAt || kind === "opened" ? openInc[0] : { ...openInc[0], resolvedAt: openInc[0].startedAt }, { parts: COMPONENTS, page: PAGE, rehearsal });
  const which = `${kind}${rehearsal ? " rehearsal" : ""}`;
  check(`RED: the ${which} notice is a white, light page whatever the reader's setting`, m.html.startsWith("<!DOCTYPE html>") && m.html.includes('<meta name="color-scheme" content="light">') && m.html.includes('<body style="margin:0;padding:0;background-color:#FFFFFF;">') && !/prefers-color-scheme|content="light dark"/.test(m.html));
  check(`RED: the ${which} notice links the page with the ivory button, dark text and hairline`, m.html.includes(`<a href="${PAGE}" style="display:inline-block;`) && m.html.includes("background-color:#DEC89C;border:1px solid #D5D5D8;color:#07080C;"));
  check(`RED: the ${which} notice's only amber is the wordmark's full stop`, (m.html.match(/#A46007/g) ?? []).length === 1 && m.html.includes('color:#A46007;">.</span>'));
}
check("RED: a notice writes its date in US order", /first at October \d{1,2}, 2026, \d\d:\d\d UTC/.test(n.text) && /October \d{1,2}, 2026/.test(n.html), n.text);
check("RED: no em dash in a notice, and no colon but a clock's", !/—/.test(n.subject + n.text) && !/:(?!\d\d UTC)/.test((n.subject + n.text).replace(/https?:\/\/\S+|\{\{\{[A-Z_]+\}\}\}/g, "")));
check("RED: a notice not given the page's address is not made", /STATUS_PAGE_URL is not set/.test(throws(() => noticeFor("opened", openInc[0], { parts: COMPONENTS }))));
check("RED: a page address that is not https is refused", /must be an https address/.test(throws(() => pageAddress("http://status.example/"))));
check("RED: with no sender, nobody can send", /STATUS_EMAIL_FROM is not set/.test(throws(() => sender(""))) && sender("tradebecause status <status@tradebecause.example>") === "tradebecause status <status@tradebecause.example>");
check("RED: a notice that would name a listed word is caught", bannedInNotice(noticeFor("opened", openInc[0], { parts: [{ key: "website", name: "The acmehost site" }], page: PAGE }), BANNED_ON_PAGE) === "acmehost" && bannedInNotice(n, BANNED_ON_PAGE) === null);
const [reh] = rehearsalIncident(new Date("2026-10-11T12:00:00Z"));
const rn = noticeFor("opened", reh, { parts: [REHEARSAL_PART], page: PAGE, rehearsal: true });
check("a rehearsal plays one incident, opened then recovered, on a test part that is not on the page", !!reh && !!reh.resolvedAt && reh.component === "rehearsal" && !COMPONENTS.some((c) => c.key === "rehearsal"));
check("RED: a rehearsal notice says so and names no real part", /^Rehearsal\. A test part is down$/.test(rn.subject) && /Nothing is wrong with tradebecause/.test(rn.text) && !COMPONENTS.some((c) => rn.text.includes(c.name)));

// The lists are found by name in whatever email account the key belongs to, so tradebecause's names must never be
// generic ones, or a notice could reach another list in the same account.
const notifyMod = await import("./src/notify.mjs");
const OURS = [notifyMod.STATUS_SEGMENT, notifyMod.REHEARSAL_SEGMENT, notifyMod.STATUS_TOPIC];
check("RED: none of the list names is a generic one, and each says tradebecause", OURS.every((x) => typeof x === "string" && /tradebecause/i.test(x) && !notifyMod.GENERIC_LIST_NAMES.some((u) => u.trim().toLowerCase() === x.trim().toLowerCase())) && notifyMod.GENERIC_LIST_NAMES.length === 2);
check("RED: a rehearsal goes to the rehearsal list only, and a real notice to the public list", notifyMod.segmentFor?.(true) === notifyMod.REHEARSAL_SEGMENT && notifyMod.segmentFor?.(false) === notifyMod.STATUS_SEGMENT && notifyMod.REHEARSAL_SEGMENT !== notifyMod.STATUS_SEGMENT);
check("RED: the word check reads the notice's words, not the page's address or the unsubscribe placeholder", bannedInNotice(noticeFor("opened", openInc[0], { parts: COMPONENTS, page: "https://status.acmehost.example/" }), BANNED_ON_PAGE) === null && bannedInNotice(n, /\bunsubscribe_url\b|\bexample\b/i) === null);
check("RED: the word check reads the body, not the subject alone", bannedInNotice(n, /\blooking\b/i) === "looking");
const twoInc = deriveIncidents([0, 1, 2, 3, 4, 5].map((i) => ({ at: new Date(Date.parse("2026-10-11T10:00:00Z") + i * 600000).toISOString(), components: { website: i >= 3 ? "major" : "operational", connect: i >= 1 ? "major" : "operational" } })), COMPONENTS);
check("RED: across incidents, notices are due oldest first", (() => { const d = noticesDue([...twoInc].sort((a, b) => b.startedAt.localeCompare(a.startedAt)), {}); return d.length === 2 && d[0].inc.component === "connect" && d[1].inc.component === "website"; })());
check("RED: a page address with a sign-in in it is refused", /must be an https address/.test(throws(() => pageAddress("https://user:pass@status.example/"))));
check("RED: a quote in a part's name cannot break out of the email's markup", !noticeFor("opened", openInc[0], { parts: [{ key: "website", name: 'The "site" <b>' }], page: 'https://status.example/?a="x' }).html.match(/"site"|<b>|a="x/));

// The notices run as the workflows will run them, with no network: every case below ends before Resend is asked.
const ndir = mkdtempSync(join(tmpdir(), "tb-status-notify-"));
const NOTIFY = { ...ADDRESSES, STATUS_PAGE_URL: PAGE, STATUS_EMAIL_FROM: "tradebecause status <status@tradebecause.example>", RESEND_API_KEY: "planted-not-a-key" };
const notify = (extra = {}, ...args) => { try { return { code: 0, said: execFileSync(process.execPath, [join(HERE, "src", "notify.mjs"), ...args], { env: buildEnv({ ...NOTIFY, ...extra }), stdio: ["ignore", "pipe", "pipe"] }).toString() }; } catch (e) { return { code: e.status, said: String(e.stdout) + String(e.stderr) }; } };
writeFileSync(join(ndir, "checks.jsonl"), nrecs(["operational", "major", "major", "operational", "operational"]).map((r) => JSON.stringify(r)).join("\n") + "\n");
check("RED: not told where the page is, the notices judge nothing and send nothing", (() => { const r = notify({ STATUS_PAGE_URL: "" }, ndir); return r.code === 2 && /STATUS_PAGE_URL is not set/.test(r.said) && !existsSync(join(ndir, "notified.json")); })());
check("RED: not told who sends, the notices judge nothing and send nothing", (() => { const r = notify({ STATUS_EMAIL_FROM: "" }, ndir); return r.code === 2 && /STATUS_EMAIL_FROM is not set/.test(r.said) && !existsSync(join(ndir, "notified.json")); })());
check("RED: with no list of words to keep off the page, nothing is sent", (() => { const r = notify({ STATUS_BANNED_WORDS: "" }, ndir); return r.code === 2 && /STATUS_BANNED_WORDS is empty/.test(r.said); })());
check("RED: not told where the parts are, nothing is judged", (() => { const r = notify({ STATUS_CONNECTOR_ORIGIN: "" }, ndir); return r.code === 2 && /address is not set/.test(r.said); })());
const first = notify({}, ndir);
const store = existsSync(join(ndir, "notified.json")) ? JSON.parse(readFileSync(join(ndir, "notified.json"), "utf8")).told : {};
check("RED: the first run records the incident already on the page as told, and sends nothing", first.code === 0 && /1 known incident\(s\) recorded as told, nothing sent/.test(first.said) && store[incidentKey(closed[0])]?.opened === true && store[incidentKey(closed[0])]?.resolved === true);
check("the next run, with everything told, sends nothing", (() => { const r = notify({}, ndir); return r.code === 0 && /no notice due/.test(r.said); })());
writeFileSync(join(ndir, "notified.json"), JSON.stringify({ told: {} }) + "\n");
check("with nothing told, a dry run names both notices due, oldest first", (() => { const r = notify({}, ndir, "--dry"); return r.code === 0 && /would send opened: The website is down\nwould send resolved: The website is working again/.test(r.said); })());
check("RED: a notice that would name a listed word stops the run, and nothing is recorded as told", (() => { const r = notify({ STATUS_BANNED_WORDS: "website" }, ndir); return r.code === 1 && /would name "website"/i.test(r.said) && JSON.stringify(JSON.parse(readFileSync(join(ndir, "notified.json"), "utf8")).told) === "{}"; })());
check("a dry rehearsal plays the test part, opened then recovered", (() => { const r = notify({ STATUS_CONNECTOR_ORIGIN: "" }, "--rehearse", "--dry"); return r.code === 0 && /rehearsal opened: would send · Rehearsal\. A test part is down\nrehearsal resolved: would send · Rehearsal\. A test part is working again/.test(r.said); })());
rmSync(ndir, { recursive: true, force: true });

console.log("\n── every publish is a deployment of its own, and is green only when the host says it is live ──");
// On a page run this way, 5 November 2026: the checks ran every ten minutes and every publish said success, while the page people saw stayed
// one afternoon's copy for over twelve hours. Each publish had sent the commit the workflow ran from as its version,
// so it asked for a deployment that already existed. Measured the next morning on real runs: the host takes a commit
// it can find and refuses any other string, and a version it has not seen is served within a minute. The stand-in
// below answers as the host does, and remembers what it was sent.
const { buildVersion, publish } = await import("./src/publish.mjs");
const SAVED = "a".repeat(40), OTHER = "b".repeat(40);
const runEnv = (over = {}) => ({
  GITHUB_REPOSITORY: "o/r", GITHUB_TOKEN: "job-token-PLANTED-0123456789", GITHUB_RUN_ID: "101", PUBLISH_VERSION: SAVED,
  ACTIONS_ID_TOKEN_REQUEST_URL: "https://sign-in.example/token", ACTIONS_ID_TOKEN_REQUEST_TOKEN: "ask-token-PLANTED-0123456789", ...over,
});
const SIGN_IN = "sign-in-PLANTED-abcdefghijklmnopqrstuvwxyz";
function host({ artifacts = [{ id: 7, name: "github-pages" }], states = ["deployment_queued", "updating_pages", "succeed"], refuse = null, held = [] } = {}) {
  const seen = { posts: [], asked: [], polls: 0 };
  const answer = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
  const made = new Set(held);
  const fetchFn = async (url, options = {}) => {
    seen.asked.push({ url, headers: options.headers ?? {} });
    if (url.includes("/actions/runs/")) return answer(200, { artifacts });
    if (url.startsWith("https://sign-in.example/")) return answer(200, { value: SIGN_IN });
    if (url.endsWith("/pages/deployments") && options.method === "POST") {
      if (refuse) return answer(refuse, { message: "Resource not accessible by integration" });
      const sent = JSON.parse(options.body); seen.posts.push(sent);
      if (!/^[0-9a-f]{40}$/.test(sent.pages_build_version)) return answer(404, { message: "Not Found" });
      made.add(sent.pages_build_version);
      return answer(200, { id: sent.pages_build_version, page_url: "https://status.example/" });
    }
    if (url.includes("/pages/deployments/")) {
      const id = url.split("/").pop();
      // As measured: a version the host does not hold is a 200 with an empty state, never a 404.
      if (!made.has(id)) return answer(200, { status: "" });
      if (held.includes(id)) return answer(200, { status: "succeed" });
      return answer(200, { status: states[Math.min(seen.polls++, states.length - 1)] });
    }
    return answer(404, { message: "Not Found" });
  };
  return { fetchFn, seen };
}
const quiet = { wait: async () => {}, every: 1000 };
check("the version is the commit this run added to the history", buildVersion(runEnv()) === SAVED);
check("RED: a run that saved no check has no version of its own, and says the next run publishes", /saved no check to the history/.test(throws(() => buildVersion(runEnv({ PUBLISH_VERSION: "" })))));
check("RED: anything that is not a commit is refused here, as the host refuses it", /must be a commit/.test(throws(() => buildVersion(runEnv({ PUBLISH_VERSION: `${SAVED}-101-1` })))));
{
  const h = host(), said = [];
  const r = await publish({ env: runEnv(), fetchFn: h.fetchFn, log: (l) => said.push(l), ...quiet });
  check("the page this run built is sent under this run's own version", h.seen.posts.length === 1 && h.seen.posts[0].artifact_id === 7 && h.seen.posts[0].pages_build_version === SAVED && r.version === SAVED);
  check("it is green only after the host says that deployment is live", h.seen.polls === 3 && said.some((l) => /succeed/.test(l)));
  const everything = said.join("\n") + JSON.stringify(r);
  check("RED: neither the sign-in token nor the job's tokens are ever printed", ![SIGN_IN, "job-token-PLANTED-0123456789", "ask-token-PLANTED-0123456789"].some((t) => everything.includes(t)) && h.seen.posts[0].oidc_token === SIGN_IN);
  check("the job's own token is what asks, and only of the host", h.seen.asked.filter((a) => a.url.startsWith("https://api.github.com/")).every((a) => a.headers.Authorization === "Bearer job-token-PLANTED-0123456789")
    && h.seen.asked.filter((a) => !a.url.startsWith("https://api.github.com/")).every((a) => a.headers.Authorization === "Bearer ask-token-PLANTED-0123456789"));
  const next = await publish({ env: runEnv({ GITHUB_RUN_ID: "102", PUBLISH_VERSION: OTHER }), fetchFn: h.fetchFn, log: () => {}, ...quiet });
  check("the next check, with its own saved commit, is a second deployment", h.seen.posts.length === 2 && h.seen.posts[1].pages_build_version === OTHER && next.version === OTHER);
}
const fails_as = async (opts, env = runEnv()) => { try { await publish({ env, log: () => {}, ...quiet, ...opts }); return ""; } catch (e) { return e.message; } };
{
  const repeat = host({ held: [SAVED] });
  const msg = await fails_as({ fetchFn: repeat.fetchFn });
  check("RED: a version the host already holds is refused before anything is sent, never called a fresh success (the 5 November fault)", /was already published \(succeed\)/.test(msg) && repeat.seen.posts.length === 0, msg);
  const h = host({ states: ["deployment_queued", "deployment_failed"] });
  const fresh = host();
  await publish({ env: runEnv(), fetchFn: fresh.fetchFn, log: () => {}, ...quiet });
  check("RED: a version the host does not hold (it answers with an empty state) is published, not mistaken for a repeat", fresh.seen.posts.length === 1);
  check("RED: a deployment the host could not make is a failure, said by name", /could not deploy the page \(deployment_failed\)/.test(await fails_as({ fetchFn: h.fetchFn })));
  const stuck = host({ states: ["deployment_queued"] });
  const slow = await fails_as({ fetchFn: stuck.fetchFn, patience: 3000 });
  check("RED: a deployment that never goes live runs out of patience and fails, never a green tick", new RegExp(`did not report deployment ${SAVED} live`).test(slow) && stuck.seen.polls >= 3, slow);
  const none = host({ artifacts: [] });
  check("RED: a run that built no page sends nothing and says so", /built no page to publish/.test(await fails_as({ fetchFn: none.fetchFn })) && none.seen.posts.length === 0);
  const refused = host({ refuse: 403 });
  const said = await fails_as({ fetchFn: refused.fetchFn });
  check("RED: a refusal from the host fails with its own reason, and carries no token", /the deployment was refused \(HTTP 403, Resource not accessible/.test(said) && !said.includes(SIGN_IN), said);
  check("RED: a job with no sign-in token to ask for fails before sending anything", /not given a sign-in token/.test(await fails_as({ fetchFn: h.fetchFn }, runEnv({ ACTIONS_ID_TOKEN_REQUEST_URL: "" }))));
  const unsaved = host();
  check("RED: a run whose history was not saved asks the host for nothing at all", /saved no check to the history/.test(await fails_as({ fetchFn: unsaved.fetchFn }, runEnv({ PUBLISH_VERSION: "" }))) && unsaved.seen.asked.length === 0);
}
// The workflows sit in this repository's .github/workflows, one folder up from status/.
const WORKFLOWS = join(HERE, "..", ".github", "workflows");
const flow = readFileSync(join(WORKFLOWS, "status.yml"), "utf8");
const publishJob = flow.slice(flow.indexOf("\n  publish:"));
const checkJob = flow.slice(flow.indexOf("\n  check:"), flow.indexOf("\n  publish:"));
check("the publish job runs this file, with leave to deploy pages and to ask for a sign-in token", /run: node status\/src\/publish\.mjs/.test(publishJob) && /pages: write/.test(publishJob) && /id-token: write/.test(publishJob) && /name: github-pages/.test(publishJob));
check("RED: the stock deploy step, which sends the workflow's commit as the version, is not what publishes", !/uses: actions\/deploy-pages/.test(flow));
check("RED: the version handed to the publish job is the commit the check job saved, and nothing a hand can type", /PUBLISH_VERSION: \$\{\{ needs\.check\.outputs\.data_sha \}\}/.test(publishJob) && /data_sha: \$\{\{ steps\.save\.outputs\.sha \}\}/.test(checkJob) && !/inputs\./.test(flow));
check("RED: that commit is named only after the history is really saved (a failed save names none)", /git push -q origin HEAD:status-data\n\s*echo "sha=\$\(git rev-parse HEAD\)" >> "\$GITHUB_OUTPUT"/.test(checkJob) && /id: save/.test(checkJob));


console.log("\n── switched on, and only while armed ──");
const relay = readFileSync(join(WORKFLOWS, "status-relay.yml"), "utf8");
const rehearsal = readFileSync(join(WORKFLOWS, "status-rehearse.yml"), "utf8");
const watchFlow = readFileSync(join(WORKFLOWS, "status-watch.yml"), "utf8");
const triggers = (yml) => yml.slice(yml.indexOf("\non:"), yml.indexOf("\npermissions:"));
const live = (yml) => triggers(yml).split("\n").filter((l) => l.trim() && !l.trim().startsWith("#")).map((l) => l.trim());
for (const [name, yml, want] of [["status.yml", flow, ["on:", "workflow_dispatch:", "schedule:", '- cron: "7,17,27,37,47,57 * * * *"']], ["status-relay.yml", relay, ["on:", "workflow_dispatch:", "schedule:", '- cron: "3 * * * *"']], ["status-rehearse.yml", rehearsal, ["on:", "workflow_dispatch:"]]]) {
  check(`RED: ${name} starts by hand${want.length > 2 ? " and on its schedule" : " only"}, never on a push`, JSON.stringify(live(yml)) === JSON.stringify(want), live(yml).join(" | "));
  check(`RED: ${name} gives its jobs no leave by default`, /\npermissions: \{\}\n/.test(yml));
}
check("RED: the relay runs only while the page is armed", /\n  relay:\n    if: vars\.STATUS_PAGE_ARMED == 'true'\n/.test(relay));
check("RED: the build reads the subscribe switch from the repository's settings, so one variable brings the box back", /STATUS_SUBSCRIBE_SHOWN: \$\{\{ vars\.STATUS_SUBSCRIBE_SHOWN \}\}\n        run: node status\/src\/build\.mjs/.test(flow));
check("RED: a scheduled check runs only while the page is armed", /\n  check:\n    if: github\.event_name == 'workflow_dispatch' \|\| \(github\.event_name == 'schedule' && vars\.STATUS_PAGE_ARMED == 'true'\)\n/.test(checkJob));
check("RED: a scheduled watch, or one the timer started, runs only while the page is armed", /\n  watch:\n    if: github\.event_name == 'workflow_dispatch' \|\| \(\(github\.event_name == 'schedule' \|\| github\.event_name == 'repository_dispatch'\) && vars\.STATUS_PAGE_ARMED == 'true'\)\n/.test(watchFlow));
check("RED: the watch listens for the outside timer's start, timer-status-watch", /\non:\n  repository_dispatch:\n    types: \[timer-status-watch\]\n/.test(watchFlow));
check("RED: nothing is uploaded or published unless publishing is on", /- if: vars\.STATUS_PAGE_PUBLISH == 'true'\n\s+uses: actions\/upload-pages-artifact@/.test(checkJob) && /\n  publish:\n    needs: check\n    if: vars\.STATUS_PAGE_PUBLISH == 'true'\n/.test(publishJob));
check("RED: the relay starts the checks and hands on to itself, each by its real file name", /gh workflow run status\.yml --ref main/.test(relay) && /gh workflow run status-relay\.yml --ref main/.test(relay) && existsSync(join(WORKFLOWS, "status.yml")) && existsSync(join(WORKFLOWS, "status-relay.yml")));
check("RED: the rehearsal sends to the rehearsal list only", /run: node status\/src\/notify\.mjs --rehearse\n/.test(rehearsal) && !/notify\.mjs status-data/.test(rehearsal));
check("RED: the history commits name the page, never a person's address", /git config user\.name "tradebecause status"\n\s*git config user\.email "41898282\+github-actions\[bot\]@users\.noreply\.github\.com"/.test(checkJob) && !/log -1 --format=%ae/.test(flow + watchFlow));
check("the checks run the probe, then the notices, then the build, each from status/", /node status\/src\/probe\.mjs status-data[\s\S]*node status\/src\/notify\.mjs status-data[\s\S]*node status\/src\/build\.mjs status-data site/.test(checkJob));
check("RED: every address, the sender and the email key come from the repository's settings, never written in", ["STATUS_CONNECTOR_ORIGIN", "STATUS_SITE_ORIGIN", "STATUS_BANNED_WORDS", "STATUS_PAGE_URL", "STATUS_EMAIL_FROM", "STATUS_SUBSCRIBE_URL"].every((v) => new RegExp(`${v}: \\$\\{\\{ vars\\.${v} \\}\\}`).test(checkJob)) && /RESEND_API_KEY: \$\{\{ secrets\.RESEND_API_KEY \}\}/.test(checkJob) && !/https:\/\/[a-z]/.test(checkJob));
const runsOn = (yml) => yml.split("\n").filter((l) => /^\s*runs-on:/.test(l)).map((l) => l.trim());
for (const [name, yml, jobs] of [["status.yml", flow, 2], ["status-relay.yml", relay, 1], ["status-rehearse.yml", rehearsal, 1], ["status-watch.yml", watchFlow, 1]]) {
  const lines = runsOn(yml);
  check(`RED: every job in ${name} runs on GitHub's hosted runners, free in a public repository`, lines.length === jobs && lines.every((l) => l === "runs-on: ubuntu-latest"), lines.join(" | "));
}

console.log(fails ? `\nstatus tests: ${fails} failure(s)` : "\nstatus tests: clean");
process.exit(fails ? 1 : 0);
