#!/usr/bin/env node
// THE SITE'S OWN HEADER AND FOOTER, ON THE STATUS PAGE. The status page is plainly part of tradebecause.com:
// the same bar, the same footer columns and links, the same wordmark, the same company line under it.
//
// ONE SOURCE, SO THE TWO CANNOT DRIFT. The website is the source. Every run of the checks reads the bar and the footer
// out of a built page of the website (FRAME_PAGE) before the page is built, and the build draws exactly what it read.
// A change to the website's bar or footer reaches the status page on the next ten-minute run, with no edit here.
//
// WHY A SAVED COPY TOO. The status page has to build and stay up when the website is down, which is when it matters
// most, and nothing on it is fetched when someone opens it. So the last frame read from the website is kept in this
// repository (FRAME_FILE). A run that cannot read the website builds with that copy; `pull` refreshes it.
//
// WHAT IS CHANGED ON THE WAY IN, AND NOTHING ELSE:
//   · links become absolute to the website (href="/pricing" becomes https://tradebecause.com/pricing; a section link
//     "#x" leads to that section on FRAME_PAGE), since the status page is served from its own host;
//   · the wordmark: the website draws its row with a script and loads the avatar as an image, so each lockup is the
//     status page's own (brand.mjs lockup, the same logo pack set into the page), and nothing is loaded from the site;
//   · the website's own marker attributes (data-k, data-pk) are dropped.
// The bar's menus and the phone menu are the website's own markup; their few lines of script are here (MENU_SCRIPT), in
// place of the website's React components (web/components/NavDropdown.tsx and NavMenu.tsx).
//
// WHAT IS REFUSED. The frame is HTML from another place set into this page, so it is checked first: only the tags and
// attributes a bar and a footer use, no script, no style, no event handler, no javascript: link, and no image left
// after the lockups are placed. A frame that fails is not used; a run keeps the saved copy and the pull fails by name.
//
// Usage: node status/src/frame.mjs pull <https://site-origin> [file]   (default file: FRAME_FILE)
import { readFileSync, writeFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The website page the frame is read from: an inner page, which carries the shared bar and footer. */
export const FRAME_PAGE = "/pricing";
/** The last frame read from the website, kept for a run that cannot read it. */
export const FRAME_FILE = join(ROOT, "site-frame.html");

const TAGS = new Set(["header", "nav", "a", "div", "span", "p", "ul", "li", "button", "img", "footer", "svg", "path", "b", "details", "summary"]);
const ATTRS = new Set([
  "class", "href", "id", "type", "hidden", "alt", "src", "width", "height", "title", "rel", "role",
  "aria-label", "aria-hidden", "aria-expanded", "aria-controls", "data-k", "data-pk", "viewbox", "fill", "d", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin",
]);

/** The bar and the footer out of a whole website page, as one string. Refuses a page that lacks either. */
export function extractFrame(html) {
  const header = /<header class="site-bar"[\s\S]*?<\/header>/.exec(html);
  if (!header) throw new Error("frame: the website page has no shared bar (<header class=\"site-bar\">)");
  const footer = /<footer>[\s\S]*?<\/footer>/.exec(html);
  if (!footer) throw new Error("frame: the website page has no footer");
  return `${header[0]}\n${footer[0]}\n`;
}

/** Throws, naming it, on anything a bar and a footer do not need. Returns the frame unchanged when it passes. */
export function checkFrame(frame) {
  if (!/^<header class="site-bar"/.test(frame) || !/<nav aria-label="Main">/.test(frame) || !/<footer>[\s\S]*class="foot-cols"/.test(frame)) {
    throw new Error("frame: it is not the website's bar and footer");
  }
  for (const m of frame.matchAll(/<\/?([a-zA-Z][\w-]*)([^>]*)>/g)) {
    const tag = m[1].toLowerCase();
    if (!TAGS.has(tag)) throw new Error(`frame: a <${tag}> is not part of a bar or a footer`);
    for (const a of m[2].matchAll(/([^\s=/]+)(?:="([^"]*)")?/g)) {
      const name = a[1].toLowerCase();
      if (!ATTRS.has(name)) throw new Error(`frame: the attribute ${name} is not allowed`);
      if ((name === "href" || name === "src") && /^\s*(javascript|data|vbscript):/i.test(a[2] ?? "")) throw new Error(`frame: a ${name} that runs code is not allowed`);
    }
  }
  return frame;
}

/** An address as the status page links it: absolute to the website, a section link to that section on FRAME_PAGE. */
const absolute = (href, site) =>
  href.startsWith("#") ? `${site}${FRAME_PAGE}${href}` : href.startsWith("/") && !href.startsWith("//") ? `${site}${href}` : href;

/**
 * The checked frame as it sits on the status page: { header, footer }. `site` is the website's origin; `lockup(where)`
 * draws the status page's own lockup ("hd" for the bar, "ft" for the footer).
 */
export function frameOnPage(frame, site, lockup) {
  checkFrame(frame);
  const origin = new URL(site).origin;
  const place = (part, where) => {
    const out = part
      .replace(/<a class="logo"[^>]*>[\s\S]*?<\/span><\/span><\/a>/, () => lockup(where))
      .replace(/\shref="([^"]*)"/g, (_, h) => ` href="${absolute(h, origin)}"`)
      .replace(/\sdata-(?:k|pk)(?:="[^"]*")?/g, "");
    if (/<img\b/.test(out)) throw new Error("frame: an image would be loaded from the website; only the lockup may be placed");
    return out;
  };
  const header = /<header[\s\S]*?<\/header>/.exec(frame)[0];
  const footer = /<footer>[\s\S]*?<\/footer>/.exec(frame)[0];
  return { header: place(header, "hd"), footer: place(footer, "ft") };
}

/** The saved frame, checked. */
export const savedFrame = (file = FRAME_FILE) => checkFrame(readFileSync(file, "utf8"));

/**
 * Every link in a frame, in order, as [text, href]: what the status page must carry, and in the same order. A menu item
 * wraps its name and line in tags, so its text is what those tags hold; the wordmark's link is not one of them.
 */
export const frameLinks = (frame) =>
  [...frame.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)]
    .filter(([, attrs]) => !/class="logo"/.test(attrs))
    .map(([, attrs, inner]) => [inner.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(), /href="([^"]*)"/.exec(attrs)?.[1] ?? ""])
    .filter(([text]) => text !== "");

