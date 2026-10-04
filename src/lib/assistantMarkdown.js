// Tiny, dependency-free, XSS-safe markdown subset for the AI Assistant bubble.
// Pure: text in -> plain block/inline objects out. The React component maps
// them to elements, so model output is NEVER injected as HTML.
//
// Supported: ## / ### headings, paragraphs, - / * bullets, 1. numbered lists,
// pipe tables, **bold**, *italic*, `code`, and [text](http/https url) links.
// Anything else is shown as plain text.

const SAFE_URL = /^https?:\/\/[^\s)]+$/i;

/** Inline tokens: {t:"text"|"bold"|"italic"|"code"|"link", text, href?} */
export function parseInline(text) {
  const out = [];
  const re = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|(?<![*\w])\*([^*\s][^*]*?)\*(?![*\w])/g;
  let last = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push({ t: "text", text: text.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ t: "bold", text: m[1] });
    else if (m[2] !== undefined) out.push({ t: "code", text: m[2] });
    else if (m[3] !== undefined) {
      // A link with an unsafe scheme (javascript:, data:…) degrades to plain text.
      if (SAFE_URL.test(m[4])) out.push({ t: "link", text: m[3], href: m[4] });
      else out.push({ t: "text", text: m[3] });
    } else out.push({ t: "italic", text: m[5] });
    last = re.lastIndex;
  }
  if (last < text.length) out.push({ t: "text", text: text.slice(last) });
  return out;
}

const isTableSep = (line) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line) && line.includes("-");
const splitRow = (line) =>
  line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());

/** Block tokens:
 *  {type:"heading", level, inline} | {type:"p", inline} |
 *  {type:"ul"|"ol", items:[inline]} | {type:"table", header:[inline], rows:[[inline]]} */
export function parseMarkdown(src) {
  const lines = String(src || "").replace(/\r\n/g, "\n").split("\n");
  const blocks = [];
  let para = [];
  const flush = () => {
    if (para.length) blocks.push({ type: "p", inline: parseInline(para.join(" ")) });
    para = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) { flush(); continue; }

    const h = line.match(/^\s{0,3}(#{1,4})\s+(.*?)\s*#*\s*$/);
    if (h) { flush(); blocks.push({ type: "heading", level: Math.min(h[1].length + 1, 4), inline: parseInline(h[2]) }); continue; }

    // table: a row line followed by a separator line
    if (line.includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      flush();
      const header = splitRow(line).map(parseInline);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) {
        rows.push(splitRow(lines[i]).map(parseInline));
        i++;
      }
      i--;
      blocks.push({ type: "table", header, rows });
      continue;
    }

    const ul = line.match(/^\s*[-*•]\s+(.*)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (ul || ol) {
      flush();
      const type = ul ? "ul" : "ol";
      const items = [];
      const re = ul ? /^\s*[-*•]\s+(.*)$/ : /^\s*\d+[.)]\s+(.*)$/;
      while (i < lines.length) {
        const mm = lines[i].match(re);
        if (!mm) break;
        items.push(parseInline(mm[1]));
        i++;
      }
      i--;
      blocks.push({ type, items });
      continue;
    }

    para.push(line.trim());
  }
  flush();
  return blocks;
}
