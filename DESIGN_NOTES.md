# Lumen Design Notes & Token System

> **Core Idea:** Lumen is a research pipeline you can audit. Three things are first-class: the pipeline (visible), the sources (checkable), the approval step (correctable). Everything else stays quiet.

## 1. Color Tokens (`frontend/app/globals.css`)

### Neutrals (Warm Stone)
| Token | Light | Dark | Role |
|---|---|---|---|
| `--background` | `#fafaf9` | `#0a0a0b` | Page canvas |
| `--card` | `#ffffff` | `#101012` | Elevated surfaces, report card, approval card |
| `--secondary` | `#f1f1ef` | `#17171a` | Subtle hover/chip fills |
| `--muted` | `#f3f3f1` | `#151517` | Collapsed details, code block surface |
| `--foreground` | `#141415` | `#ededee` | Primary text |
| `--muted-foreground` | `#6b6b72` | `#8d8d94` | Secondary labels, timestamps, meta |
| `--border` | `rgba(0,0,0,0.08)` | `rgba(255,255,255,0.08)` | Hairline borders |
| `--sidebar` | `#f5f5f3` | `#0d0d0f` | Sidebar surface |

### Primary Accent (Running State & Primary Actions Only)
| Token | Light | Dark | Role |
|---|---|---|---|
| `--primary` | `#8f6f33` | `#c8a46a` | Running pipeline indicator, primary CTA |
| `--primary-foreground` | `#ffffff` | `#0a0a0b` | Text on primary CTA |

### Semantic Status Tokens (Distinct Hues from Accent)
| Token | Light | Dark | Role |
|---|---|---|---|
| `--status-kept` | `#15803d` | `#4ade80` | Kept source verdict, completed step check |
| `--status-discarded` | `#64748b` | `#94a3b8` | Discarded source verdict, skipped step |
| `--status-warning` | `#b45309` | `#f59e0b` | Degraded / conflict-check-failed banner |
| `--status-danger` (`--destructive`) | `#c4372c` | `#e5645a` | Failed step, extraction failed, error |

## 2. Typography Scale
- **Headings (`--font-heading`):** `Manrope`, tight tracking (`-0.02em` to `-0.03em`), medium weight (`500`–`600`).
  - Empty state `h1`: `2rem`–`3rem` (`text-3xl sm:text-5xl`)
  - Report `h1`: `1.5rem` (`24px`), `h2`: `1.25rem` (`20px`), `h3`: `1.0625rem` (`17px`)
- **Body (`--font-sans`):** `Geist`, `15px` (`0.9375rem`), line-height `1.65`, measure `65ch`–`75ch` (`max-w-[70ch]`).
- **UI Labels / Meta:** `12px` (`text-xs`) and `11px` (`text-[11px]`).

## 3. Spacing, Radii & Motion
- **Radii:** `--radius: 0.75rem` (`12px`), `sm: 7.2px`, `md: 9.6px`, `lg: 12px`, `xl: 16.8px`.
- **Spacing Scale:** `4px` base (`gap-1`..`gap-8`, `px-4`, `py-3`). Center column `max-w-[720px]`. Sidebar `260px` (`48px` collapsed icon rail). Report canvas `45%` viewport width on `>=1024px`.
- **Motion Durations:** Micro-transitions `150ms`–`180ms` (`cubic-bezier(0.22, 1, 0.36, 1)`), panel open/close `220ms`, shimmer `2.4s` linear; disabled under `prefers-reduced-motion: reduce`.
