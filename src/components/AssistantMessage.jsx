import { parseMarkdown } from "../lib/assistantMarkdown";

function Inline({ tokens }) {
  return tokens.map((tok, i) => {
    if (tok.t === "bold") return <strong key={i}>{tok.text}</strong>;
    if (tok.t === "italic") return <em key={i}>{tok.text}</em>;
    if (tok.t === "code") return <code key={i}>{tok.text}</code>;
    if (tok.t === "link") {
      return (
        <a key={i} href={tok.href} target="_blank" rel="noopener noreferrer">
          {tok.text}
        </a>
      );
    }
    return <span key={i}>{tok.text}</span>;
  });
}

/** Renders assistant markdown as real elements (never as injected HTML). */
export default function AssistantMessage({ text }) {
  const blocks = parseMarkdown(text);
  return (
    <div className="assistant-md">
      {blocks.map((b, i) => {
        if (b.type === "heading") {
          const Tag = `h${b.level}`;
          return <Tag key={i}><Inline tokens={b.inline} /></Tag>;
        }
        if (b.type === "ul" || b.type === "ol") {
          const List = b.type;
          return (
            <List key={i}>
              {b.items.map((it, j) => <li key={j}><Inline tokens={it} /></li>)}
            </List>
          );
        }
        if (b.type === "table") {
          return (
            <div className="assistant-md__table" key={i}>
              <table>
                <thead>
                  <tr>{b.header.map((c, j) => <th key={j}><Inline tokens={c} /></th>)}</tr>
                </thead>
                <tbody>
                  {b.rows.map((r, j) => (
                    <tr key={j}>{r.map((c, k) => <td key={k}><Inline tokens={c} /></td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return <p key={i}><Inline tokens={b.inline} /></p>;
      })}
    </div>
  );
}
