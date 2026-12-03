import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * Claude の出力を Markdown として表示する。
 * 生の HTML は実行せず文字として表示し（react-markdown の既定）、リンクは別タブで開く。
 */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noreferrer noopener" />,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
