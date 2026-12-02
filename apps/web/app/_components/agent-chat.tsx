"use client";

import { ClientError, type MessagePart } from "eve/client";
import {
  activeTurn,
  activity,
  failure,
  interaction,
  interactions,
  turns,
  type Activity,
} from "eve/events";
import { useEveAgent } from "eve/react";
import {
  AlertCircleIcon,
  BrainIcon,
  ClockIcon,
  LayoutDashboardIcon,
  LogOutIcon,
  MailCheckIcon,
  MessageSquareIcon,
  MoonIcon,
  PanelLeftIcon,
  PlayIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  SparklesIcon,
  SquareIcon,
  SunIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
  ConversationTopFade,
} from "@/components/ai-elements/conversation";
import { Message, MessageContent } from "@/components/ai-elements/message";
import {
  PromptInput,
  PromptInputButton,
  type PromptInputMessage,
  PromptInputSubmit,
  PromptInputTextarea,
  usePromptInputAttachments,
} from "@/components/ai-elements/prompt-input";
import { Button } from "@/components/ui/button";
import { EveLogo } from "@/components/eve-logo";
import { Trace, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace";
import { cn } from "@/lib/utils";
import { AgentMessage } from "./agent-message";
import { WEB_CHAT_AGENT } from "@/app/eve-agent";

const DEFAULT_AGENT_NAME = "eve";
const AGENT_NAME = WEB_CHAT_AGENT && WEB_CHAT_AGENT !== "eve-agent" ? WEB_CHAT_AGENT : DEFAULT_AGENT_NAME;

const QUICK_PROMPTS = [
  {
    title: "Find & Email Restaurants",
    description: "Discover restaurants without websites & pitch a free preview",
    prompt:
      "Find 3 restaurants in Dar es Salaam without websites, contact them politely as eve offering a free preview website, and notify me.",
    icon: SearchIcon,
  },
  {
    title: "Check Gmail Replies",
    description: "Scan your Gmail inbox for business responses",
    prompt: "Check my Gmail inbox for any replies from businesses and update me.",
    icon: MailCheckIcon,
  },
  {
    title: "Outreach Report",
    description: "See every business contacted & current statuses",
    prompt: "Give me a full report of all businesses contacted (with and without websites).",
    icon: LayoutDashboardIcon,
  },
  {
    title: "Hotels & Cafes",
    description: "Reach out to hotels or cafes in Dar es Salaam",
    prompt:
      "Find 3 hotels or cafes in Dar es Salaam, find their contacts, and send a polite website preview outreach.",
    icon: SparklesIcon,
  },
];

interface RecentChat {
  id: string;
  title: string;
  updatedAt: number;
}

interface OutreachSchedule {
  id: string;
  name: string;
  enabled: boolean;
  timeEat: string;
  city: string;
  category: string;
  maxBusinesses: number;
  lastRunDate?: string;
}

const RECENT_CHATS_KEY = "eve:recent-chats";

function loadRecentChats(): RecentChat[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_CHATS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as RecentChat[]) : [];
  } catch {
    return [];
  }
}

function saveRecentChats(chats: RecentChat[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(RECENT_CHATS_KEY, JSON.stringify(chats.slice(0, 30)));
  } catch {
    // Ignore storage quota errors
  }
}

