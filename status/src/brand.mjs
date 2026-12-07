// THE PAGE WEARS TRADEBECAUSE'S OWN LOOK, AND CARRIES IT WITH IT: a ground, panels, three faces, the lockup top left,
// a short footer, and the law that nothing on the page is fetched from the site or a font host when someone opens
// it, because the page has to stay up when the rest of tradebecause is down. The fonts sit in status/brand/fonts
// beside their licences and the build copies them next to the page.
//
// WHERE EACH VALUE CAME FROM:
//   colours     tradebecause's own pages: ivory and amber on navy, both themes, the device choosing. The two living
//               colours (the ivory flip and the glow) sit at the middle of their warmth drift, where those pages
//               rest when a browser cannot scroll-animate.
//   faces       Space Grotesk for headings, Instrument Sans for body text, Space Mono for small labels (SIL Open
//               Font License, see brand/fonts).
//   lockup      the logo pack, assets/brand: the amber avatar (tradebecause-avatar-amber.svg) above the wordmark's
//               row, tradebecause-logo-black.svg in the dark theme and tradebecause-logo-white.svg in the light, set
//               into the page by avatarOnPage and onPage (never redrawn, never recoloured), with the crop LOGO_CROP:
//               the row alone, the because sign's spheres outside it, since the amber avatar is the only icon.
//   icons       the amber avatar at 32 (the tab) and 512, and the pack's square amber favicon at 180 for the home
//               screen, which rounds it itself.
//   states      working and down are the connector's gain and loss colours. "slower than normal" is the page's own
//               orange: amber is the brand accent, which also draws maintenance days on the bars, so a slow day
//               would read as a maintenance day. The orange stands at least 25 (CIE76) from the accent, working and
//               down in each theme and reads at 4.5:1 or better on the ground.
//
//   · No caption is drawn under the wordmark: tradebecause's lockup is one file, lettering and all. The line
//     "Your judgement, made agentic." sits in the footer under it, its comma and full stop in amber as in the
//     website's hero, and "Back yourself." signs the page off. It was "Autonomy with your judgement." until Neil
//     retired that line on 7 Dec 2026 (desk brief 6fc328a6).
//   · The lockup is the pack's SVG set into the page, not a symbol drawn here.
//   · No round shapes: the status light beside the top line is a small rounded square.
//   · The footer links only what the website has.
import { readFileSync } from "fs";
import { join } from "path";

/** tradebecause's own look, value for value, at the warmth drift's middle. */
export const LOOK = {
  dark: {
    ink: "#1A1B26", panel: "#24283B", line: "rgba(192,202,245,.18)",
    fg: "#F1F3F6", fg2: "#B9C0CB", mute: "#8F97A3",
    flip: [41, 50, 82], accent: [40, 82, 60], glow: [41, 68.5, 63], glowAlpha: 0.24,
    ok: "#3ECF8E", down: "#F0647E", slow: "#F97316",
  },
  light: {
    ink: "#FFFFFF", panel: "#EEF1F6", line: "rgba(20,24,40,.18)",
    fg: "#11131A", fg2: "#3A404D", mute: "#5E6573",
    flip: [40, 50, 74], accent: [40, 82, 26], glow: [41, 72.5, 58], glowAlpha: 0.2,
    ok: "#0E8A55", down: "#C8304E", slow: "#C2410C",
  },
  onFlip: "#07080C",
};

const hsl = ([h, s, l], alpha) => `hsl(${h} ${s}% ${l}%${alpha === undefined ? "" : ` / ${alpha}`})`;
const tokens = (t) =>
  `--ink:${t.ink};--panel:${t.panel};--line:${t.line};--fg:${t.fg};--fg2:${t.fg2};--mute:${t.mute};` +
  `--flip:${hsl(t.flip)};--accent:${hsl(t.accent)};--glow:${hsl(t.glow, t.glowAlpha)};--ok:${t.ok};--down:${t.down};--slow:${t.slow}`;

