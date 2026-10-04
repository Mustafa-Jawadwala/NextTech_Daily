/**
 * Frontend tests for (1) Assistant message rendering and (2) the mobile
 * draggable Assistant button. Run with: node src/lib/assistantUi.test.mjs
 *
 * Pure logic is executed for real (markdown parsing, tap-vs-drag, clamping).
 * Component/CSS wiring is asserted by reading the source — there is no DOM or
 * browser here, so real touch behaviour and visual placement are NOT exercised.
 */
import { readFileSync } from "node:fs";
import { parseMarkdown, parseInline } from "./assistantMarkdown.js";
import { FAB_SIZE, MOBILE_QUERY, DRAG_THRESHOLD, clampPosition, createDragSession } from "./fabDrag.js";

let passed = 0, failed = 0;
const assert = (c, m, d) => { if (c) { passed++; console.log(`  PASS: ${m}`); } else { failed++; console.error(`  FAIL: ${m}`, d ?? ""); } };
const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");

console.log("\n=== Assistant markdown: news structure ===");
let b = parseMarkdown("## Quick answer\nNVIDIA unveiled a new chip.\n\n## Key points\n- Point **one**\n- Point two\n- Point three");
assert(b[0].type === "heading" && b[0].level === 3 && b[0].inline[0].text === "Quick answer", "'## Quick answer' becomes a heading (rendered as h3, below the page's own headings)");
assert(b[1].type === "p" && b[1].inline[0].text === "NVIDIA unveiled a new chip.", "paragraph under the heading");
assert(b[2].type === "heading" && b[3].type === "ul" && b[3].items.length === 3, "'## Key points' + 3 bullets -> heading + list of 3");
assert(b[3].items[0].some((t) => t.t === "bold" && t.text === "one"), "bold inside a bullet is parsed");

console.log("\n=== Assistant markdown: explanation structure ===");
b = parseMarkdown("## In simple terms\nIt learns patterns.\n\n## Why it matters\nIt changes software.\n\n## Key takeaway\nUseful but imperfect.");
assert(b.filter((x) => x.type === "heading").map((x) => x.inline[0].text).join("|") === "In simple terms|Why it matters|Key takeaway", "three explanation sections become three headings");
assert(b.filter((x) => x.type === "p").length === 3, "each section keeps its paragraph");

console.log("\n=== Assistant markdown: comparison table ===");
b = parseMarkdown("Both are chipmakers.\n\n| Aspect | NVIDIA | AMD |\n| --- | --- | --- |\n| Focus | AI GPUs | CPUs and GPUs |\n| Edge | Software | Price |\n\n## Bottom line\nDepends on the workload.");
const table = b.find((x) => x.type === "table");
assert(table && table.header.length === 3 && table.rows.length === 2 && table.rows[0].length === 3, "pipe table -> header + 2 rows x 3 cells", table);
assert(table.header[1][0].text === "NVIDIA" && table.rows[1][2][0].text === "Price", "cell contents preserved");
assert(b[b.length - 1].type === "p" && b[b.length - 2].type === "heading", "'## Bottom line' follows the table");

console.log("\n=== Assistant markdown: links, safety, plain text ===");
const links = parseInline("See [Reuters](https://reuters.com/a) and [bad](javascript:alert(1)).");
assert(links.some((t) => t.t === "link" && t.href === "https://reuters.com/a"), "https links render as links");
assert(!links.some((t) => t.t === "link" && /javascript/i.test(t.href)), "javascript: links are NOT rendered as links (degrade to text)");
assert(parseMarkdown("<script>alert(1)</script>")[0].inline[0].text === "<script>alert(1)</script>", "raw HTML stays literal text (the component never injects HTML)");
assert(parseMarkdown("Hey! How can I help?").length === 1 && parseMarkdown("Hey! How can I help?")[0].type === "p", "a plain greeting renders as a single plain paragraph");
assert(parseMarkdown("").length === 0 && parseMarkdown(null).length === 0, "empty input is safe");
const comp = read("../components/AssistantMessage.jsx");
assert(!/dangerouslySetInnerHTML/.test(comp) && /rel="noopener noreferrer"/.test(comp), "component renders elements only (no innerHTML) and links are noopener");

console.log("\n=== Assistant page wiring ===");
const page = read("../pages/AIAssistant.jsx");
assert(/<AssistantMessage text=\{bubble\.text\}/.test(page), "AI replies render through the markdown component");
assert(/bubble\.sources && bubble\.sources\.length > 0/.test(page), "the Sources block renders only when the reply carries sources");
assert(/\.assistant-md table/.test(read("../styles/pages/assistant.css")) && /overflow-x: auto/.test(read("../styles/pages/assistant.css")), "tables get styles and scroll inside their own container");

