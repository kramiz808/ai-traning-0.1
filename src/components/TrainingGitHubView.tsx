import { useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  GitBranch,
  GitCommitHorizontal,
  Loader2,
  MessageSquare,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
} from 'lucide-react';
import type { ProjectFile, TrainingDashboardState } from '../types';

interface TrainingGitHubViewProps {
  state: TrainingDashboardState;
  isTriggeringTrain: boolean;
  onTrainNow: (moduleId?: string) => void;
  onUpdateSchedule: (enabled: boolean, intervalHours: 24 | 6 | 1) => void;
  onOpenFileInWorkspace: (path: string) => void;
  onExportBundle: () => void;
  onImportGitHubRepo: (repo: string) => Promise<void>;
}

interface GitHubRepoStatus {
  repo: string;
  checkedAt: string;
  latestCommits: Array<{
    sha: string;
    message: string;
    date: string;
    author: string;
    url: string;
  }>;
  workflowRuns: Array<{
    id: number;
    name: string;
    status: string;
    conclusion: string | null;
    created_at: string;
    html_url: string;
  }>;
  repoFiles?: Array<{
    path: string;
    size: number;
  }>;
}

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
}

function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'Not scheduled';
  const diffMs = Date.parse(iso) - Date.now();
  if (diffMs <= 0) return 'Due now';
  const totalMinutes = Math.floor(diffMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) return `in ${hours}h ${minutes}m`;
  return `in ${minutes}m`;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function extractExportedSymbols(file: ProjectFile | undefined): string[] {
  if (!file) return [];
  const matches = Array.from(
    file.content.matchAll(
      /export\s+(?:async\s+)?(?:function|const|class|interface|type)\s+([A-Za-z0-9_]+)/g
    )
  );
  return matches.map((m) => m[1]);
}

