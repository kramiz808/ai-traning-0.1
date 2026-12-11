import { ArrowRight } from 'lucide-react';
import type { AgentTraceStep } from '../types';

interface AgentsViewProps {
  traces: AgentTraceStep[];
  lastPlan: string | null;
  onGoToWorkspace: () => void;
}

const ROLE_LABELS: Record<AgentTraceStep['role'], string> = {
  planner: 'Core Planner',
  developer: 'Developer Agent',
  tester: 'Tester Agent',
  debugger: 'Debugger Agent',
  reviewer: 'Reviewer Agent',
};

export function AgentsView({
  traces,
  lastPlan,
  onGoToWorkspace,
}: AgentsViewProps) {
  return (
    <div className="flex-1 overflow-y-auto bg-slate-50">
      <div className="max-w-5xl mx-auto px-6 py-8">
        <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-slate-200">
          <div>
            <h1 className="font-display text-2xl font-semibold text-slate-900">
              Agent Execution Trace
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Inspect how RAJ AI Core decomposed your latest instruction across planner, developer, tester, and debugger roles.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToWorkspace}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
          >
            <span>Open Workspace</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {traces.length === 0 ? (
          <div className="mt-8 bg-white border border-slate-200 rounded-xl p-10 text-center">
            <h2 className="text-base font-semibold text-slate-900">
              No Agent Runs Recorded Yet
            </h2>
            <p className="text-sm text-slate-600 mt-1.5 max-w-md mx-auto">
              Submit a natural-language coding instruction or trigger a sandbox fix from the Workspace to view the step-by-step agent trace.
            </p>
            <button
              type="button"
              onClick={onGoToWorkspace}
              className="mt-5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
            >
              Go to Workspace
            </button>
          </div>
        ) : (
          <div className="mt-6 space-y-6">
            {lastPlan && (
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs font-medium text-slate-500">
                  Active Engineering Plan
                </div>
                <p className="mt-1.5 text-sm text-slate-900 leading-relaxed">
                  {lastPlan}
                </p>
              </div>
            )}

            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
              {traces.map((step, index) => (
                <div key={`${step.role}-${index}`} className="p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-slate-900">
                        {String(index + 1).padStart(2, '0')}. {ROLE_LABELS[step.role]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{step.filesTouched.length} files referenced</span>
                    </div>
                    <div className="text-xs font-mono text-slate-500">
                      {step.filesTouched.join(', ')}
                    </div>
                  </div>
                  <h3 className="mt-2 text-sm font-semibold text-slate-900">
                    {step.summary}
                  </h3>
                  <p className="mt-1 text-sm text-slate-600 leading-relaxed">
                    {step.detail}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
