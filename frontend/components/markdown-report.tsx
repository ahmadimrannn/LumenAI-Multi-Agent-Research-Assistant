"use client"
import React, { useMemo, useState } from "react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { Check, Copy } from "lucide-react"

function splitMarkdownBlocks(markdown: string): string[] {
  if (!markdown) return []
  const lines = markdown.split("\n")
  const blocks: string[] = []
  let current: string[] = []
  let inFence = false

  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed.startsWith("```") || trimmed.startsWith("~~~")) {
      inFence = !inFence
    }
    if (!inFence && trimmed === "" && current.length > 0) {
      blocks.push(current.join("\n"))
      current = []
    } else {
      current.push(line)
    }
  }
  if (current.length > 0) {
    blocks.push(current.join("\n"))
  }
  return blocks
}

function CodeBlock({ children, className }: { children?: React.ReactNode; className?: string }) {
  const [copied, setCopied] = useState(false)
  const text = String(children ?? "").replace(/\n$/, "")

  const handleCopy = () => {
    void navigator.clipboard?.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="relative my-3 rounded-lg border border-border bg-muted/70 overflow-hidden">
      <div className="flex items-center justify-between border-b border-border/60 px-3 py-1.5 text-[11px] text-muted-foreground">
        <span>{className?.replace("language-", "") || "code"}</span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label="Copy code"
          className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
        >
          {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3 text-xs leading-relaxed">
        <code className={className}>{text}</code>
      </pre>
    </div>
  )
}

interface MarkdownBlockProps {
  content: string
  renderText?: (text: string) => React.ReactNode
}

const MemoMarkdownBlock = React.memo(function MemoMarkdownBlock({ content }: MarkdownBlockProps) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        a: ({ ...props }) => (
          <a
            {...props}
            className="text-primary font-medium underline-offset-4 hover:underline"
            target="_blank"
            rel="noopener noreferrer"
          />
        ),
        table: ({ children }) => (
          <div className="my-4 w-full overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">{children}</table>
          </div>
        ),
        pre: ({ children }) => <>{children}</>,
        code: ({ className, children, ...props }) => {
          const isBlock = Boolean(className) || String(children).includes("\n")
          if (isBlock) {
            return <CodeBlock className={className}>{children}</CodeBlock>
          }
          return (
            <code className="rounded bg-muted px-1.5 py-0.5 text-[0.85em]" {...props}>
              {children}
            </code>
          )
        },
      }}
    >
      {content}
    </ReactMarkdown>
  )
})

export function MarkdownReport({ content }: { content: string }) {
  const blocks = useMemo(() => splitMarkdownBlocks(content), [content])

  return (
    <div className="prose prose-sm dark:prose-invert max-w-[70ch] text-[15px] leading-[1.68] text-foreground [&_h1]:text-2xl [&_h1]:mt-6 [&_h1]:mb-3 [&_h2]:text-xl [&_h2]:mt-5 [&_h2]:mb-2.5 [&_h3]:text-[17px] [&_h3]:mt-4 [&_h3]:mb-2">
      {blocks.map((block, idx) => (
        <MemoMarkdownBlock key={`${idx}-${block.slice(0, 24)}`} content={block} />
      ))}
    </div>
  )
}
