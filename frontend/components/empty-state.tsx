"use client"
import Image from "next/image"
import { useSession } from "next-auth/react"
import { Composer } from "@/components/composer"
import { requestSignIn, sendMessage } from "@/lib/chat-actions"

const STARTER_PROMPTS = [
  "Compare recent advances in fusion energy",
  "How does the CAP theorem affect distributed databases?",
  "What are the current regulatory trends in AI safety?",
]

export function EmptyState() {
  const { data: session } = useSession()
  const userId = session?.user?.id ?? null

  const handleStarter = (prompt: string) => {
    if (!userId) {
      requestSignIn(prompt)
    } else {
      void sendMessage(prompt, userId)
    }
  }

  return (
    <div className="flex flex-1 flex-col items-center justify-center px-4 -mt-8 w-full">
      <div className="flex flex-col items-center text-center max-w-[720px] mx-auto w-full mb-8">
        <h1 className="flex flex-wrap items-center justify-center gap-3 sm:gap-4 font-heading font-medium tracking-tight text-3xl sm:text-5xl text-foreground">
          <Image
            src="/logo.png"
            alt="Lumen Logo"
            width={52}
            height={52}
            className="size-10 sm:size-12 object-contain shrink-0"
            priority
          />
          <span>Let&apos;s ace your research!</span>
        </h1>
        <p className="mt-3 text-base text-muted-foreground max-w-[28rem] leading-relaxed">
          Ask a question. Lumen researches it, checks the sources, and writes it up.
        </p>
      </div>
      <div className="w-full max-w-[720px] space-y-4">
        <Composer isDocked={false} />
        <div className="flex flex-wrap items-center justify-center gap-2">
          {STARTER_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => handleStarter(prompt)}
              className="rounded-full border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:border-foreground/20 transition-colors"
            >
              {prompt}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
