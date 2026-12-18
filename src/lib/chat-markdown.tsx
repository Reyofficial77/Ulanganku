import { Fragment, type ReactNode } from "react";

const INLINE_MARKDOWN_TEST_RE =
  /(`[^`\n]+`|\*\*[^\s*](?:[^*\n]*?[^\s*])?\*\*|\*[^\s*](?:[^*\n]*?[^\s*])?\*|(?:^|[^\w])_[^\s_](?:[^_\n]*?[^\s_])?_(?=$|[^\w])|~~[^\s~](?:[^~\n]*?[^\s~])?~~|~[^\s~](?:[^~\n]*?[^\s~])?~|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|https?:\/\/[^\s<]+[^<.,:;"')\]\s])/m;

const BLOCK_MARKDOWN_TEST_RE = /(^```[\s\S]*?```|^\s*>\s+|^\s*[-*]\s+|^\s*\d+\.\s+)/m;

export function hasChatMarkdown(text: string): boolean {
  if (!text) return false;
  return BLOCK_MARKDOWN_TEST_RE.test(text) || INLINE_MARKDOWN_TEST_RE.test(text);
}

export function stripChatMarkdown(text: string): string {
  return text
    .replace(/```(?:\w+)?\n?([\s\S]*?)```/g, "$1")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*[-*]\s+/gm, "• ")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/\*\*([^\s*](?:[^*\n]*?[^\s*])?)\*\*/g, "$1")
    .replace(/\*([^\s*](?:[^*\n]*?[^\s*])?)\*/g, "$1")
    .replace(/(^|[^\w])_([^\s_](?:[^_\n]*?[^\s_])?)_(?=$|[^\w])/g, "$1$2")
    .replace(/~~([^\s~](?:[^~\n]*?[^\s~])?)~~/g, "$1")
    .replace(/~([^\s~](?:[^~\n]*?[^\s~])?)~/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

const INLINE_TOKEN_PATTERN =
  /`([^`\n]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s<]+[^<.,:;"')\]\s])|\*\*([^\s*](?:[^*\n]*?[^\s*])?)\*\*|\*([^\s*](?:[^*\n]*?[^\s*])?)\*|~~([^\s~](?:[^~\n]*?[^\s~])?)~~|~([^\s~](?:[^~\n]*?[^\s~])?)~|(^|[^\w])_([^\s_](?:[^_\n]*?[^\s_])?)_(?=$|[^\w])/;

function safeHttpUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

function renderInline(line: string, keyPrefix: string, depth = 0): ReactNode[] {
  if (depth >= 4) return [line];
  const out: ReactNode[] = [];
  let lastIndex = 0;
  let tokenIdx = 0;
  const tokenRe = new RegExp(INLINE_TOKEN_PATTERN.source, "g");

  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > lastIndex) {
      out.push(line.slice(lastIndex, match.index));
    }
    const key = `${keyPrefix}-${tokenIdx++}`;
    if (match[1] !== undefined) {
      out.push(
        <code key={key} className="chat-md-code">
          {match[1]}
        </code>,
      );
    } else if (match[2] !== undefined && match[3] !== undefined) {
      const href = safeHttpUrl(match[3]);
      out.push(
        href ? (
          <a key={key} href={href} target="_blank" rel="noopener noreferrer" className="chat-md-link">
            {match[2]}
          </a>
        ) : (
          match[0]
        ),
      );
    } else if (match[4] !== undefined) {
      const href = safeHttpUrl(match[4]);
      out.push(
        href ? (
          <a key={key} href={href} target="_blank" rel="noopener noreferrer" className="chat-md-link">
            {match[4]}
          </a>
        ) : (
          match[4]
        ),
      );
    } else if (match[5] !== undefined) {
      out.push(<strong key={key}>{renderInline(match[5], key, depth + 1)}</strong>);
    } else if (match[6] !== undefined) {
      out.push(<strong key={key}>{renderInline(match[6], key, depth + 1)}</strong>);
    } else if (match[7] !== undefined) {
      out.push(<del key={key}>{renderInline(match[7], key, depth + 1)}</del>);
    } else if (match[8] !== undefined) {
      out.push(<del key={key}>{renderInline(match[8], key, depth + 1)}</del>);
    } else if (match[10] !== undefined) {
      if (match[9]) out.push(match[9]);
      out.push(<em key={key}>{renderInline(match[10], key, depth + 1)}</em>);
    }
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < line.length) {
    out.push(line.slice(lastIndex));
  }
  return out;
}

function renderLinesWithBreaks(lines: string[], keyPrefix: string): ReactNode {
  return lines.map((line, i) => (
    <Fragment key={`${keyPrefix}-l-${i}`}>
      {i > 0 && <br />}
      {renderInline(line, `${keyPrefix}-l-${i}`)}
    </Fragment>
  ));
}

export function ChatMarkdown({ text }: { text: string }) {
  const normalized = text.replace(/\r\n/g, "\n");
  const segments = normalized.split(/(```[\s\S]*?```)/g);
  const blocks: ReactNode[] = [];
  let blockKey = 0;

  for (const seg of segments) {
    if (!seg) continue;
    if (seg.startsWith("```") && seg.endsWith("```") && seg.length >= 6) {
      const inner = seg.slice(3, -3).replace(/^[a-zA-Z0-9_-]+\n/, "").replace(/^\n+|\n+$/g, "");
      blocks.push(
        <pre key={`b-${blockKey++}`} className="chat-md-pre">
          <code>{inner}</code>
        </pre>,
      );
      continue;
    }

    const lines = seg.split("\n");
    let idx = 0;
    while (idx < lines.length) {
      const line = lines[idx];
      if (!line.trim()) {
        idx += 1;
        continue;
      }

      if (/^\s*>\s?/.test(line)) {
        const quoteLines: string[] = [];
        while (idx < lines.length && /^\s*>\s?/.test(lines[idx])) {
          quoteLines.push(lines[idx].replace(/^\s*>\s?/, ""));
          idx += 1;
        }
        const key = `b-${blockKey++}`;
        blocks.push(
          <blockquote key={key} className="chat-md-quote">
            {renderLinesWithBreaks(quoteLines, key)}
          </blockquote>,
        );
        continue;
      }

      if (/^\s*[-*]\s+/.test(line)) {
        const items: string[] = [];
        while (idx < lines.length && /^\s*[-*]\s+/.test(lines[idx])) {
          items.push(lines[idx].replace(/^\s*[-*]\s+/, ""));
          idx += 1;
        }
        const key = `b-${blockKey++}`;
        blocks.push(
          <ul key={key} className="chat-md-list">
            {items.map((item, itemIdx) => (
              <li key={`${key}-i-${itemIdx}`}>{renderInline(item, `${key}-i-${itemIdx}`)}</li>
            ))}
          </ul>,
        );
        continue;
      }

      if (/^\s*\d+\.\s+/.test(line)) {
        const items: string[] = [];
        while (idx < lines.length && /^\s*\d+\.\s+/.test(lines[idx])) {
          items.push(lines[idx].replace(/^\s*\d+\.\s+/, ""));
          idx += 1;
        }
        const key = `b-${blockKey++}`;
        blocks.push(
          <ol key={key} className="chat-md-list chat-md-olist">
            {items.map((item, itemIdx) => (
              <li key={`${key}-i-${itemIdx}`}>{renderInline(item, `${key}-i-${itemIdx}`)}</li>
            ))}
          </ol>,
        );
        continue;
      }

      const paraLines: string[] = [];
      while (
        idx < lines.length &&
        lines[idx].trim() &&
        !/^\s*>\s?/.test(lines[idx]) &&
        !/^\s*[-*]\s+/.test(lines[idx]) &&
        !/^\s*\d+\.\s+/.test(lines[idx])
      ) {
        paraLines.push(lines[idx]);
        idx += 1;
      }
      const key = `b-${blockKey++}`;
      blocks.push(
        <p key={key} className="chat-md-p">
          {renderLinesWithBreaks(paraLines, key)}
        </p>,
      );
    }
  }

  return <div className="chat-md">{blocks}</div>;
}
