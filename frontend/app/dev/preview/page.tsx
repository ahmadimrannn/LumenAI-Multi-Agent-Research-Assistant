import fs from "node:fs"
import path from "node:path"
import { notFound } from "next/navigation"
import { DevPreviewClient, type FixtureBundle } from "@/components/dev-preview-client"
import type { RawAguiEvent } from "@/lib/agui/replay"

export const dynamic = "force-dynamic"

export default function DevPreviewPage() {
  if (process.env.NODE_ENV === "production") {
    notFound()
  }

  const dir = path.join(process.cwd(), "fixtures", "agui")
  const fixtures: FixtureBundle[] = []
  if (fs.existsSync(dir)) {
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".jsonl")).sort()
    for (const file of files) {
      const lines = fs
        .readFileSync(path.join(dir, file), "utf-8")
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
      const events = lines.map((l) => JSON.parse(l) as RawAguiEvent)
      fixtures.push({ name: file.replace(/\.jsonl$/, ""), events })
    }
  }

  return <DevPreviewClient fixtures={fixtures} />
}
