import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileCode2,
  FilePlus2,
  FolderOpen,
  Loader2,
  RotateCcw,
  Trash2,
  Wand2,
  Wrench,
  X,
} from 'lucide-react';
import type {
  EngineFixResponse,
  EngineGenerateResponse,
  ProjectFile,
  SandboxRunResult,
} from '../types';
import { PROMPT_PRESETS } from '../data/initialProject';

interface WorkspaceViewProps {
  files: ProjectFile[];
  selectedPath: string;
  onSelectFile: (path: string) => void;
  onUpdateFileContent: (path: string, content: string) => void;
  onCreateFile: (path: string) => void;
  onDeleteFile: (path: string) => void;
  onResetWorkspace: () => void;
  instruction: string;
  onInstructionChange: (value: string) => void;
  onGenerate: () => void;
  isGenerating: boolean;
  pendingGeneration: EngineGenerateResponse | null;
  onApplyGeneration: () => void;
  onDiscardGeneration: () => void;
  sandboxResult: SandboxRunResult | null;
  isRunningSandbox: boolean;
  onRunSandbox: () => void;
  onSuggestFix: () => void;
  isSuggestingFix: boolean;
  pendingFix: EngineFixResponse | null;
  onApplyFix: () => void;
  onDiscardFix: () => void;
  onInjectBugDemo: () => void;
  apiError: string | null;
  onClearApiError: () => void;
}

type SandboxPanelTab = 'summary' | 'diagnostics' | 'console';

