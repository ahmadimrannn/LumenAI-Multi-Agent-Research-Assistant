"use client"
import { useState } from "react"
import { useSession } from "next-auth/react"
import { MoreHorizontal, Pencil, Plus, Search, Trash2 } from "lucide-react"
import { useChatStore, NEW_CHAT_KEY } from "@/store/chat-store"
import { groupSessions } from "@/lib/group-sessions"
import { deleteSession, renameSession } from "@/lib/api"
import { LumenMark } from "@/components/lumen-mark"
import { SidebarProfile } from "@/components/sidebar-profile"
import {
  Sidebar,
  SidebarHeader,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
} from "@/components/ui/sidebar"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

export function AppSidebar() {
  const { data: sessionData } = useSession()
  const userId = sessionData?.user?.id ?? ""

  const sessions = useChatStore((s) => s.sessions)
  const activeSessionId = useChatStore((s) => s.activeSessionId)
  const setActiveSession = useChatStore((s) => s.setActiveSession)
  const renameSessionLocal = useChatStore((s) => s.renameSessionLocal)
  const removeSessionLocal = useChatStore((s) => s.removeSessionLocal)
  const activeStreams = useChatStore((s) => s.activeStreams)
  const isStreaming = activeStreams > 0

  const [search, setSearch] = useState("")
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState("")

  const q = search.trim().toLowerCase()
  const filteredSessions = q
    ? sessions.filter((s) => s.title.toLowerCase().includes(q))
    : sessions
  const groups = groupSessions(filteredSessions)

  const handleNewChat = () => {
    if (isStreaming) return
    useChatStore.setState((s) => ({
      activeSessionId: null,
      canvasTurnId: null,
      turnsBySession: { ...s.turnsBySession, [NEW_CHAT_KEY]: [] },
    }))
  }

  const handleSelectSession = (id: string) => {
    if (isStreaming) return
    setActiveSession(id)
  }

  const submitRename = async (id: string) => {
    const trimmed = editTitle.trim().slice(0, 120)
    setEditingId(null)
    if (!trimmed) return
    renameSessionLocal(id, trimmed)
    if (userId) {
      try {
        await renameSession(userId, id, trimmed)
      } catch {}
    }
  }

  const handleDelete = async (id: string) => {
    removeSessionLocal(id)
    if (userId) {
      try {
        await deleteSession(userId, id)
      } catch {}
    }
  }

  const newChatButton = (
    <Button
      type="button"
      variant="outline"
      onClick={handleNewChat}
      disabled={isStreaming}
      aria-disabled={isStreaming}
      className={cn(
        "w-full justify-start gap-2 h-9 text-sm font-sans",
        isStreaming && "opacity-50 cursor-not-allowed",
      )}
    >
      <Plus className="size-4 shrink-0" />
      <span className="group-data-[collapsible=icon]:hidden">New research</span>
    </Button>
  )

  return (
    <Sidebar collapsible="icon" className="border-r border-sidebar-border bg-sidebar select-none">
      <SidebarHeader className="p-3 space-y-2.5">
        <div className="flex items-center gap-2 px-1">
          <LumenMark className="size-4 text-primary shrink-0" />
          <span className="font-heading text-base font-medium tracking-tighter text-sidebar-foreground group-data-[collapsible=icon]:hidden">
            Lumen
          </span>
        </div>

        {isStreaming ? (
          <Tooltip>
            <TooltipTrigger render={<div>{newChatButton}</div>} />
            <TooltipContent side="right">
              Wait for the answer or press Stop.
            </TooltipContent>
          </Tooltip>
        ) : (
          newChatButton
        )}

        <div className="relative group-data-[collapsible=icon]:hidden">
          <Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search conversations"
            aria-label="Search conversations"
            className="h-8 pl-8 text-xs bg-background/70"
          />
        </div>
      </SidebarHeader>

      <SidebarContent className="p-2 group-data-[collapsible=icon]:hidden">
        <ScrollArea className="h-full">
          {filteredSessions.length === 0 ? (
            <div className="px-3 py-6 text-xs text-muted-foreground">
              {q ? "No matching conversations." : "No conversations yet."}
            </div>
          ) : (
            <div className="space-y-4">
              {groups.map((group) => (
                <SidebarGroup key={group.label} className="p-0">
                  <SidebarGroupLabel className="px-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground/80 h-7">
                    {group.label}
                  </SidebarGroupLabel>
                  <SidebarGroupContent>
                    <SidebarMenu className="gap-0.5">
                      {group.sessions.map((session) => {
                        const isActive = session.id === activeSessionId
                        const isEditing = editingId === session.id
                        return (
                          <SidebarMenuItem key={session.id} className="group/item relative flex items-center">
                            {isEditing ? (
                              <input
                                autoFocus
                                aria-label="Rename conversation"
                                value={editTitle}
                                onChange={(e) => setEditTitle(e.target.value)}
                                onBlur={() => void submitRename(session.id)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") void submitRename(session.id)
                                  if (e.key === "Escape") setEditingId(null)
                                }}
                                className="w-full h-8 px-2 text-sm rounded-md border border-ring bg-background text-foreground focus:outline-none"
                              />
                            ) : (
                              <>
                                <SidebarMenuButton
                                  isActive={isActive}
                                  onClick={() => handleSelectSession(session.id)}
                                  disabled={isStreaming}
                                  aria-disabled={isStreaming}
                                  className={cn(
                                    "relative flex-1 justify-start text-left text-sm h-8 pl-2.5 pr-7 rounded-md transition-colors",
                                    isActive
                                      ? "bg-sidebar-accent font-medium text-sidebar-foreground"
                                      : "text-muted-foreground hover:bg-sidebar-accent/50 hover:text-sidebar-foreground",
                                    isStreaming && "opacity-50 cursor-not-allowed",
                                  )}
                                >
                                  {isActive && (
                                    <span className="absolute left-0 top-1.5 bottom-1.5 w-[2px] bg-primary rounded-full" />
                                  )}
                                  <span className="truncate w-full">{session.title}</span>
                                </SidebarMenuButton>
                                {!isStreaming && (
                                  <DropdownMenu>
                                    <DropdownMenuTrigger
                                      render={
                                        <button
                                          type="button"
                                          aria-label={`Options for ${session.title}`}
                                          className="absolute right-1 p-1 rounded opacity-0 group-hover/item:opacity-100 focus:opacity-100 text-muted-foreground hover:text-foreground transition-opacity"
                                        />
                                      }
                                    >
                                      <MoreHorizontal className="size-3.5" />
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" className="w-36">
                                      <DropdownMenuItem
                                        onClick={() => {
                                          setEditingId(session.id)
                                          setEditTitle(session.title)
                                        }}
                                      >
                                        <Pencil className="size-3.5 mr-2" />
                                        Rename
                                      </DropdownMenuItem>
                                      <DropdownMenuItem
                                        className="text-destructive"
                                        onClick={() => void handleDelete(session.id)}
                                      >
                                        <Trash2 className="size-3.5 mr-2" />
                                        Delete
                                      </DropdownMenuItem>
                                    </DropdownMenuContent>
                                  </DropdownMenu>
                                )}
                              </>
                            )}
                          </SidebarMenuItem>
                        )
                      })}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </SidebarGroup>
              ))}
            </div>
          )}
        </ScrollArea>
      </SidebarContent>

      <SidebarFooter className="p-2 border-t border-sidebar-border">
        <SidebarProfile />
      </SidebarFooter>
    </Sidebar>
  )
}