console.log("\n=== Mobile Assistant button: default position (CSS) ===");
const tabCss = read("../styles/components/mobile-tabbar.css").replace(/\r/g, "");
const fabRule = tabCss.match(/\.chat-fab \{([^}]*)\}/)[1];
assert(/@media \(max-width: 900px\)/.test(tabCss) && MOBILE_QUERY === "(max-width: 900px)", "uses the existing 900px breakpoint (same as the tab bar)");
assert(/left: calc\(90% - 29px\)/.test(fabRule) && /right: auto/.test(fabRule), "default: horizontally centred on the Profile tab (5th of 5 -> 90% across; 29px = half the 58px button)");
assert(FAB_SIZE === 58 && /width: 58px/.test(read("../styles/components/chat-button.css")), "FAB_SIZE matches the real button width");
assert(/bottom: calc\(var\(--space-4\) \+ var\(--mobile-tabbar-height\)/.test(fabRule), "default: lifted above the bar (tab bar height + 16px) so it never overlaps the Profile icon");
assert(/touch-action: none/.test(fabRule), "touch-action:none on the button only (page scrolling elsewhere is untouched)");
assert(/Profile/.test(read("../components/MobileTabBar.jsx")) && /\{ to: "\/profile"[^}]*\}\s*,\s*\];/.test(read("../components/MobileTabBar.jsx").replace(/\r/g, "")), "Profile is the LAST of the five tabs");
const tabCount = (read("../components/MobileTabBar.jsx").match(/\{ to: "\//g) || []).length;
assert(tabCount === 5, "the bar still has five equal tabs (so Profile's centre is at 90%)", tabCount);

console.log("\n=== Mobile Assistant button: tap vs drag (real logic) ===");
const VW = 390, VH = 780;
const start = { pointerX: 351, pointerY: 700, left: 322, top: 671 };
let s = createDragSession(start, FAB_SIZE, VW, VH);
let r = s.move(351, 700);
assert(!r.dragging && r.pos === null && !s.dragging, "no movement -> still a TAP (click opens the Assistant)");
r = s.move(351 + 3, 700 + 2);
assert(!r.dragging && !s.dragging, "finger jitter under the threshold is still a tap", r);
assert(DRAG_THRESHOLD <= 8, "threshold is small, so dragging starts without a noticeable delay");
r = s.move(351 - 100, 700 - 200);
assert(r.dragging && s.dragging && r.pos.x === 222 && r.pos.y === 471, "moving past the threshold starts a drag and the button follows the finger 1:1", r);

console.log("\n=== Mobile Assistant button: stays fully on screen ===");
s = createDragSession(start, FAB_SIZE, VW, VH);
let p = s.move(-500, -500).pos;
assert(p.x === 0 && p.y === 0, "dragged past the top-left -> clamped to (0,0)", p);
p = s.move(2000, 2000).pos;
assert(p.x === VW - FAB_SIZE && p.y === VH - FAB_SIZE, "dragged past the bottom-right -> clamped fully inside the viewport", p);
p = s.move(2000, -50).pos;
assert(p.x === VW - FAB_SIZE && p.y === 0, "each axis clamps independently");
assert(clampPosition({ x: 100, y: 100 }, FAB_SIZE, VW, VH).x === 100, "an in-bounds position is untouched (can be placed ANYWHERE in the viewport)");
assert(clampPosition({ x: 300, y: 5 }, FAB_SIZE, 320, 240).x === 262 && clampPosition({ x: 0, y: 900 }, FAB_SIZE, 320, 240).y === 182, "re-clamping after a resize/rotation keeps it visible");
assert(clampPosition({ x: 50, y: 50 }, FAB_SIZE, 40, 40).x === 0, "degenerate tiny viewport never produces negative coordinates");

console.log("\n=== ChatWidget wiring (static) ===");
const w = read("../components/ChatWidget.jsx").replace(/\r/g, "");
assert(/MOBILE_QUERY/.test(w) && /if \(!isMobile \|\|/.test(w), "dragging only starts when the mobile query matches (desktop/tablet behaviour unchanged)");
assert(/onPointerDown/.test(w) && /onPointerMove/.test(w) && /onPointerUp/.test(w) && /onPointerCancel/.test(w) && /setPointerCapture/.test(w), "pointer events + capture (one code path for touch and mouse; no new dependency)");
assert(/suppressClickRef\.current = true/.test(w) && /if \(suppressClickRef\.current\)/.test(w), "the click that ends a drag is swallowed, so dragging never opens the Assistant");
assert(/suppressClickRef\.current = false;\s*\n\s*if \(!isMobile/.test(w), "the suppress flag resets on every new press (a stuck flag can never swallow a real tap)");
assert(/onClick=\{onFabClick\}/.test(w) && /setIsOpen\(\(v\) => !v\)/.test(w), "a plain tap still toggles the Assistant panel exactly as before");
assert(/isMobile && pos \? \{ left: pos\.x, top: pos\.y, right: "auto", bottom: "auto" \} : undefined/.test(w), "inline position applies on mobile only and only after a drag");
assert(/addEventListener\("resize"/.test(w) && /clampPosition/.test(w), "position is re-clamped on resize / rotation");
assert(/let savedPosition = null/.test(w) && !/localStorage|sessionStorage/.test(w), "position persists across pages in memory only — no new storage mechanism");
assert(!/from "react-draggable"|from "framer-motion"|dnd/.test(w), "no drag library added");
assert(/Link to="\/ai-assistant"/.test(w) && /chat-panel/.test(w), "existing panel and 'Open full Assistant' link untouched");


console.log("\n=== Mobile Assistant PAGE layout: input visible without scrolling ===");
const aCss = read("../styles/pages/assistant.css").replace(/\r/g, "");
const mobileBlock = aCss.slice(aCss.indexOf("@media (max-width: 900px)", aCss.indexOf("Mobile: fit the page")));
const baseRule = aCss.match(/\.assistant-content \{([^}]*)\}/)[1];
assert(/height: calc\(100vh - var\(--navbar-height\)\)/.test(baseRule), "desktop rule is unchanged (100vh - navbar); the base .assistant-content block was not edited");
assert(/@media \(max-width: 900px\)/.test(mobileBlock) && /\.assistant-content \{/.test(mobileBlock), "mobile fix lives in the existing 900px breakpoint, so desktop is unaffected");
const dvhRule = mobileBlock.match(/height: calc\(100dvh - ([^;]+)\);/);
assert(dvhRule && /--navbar-height/.test(dvhRule[1]) && /--mobile-tabbar-height/.test(dvhRule[1]) && /env\(safe-area-inset-bottom, 0px\)/.test(dvhRule[1]), "height = dynamic viewport − navbar − tab bar − bottom safe-area (no fixed px height)", dvhRule?.[1]);
assert(mobileBlock.indexOf("height: calc(100vh") < mobileBlock.indexOf("height: calc(100dvh"), "100vh fallback is declared BEFORE 100dvh so browsers with dvh use it");
assert(!/-\d+px/.test(mobileBlock.replace(/safe-area[^)]*\)/g, "")) && !/margin-top:\s*-|margin-bottom:\s*-/.test(mobileBlock), "no negative margins and no brittle fixed pixel heights");
assert(/\.app-main:has\(\.assistant-content\) \{\s*min-height: 0;/.test(mobileBlock), "app-main's 100vh min-height is removed for this page only (no blank scroll strip)");
assert(/\.assistant-thread \{[^}]*flex: 1;[^}]*min-height: 0;[^}]*overflow-y: auto;/s.test(aCss), "the thread is the flex child that shrinks and scrolls — long conversations still scroll");
assert(!/overflow:\s*hidden/.test(mobileBlock) && !/body|html/.test(mobileBlock), "scrolling is not disabled globally");

// The arithmetic the CSS encodes: with padding-top = navbar and padding-bottom = tab bar + safe-area on
// .app-main, content height = dvh - navbar - tabbar - safe makes the whole page exactly one screen.
const NAVBAR = 68, TABBAR = 58;
for (const [dvh, safe] of [[667, 0], [844, 34], [740, 0], [568, 0]]) {
  const content = dvh - NAVBAR - TABBAR - safe;
  const pageHeight = NAVBAR + content + (TABBAR + safe);
  assert(pageHeight === dvh && content > 150, `${dvh}px viewport, ${safe}px safe-area: page = exactly one screen, ${content}px left for chat`);
}
const mtCss = read("../styles/components/mobile-tabbar.css").replace(/\r/g, "");
assert(/\.app-main \{\s*padding-bottom: calc\(var\(--mobile-tabbar-height\) \+ env\(safe-area-inset-bottom, 0px\)\)/.test(mtCss), "app-main's tab-bar padding (the thing the content height must account for) is as assumed");
assert(/--mobile-tabbar-height: 58px/.test(mtCss) && /--navbar-height: 68px/.test(read("../styles/base/variables.css")), "navbar / tab-bar heights match the numbers above");
const aiPage = read("../pages/AIAssistant.jsx");
assert(/hideChatWidget hideFooter/.test(aiPage) && /assistant-input-bar/.test(aiPage), "page still hides the footer and keeps the input bar as the last row");
assert(!/chat-fab/.test(mobileBlock) && !/chat-fab/.test(aCss), "the draggable Assistant button / its CSS is not touched by this fix");

console.log(`\nTOTAL: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