export function WorkspaceView({
  files,
  selectedPath,
  onSelectFile,
  onUpdateFileContent,
  onCreateFile,
  onDeleteFile,
  onResetWorkspace,
  instruction,
  onInstructionChange,
  onGenerate,
  isGenerating,
  pendingGeneration,
  onApplyGeneration,
  onDiscardGeneration,
  sandboxResult,
  isRunningSandbox,
  onRunSandbox,
  onSuggestFix,
  isSuggestingFix,
  pendingFix,
  onApplyFix,
  onDiscardFix,
  onInjectBugDemo,
  apiError,
  onClearApiError,
}: WorkspaceViewProps) {
  const [rightTab, setRightTab] = useState<SandboxPanelTab>('summary');
  const [isAddingFile, setIsAddingFile] = useState(false);
  const [newFilePath, setNewFilePath] = useState('');

  const activeFile = files.find((f) => f.path === selectedPath) ?? files[0];
  const lineCount = activeFile ? activeFile.content.split('\n').length : 0;

  const handleAddFileSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newFilePath.trim().replace(/^\/+/, '');
    if (!cleaned) return;
    onCreateFile(cleaned);
    setNewFilePath('');
    setIsAddingFile(false);
  };

  const passedTests = sandboxResult
    ? sandboxResult.testResults.filter((t) => t.passed).length
    : 0;
  const totalTests = sandboxResult ? sandboxResult.testResults.length : 0;
  const errorCount = sandboxResult ? sandboxResult.diagnostics.length : 0;

  return (
    <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[248px_1fr] xl:grid-cols-[248px_1fr_390px] bg-slate-50">
      {/* Left Sidebar: Project Files */}
      <aside className="border-b lg:border-b-0 lg:border-r border-slate-200 bg-white flex flex-col min-h-0">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <FolderOpen className="w-4 h-4 text-slate-500 shrink-0" />
            <h2 className="text-xs font-semibold text-slate-800 truncate">
              Project Files
            </h2>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setIsAddingFile((prev) => !prev)}
              title="New file"
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
            >
              <FilePlus2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onResetWorkspace}
              title="Reset baseline"
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {isAddingFile && (
          <form
            onSubmit={handleAddFileSubmit}
            className="p-3 border-b border-slate-200 bg-slate-50 flex flex-col gap-2"
          >
            <input
              type="text"
              value={newFilePath}
              onChange={(e) => setNewFilePath(e.target.value)}
              placeholder="e.g. core/validator.ts"
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              autoFocus
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsAddingFile(false)}
                className="px-2.5 py-1 text-xs text-slate-600 hover:text-slate-900"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3 py-1 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md"
              >
                Create
              </button>
            </div>
          </form>
        )}

        <div className="flex-1 overflow-y-auto py-2">
          {files.map((file) => {
            const isSelected = activeFile?.path === file.path;
            const hasDiag = sandboxResult?.diagnostics.some(
              (d) => d.file === file.path
            );
            return (
              <button
                key={file.path}
                type="button"
                onClick={() => onSelectFile(file.path)}
                className={`w-full px-4 py-2 text-left flex items-center justify-between gap-2 text-xs transition-colors ${
                  isSelected
                    ? 'bg-blue-50 text-blue-700 font-medium'
                    : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <FileCode2
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isSelected ? 'text-blue-600' : 'text-slate-400'
                    }`}
                  />
                  <span className="truncate font-mono">{file.path}</span>
                </span>
                {hasDiag && (
                  <span className="text-[11px] font-medium text-red-600 shrink-0">
                    Error
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="px-4 py-3 border-t border-slate-200 text-xs text-slate-500 flex items-center justify-between tabular-nums">
          <span>{files.length} files</span>
          <span>v0.1 Workspace</span>
        </div>
      </aside>

      {/* Center Column: Instruction Prompt + Pending Changes + Editor */}
      <section className="flex flex-col min-w-0 min-h-0 bg-white border-b xl:border-b-0 xl:border-r border-slate-200">
        {/* Instruction Bar */}
        <div className="p-4 border-b border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <label
              htmlFor="raj-instruction"
              className="text-xs font-semibold text-slate-800"
            >
              Natural-Language Coding Instruction
            </label>
            <div className="flex items-center gap-1.5 flex-wrap">
              {PROMPT_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => onInstructionChange(preset.instruction)}
                  className="px-2.5 py-1 text-xs text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/70 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <textarea
              id="raj-instruction"
              rows={2}
              value={instruction}
              onChange={(e) => onInstructionChange(e.target.value)}
              placeholder="Describe the feature, refactor, or module you want RAJ AI Core to generate across project files..."
              className="flex-1 px-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
            />
            <button
              type="button"
              onClick={onGenerate}
              disabled={isGenerating || !instruction.trim()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 self-stretch sm:self-auto"
            >
              {isGenerating ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Wand2 className="w-4 h-4" />
              )}
              <span>{isGenerating ? 'Generating...' : 'Generate Files'}</span>
            </button>
          </div>

          {apiError && (
            <div className="mt-3 px-3 py-2 bg-red-50 border border-red-200 rounded-lg flex items-start justify-between gap-3 text-xs text-red-700">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{apiError}</span>
              </div>
              <button
                type="button"
                onClick={onClearApiError}
                className="text-red-500 hover:text-red-800"
                aria-label="Dismiss error"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* Pending Multi-File Generation Review */}
        {pendingGeneration && (
          <div className="px-4 py-3 bg-blue-50/70 border-b border-blue-200">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-900">
                  Proposed Multi-File Update
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  {pendingGeneration.plan}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onDiscardGeneration}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
                >
                  Discard
                </button>
                <button
                  type="button"
                  onClick={onApplyGeneration}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md whitespace-nowrap shrink-0"
                >
                  Apply {pendingGeneration.changes.length} Files & Run
                </button>
              </div>
            </div>
            <div className="divide-y divide-blue-200/70 border-t border-blue-200/70 mt-2">
              {pendingGeneration.changes.map((chg) => (
                <div
                  key={chg.path}
                  className="py-1.5 flex items-baseline justify-between gap-4 text-xs"
                >
                  <span className="font-mono text-slate-900">
                    {chg.action === 'create' ? 'Create' : 'Update'} · {chg.path}
                  </span>
                  <span className="text-slate-600 truncate">{chg.explanation}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Editor Toolbar */}
        {activeFile ? (
          <>
            <div className="px-4 py-2.5 bg-slate-900 text-slate-200 border-b border-slate-800 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0 text-xs">
                <span className="font-mono font-medium text-white truncate">
                  {activeFile.path}
                </span>
                <span aria-hidden="true" className="text-slate-600">
                  ·
                </span>
                <span className="text-slate-400 tabular-nums whitespace-nowrap">
                  {lineCount} lines
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onInjectBugDemo}
                  className="px-2.5 py-1 text-xs text-amber-300 hover:text-amber-200 hover:bg-slate-800 rounded transition-colors whitespace-nowrap shrink-0"
                >
                  Inject Test Bug
                </button>
                {files.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onDeleteFile(activeFile.path)}
                    title="Delete file"
                    className="p-1.5 text-slate-400 hover:text-red-400 hover:bg-slate-800 rounded transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Code Editor Body */}
            <div className="flex-1 min-h-[360px] bg-slate-950 text-slate-100 flex overflow-auto font-mono text-[13px] leading-6">
              <div
                aria-hidden="true"
                className="select-none py-4 px-3 text-right text-slate-600 border-r border-slate-800/80 tabular-nums shrink-0"
              >
                {Array.from({ length: lineCount }, (_, idx) => (
                  <div key={idx}>{idx + 1}</div>
                ))}
              </div>
              <textarea
                aria-label={`Code editor for ${activeFile.path}`}
                value={activeFile.content}
                onChange={(e) =>
                  onUpdateFileContent(activeFile.path, e.target.value)
                }
                spellCheck={false}
                className="flex-1 min-w-0 p-4 bg-transparent text-slate-100 font-mono text-[13px] leading-6 resize-none focus:outline-none whitespace-pre overflow-x-auto"
              />
            </div>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-500">
            Select or create a file to begin editing.
          </div>
        )}
      </section>

      {/* Right Column: Sandbox Output, Diagnostics & AI Fix */}
      <aside className="flex flex-col min-h-0 bg-white">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
          <h2 className="text-xs font-semibold text-slate-800">
            Sandbox Verification
          </h2>
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
            {(['summary', 'diagnostics', 'console'] as SandboxPanelTab[]).map(
              (tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setRightTab(tab)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    rightTab === tab
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab === 'summary'
                    ? 'Tests'
                    : tab === 'diagnostics'
                    ? `Errors (${errorCount})`
                    : 'Console'}
                </button>
              )
            )}
          </div>
        </div>

        {/* Benchmark Summary Strip */}
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/60 grid grid-cols-3 gap-3">
          <div>
            <div className="text-xs text-slate-500">Benchmark</div>
            <div className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
              {sandboxResult ? `${sandboxResult.score}/100` : '--'}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Tests</div>
            <div className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
              {sandboxResult ? `${passedTests}/${totalTests}` : '--'}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Status</div>
            <div className="mt-1 flex items-center gap-1.5 text-xs font-medium">
              {!sandboxResult ? (
                <span className="text-slate-500">Not run</span>
              ) : sandboxResult.success ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-emerald-700">Nominal</span>
                </>
              ) : (
                <>
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                  <span className="text-red-700">Failed</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Error Fix Action Banner when diagnostics exist */}
        {sandboxResult && sandboxResult.diagnostics.length > 0 && (
          <div className="px-4 py-3 bg-red-50 border-b border-red-200">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-red-900">
                  {sandboxResult.diagnostics.length} Sandbox Issue
                  {sandboxResult.diagnostics.length > 1 ? 's' : ''} Detected
                </div>
                <p className="text-xs text-red-700 mt-0.5">
                  Run the debugger agent to analyze the stack trace and generate a patch.
                </p>
              </div>
              <button
                type="button"
                onClick={onSuggestFix}
                disabled={isSuggestingFix}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-md whitespace-nowrap shrink-0"
              >
                {isSuggestingFix ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wrench className="w-3.5 h-3.5" />
                )}
                <span>{isSuggestingFix ? 'Analyzing...' : 'Suggest Fix'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Pending Fix Proposal */}
        {pendingFix && (
          <div className="px-4 py-3 bg-amber-50 border-b border-amber-200">
            <div className="text-xs font-semibold text-slate-900">
              Proposed Fix · {pendingFix.affectedFile}
            </div>
            <p className="text-xs text-slate-700 mt-1">{pendingFix.rootCause}</p>
            <p className="text-xs text-slate-500 mt-1">
              {pendingFix.verificationNote}
            </p>
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={onApplyFix}
                className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0"
              >
                Apply Fix & Re-run
              </button>
              <button
                type="button"
                onClick={onDiscardFix}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Panel Content */}
        <div className="flex-1 overflow-y-auto p-4">
          {!sandboxResult ? (
            <div className="py-12 text-center">
              <p className="text-sm text-slate-600">
                Execute the current workspace in the isolated sandbox to run unit tests and compute a benchmark score.
              </p>
              <button
                type="button"
                onClick={onRunSandbox}
                disabled={isRunningSandbox}
                className="mt-4 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
              >
                Run Sandbox Now
              </button>
            </div>
          ) : rightTab === 'summary' ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs text-slate-500 tabular-nums">
                <span>{sandboxResult.compiledFiles} modules compiled</span>
                <span>{sandboxResult.durationMs} ms</span>
              </div>

              {sandboxResult.testResults.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">
                  No test cases found. Add a `.test.ts` file to evaluate assertions.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                  {sandboxResult.testResults.map((t, i) => (
                    <div key={`${t.name}-${i}`} className="px-3 py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 font-medium text-slate-900 min-w-0">
                          {t.passed ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          ) : (
                            <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                          )}
                          <span className="truncate">{t.name}</span>
                        </span>
                        <span className="text-slate-400 tabular-nums shrink-0">
                          {t.durationMs} ms
                        </span>
                      </div>
                      {t.error && (
                        <div className="mt-1.5 font-mono text-[11px] text-red-700 bg-red-50 px-2 py-1.5 rounded">
                          {t.error}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : rightTab === 'diagnostics' ? (
            sandboxResult.diagnostics.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Zero compilation, runtime, or test diagnostics.
              </div>
            ) : (
              <div className="space-y-3">
                {sandboxResult.diagnostics.map((diag, i) => (
                  <button
                    key={`${diag.file}-${diag.line}-${i}`}
                    type="button"
                    onClick={() => onSelectFile(diag.file)}
                    className="w-full text-left p-3 border border-red-200 bg-red-50/50 hover:bg-red-50 rounded-lg transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-medium text-red-900 truncate">
                        {diag.file}:{diag.line}:{diag.column}
                      </span>
                      <span className="text-red-700 font-medium capitalize shrink-0">
                        {diag.phase}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-red-800">{diag.message}</p>
                  </button>
                ))}
              </div>
            )
          ) : (
            <div className="bg-slate-950 text-slate-200 rounded-lg p-3 font-mono text-xs space-y-1.5 min-h-[220px]">
              {sandboxResult.logs.length === 0 ? (
                <div className="text-slate-500">No console output captured.</div>
              ) : (
                sandboxResult.logs.map((entry, idx) => (
                  <div
                    key={idx}
                    className={
                      entry.level === 'error'
                        ? 'text-red-400'
                        : entry.level === 'warn'
                        ? 'text-amber-300'
                        : 'text-slate-200'
                    }
                  >
                    <span className="text-slate-500 mr-2">[{entry.level}]</span>
                    <span>{entry.message}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
