import React, { useMemo, useRef } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";

const rehypePlugins: any = [[rehypeHighlight, { ignoreMissing: true, detect: true }]];

const baseComponents: Components = {
  a: ({ node, ...props }) => <a {...props} target="_blank" rel="noreferrer" />,
  table: ({ node, ...props }) => (
    <div className="table-wrap">
      <table {...props} />
    </div>
  ),
};

/** Markdown with syntax-highlighted code blocks (used for prompts, options and explanations). */
export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={className ? `md ${className}` : "md"}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={rehypePlugins} components={baseComponents}>
        {children}
      </ReactMarkdown>
    </div>
  );
}

// Fill-in-the-blank prompts use {{1}}, {{2}}… placeholders. They are swapped for private-use characters
// before Markdown parsing, then turned into inputs wherever they end up (paragraphs, lists, code blocks).
const TOKEN = /\uE000(\d+)\uE001/g;

function splitText(text: string, render: (index: number) => React.ReactNode): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  let last = 0;
  TOKEN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN.exec(text)) !== null) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    parts.push(render(Number(match[1]) - 1));
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

function mapChildren(children: React.ReactNode, render: (index: number) => React.ReactNode): React.ReactNode {
  return React.Children.map(children, (child) => {
    if (typeof child === "string") return splitText(child, render);
    if (React.isValidElement<{ children?: React.ReactNode }>(child) && child.props.children !== undefined) {
      return React.cloneElement(child, undefined, mapChildren(child.props.children, render));
    }
    return child;
  });
}

const WRAPPED = ["p", "li", "td", "th", "h1", "h2", "h3", "h4", "h5", "h6", "strong", "em", "a", "code", "pre", "blockquote", "dd", "dt", "span"];

function fillComponents(render: (index: number) => React.ReactNode): Components {
  const out: Record<string, any> = {};
  for (const tag of WRAPPED) {
    out[tag] = ({ node, children, ...props }: any) =>
      React.createElement(tag, tag === "a" ? { ...props, target: "_blank", rel: "noreferrer" } : props, mapChildren(children, render));
  }
  out.table = ({ node, ...props }: any) => (
    <div className="table-wrap">
      <table {...props} />
    </div>
  );
  return out as Components;
}

export function FillMarkdown({ text, renderBlank }: { text: string; renderBlank: (index: number) => React.ReactNode }) {
  // react-markdown treats `components` entries as component types. A fresh function on every render makes React
  // unmount and remount the whole subtree, which steals focus from the blank inputs after each keystroke — so the
  // map is built once and always calls the latest renderBlank through a ref.
  const renderRef = useRef(renderBlank);
  renderRef.current = renderBlank;
  const components = useMemo(() => fillComponents((index) => renderRef.current(index)), []);
  const source = useMemo(() => text.replace(/\{\{(\d+)\}\}/g, (_, n) => `\uE000${n}\uE001`), [text]);
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={rehypePlugins} components={components}>
        {source}
      </ReactMarkdown>
    </div>
  );
}