export function TrainingGitHubView({
  state,
  isTriggeringTrain,
  onTrainNow,
  onUpdateSchedule,
  onOpenFileInWorkspace,
  onExportBundle,
  onImportGitHubRepo,
}: TrainingGitHubViewProps) {
  const trainingBusy = isTriggeringTrain || state.isTrainingNow;
  const clampedPercent = Math.max(0, Math.min(100, state.trainingPercent));

  const learnedSectionRef = useRef<HTMLElement | null>(null);
  const [showLearnedPanel, setShowLearnedPanel] = useState(true);

  const [repoInput, setRepoInput] = useState<string>(() => {
    try {
      return localStorage.getItem('raj_github_repo') ?? '';
    } catch {
      return '';
    }
  });
  const [isCheckingRepo, setIsCheckingRepo] = useState(false);
  const [isImportingRepo, setIsImportingRepo] = useState(false);
  const [repoStatus, setRepoStatus] = useState<GitHubRepoStatus | null>(null);
  const [repoError, setRepoError] = useState<string | null>(null);

  const [chatInput, setChatInput] = useState('');
  const [chatHistory, setChatHistory] = useState<ChatTurn[]>([]);
  const [isChatLoading, setIsChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const learnedModules = state.curriculum.filter(
    (m) => m.status === 'mastered' || m.score > 0
  );

  const handleJumpToLearned = () => {
    setShowLearnedPanel(true);
    learnedSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleCheckGitHubRepo = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const target = repoInput.trim();
    if (!target) return;
    setIsCheckingRepo(true);
    setRepoError(null);
    try {
      localStorage.setItem('raj_github_repo', target);
    } catch {
      // ignore
    }
    try {
      const res = await fetch(
        `/api/github/status?repo=${encodeURIComponent(target)}`
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not inspect GitHub repository');
      }
      setRepoStatus(data as GitHubRepoStatus);
    } catch (err: unknown) {
      setRepoStatus(null);
      setRepoError(
        err instanceof Error ? err.message : 'GitHub lookup failed'
      );
    } finally {
      setIsCheckingRepo(false);
    }
  };

  const sendChatTest = async (customText?: string) => {
    const text = (customText ?? chatInput).trim();
    if (!text || isChatLoading) return;

    const userTurn: ChatTurn = {
      id: `user-${Date.now()}`,
      role: 'user',
      text,
      timestamp: new Date().toISOString(),
    };

    const nextHistory = [...chatHistory, userTurn];
    setChatHistory(nextHistory);
    if (!customText) setChatInput('');
    setIsChatLoading(true);
    setChatError(null);

    try {
      const res = await fetch('/api/engine/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          history: chatHistory.map((h) => ({ role: h.role, text: h.text })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'RAJ AI failed to reply');
      }
      const aiTurn: ChatTurn = {
        id: `ai-${Date.now()}`,
        role: 'assistant',
        text: data.reply as string,
        timestamp: (data.respondedAt as string) || new Date().toISOString(),
      };
      setChatHistory([...nextHistory, aiTurn]);
    } catch (err: unknown) {
      setChatError(
        err instanceof Error ? err.message : 'Unable to reach RAJ AI chat'
      );
    } finally {
      setIsChatLoading(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50">
      <div className="max-w-6xl mx-auto px-6 py-8 space-y-6">
        {/* Progress & Autonomous Control Header */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5 font-mono text-slate-700 font-medium">
                  <GitBranch className="w-3.5 h-3.5 text-slate-500" />
                  <span>
                    {state.repoName} / {state.branch}
                  </span>
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {state.currentVersion}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {state.masteredCount} of {state.totalModules} modules mastered
                </span>
              </div>

              <h1 className="font-display text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
                Autonomous Training Progress
              </h1>
              <p className="text-sm text-slate-600 max-w-2xl">
                RAJ AI Core evaluates its repository daily, synthesizes missing modules and tests, repairs sandbox errors automatically, and promotes verified commits.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={handleJumpToLearned}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>What It Learned ({learnedModules.length})</span>
              </button>
              <button
                type="button"
                onClick={onExportBundle}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export GitHub Bundle</span>
              </button>
              <button
                type="button"
                onClick={() => onTrainNow()}
                disabled={trainingBusy}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {trainingBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>
                  {trainingBusy
                    ? state.activeModuleTitle
                      ? `Training ${state.activeModuleTitle}`
                      : 'Training Cycle Running'
                    : 'Train Cycle Now'}
                </span>
              </button>
            </div>
          </div>

          {/* Real Training Percentage Bar */}
          <div className="mt-6 pt-6 border-t border-slate-100">
            <div className="flex items-baseline justify-between gap-4 mb-2.5">
              <div className="flex items-baseline gap-3">
                <span className="font-display text-4xl font-bold text-slate-900 tabular-nums">
                  {clampedPercent.toFixed(1)}%
                </span>
                <span className="text-xs font-medium text-slate-500">
                  Verified Repository Mastery
                </span>
              </div>
              <div className="text-xs text-slate-600 tabular-nums">
                Latest Sandbox Score:{' '}
                <span className="font-mono font-semibold text-slate-900">
                  {state.latestRun ? `${state.latestRun.score}/100` : '--'}
                </span>
              </div>
            </div>

            <div
              className="w-full h-3 bg-slate-100 rounded-full overflow-hidden"
              role="progressbar"
              aria-valuenow={Math.round(clampedPercent)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Overall training completion percentage"
            >
              <div
                className="h-full bg-blue-600 transition-all duration-300"
                style={{ width: `${clampedPercent}%` }}
              />
            </div>

            {state.lastError && (
              <div className="mt-4 px-3 py-2 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2 text-xs text-red-700">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{state.lastError}</span>
              </div>
            )}
          </div>

          {/* Autonomous Daily Schedule Controls */}
          <div className="mt-6 pt-5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
              <div className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                <Clock className="w-3.5 h-3.5 text-slate-500" />
                <span>
                  Auto-Schedule:{' '}
                  {state.schedule.enabled ? 'Active' : 'Paused'}
                </span>
              </div>
              <span aria-hidden="true" className="text-slate-300">
                |
              </span>
              <span className="tabular-nums">
                Last run: {formatShortDate(state.schedule.lastRunAt)}
              </span>
              <span aria-hidden="true" className="text-slate-300">
                |
              </span>
              <span className="tabular-nums">
                Next automatic cycle:{' '}
                <strong className="font-medium text-slate-900">
                  {state.schedule.enabled
                    ? formatRelativeTime(state.schedule.nextRunAt)
                    : 'Paused'}
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {([24, 6, 1] as const).map((hours) => (
                  <button
                    key={hours}
                    type="button"
                    onClick={() => onUpdateSchedule(true, hours)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      state.schedule.intervalHours === hours &&
                      state.schedule.enabled
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {hours === 24 ? 'Daily (24h)' : `Every ${hours}h`}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSchedule(
                    !state.schedule.enabled,
                    state.schedule.intervalHours
                  )
                }
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
              >
                {state.schedule.enabled ? 'Pause Auto' : 'Resume Auto'}
              </button>
            </div>
          </div>
        </section>

        {/* Two-Column Interactive Strip: Learned Skills + Say Hi Test Space */}
        <div className="grid grid-cols-1 xl:grid-cols-[1.2fr_1fr] gap-6 items-stretch">
          {/* What RAJ AI Has Learned So Far */}
          <section
            ref={learnedSectionRef}
            className="bg-white border border-slate-200 rounded-xl flex flex-col"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  What RAJ AI Has Learned So Far
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Verified modules, exported functions, and passing tests mastered by the engine
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLearnedPanel((prev) => !prev)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/70 rounded-lg whitespace-nowrap shrink-0"
              >
                {showLearnedPanel ? 'Collapse' : 'Show Learned'}
              </button>
            </div>

            {showLearnedPanel && (
              <div className="divide-y divide-slate-200 flex-1">
                {learnedModules.length === 0 ? (
                  <div className="p-6 text-xs text-slate-500">
                    No modules mastered yet. Click Train Cycle Now to start learning.
                  </div>
                ) : (
                  learnedModules.map((mod) => {
                    const file = state.files.find(
                      (f) => f.path === mod.targetPath
                    );
                    const exportsList = extractExportedSymbols(file);
                    return (
                      <div key={mod.id} className="p-4 space-y-2">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2 min-w-0">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span className="text-xs font-semibold text-slate-900 truncate">
                              {mod.title}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => onOpenFileInWorkspace(mod.targetPath)}
                            className="font-mono text-[11px] text-blue-600 hover:underline whitespace-nowrap shrink-0"
                          >
                            {mod.targetPath}
                          </button>
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          {mod.objective}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 tabular-nums">
                          <span>Score {mod.score}/100</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {exportsList.length > 0
                              ? `Learned APIs: ${exportsList.join(', ')}`
                              : 'Module verified'}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </section>

          {/* Interactive Test Space: Say Hi & Verify Reply */}
          <section className="bg-white border border-slate-200 rounded-xl flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 min-w-0">
                <MessageSquare className="w-4 h-4 text-blue-600 shrink-0" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Test RAJ AI Reply Space
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Send &ldquo;hi&rdquo; or ask what it has learned to verify live responses
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void sendChatTest('hi')}
                disabled={isChatLoading}
                className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
              >
                Say Hi
              </button>
            </div>

            <div className="flex-1 p-4 space-y-3 min-h-[220px] max-h-[340px] overflow-y-auto bg-slate-50/60">
              {chatHistory.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center py-8 px-4">
                  <p className="text-xs text-slate-500 max-w-xs">
                    Type &ldquo;hi&rdquo; below or click the <strong>Say Hi</strong> button to test whether RAJ AI responds live.
                  </p>
                </div>
              ) : (
                chatHistory.map((turn) => (
                  <div
                    key={turn.id}
                    className={`flex flex-col ${
                      turn.role === 'user' ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                        turn.role === 'user'
                          ? 'bg-blue-600 text-white'
                          : 'bg-white border border-slate-200 text-slate-800'
                      }`}
                    >
                      {turn.text}
                    </div>
                    <span className="mt-1 text-[10px] text-slate-400 tabular-nums">
                      {turn.role === 'user' ? 'You' : 'RAJ AI'} ·{' '}
                      {formatShortDate(turn.timestamp)}
                    </span>
                  </div>
                ))
              )}

              {isChatLoading && (
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>RAJ AI is replying...</span>
                </div>
              )}

              {chatError && (
                <div className="px-3 py-2 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2 text-xs text-red-700">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{chatError}</span>
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendChatTest();
              }}
              className="p-3 border-t border-slate-200 bg-white flex items-center gap-2"
            >
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Type 'hi' or ask RAJ AI anything..."
                className="flex-1 px-3 py-2 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
              />
              <button
                type="submit"
                disabled={isChatLoading || !chatInput.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send</span>
              </button>
            </form>
          </section>
        </div>

        {/* Live GitHub Repository Activity Checker */}
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Check Your Live GitHub Repository
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Enter your public GitHub repository (owner/repo or URL) to verify live commits and GitHub Actions workflow runs directly from here.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onOpenFileInWorkspace('.github/workflows/raj-daily-train.yml')
              }
              className="text-xs font-medium text-blue-600 hover:underline whitespace-nowrap shrink-0"
            >
              View Daily GitHub Action YAML
            </button>
          </div>

          <form
            onSubmit={(e) => void handleCheckGitHubRepo(e)}
            className="mt-4 flex flex-col sm:flex-row gap-3"
          >
            <input
              type="text"
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
              placeholder="e.g. kaleemasagar/RAJ-AI or https://github.com/username/repo"
              className="flex-1 px-3 py-2 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
            />
            <button
              type="submit"
              disabled={isCheckingRepo || !repoInput.trim()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
            >
              {isCheckingRepo ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{isCheckingRepo ? 'Checking...' : 'Check GitHub'}</span>
            </button>
          </form>

          {repoError && (
            <div className="mt-3 px-3 py-2 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{repoError}</span>
            </div>
          )}

          {repoStatus && (
            <div className="mt-4 pt-4 border-t border-slate-100 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-600 tabular-nums">
                  Found <strong className="text-slate-900">{repoStatus.repoFiles?.length ?? 0}</strong> files in{' '}
                  <span className="font-mono font-medium text-slate-900">{repoStatus.repo}</span>
                </div>
                <button
                  type="button"
                  disabled={isImportingRepo}
                  onClick={async () => {
                    setIsImportingRepo(true);
                    setRepoError(null);
                    try {
                      await onImportGitHubRepo(repoStatus.repo);
                    } catch (err: unknown) {
                      setRepoError(
                        err instanceof Error ? err.message : 'Failed to load GitHub files'
                      );
                    } finally {
                      setIsImportingRepo(false);
                    }
                  }}
                  className="inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg whitespace-nowrap shrink-0"
                >
                  {isImportingRepo ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isImportingRepo
                      ? 'Loading & Checking Files...'
                      : 'Load & Check Files in Sandbox'}
                  </span>
                </button>
              </div>

              {repoStatus.repoFiles && repoStatus.repoFiles.length > 0 && (
                <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/70">
                  <div className="text-xs font-semibold text-slate-800 mb-2">
                    Files Detected in GitHub Repository
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 max-h-28 overflow-y-auto text-[11px] font-mono text-slate-700">
                    {repoStatus.repoFiles.map((f) => (
                      <span key={f.path}>{f.path}</span>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <div className="text-xs font-semibold text-slate-800 mb-2">
                    GitHub Actions Workflow Runs · {repoStatus.repo}
                  </div>
                  {repoStatus.workflowRuns.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No GitHub Actions runs found yet. Add{' '}
                      <span className="font-mono">.github/workflows/raj-daily-train.yml</span>{' '}
                      to your repo to run daily checks automatically on GitHub.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                      {repoStatus.workflowRuns.map((run) => (
                        <div
                          key={run.id}
                          className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <a
                              href={run.html_url}
                              target="_blank"
                              rel="noreferrer"
                              className="font-medium text-slate-900 hover:underline inline-flex items-center gap-1 truncate"
                            >
                              <span className="truncate">{run.name}</span>
                              <ExternalLink className="w-3 h-3 shrink-0 text-slate-400" />
                            </a>
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              {formatShortDate(run.created_at)}
                            </div>
                          </div>
                          <span
                            className={`text-xs font-medium shrink-0 ${
                              run.status === 'in_progress' || run.status === 'queued'
                                ? 'text-blue-700'
                                : run.conclusion === 'success'
                                ? 'text-emerald-700'
                                : 'text-red-700'
                            }`}
                          >
                            {run.status === 'completed'
                              ? run.conclusion ?? 'completed'
                              : run.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="text-xs font-semibold text-slate-800 mb-2">
                    Latest Commits on GitHub
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {repoStatus.latestCommits.map((c) => (
                      <div
                        key={c.sha}
                        className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <a
                            href={c.url}
                            target="_blank"
                            rel="noreferrer"
                            className="font-medium text-slate-900 hover:underline truncate block"
                          >
                            {c.message}
                          </a>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            <span className="font-mono">{c.sha}</span> ·{' '}
                            {c.author} · {formatShortDate(c.date)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Two-Column Matrix: Curriculum Modules & GitHub Commits */}
        <div className="grid grid-cols-1 xl:grid-cols-[1.35fr_1fr] gap-6 items-start">
          {/* Left: Curriculum Mastery Matrix */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Training Curriculum & Module Mastery
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Verified modules across the RAJ-AI repository with licensed datasets
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {state.masteredCount}/{state.totalModules}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-4">Module</th>
                    <th className="py-2.5 px-4">License</th>
                    <th className="py-2.5 px-4 text-right">Score</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {state.curriculum.map((mod) => {
                    const fileExists = state.files.some(
                      (f) => f.path === mod.targetPath
                    );
                    return (
                      <tr key={mod.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">
                            {mod.title}
                          </div>
                          {fileExists ? (
                            <button
                              type="button"
                              onClick={() => onOpenFileInWorkspace(mod.targetPath)}
                              className="font-mono text-[11px] text-blue-600 hover:underline mt-0.5"
                            >
                              {mod.targetPath}
                            </button>
                          ) : (
                            <div className="font-mono text-[11px] text-slate-400 mt-0.5">
                              {mod.targetPath}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                          {mod.license}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {mod.score}%
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {mod.status === 'mastered' ? (
                            <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Mastered</span>
                            </span>
                          ) : mod.status === 'needs_refinement' ? (
                            <span className="inline-flex items-center gap-1.5 text-amber-700 font-medium">
                              <AlertCircle className="w-3.5 h-3.5" />
                              <span>Retry</span>
                            </span>
                          ) : (
                            <span className="text-slate-500">Queued</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={trainingBusy}
                            onClick={() => onTrainNow(mod.id)}
                            className="px-2.5 py-1 text-xs font-medium text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/70 disabled:opacity-50 rounded-md transition-colors"
                          >
                            {mod.status === 'mastered' ? 'Refine' : 'Train'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Right: GitHub Commit & Promotion Feed */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Autonomous Training Commit Log
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Evaluated commits and automatic rollbacks on {state.repoName}
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {state.commits.length} commits
              </span>
            </div>

            <div className="divide-y divide-slate-200 max-h-[540px] overflow-y-auto">
              {state.commits.map((commit) => (
                <div key={commit.id} className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-slate-900">
                      <GitCommitHorizontal className="w-3.5 h-3.5 text-slate-400" />
                      <span>{commit.sha}</span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className="text-slate-500 font-normal">
                        {commit.version}
                      </span>
                    </span>

                    {commit.outcome === 'promoted' ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Promoted</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Rolled Back</span>
                      </span>
                    )}
                  </div>

                  <p className="text-xs font-medium text-slate-800 leading-relaxed">
                    {commit.message}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 tabular-nums">
                    <span>
                      Score {commit.scoreBefore} → {commit.scoreAfter}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Training {commit.trainingPercentAfter.toFixed(1)}%</span>
                    {commit.repairAttempts > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{commit.repairAttempts} auto-fix</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{formatShortDate(commit.createdAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
