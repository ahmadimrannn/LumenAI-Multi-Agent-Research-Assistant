import Image from "next/image"
import { cn } from "@/lib/utils"

interface LumenMarkProps {
  className?: string
  size?: number
}

export function LumenMark({ className, size = 24 }: LumenMarkProps) {
  const imgClass = cn("size-4 object-contain shrink-0", className)
  return (
    <>
      <Image
        src="/light-mode-logo.png"
        alt="Lumen"
        width={size}
        height={size}
        className={cn(imgClass, "dark:hidden")}
        priority
      />
      <Image
        src="/dark-mode-lumen-logo.png"
        alt="Lumen"
        width={size}
        height={size}
        className={cn(imgClass, "hidden dark:block")}
        priority
      />
    </>
  )
}
