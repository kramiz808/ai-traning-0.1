export interface ProjectFile {
  path: string;
  content: string;
  language: 'typescript' | 'javascript' | 'json' | 'markdown';
  updatedAt: string;
}

export interface AgentTraceStep {
  role: 'planner' | 'developer' | 'tester' | 'debugger' | 'reviewer';
  summary: string;
  detail: string;
  filesTouched: string[];
}

export interface Diagnostic {
  file: string;
  line: number;
  column: number;
  message: string;
  phase: 'compile' | 'runtime' | 'test';
  stack?: string;
}

export interface SandboxLog {
  level: 'log' | 'info' | 'warn' | 'error';
  message: string;
  timestamp: string;
}

export interface TestResult {
  name: string;
  file: string;
  passed: boolean;
  durationMs: number;
  error?: string;
}

export interface SandboxRunResult {
  success: boolean;
  score: number;
  durationMs: number;
  compiledFiles: number;
  diagnostics: Diagnostic[];
  logs: SandboxLog[];
  testResults: TestResult[];
}

export interface GeneratedFileChange {
  path: string;
  action: 'create' | 'update';
  content: string;
  explanation: string;
}

export interface EngineGenerateResponse {
  plan: string;
  changes: GeneratedFileChange[];
  agentTrace: AgentTraceStep[];
  notes: string;
}

export interface EngineFixResponse {
  rootCause: string;
  affectedFile: string;
  fixes: GeneratedFileChange[];
  agentTrace: AgentTraceStep[];
  verificationNote: string;
}

export interface ReleaseVersion {
  id: string;
  version: string;
  label: string;
  instruction: string;
  createdAt: string;
  score: number;
  passedTests: number;
  totalTests: number;
  errorCount: number;
  durationMs: number;
  status: 'stable' | 'failed' | 'rolled_back';
  files: ProjectFile[];
  lastRun?: SandboxRunResult;
}

export interface CurriculumModule {
  id: string;
  title: string;
  targetPath: string;
  domain: string;
  objective: string;
  datasetSource: string;
  license: string;
  status: 'mastered' | 'queued' | 'needs_refinement';
  score: number;
  passedTests: number;
  totalTests: number;
  lastTrainedAt: string | null;
  attempts: number;
}

export interface GitHubCommitRecord {
  id: string;
  sha: string;
  branch: string;
  version: string;
  message: string;
  moduleId: string;
  filesChanged: string[];
  scoreBefore: number;
  scoreAfter: number;
  trainingPercentAfter: number;
  outcome: 'promoted' | 'rolled_back';
  repairAttempts: number;
  createdAt: string;
}

export interface TrainingScheduleConfig {
  enabled: boolean;
  intervalHours: 24 | 6 | 1;
  lastRunAt: string | null;
  nextRunAt: string | null;
}

export interface TrainingDashboardState {
  repoName: string;
  branch: string;
  trainingPercent: number;
  masteredCount: number;
  totalModules: number;
  currentVersion: string;
  isTrainingNow: boolean;
  activeModuleTitle: string | null;
  schedule: TrainingScheduleConfig;
  curriculum: CurriculumModule[];
  commits: GitHubCommitRecord[];
  releases: ReleaseVersion[];
  files: ProjectFile[];
  latestTrace: AgentTraceStep[];
  latestPlan: string | null;
  latestRun: SandboxRunResult | null;
  lastError: string | null;
}
