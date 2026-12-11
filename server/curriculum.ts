import type {
  CurriculumModule,
  GitHubCommitRecord,
  ProjectFile,
  ReleaseVersion,
} from '../src/types.ts';

const now = new Date().toISOString();

export const BASELINE_FILES: ProjectFile[] = [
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
    const sample = 'export function alpha() {}\\nexport const beta = 1;';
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
- Autonomous daily self-training & GitHub release synchronization
`,
  },
  {
    path: '.github/workflows/raj-daily-train.yml',
    language: 'markdown',
    updatedAt: now,
    content: `name: RAJ AI Daily Autonomous Training

on:
  schedule:
    - cron: '0 0 * * *'
  workflow_dispatch:

permissions:
  contents: write

jobs:
  daily-train:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '22'

      - name: Install dependencies
        run: npm ci

      - name: Run sandbox verification and tests
        run: npm run lint && npm run build
`,
  },
];

export const INITIAL_CURRICULUM: CurriculumModule[] = [
  {
    id: 'mod-core-planner',
    title: 'Execution Planner',
    targetPath: 'core/planner.ts',
    domain: 'core/',
    objective:
      'Decompose coding instructions into ordered multi-file execution steps with validation.',
    datasetSource: 'RAJ-AI Core Baseline Spec',
    license: 'Apache-2.0',
    status: 'mastered',
    score: 100,
    passedTests: 3,
    totalTests: 3,
    lastTrainedAt: now,
    attempts: 1,
  },
  {
    id: 'mod-coding-generator',
    title: 'Artifact Checksum & Symbol Analyzer',
    targetPath: 'coding_engine/generator.ts',
    domain: 'coding_engine/',
    objective:
      'Analyze module exports and compute deterministic FNV-1a artifact checksums.',
    datasetSource: 'RAJ-AI Engine Baseline Spec',
    license: 'Apache-2.0',
    status: 'mastered',
    score: 100,
    passedTests: 3,
    totalTests: 3,
    lastTrainedAt: now,
    attempts: 1,
  },
  {
    id: 'mod-benchmark-eval',
    title: 'Release Benchmark Gatekeeper',
    targetPath: 'benchmark/evaluator.ts',
    domain: 'benchmark/',
    objective:
      'Compute release quality scores and block regression upgrades from promotion.',
    datasetSource: 'RAJ-AI Evaluation Rubric',
    license: 'Apache-2.0',
    status: 'mastered',
    score: 100,
    passedTests: 3,
    totalTests: 3,
    lastTrainedAt: now,
    attempts: 1,
  },
  {
    id: 'mod-token-budget',
    title: 'Token Budget & Context Estimator',
    targetPath: 'core/tokenBudget.ts',
    domain: 'core/',
    objective:
      'Create core/tokenBudget.ts with estimateTokens(text), allocateContextBudget(files, maxTokens), and prioritizeFiles() so large repos fit cleanly within context windows, plus comprehensive unit tests in tests/tokenBudget.test.ts.',
    datasetSource: 'Verified TypeScript Context Algorithms',
    license: 'MIT',
    status: 'queued',
    score: 0,
    passedTests: 0,
    totalTests: 0,
    lastTrainedAt: null,
    attempts: 0,
  },
  {
    id: 'mod-license-verifier',
    title: 'Dataset License Verifier',
    targetPath: 'learning/licenseVerifier.ts',
    domain: 'learning/',
    objective:
      'Create learning/licenseVerifier.ts that validates training dataset manifests against approved permissive licenses (MIT, Apache-2.0, BSD-3-Clause, ISC), rejects copyleft or unverified entries, and logs compliance metrics, with unit tests in tests/licenseVerifier.test.ts.',
    datasetSource: 'SPDX Open License Registry',
    license: 'Apache-2.0',
    status: 'queued',
    score: 0,
    passedTests: 0,
    totalTests: 0,
    lastTrainedAt: null,
    attempts: 0,
  },
  {
    id: 'mod-debugger-classifier',
    title: 'Stack Trace & Error Classifier',
    targetPath: 'coding_engine/debugger.ts',
    domain: 'coding_engine/',
    objective:
      'Create coding_engine/debugger.ts that parses TypeScript/JavaScript stack traces into structured { file, line, column, category, suggestion } objects covering syntax, reference, type, and assertion errors, with unit tests in tests/debugger.test.ts.',
    datasetSource: 'Node VM Diagnostic Patterns',
    license: 'MIT',
    status: 'queued',
    score: 0,
    passedTests: 0,
    totalTests: 0,
    lastTrainedAt: null,
    attempts: 0,
  },
  {
    id: 'mod-code-optimizer',
    title: 'Import & Dead-Symbol Optimizer',
    targetPath: 'coding_engine/optimizer.ts',
    domain: 'coding_engine/',
    objective:
      'Create coding_engine/optimizer.ts that inspects TypeScript source strings to detect duplicate imports, unused local declarations, and complexity metrics (cyclomatic estimate), with unit tests in tests/optimizer.test.ts.',
    datasetSource: 'Static AST Heuristic Corpus',
    license: 'BSD-3-Clause',
    status: 'queued',
    score: 0,
    passedTests: 0,
    totalTests: 0,
    lastTrainedAt: null,
    attempts: 0,
  },
  {
    id: 'mod-agent-reviewer',
    title: 'Autonomous Code Safety Reviewer',
    targetPath: 'agents/reviewer.ts',
    domain: 'agents/',
    objective:
      'Create agents/reviewer.ts that audits generated code for unsafe patterns (eval, Function constructor, hardcoded secret prefixes, external non-relative imports) and returns a structured pass/fail review report, with unit tests in tests/reviewer.test.ts.',
    datasetSource: 'Static Security Rule Corpus',
    license: 'Apache-2.0',
    status: 'queued',
    score: 0,
    passedTests: 0,
    totalTests: 0,
    lastTrainedAt: null,
    attempts: 0,
  },
  {
    id: 'mod-memory-store',
    title: 'Repository Memory & Recall Index',
    targetPath: 'memory/contextStore.ts',
    domain: 'memory/',
    objective:
      'Create memory/contextStore.ts implementing an in-memory keyword and symbol inverted index over project files with rankRelevantFiles(query, topK) scoring, with unit tests in tests/contextStore.test.ts.',
    datasetSource: 'BM25 Retrieval Reference Corpus',
    license: 'MIT',
    status: 'queued',
    score: 0,
    passedTests: 0,
    totalTests: 0,
    lastTrainedAt: null,
    attempts: 0,
  },
  {
    id: 'mod-sandbox-sanitizer',
    title: 'Sandbox Import & Path Guard',
    targetPath: 'sandbox/sanitizer.ts',
    domain: 'sandbox/',
    objective:
      'Create sandbox/sanitizer.ts that normalizes virtual module paths, prevents path traversal outside the project root, and enforces relative-only import rules, with unit tests in tests/sanitizer.test.ts.',
    datasetSource: 'Hermetic Sandbox Policy Suite',
    license: 'Apache-2.0',
    status: 'queued',
    score: 0,
    passedTests: 0,
    totalTests: 0,
    lastTrainedAt: null,
    attempts: 0,
  },
];

export const BASELINE_RELEASE: ReleaseVersion = {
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
  files: BASELINE_FILES,
};

export const BASELINE_COMMIT: GitHubCommitRecord = {
  id: 'commit-init',
  sha: '7a1c0e4',
  branch: 'main',
  version: 'v0.1.0',
  message: 'chore(core): initialize RAJ AI Core v0.1 baseline modules',
  moduleId: 'mod-core-planner',
  filesChanged: [
    'core/planner.ts',
    'coding_engine/generator.ts',
    'benchmark/evaluator.ts',
    'src/index.ts',
    'tests/suite.test.ts',
  ],
  scoreBefore: 0,
  scoreAfter: 100,
  trainingPercentAfter: 30,
  outcome: 'promoted',
  repairAttempts: 0,
  createdAt: now,
};
