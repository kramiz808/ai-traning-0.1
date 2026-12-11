import type { ProjectFile, ReleaseVersion } from '../types';

export interface RepoDirectoryNode {
  name: string;
  path: string;
  phase: 'Core v0.1' | 'Planned v0.2' | 'Planned v0.3';
  description: string;
  children?: string[];
}

export const RAJ_REPO_STRUCTURE: RepoDirectoryNode[] = [
  {
    name: 'core/',
    path: 'core',
    phase: 'Core v0.1',
    description: 'Intelligence orchestration, multi-step reasoning, and execution planning.',
    children: ['intelligence/', 'reasoning/', 'planner/'],
  },
  {
    name: 'coding_engine/',
    path: 'coding_engine',
    phase: 'Core v0.1',
    description: 'Multi-file code generator, automated error debugger, and optimizer.',
    children: ['generator/', 'debugger/', 'optimizer/'],
  },
  {
    name: 'agents/',
    path: 'agents',
    phase: 'Core v0.1',
    description: 'Specialized developer, tester, and code reviewer agent roles.',
    children: ['developer/', 'tester/', 'reviewer/'],
  },
  {
    name: 'learning/',
    path: 'learning',
    phase: 'Planned v0.2',
    description: 'Verified, licensed dataset curation, training pipelines, and evaluation.',
    children: ['datasets/', 'training/', 'evaluation/'],
  },
  {
    name: 'memory/',
    path: 'memory',
    phase: 'Planned v0.2',
    description: 'Context indexing and cross-session architectural recall.',
  },
  {
    name: 'sandbox/',
    path: 'sandbox',
    phase: 'Core v0.1',
    description: 'Isolated VM execution, TypeScript compilation, and console capture.',
  },
  {
    name: 'benchmark/',
    path: 'benchmark',
    phase: 'Core v0.1',
    description: 'Deterministic release scoring and stable-version rollback registry.',
  },
  {
    name: 'frontend/',
    path: 'frontend',
    phase: 'Core v0.1',
    description: 'Interactive workbench UI, file explorer, diff review, and telemetry.',
  },
  {
    name: 'backend/',
    path: 'backend',
    phase: 'Core v0.1',
    description: 'Express API gateway and server-side Gemini model integration.',
  },
  {
    name: 'models/',
    path: 'models',
    phase: 'Planned v0.3',
    description: 'Model routing registry and adapter configurations.',
  },
  {
    name: 'docs/',
    path: 'docs',
    phase: 'Core v0.1',
    description: 'Architecture specifications, milestone roadmaps, and licensing policy.',
  },
];

const now = new Date().toISOString();