export const BRAND_CSS = `
@font-face{font-family:"Space Grotesk";font-weight:400 700;font-display:swap;src:url(fonts/space-grotesk.woff2) format("woff2")}
@font-face{font-family:"Instrument Sans";font-weight:400 700;font-display:swap;src:url(fonts/instrument-sans.woff2) format("woff2")}
@font-face{font-family:"Space Mono";font-weight:400;font-display:swap;src:url(fonts/space-mono-400.woff2) format("woff2")}
@font-face{font-family:"Space Mono";font-weight:700;font-display:swap;src:url(fonts/space-mono-700.woff2) format("woff2")}
:root{${tokens(LOOK.dark)};--on-flip:${LOOK.onFlip};color-scheme:dark;--radius:14px;
--body:"Instrument Sans",system-ui,sans-serif;--disp:"Space Grotesk","Instrument Sans",system-ui,sans-serif;--mono:"Space Mono",ui-monospace,monospace}
@media (prefers-color-scheme: light){:root{${tokens(LOOK.light)};color-scheme:light}}
*{box-sizing:border-box;margin:0;padding:0}
html{background:var(--ink)}
body{background:var(--ink) radial-gradient(ellipse 90vw 60vh at 50% -20vh,var(--glow),transparent 60%) no-repeat fixed;color:var(--fg);font:400 16px/1.55 var(--body);-webkit-font-smoothing:antialiased;min-height:100vh}
a{color:inherit}
:focus-visible{outline:2px solid var(--accent);outline-offset:3px;border-radius:4px}
.logo{display:flex;flex-direction:column;align-items:flex-start;gap:4px;text-decoration:none}
.logo svg{display:block;overflow:hidden}
.logo .av{height:24px;width:24px}
.logo .logo-dark,.logo .logo-light{height:14px;width:auto}
.logo rect,.logo path[d="M0 0H1200V600H0Z"],.logo g[clip-path$="clip_2)"]{display:none}
.logo .logo-light{display:none}
@media (prefers-color-scheme: light){.logo .logo-dark{display:none}.logo .logo-light{display:block}}
`;

/**
 * The wordmark's row alone in the pack's 900 × 450 view.
 * The because sign's spheres above the row lie outside it.
 */
export const LOGO_CROP = [109.59, 236.75, 682.29, 77];

/** The amber avatar, the only icon, drawn above the row. */
export const AVATAR_FILE = "tradebecause-avatar-amber.svg";

/** The two pack files, by theme. */
export const LOGO_FILES = { dark: "tradebecause-logo-black.svg", light: "tradebecause-logo-white.svg" };

/** The tab and home-screen icons: the pack file, and the name it is served under beside the page. */
export const ICON_FILES = [
  ["tradebecause-avatar-amber-32.png", "favicon.png"],
  ["tradebecause-favicon-amber-180.png", "apple-icon.png"],
  ["tradebecause-avatar-amber-512.png", "icon.png"],
];

/** One pack file made ready to sit in a page, and nothing else. */
export function onPage(svg, prefix, theme) {
  const open = /<svg\b[^>]*>/.exec(svg);
  if (!open) throw new Error("the logo file has no <svg> element");
  const head = open[0]
    .replace(/\s(?:width|height)="[^"]*"/g, "")
    .replace(/\sviewBox="[^"]*"/, ` viewBox="${LOGO_CROP.join(" ")}"`)
    .replace(/>$/, ` class="logo-${theme}" preserveAspectRatio="xMinYMid meet" aria-hidden="true" focusable="false">`);
  return (head + svg.slice(open.index + open[0].length))
    .replace(/\sid="([^"]+)"/g, ` id="${prefix}$1"`)
    .replace(/url\(#([^)]+)\)/g, `url(#${prefix}$1)`)
    .replace(/href="#([^"]+)"/g, `href="#${prefix}$1"`)
    .trim();
}

/** The avatar made ready to sit in a page, and nothing else. */
export function avatarOnPage(svg, prefix) {
  const open = /<svg\b[^>]*>/.exec(svg);
  if (!open) throw new Error("the avatar file has no <svg> element");
  const head = open[0].replace(/\s(?:width|height)="[^"]*"/g, "").replace(/>$/, ' class="av" aria-hidden="true" focusable="false">');
  return (head + svg.slice(open.index + open[0].length))
    .replace(/\sid="([^"]+)"/g, ` id="${prefix}$1"`)
    .replace(/url\(#([^)]+)\)/g, `url(#${prefix}$1)`)
    .trim();
}

/**
 * The lockup, linking to the website's home: the amber avatar above the wordmark's row, the row in both pack files
 * and the theme showing one. Each use takes its own id
 * prefix, so the header's and the footer's never meet. A pack file that cannot be read stops the build, naming it.
 */
export function lockup(packDir, home, where) {
  const read = (file) => {
    try { return readFileSync(join(packDir, file), "utf8"); } catch { throw new Error(`the logo file ${file} is not in the logo pack, so no page is built`); }
  };
  return `<a href="${home}" class="logo" aria-label="tradebecause">${avatarOnPage(read(AVATAR_FILE), `${where}a_`)}${onPage(read(LOGO_FILES.dark), `${where}d_`, "dark")}${onPage(read(LOGO_FILES.light), `${where}l_`, "light")}</a>`;
}

/** The line under the wordmark, and the sign-off at the bottom. */
export const LINE = "Your judgement, made agentic.";
export const SIGN_OFF = "Back yourself.";

/** A short, honest footer: what the website has today, and this page's own two. */
export const footerColumns = (home) => [
  { h: "tradebecause", links: [[home, "Home"]] },
  { h: "This page", links: [["feed.xml", "Updates feed"], ["status.json", "status.json"]] },
];
