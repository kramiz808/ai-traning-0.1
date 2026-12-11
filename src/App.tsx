import { useEffect, useState, useCallback } from 'react';
import { TopBar, type NavTab } from './components/TopBar';
import { TrainingGitHubView } from './components/TrainingGitHubView';
import { WorkspaceView } from './components/WorkspaceView';
import { AgentsView } from './components/AgentsView';
import { BenchmarksView } from './components/BenchmarksView';
import { ArchitectureView } from './components/ArchitectureView';
import {
  INITIAL_PROJECT_FILES,
  INITIAL_RELEASE_VERSION,
} from './data/initialProject';
import type {
  AgentTraceStep,
  EngineFixResponse,
  EngineGenerateResponse,
  GeneratedFileChange,
  ProjectFile,
  ReleaseVersion,
  SandboxRunResult,
  TrainingDashboardState,
} from './types';

function detectLanguage(path: string): ProjectFile['language'] {
  if (path.endsWith('.json')) return 'json';
  if (path.endsWith('.md')) return 'markdown';
  if (path.endsWith('.js') || path.endsWith('.jsx') || path.endsWith('.mjs')) {
    return 'javascript';
  }
  return 'typescript';
}

function mergeChangesIntoFiles(
  currentFiles: ProjectFile[],
  changes: GeneratedFileChange[]
): ProjectFile[] {
  const now = new Date().toISOString();
  const map = new Map<string, ProjectFile>();
  for (const f of currentFiles) {
    map.set(f.path, f);
  }
  for (const chg of changes) {
    const cleanPath = chg.path.replace(/^\/+/, '').replace(/^\.\//, '');
    map.set(cleanPath, {
      path: cleanPath,
      content: chg.content,
      language: detectLanguage(cleanPath),
      updatedAt: now,
    });
  }
  return Array.from(map.values());
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('training');

  const [trainingState, setTrainingState] =
    useState<TrainingDashboardState | null>(null);
  const [isTriggeringTrain, setIsTriggeringTrain] = useState(false);

  const [files, setFiles] = useState<ProjectFile[]>(INITIAL_PROJECT_FILES);
  const [releases, setReleases] = useState<ReleaseVersion[]>([
    INITIAL_RELEASE_VERSION,
  ]);
  const [activeReleaseId, setActiveReleaseId] = useState<string>(
    INITIAL_RELEASE_VERSION.id
  );
  const [selectedPath, setSelectedPath] = useState<string>(
    INITIAL_PROJECT_FILES[0]?.path ?? 'core/planner.ts'
  );
  const [instruction, setInstruction] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [pendingGeneration, setPendingGeneration] =
    useState<EngineGenerateResponse | null>(null);

  const [sandboxResult, setSandboxResult] = useState<SandboxRunResult | null>(
    null
  );
  const [isRunningSandbox, setIsRunningSandbox] = useState(false);

  const [isSuggestingFix, setIsSuggestingFix] = useState(false);
  const [pendingFix, setPendingFix] = useState<EngineFixResponse | null>(null);

  const [agentTraces, setAgentTraces] = useState<AgentTraceStep[]>([]);
  const [lastPlan, setLastPlan] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  const applyServerState = useCallback((next: TrainingDashboardState) => {
    setTrainingState(next);
    if (Array.isArray(next.files) && next.files.length > 0) {
      setFiles(next.files);
    }
    if (Array.isArray(next.releases) && next.releases.length > 0) {
      setReleases(next.releases);
      const matching = next.releases.find(
        (r) => r.version === next.currentVersion
      );
      if (matching) {
        setActiveReleaseId(matching.id);
      }
    }
    if (Array.isArray(next.latestTrace) && next.latestTrace.length > 0) {
      setAgentTraces(next.latestTrace);
    }
    if (next.latestPlan) {
      setLastPlan(next.latestPlan);
    }
    if (next.latestRun) {
      setSandboxResult(next.latestRun);
    }
  }, []);

  const fetchTrainingState = useCallback(async () => {
    try {
      const res = await fetch('/api/training/state');
      if (!res.ok) return;
      const data = (await res.json()) as TrainingDashboardState;
      applyServerState(data);
    } catch {
      // ignore background poll transient errors
    }
  }, [applyServerState]);

  useEffect(() => {
    void fetchTrainingState();
  }, [fetchTrainingState]);

  useEffect(() => {
    const delay = trainingState?.isTrainingNow || isTriggeringTrain ? 3000 : 15000;
    const timer = setInterval(() => {
      void fetchTrainingState();
    }, delay);
    return () => clearInterval(timer);
  }, [fetchTrainingState, trainingState?.isTrainingNow, isTriggeringTrain]);

  const executeSandbox = useCallback(
    async (
      targetFiles: ProjectFile[],
      recordReleaseLabel?: string,
      entryPath?: string
    ): Promise<SandboxRunResult | null> => {
      setIsRunningSandbox(true);
      setApiError(null);
      try {
        const res = await fetch('/api/sandbox/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            files: targetFiles,
            entryPath: entryPath ?? selectedPath,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Sandbox execution failed');
        }
        const result = data as SandboxRunResult;
        setSandboxResult(result);

        const syncRes = await fetch('/api/training/sync-files', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            files: targetFiles,
            releaseLabel: recordReleaseLabel,
            runResult: result,
          }),
        });
        if (syncRes.ok) {
          const updatedState = (await syncRes.json()) as TrainingDashboardState;
          applyServerState(updatedState);
        }

        return result;
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : 'Unable to reach sandbox runner';
        setApiError(message);
        return null;
      } finally {
        setIsRunningSandbox(false);
      }
    },
    [applyServerState, selectedPath]
  );

  const handleTrainNow = async (moduleId?: string) => {
    setIsTriggeringTrain(true);
    setApiError(null);
    try {
      const res = await fetch('/api/training/run-now', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(moduleId ? { moduleId } : {}),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.state) applyServerState(data.state as TrainingDashboardState);
        throw new Error(data.error || 'Autonomous training cycle failed');
      }
      applyServerState(data as TrainingDashboardState);
    } catch (err: unknown) {
      setApiError(
        err instanceof Error ? err.message : 'Autonomous training failed'
      );
    } finally {
      setIsTriggeringTrain(false);
    }
  };

  const handleUpdateSchedule = async (
    enabled: boolean,
    intervalHours: 24 | 6 | 1
  ) => {
    try {
      const res = await fetch('/api/training/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled, intervalHours }),
      });
      if (!res.ok) return;
      const updated = (await res.json()) as TrainingDashboardState;
      applyServerState(updated);
    } catch {
      // ignore
    }
  };

  const handleExportBundle = () => {
    window.location.assign('/api/github/export');
  };

  const handleImportGitHubRepo = async (repo: string) => {
    const res = await fetch('/api/github/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repo }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to import GitHub repository');
    }
    const nextState = data.state as TrainingDashboardState;
    applyServerState(nextState);
    if (nextState.files.length > 0) {
      setSelectedPath(nextState.files[0].path);
    }
    setActiveTab('workspace');
  };

  const handleUpdateFileContent = (path: string, content: string) => {
    const now = new Date().toISOString();
    setFiles((prev) =>
      prev.map((f) => (f.path === path ? { ...f, content, updatedAt: now } : f))
    );
  };

  const handleCreateFile = (path: string) => {
    const clean = path.replace(/^\/+/, '').replace(/^\.\//, '');
    if (!clean) return;
    if (files.some((f) => f.path === clean)) {
      setSelectedPath(clean);
      return;
    }
    const newFile: ProjectFile = {
      path: clean,
      content: `// ${clean}\nexport {};\n`,
      language: detectLanguage(clean),
      updatedAt: new Date().toISOString(),
    };
    setFiles((prev) => [...prev, newFile]);
    setSelectedPath(clean);
  };

  const handleDeleteFile = (path: string) => {
    setFiles((prev) => {
      const next = prev.filter((f) => f.path !== path);
      if (selectedPath === path && next.length > 0) {
        setSelectedPath(next[0].path);
      }
      return next;
    });
  };

  const handleResetWorkspace = () => {
    setFiles(INITIAL_PROJECT_FILES);
    setSelectedPath(INITIAL_PROJECT_FILES[0].path);
    setPendingGeneration(null);
    setPendingFix(null);
    setApiError(null);
    void executeSandbox(INITIAL_PROJECT_FILES);
  };

  const handleGenerate = async () => {
    if (!instruction.trim()) return;
    setIsGenerating(true);
    setApiError(null);
    setPendingFix(null);
    try {
      const res = await fetch('/api/engine/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instruction, files }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Code generation request failed');
      }
      const generated = data as EngineGenerateResponse;
      setPendingGeneration(generated);
      setAgentTraces(generated.agentTrace ?? []);
      setLastPlan(generated.plan ?? null);
    } catch (err: unknown) {
      setApiError(
        err instanceof Error ? err.message : 'Code generation failed'
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleApplyGeneration = async () => {
    if (!pendingGeneration) return;
    const updatedFiles = mergeChangesIntoFiles(
      files,
      pendingGeneration.changes
    );
    setFiles(updatedFiles);
    if (pendingGeneration.changes[0]) {
      setSelectedPath(
        pendingGeneration.changes[0].path
          .replace(/^\/+/, '')
          .replace(/^\.\//, '')
      );
    }
    const label = instruction.trim().slice(0, 72) || 'AI Code Generation';
    setPendingGeneration(null);
    await executeSandbox(updatedFiles, label);
  };

  const handleSuggestFix = async () => {
    if (!sandboxResult || sandboxResult.diagnostics.length === 0) return;
    setIsSuggestingFix(true);
    setApiError(null);
    try {
      const res = await fetch('/api/engine/fix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instruction,
          files,
          diagnostics: sandboxResult.diagnostics,
          logs: sandboxResult.logs,
          testResults: sandboxResult.testResults,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Automated fix suggestion failed');
      }
      const fix = data as EngineFixResponse;
      setPendingFix(fix);
      if (Array.isArray(fix.agentTrace) && fix.agentTrace.length > 0) {
        setAgentTraces((prev) => [...prev, ...fix.agentTrace]);
      }
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : 'Suggest fix failed');
    } finally {
      setIsSuggestingFix(false);
    }
  };

  const handleApplyFix = async () => {
    if (!pendingFix) return;
    const patchedFiles = mergeChangesIntoFiles(files, pendingFix.fixes);
    setFiles(patchedFiles);
    if (pendingFix.fixes[0]) {
      setSelectedPath(
        pendingFix.fixes[0].path.replace(/^\/+/, '').replace(/^\.\//, '')
      );
    }
    const label = `Fix: ${pendingFix.affectedFile}`;
    setPendingFix(null);
    await executeSandbox(patchedFiles, label);
  };

  const handleInjectBugDemo = async () => {
    const targetPath = 'benchmark/evaluator.ts';
    const hasEvaluator = files.some((f) => f.path === targetPath);
    if (!hasEvaluator) return;

    const brokenContent = `export interface BenchmarkInput {
  compiledOk: boolean;
  runtimeOk: boolean;
  passedTests: number;
  totalTests: number;
}

export function evaluateReleaseScore(input: BenchmarkInput): number {
  if (!input.compiledOk) return 0;
  // Intentional defect for sandbox error detection demo: missing compile points
  const compilePts = 0;
  const runtimePts = input.runtimeOk ? 25 : 0;
  const testPts =
    input.totalTests > 0
      ? Math.round((input.passedTests / input.totalTests) * 50)
      : 0;
  return Math.max(0, Math.min(100, compilePts + runtimePts + testPts));
}

export function shouldAllowPromotion(nextScore: number, previousStableScore: number): boolean {
  return nextScore >= previousStableScore && nextScore >= 70;
}
`;
    const now = new Date().toISOString();
    const brokenFiles = files.map((f) =>
      f.path === targetPath ? { ...f, content: brokenContent, updatedAt: now } : f
    );
    setFiles(brokenFiles);
    setSelectedPath(targetPath);
    setPendingFix(null);
    await executeSandbox(brokenFiles);
  };

  const handleSnapshotRelease = () => {
    if (!sandboxResult) return;
    const label =
      instruction.trim().slice(0, 72) || 'Manual Workspace Snapshot';
    void executeSandbox(files, label);
  };

  const handleRollbackToRelease = async (releaseId: string) => {
    try {
      const res = await fetch('/api/training/rollback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ releaseId }),
      });
      if (!res.ok) return;
      const updated = (await res.json()) as TrainingDashboardState;
      applyServerState(updated);
      setPendingGeneration(null);
      setPendingFix(null);
      setActiveTab('workspace');
    } catch {
      // ignore
    }
  };

  const handleOpenFileInWorkspace = (path: string) => {
    setSelectedPath(path);
    setActiveTab('workspace');
  };

  return (
    <div className="h-screen flex flex-col bg-slate-50 text-slate-900 overflow-hidden">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onRunSandbox={() => {
          void executeSandbox(files);
          if (activeTab === 'training') {
            setActiveTab('workspace');
          }
        }}
        isRunningSandbox={isRunningSandbox}
      />

      {activeTab === 'training' &&
        (trainingState ? (
          <TrainingGitHubView
            state={trainingState}
            isTriggeringTrain={isTriggeringTrain}
            onTrainNow={(modId) => void handleTrainNow(modId)}
            onUpdateSchedule={(enabled, hours) =>
              void handleUpdateSchedule(enabled, hours)
            }
            onOpenFileInWorkspace={handleOpenFileInWorkspace}
            onExportBundle={handleExportBundle}
            onImportGitHubRepo={handleImportGitHubRepo}
          />
        ) : (
          <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-500">
            Loading autonomous training state...
          </div>
        ))}

      {activeTab === 'workspace' && (
        <WorkspaceView
          files={files}
          selectedPath={selectedPath}
          onSelectFile={setSelectedPath}
          onUpdateFileContent={handleUpdateFileContent}
          onCreateFile={handleCreateFile}
          onDeleteFile={handleDeleteFile}
          onResetWorkspace={handleResetWorkspace}
          instruction={instruction}
          onInstructionChange={setInstruction}
          onGenerate={() => void handleGenerate()}
          isGenerating={isGenerating}
          pendingGeneration={pendingGeneration}
          onApplyGeneration={() => void handleApplyGeneration()}
          onDiscardGeneration={() => setPendingGeneration(null)}
          sandboxResult={sandboxResult}
          isRunningSandbox={isRunningSandbox}
          onRunSandbox={() => void executeSandbox(files)}
          onSuggestFix={() => void handleSuggestFix()}
          isSuggestingFix={isSuggestingFix}
          pendingFix={pendingFix}
          onApplyFix={() => void handleApplyFix()}
          onDiscardFix={() => setPendingFix(null)}
          onInjectBugDemo={() => void handleInjectBugDemo()}
          apiError={apiError}
          onClearApiError={() => setApiError(null)}
        />
      )}

      {activeTab === 'agents' && (
        <AgentsView
          traces={agentTraces}
          lastPlan={lastPlan}
          onGoToWorkspace={() => setActiveTab('workspace')}
        />
      )}

      {activeTab === 'benchmarks' && (
        <BenchmarksView
          releases={releases}
          activeReleaseId={activeReleaseId}
          latestSandboxResult={sandboxResult}
          onSnapshotRelease={handleSnapshotRelease}
          onRollbackToRelease={(id) => void handleRollbackToRelease(id)}
        />
      )}

      {activeTab === 'architecture' && (
        <ArchitectureView
          files={files}
          onOpenFile={handleOpenFileInWorkspace}
        />
      )}
    </div>
  );
}