/** The bar's menus and the phone menu, in place of the website's React components: same buttons and panels, Escape and a click or focus outside close them. */
export const MENU_SCRIPT = `(function(){var b=document.querySelector(".navmenu-btn"),p=document.getElementById("navmenu-panel");if(!b||!p)return;
function set(o){p.hidden=!o;b.setAttribute("aria-expanded",o?"true":"false");b.setAttribute("aria-label",o?"Close menu":"Open menu");}
function out(e){if(!p.hidden&&!p.contains(e.target)&&!b.contains(e.target))set(false);}
b.addEventListener("click",function(){set(p.hidden);});
document.addEventListener("keydown",function(e){if(e.key==="Escape"&&!p.hidden){set(false);b.focus();}});
document.addEventListener("mousedown",out);document.addEventListener("focusin",out);
p.addEventListener("click",function(e){if(e.target.closest("a"))set(false);});})();
Array.prototype.forEach.call(document.querySelectorAll(".navdd"),function(w){var b=w.querySelector(".navdd-btn"),p=w.querySelector(".navdd-panel"),hovering=false;if(!b||!p)return;
function set(o){p.hidden=!o;b.setAttribute("aria-expanded",o?"true":"false");}
function hover(v){return function(e){if(e.pointerType!=="mouse")return;hovering=v;set(v);};}
w.addEventListener("pointerenter",hover(true));w.addEventListener("pointerleave",hover(false));
b.addEventListener("click",function(){set(hovering?true:p.hidden);});
w.addEventListener("focusout",function(e){if(e.relatedTarget&&!w.contains(e.relatedTarget))set(false);});
document.addEventListener("keydown",function(e){if(e.key==="Escape"&&!p.hidden){set(false);b.focus();}});
document.addEventListener("mousedown",function(e){if(!w.contains(e.target))set(false);});
p.addEventListener("click",function(e){if(e.target.closest("a"))set(false);});});`;

/**
 * The website's own rules for its bar and footer (its home.css and company-line.css),
 * in this page's tokens: --line there is --site-line here (the page's own --line is the website's stronger line2),
 * --acc is --accent, --on-acc is --on-flip.
 */
