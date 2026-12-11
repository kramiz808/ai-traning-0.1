import { Play, Loader2 } from 'lucide-react';

export type NavTab =
  | 'training'
  | 'workspace'
  | 'agents'
  | 'benchmarks'
  | 'architecture';

interface TopBarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onRunSandbox: () => void;
  isRunningSandbox: boolean;
}

const NAV_ITEMS: { id: NavTab; label: string }[] = [
  { id: 'training', label: 'Training' },
  { id: 'workspace', label: 'Workspace' },
  { id: 'agents', label: 'Agents' },
  { id: 'benchmarks', label: 'Benchmarks' },
  { id: 'architecture', label: 'Architecture' },
];

export function TopBar({
  activeTab,
  onSelectTab,
  onRunSandbox,
  isRunningSandbox,
}: TopBarProps) {
  return (
    <header className="h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8 shrink-0">
      <button
        type="button"
        onClick={() => onSelectTab('training')}
        className="font-display text-base font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
      >
        RAJ AI Core
      </button>

      <nav
        className="flex items-center gap-6 overflow-x-auto"
        aria-label="Primary navigation"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative h-14 px-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                isActive
                  ? 'text-slate-900'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              {item.label}
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600"
                />
              )}
            </button>
          );
        })}
      </nav>

      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onRunSandbox}
          disabled={isRunningSandbox}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
        >
          {isRunningSandbox ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Play className="w-3.5 h-3.5" />
          )}
          <span>{isRunningSandbox ? 'Running Sandbox' : 'Run Sandbox'}</span>
        </button>
      </div>
    </header>
  );
}
