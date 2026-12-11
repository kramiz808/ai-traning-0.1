import { Folder, FileCode2 } from 'lucide-react';
import { RAJ_REPO_STRUCTURE } from '../data/initialProject';
import type { ProjectFile } from '../types';

interface ArchitectureViewProps {
  files: ProjectFile[];
  onOpenFile: (path: string) => void;
}

export function ArchitectureView({ files, onOpenFile }: ArchitectureViewProps) {
  return (
    <div className="flex-1 overflow-y-auto bg-slate-50">
      <div className="max-w-5xl mx-auto px-6 py-8">
        <div className="pb-6 border-b border-slate-200">
          <h1 className="font-display text-2xl font-semibold text-slate-900">
            RAJ-AI Repository Architecture
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Modular layout mapping Core v0.1 live capabilities alongside planned v0.2 and v0.3 learning and model modules.
          </p>
        </div>

        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
          {RAJ_REPO_STRUCTURE.map((node) => {
            const matchingFiles = files.filter((f) =>
              f.path.startsWith(`${node.path}/`)
            );
            return (
              <div
                key={node.path}
                className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Folder className="w-4 h-4 text-blue-600 shrink-0" />
                      <span className="font-mono text-sm font-semibold text-slate-900">
                        {node.name}
                      </span>
                    </div>
                    <span
                      className={`text-xs font-medium ${
                        node.phase === 'Core v0.1'
                          ? 'text-emerald-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {node.phase}
                    </span>
                  </div>

                  <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                    {node.description}
                  </p>

                  {node.children && (
                    <div className="mt-3 text-xs font-mono text-slate-500">
                      {node.children.join('  ·  ')}
                    </div>
                  )}
                </div>

                {matchingFiles.length > 0 && (
                  <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap gap-2">
                    {matchingFiles.map((file) => (
                      <button
                        key={file.path}
                        type="button"
                        onClick={() => onOpenFile(file.path)}
                        className="inline-flex items-center gap-1.5 text-xs font-mono text-blue-700 hover:text-blue-900 hover:underline"
                      >
                        <FileCode2 className="w-3.5 h-3.5" />
                        <span>{file.path}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
