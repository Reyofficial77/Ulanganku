import { Fragment, type ReactNode } from "react";

type TextAlign = "left" | "center" | "right";

const INLINE_TOKEN_RE =
  /(\*\*[^*\n]+?\*\*|__[^_\n]+?__|~~[^~\n]+?~~|(?<!\*)\*[^*\n]+?\*(?!\*)|(?<!_)_[^_\n]+?_(?!_)|`[^`\n]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g;
const HR_RE = /^\s*(?:-{3,}|_{3,}|\*{3,})\s*$/;
const GFM_SEP_RE = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/;
const HEADING_RE = /^\s{0,3}(#{1,4})\s+(.+)$/;
const QUOTE_RE = /^\s*>\s?/;
const OL_RE = /^\s*\d+[.)]\s+/;
const UL_RE = /^\s*[-*•]\s+/;

export function renderInlineMarkdown(text: string, disableLinks = false): ReactNode[] {
  const output: ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;
  for (const match of text.matchAll(INLINE_TOKEN_RE)) {
    const token = match[0];
    const index = match.index ?? 0;
    if (index > lastIndex) output.push(text.slice(lastIndex, index));
    if (token.startsWith("**") && token.endsWith("**")) {
      output.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("__") && token.endsWith("__")) {
      output.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("~~") && token.endsWith("~~")) {
      output.push(<s key={key++}>{token.slice(2, -2)}</s>);
    } else if (token.startsWith("*") && token.endsWith("*")) {
      output.push(<em key={key++}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith("_") && token.endsWith("_")) {
      output.push(<em key={key++}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith("`")) {
      output.push(<code key={key++}>{token.slice(1, -1)}</code>);
    } else {
      const link = token.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
      if (link) {
        if (disableLinks) {
          output.push(<span key={key++}>{link[1]}</span>);
        } else {
          output.push(
            <a key={key++} href={link[2]} target="_blank" rel="noopener noreferrer">
              {link[1]}
            </a>,
          );
        }
      } else {
        output.push(token);
      }
    }
    lastIndex = index + token.length;
  }
  if (lastIndex < text.length) output.push(text.slice(lastIndex));
  return output;
}

function splitPipeRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, "|"));
}

function isWrappedPipeRow(line: string): boolean {
  const t = line.trim();
  return t.startsWith("|") && t.endsWith("|") && splitPipeRow(t).length >= 2;
}

function parseAlignments(line: string): (TextAlign | undefined)[] {
  return splitPipeRow(line).map((cell) => {
    const t = cell.trim();
    const left = t.startsWith(":");
    const right = t.endsWith(":");
    if (left && right) return "center";
    if (right) return "right";
    if (left) return "left";
    return undefined;
  });
}

function isBlockStart(lines: string[], index: number): boolean {
  const line = lines[index];
  if (!line.trim()) return true;
  if (HR_RE.test(line) || HEADING_RE.test(line) || QUOTE_RE.test(line) || OL_RE.test(line) || UL_RE.test(line)) {
    return true;
  }
  const next = lines[index + 1] ?? "";
  if (line.includes("|") && splitPipeRow(line).length >= 2 && GFM_SEP_RE.test(next)) return true;
  if (isWrappedPipeRow(line) && isWrappedPipeRow(next)) return true;
  return false;
}