export const FRAME_CSS = `
:root{--site-line:rgba(20,24,40,.10);--ink2:#F4F6FA;--gut:clamp(16px,4vw,72px);--col:1152px}
html{scroll-padding-top:65px}
header.site-bar{--side:max(var(--gut),calc((100% - var(--col)) / 2));height:65px;display:flex;align-items:center;gap:30px;padding:0 var(--side);border-bottom:1px solid var(--site-line);background:color-mix(in srgb,var(--ink) 82%,transparent);position:sticky;top:0;z-index:30;-webkit-backdrop-filter:saturate(1.4) blur(14px);backdrop-filter:saturate(1.4) blur(14px)}
header.site-bar a,footer a{text-decoration:none}
header.site-bar .logo,footer .foot-brand .logo{flex-direction:column;align-items:center;gap:.3em;width:6em;flex:none}
header.site-bar .logo{font-size:18px}
header.site-bar .logo .av,footer .foot-brand .logo .av{width:1.5em;height:1.5em;display:block}
.logo .row{width:100%;display:block}.logo .row svg{width:100%;height:auto}
@media (max-width:480px){header.site-bar .logo{font-size:14px}}
.nm .b{font-weight:700}
header.site-bar nav{display:flex;gap:4px;font:500 14px/20px var(--body);color:var(--fg2);align-items:center}
header.site-bar .r{margin-left:auto;display:flex;gap:18px;align-items:center;font:500 14px/20px var(--body);color:var(--fg2)}
header.site-bar .btn{display:inline-flex;align-items:center;gap:10px;background:var(--flip);color:var(--on-flip);font:600 14px/20px var(--body);padding:8px 14px;border:1px solid transparent;border-radius:8px;white-space:nowrap;cursor:pointer}
header.site-bar .btn:hover{filter:brightness(.96)}
.navdd{position:relative}
.navdd-btn{display:inline-flex;align-items:center;gap:6px;background:none;border:0;color:inherit;font:inherit;cursor:pointer}
.navdd-btn,header.site-bar nav>a{padding:8px 12px;border-radius:6px}
.navdd-btn:hover,header.site-bar nav>a:hover,header.site-bar .r .in:hover{color:var(--fg)}
.navdd-btn:hover,.navdd-btn[aria-expanded="true"],header.site-bar nav>a:hover{background:var(--ink2)}
.navdd-btn:focus-visible,header.site-bar a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.navdd-chev{transition:transform .15s}
.navdd-btn[aria-expanded="true"] .navdd-chev{transform:rotate(180deg)}
.navdd-panel{position:absolute;top:calc(100% + 12px);left:0;width:620px;padding:8px;border-radius:12px;background:var(--ink);box-shadow:0 0 0 1px var(--site-line),0 16px 40px -12px rgb(20 24 40 / .22)}
.navdd-panel::before{content:"";position:absolute;left:0;right:0;top:-12px;height:12px}
.navdd-panel ul{display:grid;grid-template-columns:1fr 1fr;gap:2px;list-style:none;margin:0;padding:0}
.navdd-panel a{display:block;height:100%;padding:12px 14px;border-radius:8px}
.navdd-panel a:hover,.navdd-panel a:focus-visible{background:var(--ink2)}
.navdd-panel a>b,.navmenu-item>b{display:block;font:600 14px/20px var(--body);color:var(--fg)}
.navdd-panel a>span,.navmenu-item>span{display:block;margin-top:2px;font:400 14px/20px var(--body);color:var(--mute)}
@media (max-width:900px){header.site-bar nav,header.site-bar .r .in{display:none}}
.navmenu{display:none;position:relative}
.navmenu-btn{width:44px;height:44px;display:grid;place-items:center;background:none;border:0;border-radius:10px;color:var(--fg);cursor:pointer}
.navmenu-btn:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.navmenu-bars{display:grid;gap:4px;width:18px}
.navmenu-bars span{display:block;height:1.5px;background:currentColor;border-radius:1px}
.navmenu-panel{position:fixed;top:65px;left:0;right:0;max-height:calc(100vh - 65px);max-height:calc(100dvh - 65px);overflow-y:auto;padding:4px var(--gut) 28px;background:var(--ink);border-bottom:1px solid var(--site-line)}
.navmenu-panel[hidden]{display:none}
.navmenu-group,.navmenu-link{border-bottom:1px solid var(--site-line)}
.navmenu-group>summary,.navmenu-link{display:flex;justify-content:space-between;align-items:center;min-height:52px;font:500 16px/24px var(--body);color:var(--fg)}
.navmenu-group>summary{list-style:none;cursor:pointer}
.navmenu-group>summary::-webkit-details-marker{display:none}
.navmenu-group>summary::after{content:"";width:8px;height:8px;margin-right:4px;border:solid var(--mute);border-width:0 1.5px 1.5px 0;transform:translateY(-2px) rotate(45deg)}
.navmenu-group[open]>summary::after{transform:translateY(2px) rotate(225deg)}
.navmenu-group>summary:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.navmenu-item{display:block;padding:8px 0 8px 14px}
.navmenu-item:last-child{margin-bottom:12px}
@media (max-width:900px){.navmenu{display:block}header.site-bar .r{gap:10px}}
@media (max-width:360px){header.site-bar{gap:12px}header.site-bar .r{gap:4px}}
footer{--side:max(var(--gut),calc((100% - var(--col)) / 2));padding:64px var(--side) 48px;color:var(--mute);font-size:14px;border-top:1px solid var(--site-line);margin-top:56px}
footer .foot{display:grid;grid-template-columns:minmax(160px,1fr) 3fr;gap:40px}
footer .foot-brand .logo{font-size:20px}
footer .foot-company{margin-top:18px;max-width:24em;line-height:1.55}
footer .foot-company>span{display:block;text-wrap:balance}
footer .foot-cols{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:28px}
footer .foot-h{font:600 14px/20px var(--body);color:var(--fg);margin-bottom:14px}
footer ul{list-style:none;margin:0;padding:0}
footer .foot-col li+li{margin-top:10px}
footer a:hover{color:var(--fg)}
footer .foot-base{margin-top:48px;padding-top:24px;border-top:1px solid var(--site-line);display:flex;gap:28px;align-items:center;flex-wrap:wrap}
footer .foot-lines{display:flex;flex-direction:column;gap:4px}
footer .r{margin-left:auto;display:flex;gap:22px;align-items:center}
footer .foot-social{display:flex;gap:16px;align-items:center}
footer .foot-social a{display:grid;place-items:center}
@media (max-width:900px){footer .foot{grid-template-columns:1fr}footer .foot-cols{grid-template-columns:repeat(2,minmax(0,1fr))}}
`;

