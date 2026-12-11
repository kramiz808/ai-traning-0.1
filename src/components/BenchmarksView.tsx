import { CheckCircle2, AlertCircle, RotateCcw, Plus } from 'lucide-react';
import type { ReleaseVersion, SandboxRunResult } from '../types';

interface BenchmarksViewProps {
  releases: ReleaseVersion[];
  activeReleaseId: string;
  latestSandboxResult: SandboxRunResult | null;
  onSnapshotRelease: () => void;
  onRollbackToRelease: (releaseId: string) => void;
}

export function BenchmarksView({
  releases,
  activeReleaseId,
  latestSandboxResult,
  onSnapshotRelease,
  onRollbackToRelease,
}: BenchmarksViewProps) {
  const latestStable = releases.find((r) => r.status === 'stable');
  const hasRegression =
    latestSandboxResult &&
    latestStable &&
    (!latestSandboxResult.success || latestSandboxResult.score < latestStable.score);

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50">
      <div className="max-w-5xl mx-auto px-6 py-8">
        <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-slate-200">
          <div>
            <h1 className="font-display text-2xl font-semibold text-slate-900">
              Release Benchmarks & Rollback
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Every evaluated release records its sandbox score and preserves stable snapshots for immediate rollback.
            </p>
          </div>
          <button
            type="button"
            onClick={onSnapshotRelease}
            disabled={!latestSandboxResult}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Record Release Snapshot</span>
          </button>
        </div>

        {hasRegression && latestStable && (
          <div className="mt-6 p-4 bg-red-50 border border-red-200 rounded-xl flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-semibold text-red-900">
                  Benchmark Regression Detected ({latestSandboxResult.score}/100 vs{' '}
                  {latestStable.version} at {latestStable.score}/100)
                </div>
                <p className="text-xs text-red-700 mt-0.5">
                  The current workspace failed verification or scored below the previous stable release. You can roll back safely.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onRollbackToRelease(latestStable.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Rollback to {latestStable.version}</span>
            </button>
          </div>
        )}

        <div className="mt-6 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Version</th>
                  <th className="py-3 px-4">Summary</th>
                  <th className="py-3 px-4 text-right">Score</th>
                  <th className="py-3 px-4 text-right">Tests</th>
                  <th className="py-3 px-4 text-right">Duration</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {releases.map((rel) => {
                  const isCurrent = rel.id === activeReleaseId;
                  return (
                    <tr key={rel.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                        {rel.version}
                        {isCurrent && (
                          <span className="ml-2 text-blue-600 font-sans font-medium">
                            Active
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-700 max-w-xs truncate">
                        {rel.label}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {rel.score}/100
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {rel.passedTests}/{rel.totalTests}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500">
                        {rel.durationMs} ms
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {rel.status === 'stable' ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Stable</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-red-700 font-medium">
                            <AlertCircle className="w-3.5 h-3.5" />
                            <span>Failed</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onRollbackToRelease(rel.id)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/70 rounded-md transition-colors"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Restore</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