export const INITIAL_PROJECT_FILES: ProjectFile[] = [
  {
    path: 'core/planner.ts',
    language: 'typescript',
    updatedAt: now,
    content: `export interface PlanStep {
  id: string;
  module: string;
  action: 'create' | 'modify' | 'verify';
  summary: string;
}

export function buildExecutionPlan(instruction: string, knownFiles: string[]): PlanStep[] {
  const normalized = instruction.trim();
  if (!normalized) {
    throw new Error('Instruction cannot be empty.');
  }

  const targetModule = knownFiles.includes('coding_engine/generator.ts')
    ? 'coding_engine/generator.ts'
    : 'src/index.ts';

  return [
    {
      id: 'step-1',
      module: 'core/planner.ts',
      action: 'verify',
      summary: \`Parse intent: "\${normalized.slice(0, 64)}"\`,
    },
    {
      id: 'step-2',
      module: targetModule,
      action: 'modify',
      summary: 'Synthesize typed implementation across target modules',
    },
    {
      id: 'step-3',
      module: 'tests/suite.test.ts',
      action: 'verify',
      summary: 'Execute sandbox verification and compute benchmark score',
    },
  ];
}
`,
  },
  {
    path: 'coding_engine/generator.ts',
    language: 'typescript',
    updatedAt: now,
    content: `export interface GeneratedModule {
  path: string;
  exportsCount: number;
  checksum: string;
}

export function computeChecksum(source: string): string {
  let hash = 2166136261;
  for (let i = 0; i < source.length; i++) {
    hash ^= source.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function summarizeArtifact(path: string, content: string): GeneratedModule {
  const exportMatches = content.match(/export\\s+(function|const|class|interface|type)\\s+/g);
  return {
    path,
    exportsCount: exportMatches ? exportMatches.length : 0,
    checksum: computeChecksum(content),
  };
}
`,
  },
  {
    path: 'benchmark/evaluator.ts',
    language: 'typescript',
    updatedAt: now,
    content: `export interface BenchmarkInput {
  compiledOk: boolean;
  runtimeOk: boolean;
  passedTests: number;
  totalTests: number;
}

export function evaluateReleaseScore(input: BenchmarkInput): number {
  if (!input.compiledOk) return 0;
  const compilePts = 25;
  const runtimePts = input.runtimeOk ? 25 : 0;
  const testPts =
    input.totalTests > 0
      ? Math.round((input.passedTests / input.totalTests) * 50)
      : input.runtimeOk
      ? 35
      : 0;
  return Math.max(0, Math.min(100, compilePts + runtimePts + testPts));
}

export function shouldAllowPromotion(nextScore: number, previousStableScore: number): boolean {
  return nextScore >= previousStableScore && nextScore >= 70;
}
`,
  },
  {
    path: 'src/index.ts',
    language: 'typescript',
    updatedAt: now,
    content: `import { buildExecutionPlan } from '../core/planner';
import { summarizeArtifact } from '../coding_engine/generator';
import { evaluateReleaseScore, shouldAllowPromotion } from '../benchmark/evaluator';

const knownFiles = [
  'core/planner.ts',
  'coding_engine/generator.ts',
  'benchmark/evaluator.ts',
  'src/index.ts',
];

const plan = buildExecutionPlan('Verify RAJ AI Core v0.1 pipeline', knownFiles);
const artifact = summarizeArtifact('core/planner.ts', 'export function ok() {}');
const score = evaluateReleaseScore({
  compiledOk: true,
  runtimeOk: true,
  passedTests: 3,
  totalTests: 3,
});

console.log('Plan steps:', plan.length);
console.log('Artifact checksum:', artifact.checksum);
console.log('Evaluated score:', score, 'Promote:', shouldAllowPromotion(score, 85));
`,
  },
  {
    path: 'tests/suite.test.ts',
    language: 'typescript',
    updatedAt: now,
    content: `import { buildExecutionPlan } from '../core/planner';
import { summarizeArtifact } from '../coding_engine/generator';
import { evaluateReleaseScore, shouldAllowPromotion } from '../benchmark/evaluator';

describe('RAJ AI Core v0.1 baseline', () => {
  test('buildExecutionPlan produces three ordered steps', () => {
    const steps = buildExecutionPlan('Add validation helper', ['coding_engine/generator.ts']);
    expect(steps.length).toBe(3);
    expect(steps[0].module).toBe('core/planner.ts');
  });

  test('summarizeArtifact counts exports and produces deterministic checksum', () => {
    const sample = 'export function alpha() {}\nexport const beta = 1;';
    const a = summarizeArtifact('sample.ts', sample);
    const b = summarizeArtifact('sample.ts', sample);
    expect(a.exportsCount).toBe(2);
    expect(a.checksum).toBe(b.checksum);
  });

  test('evaluateReleaseScore gates failed upgrades from promotion', () => {
    const perfect = evaluateReleaseScore({
      compiledOk: true,
      runtimeOk: true,
      passedTests: 4,
      totalTests: 4,
    });
    const degraded = evaluateReleaseScore({
      compiledOk: true,
      runtimeOk: true,
      passedTests: 1,
      totalTests: 4,
    });
    expect(perfect).toBe(100);
    expect(shouldAllowPromotion(degraded, 90)).toBe(false);
  });
});
`,
  },
  {
    path: 'docs/MILESTONE_V0_1.md',
    language: 'markdown',
    updatedAt: now,
    content: `# RAJ AI Core v0.1

## Scope
- Natural-language coding instruction intake
- Project file context understanding
- Multi-file code & test generation
- Isolated VM + esbuild sandbox execution
- Automated error detection & one-click AI patch application
- Benchmark scoring with stable version rollback

## Dataset & Learning Policy
Keep all training datasets licensed, attributed, and verified before inclusion in v0.2 pipelines.
`,
  },
];

export const INITIAL_RELEASE_VERSION: ReleaseVersion = {
  id: 'rel-v0.1.0',
  version: 'v0.1.0',
  label: 'Initial Stable Baseline',
  instruction: 'Initialize RAJ AI Core v0.1 baseline modules and unit test suite',
  createdAt: now,
  score: 100,
  passedTests: 3,
  totalTests: 3,
  errorCount: 0,
  durationMs: 12,
  status: 'stable',
  files: INITIAL_PROJECT_FILES,
};

export const PROMPT_PRESETS = [
  {
    label: 'Token Budget Guard',
    instruction:
      'Add a token budget & complexity estimator in core/tokenBudget.ts that estimates token count, checks max context limit, and wire it into src/index.ts with unit tests in tests/suite.test.ts.',
  },
  {
    label: 'Dataset License Validator',
    instruction:
      'Create learning/licenseVerifier.ts that validates training dataset entries against an allowlist of approved open licenses (MIT, Apache-2.0, BSD-3-Clause), rejecting unverified datasets, and add unit tests in tests/suite.test.ts.',
  },
  {
    label: 'Rollback Guardrail',
    instruction:
      'Extend benchmark/evaluator.ts with a compareReleases(current, previousStable) helper returning { improved, delta, recommendRollback } and add comprehensive unit tests in tests/suite.test.ts.',
  },
];