export function AgentChat({
  sessionId,
  sessionless = false,
}: {
  readonly sessionId?: string;
  readonly sessionless?: boolean;
}) {
  const [cancellationError, setCancellationError] = useState<string>();
  const [hasInputText, setHasInputText] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isDark, setIsDark] = useState(false);
  const [recentChats, setRecentChats] = useState<RecentChat[]>([]);
  const [schedules, setSchedules] = useState<OutreachSchedule[]>([]);
  const [newSchedHour, setNewSchedHour] = useState("09");
  const [newSchedCity, setNewSchedCity] = useState("Dar es Salaam");
  const [newSchedCategory, setNewSchedCategory] = useState("restaurant");
  const [newSchedCount, setNewSchedCount] = useState(3);
  const [savingSchedules, setSavingSchedules] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<"login" | "register" | "forgot" | "reset">("login");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [authInfo, setAuthInfo] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const hasSubmittedMessage = useRef(false);

  const loadCloudData = async () => {
    const [chatsRes, schedRes] = await Promise.all([
      fetch("/api/chats").then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch("/api/schedules").then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    if (Array.isArray(chatsRes?.chats)) {
      const local = loadRecentChats();
      const cloud = chatsRes.chats as RecentChat[];
      const mergedMap = new Map<string, RecentChat>();
      for (const c of [...cloud, ...local]) {
        const prev = mergedMap.get(c.id);
        if (!prev || c.updatedAt > prev.updatedAt) mergedMap.set(c.id, c);
      }
      const merged = [...mergedMap.values()]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 30);
      setRecentChats(merged);
      saveRecentChats(merged);
      if (local.length > 0 && merged.length > cloud.length) {
        void fetch("/api/chats", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chats: merged }),
        }).catch(() => {});
      }
    }
    if (Array.isArray(schedRes?.schedules)) {
      setSchedules(schedRes.schedules as OutreachSchedule[]);
    }
  };

  useEffect(() => {
    const savedTheme = window.localStorage.getItem("eve-theme");
    const prefersDark =
      savedTheme === "dark" ||
      (savedTheme === null && window.matchMedia("(prefers-color-scheme: dark)").matches);
    setIsDark(prefersDark);
    document.documentElement.classList.toggle("dark", prefersDark);

    const isDesktop = window.matchMedia("(min-width: 768px)").matches;
    if (isDesktop) setSidebarOpen(true);

    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    setRecentChats(loadRecentChats());
    void fetch("/api/auth")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { user?: { email: string } | null } | null) => {
        const email = d?.user?.email ?? null;
        setUserEmail(email);
        setAuthChecked(true);
        if (email) void loadCloudData();
      })
      .catch(() => setAuthChecked(true));
  }, []);

  const submitAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthInfo(null);
    setAuthSubmitting(true);
    try {
      const payload =
        authMode === "forgot"
          ? { action: "forgot", email: authEmail }
          : authMode === "reset"
            ? {
                action: "reset",
                email: authEmail,
                code: resetCode,
                newPassword: authPassword,
              }
            : { action: authMode, email: authEmail, password: authPassword };

      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        user?: { email: string };
        error?: string;
        message?: string;
      };

      if (!res.ok) {
        setAuthError(data.error ?? "Authentication failed.");
        return;
      }

      if (authMode === "forgot") {
        setAuthInfo(data.message ?? "Reset code sent to your email.");
        setAuthMode("reset");
        setAuthPassword("");
        return;
      }

      if (!data.user) {
        setAuthError(data.error ?? "Authentication failed.");
        return;
      }

      setUserEmail(data.user.email);
      setAuthPassword("");
      setResetCode("");
      await loadCloudData();
    } catch {
      setAuthError("Network error. Please try again.");
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "logout" }),
    }).catch(() => {});
    setUserEmail(null);
    setSettingsOpen(false);
  };

  const persistSchedules = async (next: OutreachSchedule[]) => {
    setSchedules(next);
    setSavingSchedules(true);
    try {
      await fetch("/api/schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ schedules: next }),
      });
    } finally {
      setSavingSchedules(false);
    }
  };

  const addSchedule = () => {
    const item: OutreachSchedule = {
      id: `sched_${Date.now().toString(36)}`,
      name: `${newSchedCity} ${newSchedCategory}`,
      enabled: true,
      timeEat: `${newSchedHour}:00`,
      city: newSchedCity.trim() || "Dar es Salaam",
      category: newSchedCategory,
      maxBusinesses: newSchedCount,
    };
    void persistSchedules([...schedules, item]);
  };

  const toggleSchedule = (id: string) => {
    void persistSchedules(
      schedules.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s)),
    );
  };

  const deleteSchedule = (id: string) => {
    void persistSchedules(schedules.filter((s) => s.id !== id));
  };

  const toggleTheme = () => {
    setIsDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle("dark", next);
      window.localStorage.setItem("eve-theme", next ? "dark" : "light");
      return next;
    });
  };
  const replaceSessionRoute = (nextSessionId: string) => {
    if (sessionId !== undefined) return;
    // Framework routers (Next.js, TanStack Router) patch window.history; navigating
    // through them would remount this route and detach the active stream.
    History.prototype.replaceState.call(
      window.history,
      window.history.state,
      "",
      `/s/${encodeURIComponent(nextSessionId)}`,
    );
  };
  const agent = useEveAgent({
    agent: WEB_CHAT_AGENT,
    prewarm: hasInputText,
    initialSession:
      sessionId === undefined
        ? undefined
        : {
            sessionId,
            streamIndex: 0,
          },
    resume: sessionId !== undefined,
    onSessionChange(session) {
      if (hasSubmittedMessage.current && session !== undefined) {
        replaceSessionRoute(session.sessionId);
      }
    },
  });

  const isBusy = agent.status === "busy";
  // A turn waiting on a person is open while the store is idle; it still takes steering and Stop.
  const turnOpen = activeTurn(agent.view) !== undefined;
  const isResuming = agent.status === "resuming";
  const isEmpty = agent.messages.length === 0;
  const lastMessage = agent.messages.at(-1);
  const isPendingAssistantShell =
    lastMessage?.role === "assistant" && lastMessage.parts.length === 0;
  const now = activity(agent.view);
  // Show what the agent is doing until its message has something to show, unless it waits on you.
  const showPendingThinking =
    isBusy &&
    now.kind !== "waiting-on-interaction" &&
    (lastMessage?.role !== "assistant" || isPendingAssistantShell);
  const failed =
    isBusy || isResuming ? undefined : failure(agent.view, turns(agent.view).at(-1)?.turnId);
  const turnFailure =
    failed?.code === "MODEL_CALL_FAILED"
      ? "The model is temporarily unavailable. Please try again."
      : failed?.message;
  const errorMessage = cancellationError ?? agent.error?.message ?? turnFailure;
  const hasConversationContent = sessionless || !isEmpty || errorMessage !== undefined;
  const showConversationLayout = isResuming || hasConversationContent;
  const activeSessionId = sessionId ?? agent.session?.sessionId;

  useEffect(() => {
    if (!activeSessionId) return;
    const firstUserMsg = agent.messages.find((m) => m.role === "user");
    const textPart = firstUserMsg?.parts.find(
      (p): p is { type: "text"; text: string } => p.type === "text",
    );
    const title = textPart?.text?.trim().slice(0, 60) || "New conversation";

    setRecentChats((prev) => {
      const existing = prev.find((c) => c.id === activeSessionId);
      if (existing && existing.title === title) return prev;
      const updated = [
        { id: activeSessionId, title, updatedAt: Date.now() },
        ...prev.filter((c) => c.id !== activeSessionId),
      ].slice(0, 30);
      saveRecentChats(updated);
      if (userEmail) {
        void fetch("/api/chats", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chats: updated }),
        }).catch(() => {});
      }
      return updated;
    });
  }, [activeSessionId, agent.messages, userEmail]);

  const deleteRecentChat = (id: string) => {
    setRecentChats((prev) => {
      const next = prev.filter((c) => c.id !== id);
      saveRecentChats(next);
      if (userEmail) {
        void fetch("/api/chats", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chats: next }),
        }).catch(() => {});
      }
      return next;
    });
  };

  const clearAllChats = () => {
    setRecentChats([]);
    saveRecentChats([]);
    if (userEmail) {
      void fetch("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chats: [] }),
      }).catch(() => {});
    }
  };
  // A session that ended outside eve never settles its requests, so they stay open, yet it
  // accepts no answer. Once the server says so, stop offering them.
  const sessionEnded =
    agent.error instanceof ClientError && agent.error.code === "session_not_active";
  // Answers are accepted while work runs; the server's settlement closes each request.
  const canRespond = (interactionId: string) =>
    !isResuming && !sessionEnded && interaction(agent.view, interactionId)?.status === "open";
  // A tool call can ask several questions at once, and its message part holds only the latest.
  const questionsFor = (callId: string) =>
    interactions(agent.view).filter(
      (input) => input.request.kind === "question" && input.call?.callId === callId,
    );

  const requestCancellation = () => {
    setCancellationError(undefined);
    void agent.cancel().catch((error: unknown) => {
      setCancellationError(toErrorMessage(error));
    });
  };

  const handleSubmit = async (message: PromptInputMessage) => {
    const text = message.text.trim();
    if ((text.length === 0 && message.files.length === 0) || isResuming) return;

    setHasInputText(false);
    setCancellationError(undefined);
    hasSubmittedMessage.current = true;
    if (agent.session !== undefined) replaceSessionRoute(agent.session.sessionId);
    const options = turnOpen ? { turnPolicy: "steer" as const } : undefined;

    if (message.files.length === 0) {
      await agent.send(text, options);
      return;
    }

    const parts: MessagePart[] = [];
    if (text.length > 0) {
      parts.push({ text, type: "text" });
    }
    for (const file of message.files) {
      parts.push({
        data: file.url,
        filename: file.filename,
        mediaType: file.mediaType,
        type: "file",
      });
    }

    await agent.send(parts, options);
  };

  const sendQuickPrompt = async (promptText: string) => {
    if (isResuming) return;
    setCancellationError(undefined);
    hasSubmittedMessage.current = true;
    if (agent.session !== undefined) replaceSessionRoute(agent.session.sessionId);
    const options = turnOpen ? { turnPolicy: "steer" as const } : undefined;
    await agent.send(promptText, options);
  };

  const composer = (
    <div className="w-full">
      <PromptInput
        className="rounded-2xl border border-border/80 bg-card/90 shadow-sm backdrop-blur transition-colors focus-within:border-foreground/30"
        onSubmit={handleSubmit}
      >
        <PromptInputTextarea
          aria-label="Message eve"
          disabled={isResuming}
          onChange={(event) => setHasInputText(event.currentTarget.value.trim().length > 0)}
          placeholder="Message eve…"
        />
        <ComposerAction
          hasInputText={hasInputText}
          canCancel={turnOpen}
          isResuming={isResuming}
          onCancel={requestCancellation}
        />
      </PromptInput>
    </div>
  );

  if (!authChecked) {
    return (
      <div className="flex h-dvh items-center justify-center bg-background text-foreground">
        <span className="text-sm text-muted-foreground">Loading eve…</span>
      </div>
    );
  }

  if (!userEmail) {
    return (
      <div className="flex h-dvh items-center justify-center bg-background px-4 text-foreground">
        <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 shadow-sm">
          <div className="mb-5 flex items-center gap-2.5">
            <EveLogo className="size-9 shrink-0" />
            <div>
              <h1 className="font-semibold text-lg leading-tight">{AGENT_NAME}</h1>
              <p className="text-xs text-muted-foreground">
                Sign in to sync your chats &amp; schedules across devices
              </p>
            </div>
          </div>

          <form className="space-y-3" onSubmit={submitAuth}>
            <div>
              <label className="mb-1 block text-xs font-medium" htmlFor="auth-email">
                Email
              </label>
              <input
                id="auth-email"
                autoComplete="email"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-ring"
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="you@example.com"
                required
                type="email"
                value={authEmail}
              />
            </div>
            {authMode === "reset" ? (
              <div>
                <label className="mb-1 block text-xs font-medium" htmlFor="reset-code">
                  6-digit reset code
                </label>
                <input
                  id="reset-code"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tracking-widest outline-none focus:border-ring"
                  inputMode="numeric"
                  maxLength={6}
                  minLength={6}
                  onChange={(e) => setResetCode(e.target.value)}
                  placeholder="123456"
                  required
                  type="text"
                  value={resetCode}
                />
              </div>
            ) : null}

            {authMode !== "forgot" ? (
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="block text-xs font-medium" htmlFor="auth-password">
                    {authMode === "reset" ? "New password" : "Password"}
                  </label>
                  {authMode === "login" ? (
                    <button
                      className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                      onClick={() => {
                        setAuthError(null);
                        setAuthInfo(null);
                        setAuthMode("forgot");
                      }}
                      type="button"
                    >
                      Forgot password?
                    </button>
                  ) : null}
                </div>
                <input
                  id="auth-password"
                  autoComplete={authMode === "login" ? "current-password" : "new-password"}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-ring"
                  minLength={6}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  required
                  type="password"
                  value={authPassword}
                />
              </div>
            ) : null}

            {authInfo ? (
              <p className="rounded-lg bg-emerald-500/10 px-3 py-2 text-xs text-emerald-600 dark:text-emerald-400">
                {authInfo}
              </p>
            ) : null}

            {authError ? (
              <p className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {authError}
              </p>
            ) : null}

            <Button className="w-full" disabled={authSubmitting} type="submit">
              {authSubmitting
                ? "Please wait…"
                : authMode === "login"
                  ? "Sign in"
                  : authMode === "register"
                    ? "Create account"
                    : authMode === "forgot"
                      ? "Send reset code"
                      : "Reset password & sign in"}
            </Button>
          </form>

          <div className="mt-4 text-center text-xs text-muted-foreground">
            {authMode === "login" ? (
              <>
                New here?{" "}
                <button
                  className="font-medium text-foreground underline underline-offset-2"
                  onClick={() => {
                    setAuthError(null);
                    setAuthInfo(null);
                    setAuthMode("register");
                  }}
                  type="button"
                >
                  Create an account
                </button>
              </>
            ) : (
              <>
                Remembered your password?{" "}
                <button
                  className="font-medium text-foreground underline underline-offset-2"
                  onClick={() => {
                    setAuthError(null);
                    setAuthInfo(null);
                    setAuthMode("login");
                  }}
                  type="button"
                >
                  Back to sign in
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-dvh overflow-hidden bg-background text-foreground">
      {sidebarOpen ? (
        <aside className="fixed inset-y-0 left-0 z-30 flex w-64 shrink-0 flex-col border-r border-border bg-card/95 backdrop-blur-md md:static">
          <div className="flex h-14 items-center justify-between border-b border-border/60 px-3">
            <Button
              aria-label="New chat"
              className="w-full justify-start gap-2"
              onClick={() => window.location.assign("/s")}
              size="sm"
              type="button"
              variant="outline"
            >
              <PlusIcon className="size-4" />
              <span>New chat</span>
            </Button>
            <Button
              aria-label="Close sidebar"
              className="ml-1.5 md:hidden"
              onClick={() => setSidebarOpen(false)}
              size="icon-sm"
              type="button"
              variant="ghost"
            >
              <XIcon className="size-4" />
            </Button>
          </div>

          <div className="flex-1 overflow-y-auto px-2 py-3">
            <p className="mb-2 px-2 font-medium text-[11px] uppercase tracking-wider text-muted-foreground">
              Recent chats
            </p>
            {recentChats.length === 0 ? (
              <p className="px-2 text-xs text-muted-foreground">No recent chats yet.</p>
            ) : (
              <ul className="space-y-1">
                {recentChats.map((chat) => {
                  const isActive = chat.id === activeSessionId;
                  return (
                    <li key={chat.id} className="group flex items-center gap-1">
                      <Link
                        className={cn(
                          "flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-2 text-xs transition-colors",
                          isActive
                            ? "bg-accent font-medium text-accent-foreground"
                            : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                        )}
                        href={`/s/${encodeURIComponent(chat.id)}`}
                        onClick={() => {
                          if (window.innerWidth < 768) setSidebarOpen(false);
                        }}
                      >
                        <MessageSquareIcon className="size-3.5 shrink-0" />
                        <span className="truncate">{chat.title}</span>
                      </Link>
                      <button
                        aria-label={`Delete ${chat.title}`}
                        className="rounded p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-destructive group-hover:opacity-100"
                        onClick={() => deleteRecentChat(chat.id)}
                        type="button"
                      >
                        <Trash2Icon className="size-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="space-y-1 border-t border-border/60 p-2">
            <Link
              className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              href="/dashboard"
            >
              <LayoutDashboardIcon className="size-4" />
              <span>Outreach Dashboard</span>
            </Link>
            <button
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              onClick={() => setSettingsOpen(true)}
              type="button"
            >
              <SettingsIcon className="size-4" />
              <span>Settings</span>
            </button>
            <div className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs">
              <span className="truncate text-muted-foreground" title={userEmail}>
                {userEmail}
              </span>
              <button
                aria-label="Sign out"
                className="shrink-0 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                onClick={() => void handleLogout()}
                title="Sign out"
                type="button"
              >
                <LogOutIcon className="size-3.5" />
              </button>
            </div>
          </div>
        </aside>
      ) : null}

      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        <ChatHeader
          canStartNewChat={activeSessionId !== undefined}
          isBusy={isBusy}
          isDark={isDark}
          onOpenSettings={() => setSettingsOpen(true)}
          onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
          onToggleTheme={toggleTheme}
        />

      {showConversationLayout ? (
        <Conversation
          className="min-h-0 flex-1"
          initial={sessionId === undefined ? undefined : false}
          resize={activeSessionId === undefined ? "smooth" : "instant"}
          scrollRestorationKey={
            isEmpty || activeSessionId === undefined
              ? undefined
              : `eve:web-chat-scroll:${activeSessionId}`
          }
        >
          <ConversationTopFade className="top-14" />
          <ConversationContent className="mx-auto w-full max-w-3xl gap-6 px-4 pt-20 pb-36 sm:px-6">
            {agent.messages.map((message) =>
              showPendingThinking &&
              isPendingAssistantShell &&
              message.id === lastMessage.id ? null : (
                <AgentMessage
                  canRespond={canRespond}
                  key={message.id}
                  message={message}
                  questionsFor={questionsFor}
                  view={agent.view}
                  onAnswers={async (answers) => {
                    setCancellationError(undefined);
                    await agent.respond(answers).catch((cause: unknown) => {
                      setCancellationError(
                        cause instanceof Error ? cause.message : "Unable to submit the answer.",
                      );
                    });
                  }}
                />
              ),
            )}
            {showPendingThinking ? <PendingActivity activity={now} /> : null}
            {errorMessage ? <ErrorMessage message={errorMessage} /> : null}
          </ConversationContent>
          <ConversationScrollButton />
        </Conversation>
      ) : null}

      <div
        className={cn(
          "mx-auto w-full px-4 sm:px-6",
          showConversationLayout
            ? "sticky bottom-0 z-20 max-w-3xl bg-gradient-to-t from-background via-background to-transparent pt-4 pb-4"
            : "flex max-w-2xl flex-1 flex-col items-center justify-center gap-7 pt-14 pb-[6vh]",
        )}
      >
        {showConversationLayout ? null : (
          <>
            <h1 className="text-center font-semibold text-4xl tracking-tight sm:text-5xl">
              {AGENT_NAME}
            </h1>
            <div className="grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2">
              {QUICK_PROMPTS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.title}
                    className="group flex items-start gap-3 rounded-xl border border-border/80 bg-card/60 p-3.5 text-left transition-all hover:border-foreground/30 hover:bg-accent/50 focus-visible:outline-2 focus-visible:outline-ring"
                    disabled={isResuming}
                    onClick={() => void sendQuickPrompt(item.prompt)}
                    type="button"
                  >
                    <div className="mt-0.5 rounded-lg border border-border bg-background p-1.5 text-muted-foreground group-hover:text-foreground">
                      <Icon className="size-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-medium text-sm text-foreground">{item.title}</div>
                      <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                        {item.description}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}
        <div className="w-full">{composer}</div>
      </div>
      </main>

      {settingsOpen ? (
        <div
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          role="dialog"
        >
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-5 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-semibold text-base">Settings</h2>
              <Button
                aria-label="Close settings"
                onClick={() => setSettingsOpen(false)}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <XIcon className="size-4" />
              </Button>
            </div>

            <div className="space-y-4 text-sm">
              <div className="flex items-center justify-between rounded-xl border border-border p-3">
                <div>
                  <div className="font-medium">Appearance</div>
                  <div className="text-xs text-muted-foreground">
                    Switch between light (white) and dark (black) mode
                  </div>
                </div>
                <Button onClick={toggleTheme} size="sm" type="button" variant="outline">
                  {isDark ? (
                    <>
                      <SunIcon className="size-4" />
                      <span>Light</span>
                    </>
                  ) : (
                    <>
                      <MoonIcon className="size-4" />
                      <span>Dark</span>
                    </>
                  )}
                </Button>
              </div>

              <div className="space-y-2.5 rounded-xl border border-border p-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-1.5 font-medium">
                      <ClockIcon className="size-4" />
                      <span>Outreach Schedules (EAT / Dar es Salaam)</span>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Runs automatically at the exact hour you choose
                    </div>
                  </div>
                  {savingSchedules ? (
                    <span className="text-[11px] text-muted-foreground">Saving…</span>
                  ) : null}
                </div>

                {schedules.length > 0 ? (
                  <ul className="space-y-1.5">
                    {schedules.map((s) => (
                      <li
                        key={s.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/60 px-2.5 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium">
                            {s.timeEat} EAT · {s.city} ({s.category})
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            Up to {s.maxBusinesses} businesses{s.lastRunDate ? ` · Last: ${s.lastRunDate}` : ""}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            aria-label="Run schedule now"
                            onClick={() => {
                              setSettingsOpen(false);
                              void sendQuickPrompt(
                                `Run outreach now for ${s.city} (${s.category}): find up to ${s.maxBusinesses} new businesses without websites (or with websites), contact them politely as eve offering a free preview website, and notify me.`,
                              );
                            }}
                            size="icon-sm"
                            title="Run now"
                            type="button"
                            variant="ghost"
                          >
                            <PlayIcon className="size-3.5" />
                          </Button>
                          <Button
                            onClick={() => toggleSchedule(s.id)}
                            size="sm"
                            type="button"
                            variant={s.enabled ? "secondary" : "outline"}
                          >
                            {s.enabled ? "On" : "Off"}
                          </Button>
                          <Button
                            aria-label="Delete schedule"
                            onClick={() => deleteSchedule(s.id)}
                            size="icon-sm"
                            type="button"
                            variant="ghost"
                          >
                            <Trash2Icon className="size-3.5 text-destructive" />
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : null}

                <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-4">
                  <select
                    aria-label="Schedule hour EAT"
                    className="rounded-lg border border-input bg-background px-2 py-1.5 text-xs"
                    onChange={(e) => setNewSchedHour(e.target.value)}
                    value={newSchedHour}
                  >
                    {Array.from({ length: 24 }, (_, h) => {
                      const hh = String(h).padStart(2, "0");
                      return (
                        <option key={hh} value={hh}>
                          {hh}:00 EAT
                        </option>
                      );
                    })}
                  </select>
                  <input
                    aria-label="City"
                    className="rounded-lg border border-input bg-background px-2 py-1.5 text-xs"
                    onChange={(e) => setNewSchedCity(e.target.value)}
                    placeholder="City"
                    type="text"
                    value={newSchedCity}
                  />
                  <select
                    aria-label="Category"
                    className="rounded-lg border border-input bg-background px-2 py-1.5 text-xs"
                    onChange={(e) => setNewSchedCategory(e.target.value)}
                    value={newSchedCategory}
                  >
                    <option value="restaurant">Restaurants</option>
                    <option value="hotel">Hotels</option>
                    <option value="cafe">Cafes</option>
                    <option value="shop">Shops</option>
                    <option value="all">All</option>
                  </select>
                  <div className="flex gap-1">
                    <input
                      aria-label="Max businesses"
                      className="w-12 rounded-lg border border-input bg-background px-2 py-1.5 text-xs"
                      max={10}
                      min={1}
                      onChange={(e) => setNewSchedCount(Number(e.target.value) || 3)}
                      type="number"
                      value={newSchedCount}
                    />
                    <Button className="flex-1" onClick={addSchedule} size="sm" type="button">
                      Add
                    </Button>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-border p-3">
                <div>
                  <div className="font-medium">Recent Chats</div>
                  <div className="text-xs text-muted-foreground">
                    {recentChats.length} saved in this browser
                  </div>
                </div>
                <Button
                  disabled={recentChats.length === 0}
                  onClick={clearAllChats}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Clear all
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ComposerAction({
  hasInputText,
  canCancel,
  isResuming,
  onCancel,
}: {
  readonly hasInputText: boolean;
  readonly canCancel: boolean;
  readonly isResuming: boolean;
  readonly onCancel: () => void;
}) {
  const attachments = usePromptInputAttachments();
  const canSubmit = hasInputText || attachments.files.length > 0;

  if (!canCancel || canSubmit) {
    return <PromptInputSubmit disabled={isResuming} />;
  }

  return (
    <PromptInputButton
      aria-label="Stop"
      className="absolute right-2.5 bottom-2.5"
      onClick={onCancel}
      variant="outline"
    >
      <SquareIcon className="size-3 fill-current" />
    </PromptInputButton>
  );
}

function ErrorMessage({ message }: { readonly message: string }) {
  return (
    <Message className="max-w-full" from="assistant">
      <MessageContent>
        <div
          className="flex w-full items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm"
          role="alert"
        >
          <AlertCircleIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
          <div>
            <p className="font-medium">Request failed</p>
            <p className="mt-0.5 text-muted-foreground">{message}</p>
          </div>
        </div>
      </MessageContent>
    </Message>
  );
}

function ChatHeader({
  canStartNewChat,
  isBusy,
  isDark,
  onToggleSidebar,
  onToggleTheme,
  onOpenSettings,
}: {
  readonly canStartNewChat: boolean;
  readonly isBusy: boolean;
  readonly isDark: boolean;
  readonly onToggleSidebar: () => void;
  readonly onToggleTheme: () => void;
  readonly onOpenSettings: () => void;
}) {
  return (
    <header className="sticky top-0 z-20 h-14 shrink-0 border-b border-border/50 bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-full w-full max-w-4xl items-center justify-between px-4 sm:px-6">
        <div className="flex items-center gap-2">
          <Button
            aria-label="Toggle recent chats sidebar"
            onClick={onToggleSidebar}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            <PanelLeftIcon className="size-4" />
          </Button>
          <Link
            className="flex items-center gap-2 font-semibold text-sm tracking-tight hover:opacity-80"
            href="/"
          >
            <EveLogo className="size-7 shrink-0" />
            <span>{AGENT_NAME}</span>
          </Link>
          {isBusy ? (
            <span className="size-2 animate-pulse rounded-full bg-amber-500" title="Working" />
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
            onClick={onToggleTheme}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            {isDark ? <SunIcon className="size-4" /> : <MoonIcon className="size-4" />}
          </Button>
          <Button
            aria-label="Open settings"
            onClick={onOpenSettings}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            <SettingsIcon className="size-4" />
          </Button>
          <Button asChild size="sm" variant="ghost">
            <Link aria-label="Open outreach dashboard" href="/dashboard">
              <LayoutDashboardIcon className="size-4" />
              <span className="hidden text-xs sm:inline">Dashboard</span>
            </Link>
          </Button>
          {canStartNewChat ? (
            <Button
              aria-label="Start a new chat"
              onClick={() => window.location.assign("/s")}
              size="sm"
              type="button"
              variant="outline"
            >
              <PlusIcon className="size-4" />
              <span className="hidden text-xs sm:inline">New chat</span>
            </Button>
          ) : null}
        </div>
      </div>
    </header>
  );
}

function PendingActivity({ activity }: { readonly activity: Activity }) {
  return (
    <Message aria-live="polite" from="assistant">
      <MessageContent>
        <Trace>
          <TraceLine status="running">
            <TraceIcon>
              <BrainIcon />
            </TraceIcon>
            <TraceTitle>{activityLabel(activity)}</TraceTitle>
          </TraceLine>
        </Trace>
      </MessageContent>
    </Message>
  );
}

function activityLabel(activity: Activity): string {
  switch (activity.kind) {
    case "calling":
      return activity.names.join(", ");
    case "waiting-on-tasks":
      return `Waiting on ${activity.tasks.map((task) => task.name).join(", ")}`;
    case "compacting":
      return "Compacting the conversation";
    default:
      return "Thinking";
  }
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unable to cancel the response.";
}
