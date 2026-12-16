"use client"
import { useState } from "react"
import type { SourceItem } from "@/lib/types"
import { useChatStore } from "@/store/chat-store"
import { SourcesPanel } from "@/components/sources-panel"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"

export function SourcesSummaryRow({ turnId, sources }: { turnId: string; sources: SourceItem[] }) {
  const openCanvas = useChatStore((s) => s.openCanvas)
  const [mobileOpen, setMobileOpen] = useState(false)
  const kept = sources.filter((s) => s.verdict === "kept")
  const topDomains = Array.from(new Set(kept.map((s) => s.domain).filter(Boolean))).slice(0, 3)

  if (sources.length === 0) return null

  const handleOpen = () => {
    if (typeof window !== "undefined" && window.innerWidth >= 1024) {
      openCanvas(turnId, "sources")
    } else {
      setMobileOpen(true)
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground hover:text-foreground hover:border-foreground/20 transition-colors w-fit"
      >
        <span className="font-medium text-foreground">
          {kept.length} source{kept.length === 1 ? "" : "s"}
        </span>
        {topDomains.map((d) => {
          const letter = (d.replace(/^www\./, "")[0] || "S").toUpperCase()
          return (
            <span key={d} className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[11px] text-foreground/85">
              <span className="font-medium">{letter}</span>
              <span className="truncate max-w-[120px]">{d.replace(/^www\./, "")}</span>
            </span>
          )
        })}
      </button>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="bottom" className="max-h-[80vh] overflow-y-auto p-4">
          <SheetHeader className="pb-3">
            <SheetTitle className="font-heading text-base">Sources ({kept.length})</SheetTitle>
          </SheetHeader>
          <SourcesPanel sources={sources} />
        </SheetContent>
      </Sheet>
    </>
  )
}