/** Read the frame from the website and save it. Fails by name, leaving the saved copy as it was. */
export async function pull(site, file = FRAME_FILE, fetchFn = fetch) {
  const origin = new URL(site);
  if (origin.protocol !== "https:" || origin.username || origin.password) throw new Error("frame: the website's address must be https");
  let res;
  try {
    res = await fetchFn(`${origin.origin}${FRAME_PAGE}`, { headers: { "User-Agent": "tradebecause-status" }, signal: AbortSignal.timeout(20000) });
  } catch (e) { throw new Error(`frame: the website did not answer (${e?.name ?? "error"})`); }
  if (!res.ok) throw new Error(`frame: the website answered ${res.status}`);
  const frame = checkFrame(extractFrame(await res.text()));
  // Placed once before it is saved, so a frame the page could not draw never replaces the copy that works.
  frameOnPage(frame, origin.origin, (where) => `<a class="logo" href="/" aria-label="tradebecause">${where}</a>`);
  writeFileSync(file, frame);
  return frame;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , verb, site, file] = process.argv;
  if (verb !== "pull" || !site) { console.error("usage: frame.mjs pull <https://site-origin> [file]"); process.exit(2); }
  pull(site, file).then(
    (f) => console.log(`frame: read the website's bar and footer (${frameLinks(f).length} links)`),
    (e) => {
      console.error(`FAULT: ${e.message}; the saved frame stays as it was`);
      // The workflow keeps going so the page stays up (continue-on-error), which leaves the step green. A warning
      // annotation is what puts the failure on the run itself, where whoever opens it sees it.
      if (process.env.GITHUB_ACTIONS === "true") console.log(`::warning title=The status page kept its old bar and footer::${e.message}`);
      process.exit(1);
    },
  );
}