function renderTextBlocks(source: string, keyPrefix: string, disableLinks = false): ReactNode[] {
  const lines = source.split("\n");
  const nodes: ReactNode[] = [];
  let i = 0;
  let k = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }

    if (HR_RE.test(line)) {
      nodes.push(<hr key={`${keyPrefix}-${k++}`} />);
      i += 1;
      continue;
    }

    const nextLine = lines[i + 1] ?? "";
    const isGfmTable = line.includes("|") && splitPipeRow(line).length >= 2 && GFM_SEP_RE.test(nextLine);
    const isPlainPipeTable = !isGfmTable && isWrappedPipeRow(line) && isWrappedPipeRow(nextLine);

    if (isGfmTable || isPlainPipeTable) {
      const headers = splitPipeRow(line);
      const alignments = isGfmTable ? parseAlignments(nextLine) : [];
      i += isGfmTable ? 2 : 1;

      const bodyRows: string[][] = [];
      while (i < lines.length) {
        const rowLine = lines[i];
        if (!rowLine.trim()) break;
        const validRow = isGfmTable ? rowLine.includes("|") && splitPipeRow(rowLine).length >= 2 : isWrappedPipeRow(rowLine);
        if (!validRow) break;
        if (GFM_SEP_RE.test(rowLine)) {
          i += 1;
          continue;
        }
        const cells = splitPipeRow(rowLine);
        const normalized = Array.from({ length: headers.length }, (_, idx) => cells[idx] ?? "");
        bodyRows.push(normalized);
        i += 1;
      }

      nodes.push(
        <div className="md-table-wrap" key={`${keyPrefix}-${k++}`}>
          <table className="md-table">
            <thead>
              <tr>
                {headers.map((cell, ci) => (
                  <th key={ci} style={alignments[ci] ? { textAlign: alignments[ci] } : undefined}>
                    {renderInlineMarkdown(cell, disableLinks)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {bodyRows.map((row, ri) => (
                <tr key={ri}>
                  {row.map((cell, ci) => (
                    <td key={ci} style={alignments[ci] ? { textAlign: alignments[ci] } : undefined}>
                      {renderInlineMarkdown(cell, disableLinks)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    const heading = line.match(HEADING_RE);
    if (heading) {
      const content = renderInlineMarkdown(heading[2], disableLinks);
      const level = heading[1].length;
      if (level === 1) nodes.push(<h3 key={`${keyPrefix}-${k++}`}>{content}</h3>);
      else if (level === 2) nodes.push(<h4 key={`${keyPrefix}-${k++}`}>{content}</h4>);
      else nodes.push(<h5 key={`${keyPrefix}-${k++}`}>{content}</h5>);
      i += 1;
      continue;
    }

    if (QUOTE_RE.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && QUOTE_RE.test(lines[i])) {
        quoteLines.push(lines[i].replace(QUOTE_RE, ""));
        i += 1;
      }
      nodes.push(
        <blockquote key={`${keyPrefix}-${k++}`}>
          {quoteLines.map((qLine, qi) => (
            <Fragment key={qi}>
              {qi > 0 && <br />}
              {renderInlineMarkdown(qLine, disableLinks)}
            </Fragment>
          ))}
        </blockquote>,
      );
      continue;
    }

    if (OL_RE.test(line)) {
      const items: string[] = [];
      while (i < lines.length && OL_RE.test(lines[i])) {
        items.push(lines[i].replace(OL_RE, ""));
        i += 1;
      }
      nodes.push(
        <ol key={`${keyPrefix}-${k++}`}>
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineMarkdown(item, disableLinks)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    if (UL_RE.test(line)) {
      const items: string[] = [];
      while (i < lines.length && UL_RE.test(lines[i])) {
        items.push(lines[i].replace(UL_RE, ""));
        i += 1;
      }
      nodes.push(
        <ul key={`${keyPrefix}-${k++}`}>
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineMarkdown(item, disableLinks)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    const paraLines: string[] = [line];
    i += 1;
    while (i < lines.length && !isBlockStart(lines, i)) {
      paraLines.push(lines[i]);
      i += 1;
    }
    nodes.push(
      <p key={`${keyPrefix}-${k++}`}>
        {paraLines.map((pLine, pi) => (
          <Fragment key={pi}>
            {pi > 0 && <br />}
            {renderInlineMarkdown(pLine, disableLinks)}
          </Fragment>
        ))}
      </p>,
    );
  }

  return nodes;
}

export default function MarkdownContent({
  content,
  className,
  disableLinks = false,
}: {
  content: string;
  className?: string;
  disableLinks?: boolean;
}) {
  const normalized = content.replace(/\r\n?/g, "\n");
  const chunks = normalized.split(/(```[\s\S]*?```)/g);

  return (
    <div className={className ? `md-content ${className}` : "md-content"}>
      {chunks.map((chunk, idx) => {
        if (!chunk.trim()) return null;
        if (chunk.startsWith("```")) {
          const code = chunk.match(/^```([^\n`]*)\n([\s\S]*?)\n?```$/);
          const language = code?.[1]?.trim() ?? "";
          const source = code?.[2] ?? chunk.replace(/^```/, "").replace(/```$/, "");
          return (
            <pre className="md-code-block" key={`code-${idx}`}>
              {language && <span className="md-code-language">{language}</span>}
              <code>{source}</code>
            </pre>
          );
        }
        return renderTextBlocks(chunk, `blk-${idx}`, disableLinks);
      })}
    </div>
  );
}
