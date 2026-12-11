import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import express from 'express';
import path from 'path';
import vm from 'vm';
import assert from 'node:assert/strict';
import * as esbuild from 'esbuild';
import { GoogleGenAI, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import {
  BASELINE_COMMIT,
  BASELINE_FILES,
  BASELINE_RELEASE,
  INITIAL_CURRICULUM,
} from './server/curriculum.ts';
import type {
  AgentTraceStep,
  CurriculumModule,
  Diagnostic,
  EngineFixResponse,
  EngineGenerateResponse,
  GeneratedFileChange,
  GitHubCommitRecord,
  ProjectFile,
  ReleaseVersion,
  SandboxLog,
  SandboxRunResult,
  TestResult,
  TrainingDashboardState,
} from './src/types.ts';

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), '.raj-data');
const STATE_FILE = path.join(DATA_DIR, 'training-state.json');

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add it in the Settings > Secrets panel.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function normalizePath(p: string): string {
  return p.replace(/^\/+/, '').replace(/^\.\//, '');
}

function detectLanguage(filePath: string): ProjectFile['language'] {
  if (filePath.endsWith('.json')) return 'json';
  if (filePath.endsWith('.md')) return 'markdown';
  if (filePath.endsWith('.js') || filePath.endsWith('.jsx') || filePath.endsWith('.mjs')) {
    return 'javascript';
  }
  return 'typescript';
}

function getLoader(filePath: string): esbuild.Loader | null {
  if (filePath.endsWith('.ts')) return 'ts';
  if (filePath.endsWith('.tsx')) return 'tsx';
  if (filePath.endsWith('.js') || filePath.endsWith('.mjs')) return 'js';
  if (filePath.endsWith('.jsx')) return 'jsx';
  if (filePath.endsWith('.json')) return 'json';
  return null;
}

function formatLogArg(arg: unknown): string {
  if (typeof arg === 'string') return arg;
  if (arg instanceof Error) return `${arg.name}: ${arg.message}`;
  try {
    return JSON.stringify(arg);
  } catch {
    return String(arg);
  }
}

function parseStackLocation(
  stack: string | undefined,
  fallbackFile: string
): { line: number; column: number } {
  if (!stack) return { line: 1, column: 1 };
  const escaped = fallbackFile.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match =
    stack.match(new RegExp(`${escaped}:(\\d+):(\\d+)`)) ||
    stack.match(/:(\d+):(\d+)\)?$/m);
  if (match) {
    return {
      line: Number(match[1]) || 1,
      column: Number(match[2]) || 1,
    };
  }
  return { line: 1, column: 1 };
}

function mergeChangesIntoFiles(
  currentFiles: ProjectFile[],
  changes: GeneratedFileChange[]
): ProjectFile[] {
  const now = new Date().toISOString();
  const map = new Map<string, ProjectFile>();
  for (const f of currentFiles) {
    map.set(normalizePath(f.path), { ...f, path: normalizePath(f.path) });
  }
  for (const chg of changes) {
    const cleanPath = normalizePath(chg.path);
    if (!cleanPath || cleanPath.includes('..')) continue;
    map.set(cleanPath, {
      path: cleanPath,
      content: chg.content,
      language: detectLanguage(cleanPath),
      updatedAt: now,
    });
  }
  return Array.from(map.values());
}

function computeTrainingStats(curriculum: CurriculumModule[]): {
  trainingPercent: number;
  masteredCount: number;
  totalModules: number;
} {
  const totalModules = curriculum.length || 1;
  const totalPoints = curriculum.reduce(
    (sum, mod) => sum + Math.max(0, Math.min(100, mod.score)),
    0
  );
  const trainingPercent =
    Math.round((totalPoints / (totalModules * 100)) * 1000) / 10;
  const masteredCount = curriculum.filter((m) => m.status === 'mastered').length;
  return { trainingPercent, masteredCount, totalModules };
}

function computeNextRunAt(intervalHours: 24 | 6 | 1, fromDate = Date.now()): string {
  return new Date(fromDate + intervalHours * 60 * 60 * 1000).toISOString();
}

function shortCommitSha(seed: string): string {
  return crypto.createHash('sha1').update(seed).digest('hex').slice(0, 7);
}

async function runProjectInSandbox(
  rawFiles: ProjectFile[],
  preferredEntry?: string
): Promise<SandboxRunResult> {
  const startAll = Date.now();
  const logs: SandboxLog[] = [];
  const diagnostics: Diagnostic[] = [];
  const testResults: TestResult[] = [];

  const fileMap = new Map<string, ProjectFile>();
  for (const f of rawFiles) {
    fileMap.set(normalizePath(f.path), {
      ...f,
      path: normalizePath(f.path),
    });
  }

  const compiledMap = new Map<string, string>();
  let compiledFiles = 0;

  for (const [filePath, file] of fileMap.entries()) {
    const loader = getLoader(filePath);
    if (!loader) continue;
    if (loader === 'json') {
      try {
        JSON.parse(file.content);
        compiledMap.set(filePath, `module.exports = ${file.content};`);
        compiledFiles++;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Invalid JSON';
        diagnostics.push({
          file: filePath,
          line: 1,
          column: 1,
          message,
          phase: 'compile',
        });
      }
      continue;
    }

    try {
      const result = esbuild.transformSync(file.content, {
        loader,
        format: 'cjs',
        target: 'es2022',
        sourcefile: filePath,
      });
      compiledMap.set(filePath, result.code);
      compiledFiles++;
    } catch (err: unknown) {
      const failure = err as {
        errors?: Array<{ location?: { line?: number; column?: number }; text?: string }>;
        message?: string;
      };
      if (Array.isArray(failure.errors) && failure.errors.length > 0) {
        for (const e of failure.errors) {
          diagnostics.push({
            file: filePath,
            line: e.location?.line ?? 1,
            column: (e.location?.column ?? 0) + 1,
            message: e.text ?? 'Syntax error',
            phase: 'compile',
          });
        }
      } else {
        diagnostics.push({
          file: filePath,
          line: 1,
          column: 1,
          message: failure.message ?? 'Compilation failed',
          phase: 'compile',
        });
      }
    }
  }

  if (diagnostics.length > 0) {
    return {
      success: false,
      score: 0,
      durationMs: Date.now() - startAll,
      compiledFiles,
      diagnostics,
      logs,
      testResults,
    };
  }

  const pushLog = (level: SandboxLog['level'], args: unknown[]) => {
    if (logs.length >= 200) return;
    logs.push({
      level,
      message: args.map(formatLogArg).join(' '),
      timestamp: new Date().toISOString(),
    });
  };

  interface RegisteredTest {
    name: string;
    file: string;
    fn: () => unknown;
  }

  const registeredTests: RegisteredTest[] = [];
  let activeTestFile = 'tests/suite.test.ts';

  const moduleCache = new Map<string, { exports: Record<string, unknown> }>();

  const resolveVirtualModule = (fromFile: string, specifier: string): string => {
    const baseDir = path.posix.dirname(fromFile);
    const rawTarget = path.posix.normalize(
      baseDir === '.' ? specifier : path.posix.join(baseDir, specifier)
    );
    const candidates = [
      rawTarget,
      `${rawTarget}.ts`,
      `${rawTarget}.tsx`,
      `${rawTarget}.js`,
      `${rawTarget}.json`,
      `${rawTarget}/index.ts`,
      `${rawTarget}/index.js`,
    ];
    for (const candidate of candidates) {
      if (compiledMap.has(candidate)) {
        return candidate;
      }
    }
    throw new Error(`Cannot resolve module "${specifier}" from "${fromFile}"`);
  };

  const sandboxExpect = (actual: unknown) => ({
    toBe(expected: unknown) {
      assert.strictEqual(actual, expected);
    },
    toEqual(expected: unknown) {
      assert.deepStrictEqual(actual, expected);
    },
    toContain(item: unknown) {
      if (typeof actual === 'string') {
        assert.ok(
          actual.includes(String(item)),
          `Expected "${actual}" to contain "${String(item)}"`
        );
      } else if (Array.isArray(actual)) {
        assert.ok(
          actual.includes(item),
          `Expected array to contain ${JSON.stringify(item)}`
        );
      } else {
        assert.fail('toContain requires a string or array');
      }
    },
    toBeTruthy() {
      assert.ok(actual, `Expected value to be truthy, received ${String(actual)}`);
    },
    toBeFalsy() {
      assert.ok(!actual, `Expected value to be falsy, received ${String(actual)}`);
    },
    toBeGreaterThan(expected: number) {
      assert.ok(
        Number(actual) > expected,
        `Expected ${String(actual)} > ${expected}`
      );
    },
    toBeLessThan(expected: number) {
      assert.ok(
        Number(actual) < expected,
        `Expected ${String(actual)} < ${expected}`
      );
    },
    toThrow() {
      assert.throws(actual as () => unknown);
    },
  });

  const sandboxGlobals: Record<string, unknown> = {
    console: {
      log: (...args: unknown[]) => pushLog('log', args),
      info: (...args: unknown[]) => pushLog('info', args),
      warn: (...args: unknown[]) => pushLog('warn', args),
      error: (...args: unknown[]) => pushLog('error', args),
    },
    assert,
    expect: sandboxExpect,
    test: (name: string, fn: () => unknown) => {
      registeredTests.push({ name, file: activeTestFile, fn });
    },
    it: (name: string, fn: () => unknown) => {
      registeredTests.push({ name, file: activeTestFile, fn });
    },
    describe: (_suiteName: string, fn: () => void) => {
      fn();
    },
    Math,
    JSON,
    Date,
    Array,
    Object,
    Map,
    Set,
    RegExp,
    Error,
    TypeError,
    RangeError,
    Number,
    String,
    Boolean,
    Promise,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    setTimeout,
    clearTimeout,
  };

  const vmContext = vm.createContext(sandboxGlobals);

  const executeModule = (targetPath: string): Record<string, unknown> => {
    const normalized = normalizePath(targetPath);
    const cached = moduleCache.get(normalized);
    if (cached) return cached.exports;

    const code = compiledMap.get(normalized);
    if (code === undefined) {
      throw new Error(`Module not found in sandbox: ${normalized}`);
    }

    const mod: { exports: Record<string, unknown> } = { exports: {} };
    moduleCache.set(normalized, mod);

    const localRequire = (specifier: string): unknown => {
      if (specifier === 'assert' || specifier === 'node:assert') {
        return assert;
      }
      if (specifier.startsWith('.')) {
        const resolved = resolveVirtualModule(normalized, specifier);
        return executeModule(resolved);
      }
      throw new Error(
        `Sandbox security boundary: external package "${specifier}" is not allowed in the isolated VM.`
      );
    };

    const wrapper = `(function(exports, require, module, __filename, __dirname) {\n${code}\n})`;
    const script = new vm.Script(wrapper, { filename: normalized });
    const fn = script.runInContext(vmContext, { timeout: 2000 }) as (
      exports: Record<string, unknown>,
      require: (id: string) => unknown,
      module: { exports: Record<string, unknown> },
      filename: string,
      dirname: string
    ) => void;

    fn(
      mod.exports,
      localRequire,
      mod,
      normalized,
      path.posix.dirname(normalized)
    );
    return mod.exports;
  };

  const allPaths = Array.from(compiledMap.keys());
  const testFiles = allPaths.filter(
    (p) => p.endsWith('.test.ts') || p.endsWith('.test.js')
  );
  const nonTestRunnable = allPaths.filter(
    (p) => !p.endsWith('.test.ts') && !p.endsWith('.test.js') && !p.endsWith('.json')
  );

  const normalizedPreferred = preferredEntry
    ? normalizePath(preferredEntry)
    : undefined;

  const entryTargets: string[] = [];
  if (
    normalizedPreferred &&
    compiledMap.has(normalizedPreferred) &&
    !normalizedPreferred.endsWith('.test.ts') &&
    !normalizedPreferred.endsWith('.test.js')
  ) {
    entryTargets.push(normalizedPreferred);
  }
  if (
    compiledMap.has('src/index.ts') &&
    !entryTargets.includes('src/index.ts')
  ) {
    entryTargets.push('src/index.ts');
  }
  if (entryTargets.length === 0 && nonTestRunnable[0]) {
    entryTargets.push(nonTestRunnable[0]);
  }

  for (const entryCandidate of entryTargets) {
    try {
      activeTestFile = entryCandidate;
      executeModule(entryCandidate);
    } catch (err: unknown) {
      const errorObj = err instanceof Error ? err : new Error(String(err));
      const loc = parseStackLocation(errorObj.stack, entryCandidate);
      diagnostics.push({
        file: entryCandidate,
        line: loc.line,
        column: loc.column,
        message: errorObj.message,
        phase: 'runtime',
        stack: errorObj.stack,
      });
    }
  }

  for (const tf of testFiles) {
    try {
      activeTestFile = tf;
      executeModule(tf);
    } catch (err: unknown) {
      const errorObj = err instanceof Error ? err : new Error(String(err));
      const loc = parseStackLocation(errorObj.stack, tf);
      diagnostics.push({
        file: tf,
        line: loc.line,
        column: loc.column,
        message: errorObj.message,
        phase: 'runtime',
        stack: errorObj.stack,
      });
    }
  }

  for (const t of registeredTests) {
    const tStart = Date.now();
    try {
      const res = t.fn();
      if (res && typeof (res as Promise<unknown>).then === 'function') {
        await Promise.race([
          res as Promise<unknown>,
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error('Test timed out after 1500ms')), 1500)
          ),
        ]);
      }
      testResults.push({
        name: t.name,
        file: t.file,
        passed: true,
        durationMs: Date.now() - tStart,
      });
    } catch (err: unknown) {
      const errorObj = err instanceof Error ? err : new Error(String(err));
      const loc = parseStackLocation(errorObj.stack, t.file);
      testResults.push({
        name: t.name,
        file: t.file,
        passed: false,
        durationMs: Date.now() - tStart,
        error: errorObj.message,
      });
      diagnostics.push({
        file: t.file,
        line: loc.line,
        column: loc.column,
        message: `Test failed (${t.name}): ${errorObj.message}`,
        phase: 'test',
        stack: errorObj.stack,
      });
    }
  }

  const compilePts = 25;
  const runtimeErrors = diagnostics.filter((d) => d.phase === 'runtime').length;
  const runtimePts = runtimeErrors === 0 ? 25 : 0;
  const passedTests = testResults.filter((t) => t.passed).length;
  const testPts =
    testResults.length > 0
      ? Math.round((passedTests / testResults.length) * 50)
      : runtimeErrors === 0
      ? 35
      : 0;

  const score = Math.max(0, Math.min(100, compilePts + runtimePts + testPts));
  const success = diagnostics.length === 0;

  return {
    success,
    score,
    durationMs: Date.now() - startAll,
    compiledFiles,
    diagnostics,
    logs,
    testResults,
  };
}

async function generateCodeWithGemini(
  instruction: string,
  files: ProjectFile[]
): Promise<EngineGenerateResponse> {
  const ai = getAiClient();
  const projectContext = files
    .map((f) => `--- FILE: ${f.path} ---\n${f.content}`)
    .join('\n\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `User Coding Instruction:\n${instruction.trim()}\n\nCurrent Project Files:\n${projectContext}`,
    config: {
      systemInstruction: `You are RAJ AI Core, a senior multi-file software engineering engine.
Analyze the coding instruction and existing project files. Produce a clean, well-typed multi-file implementation and thorough unit tests.

CRITICAL SANDBOX RULES:
1. All code runs inside an isolated TypeScript/CommonJS VM sandbox.
2. Only use relative imports between project files (e.g., import { ... } from '../core/planner';). Never import external npm packages. You may use 'assert' or global test helpers: describe(name, fn), test(name, fn), expect(val).toBe(...) / .toEqual(...) / .toContain(...) / .toBeTruthy() / .toBeFalsy() / .toBeGreaterThan(...) / .toBeLessThan(...) / .toThrow().
3. Include or update at least one '.test.ts' file that verifies the new or updated module thoroughly without breaking existing tests.
4. Ensure 'src/index.ts' remains valid and runs cleanly without runtime errors.
5. Return strictly valid JSON matching the schema.`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          plan: { type: Type.STRING },
          changes: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                path: { type: Type.STRING },
                action: { type: Type.STRING, enum: ['create', 'update'] },
                content: { type: Type.STRING },
                explanation: { type: Type.STRING },
              },
              required: ['path', 'action', 'content', 'explanation'],
            },
          },
          agentTrace: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                role: {
                  type: Type.STRING,
                  enum: ['planner', 'developer', 'tester', 'reviewer'],
                },
                summary: { type: Type.STRING },
                detail: { type: Type.STRING },
                filesTouched: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ['role', 'summary', 'detail', 'filesTouched'],
            },
          },
          notes: { type: Type.STRING },
        },
        required: ['plan', 'changes', 'agentTrace', 'notes'],
      },
    },
  });

  const rawText = (response.text ?? '{}').trim();
  return JSON.parse(rawText) as EngineGenerateResponse;
}

async function fixCodeWithGemini(
  instruction: string,
  files: ProjectFile[],
  diagnostics: Diagnostic[],
  logs: SandboxLog[],
  testResults: TestResult[]
): Promise<EngineFixResponse> {
  const ai = getAiClient();
  const projectContext = files
    .map((f) => `--- FILE: ${f.path} ---\n${f.content}`)
    .join('\n\n');

  const diagnosticSummary = JSON.stringify(
    {
      diagnostics,
      failedTests: testResults.filter((t) => !t.passed),
      recentLogs: logs.slice(-15),
    },
    null,
    2
  );

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Original Instruction: ${instruction || 'Fix failing sandbox diagnostics'}\n\nSandbox Diagnostics & Failing Tests:\n${diagnosticSummary}\n\nProject Files:\n${projectContext}`,
    config: {
      systemInstruction: `You are RAJ AI Core's automated Debugger & Reviewer agent.
Diagnose the exact root cause of the compilation, runtime, or test errors in the project files and provide complete, clean replacement file contents for every file that needs fixing.
Only use relative imports and global test helpers (describe, test, expect) inside '.test.ts' files—never import external npm packages.
Return strictly valid JSON matching the schema.`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          rootCause: { type: Type.STRING },
          affectedFile: { type: Type.STRING },
          fixes: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                path: { type: Type.STRING },
                action: { type: Type.STRING, enum: ['create', 'update'] },
                content: { type: Type.STRING },
                explanation: { type: Type.STRING },
              },
              required: ['path', 'action', 'content', 'explanation'],
            },
          },
          agentTrace: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                role: {
                  type: Type.STRING,
                  enum: ['debugger', 'reviewer'],
                },
                summary: { type: Type.STRING },
                detail: { type: Type.STRING },
                filesTouched: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ['role', 'summary', 'detail', 'filesTouched'],
            },
          },
          verificationNote: { type: Type.STRING },
        },
        required: [
          'rootCause',
          'affectedFile',
          'fixes',
          'agentTrace',
          'verificationNote',
        ],
      },
    },
  });

  const rawText = (response.text ?? '{}').trim();
  return JSON.parse(rawText) as EngineFixResponse;
}

class TrainingStateManager {
  private state: TrainingDashboardState;
  private trainingLock = false;

  constructor() {
    this.state = this.createDefaultState();
  }

  private createDefaultState(): TrainingDashboardState {
    const stats = computeTrainingStats(INITIAL_CURRICULUM);
    return {
      repoName: 'RAJ-AI',
      branch: 'main',
      trainingPercent: stats.trainingPercent,
      masteredCount: stats.masteredCount,
      totalModules: stats.totalModules,
      currentVersion: BASELINE_RELEASE.version,
      isTrainingNow: false,
      activeModuleTitle: null,
      schedule: {
        enabled: true,
        intervalHours: 24,
        lastRunAt: null,
        nextRunAt: computeNextRunAt(24),
      },
      curriculum: INITIAL_CURRICULUM,
      commits: [BASELINE_COMMIT],
      releases: [BASELINE_RELEASE],
      files: BASELINE_FILES,
      latestTrace: [],
      latestPlan: null,
      latestRun: null,
      lastError: null,
    };
  }

  async init(): Promise<void> {
    await fs.mkdir(DATA_DIR, { recursive: true });
    try {
      const raw = await fs.readFile(STATE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as TrainingDashboardState;
      if (parsed && Array.isArray(parsed.curriculum) && Array.isArray(parsed.files)) {
        const stats = computeTrainingStats(parsed.curriculum);
        this.state = {
          ...parsed,
          ...stats,
          isTrainingNow: false,
          activeModuleTitle: null,
        };
      }
    } catch {
      const initialRun = await runProjectInSandbox(this.state.files);
      this.state.latestRun = initialRun;
      this.state.releases[0].lastRun = initialRun;
      await this.save();
    }
  }

  private async save(): Promise<void> {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(STATE_FILE, JSON.stringify(this.state, null, 2), 'utf-8');
  }

  getState(): TrainingDashboardState {
    return this.state;
  }

  async updateSchedule(enabled?: boolean, intervalHours?: 24 | 6 | 1): Promise<TrainingDashboardState> {
    const nextInterval = intervalHours ?? this.state.schedule.intervalHours;
    const nextEnabled = enabled ?? this.state.schedule.enabled;
    this.state.schedule = {
      ...this.state.schedule,
      enabled: nextEnabled,
      intervalHours: nextInterval,
      nextRunAt: nextEnabled ? computeNextRunAt(nextInterval) : null,
    };
    await this.save();
    return this.state;
  }

  async syncWorkspaceFiles(
    files: ProjectFile[],
    releaseLabel?: string,
    runResult?: SandboxRunResult
  ): Promise<TrainingDashboardState> {
    this.state.files = files;
    if (runResult) {
      this.state.latestRun = runResult;
    }
    if (releaseLabel && runResult) {
      const passed = runResult.testResults.filter((t) => t.passed).length;
      const total = runResult.testResults.length;
      const nextVersion = `v0.1.${this.state.releases.length}`;
      const status: ReleaseVersion['status'] =
        runResult.success && runResult.score >= 70 ? 'stable' : 'failed';
      const rel: ReleaseVersion = {
        id: `rel-${Date.now()}`,
        version: nextVersion,
        label: releaseLabel,
        instruction: releaseLabel,
        createdAt: new Date().toISOString(),
        score: runResult.score,
        passedTests: passed,
        totalTests: total,
        errorCount: runResult.diagnostics.length,
        durationMs: runResult.durationMs,
        status,
        files,
        lastRun: runResult,
      };
      this.state.releases = [rel, ...this.state.releases].slice(0, 30);
      if (status === 'stable') {
        this.state.currentVersion = nextVersion;
      }
    }
    await this.save();
    return this.state;
  }

  async rollbackToRelease(releaseId: string): Promise<TrainingDashboardState> {
    const target = this.state.releases.find((r) => r.id === releaseId);
    if (!target) {
      throw new Error('Requested release version not found.');
    }
    const verifyRun = await runProjectInSandbox(target.files);
    this.state.files = target.files;
    this.state.currentVersion = target.version;
    this.state.latestRun = verifyRun;
    this.state.lastError = null;

    const commit: GitHubCommitRecord = {
      id: `commit-${Date.now()}`,
      sha: shortCommitSha(`${Date.now()}-rollback-${target.version}`),
      branch: this.state.branch,
      version: target.version,
      message: `revert(release): rollback RAJ-AI to ${target.version} (${target.label})`,
      moduleId: 'rollback',
      filesChanged: target.files.map((f) => f.path),
      scoreBefore: this.state.latestRun?.score ?? target.score,
      scoreAfter: verifyRun.score,
      trainingPercentAfter: this.state.trainingPercent,
      outcome: 'promoted',
      repairAttempts: 0,
      createdAt: new Date().toISOString(),
    };
    this.state.commits = [commit, ...this.state.commits].slice(0, 50);
    await this.save();
    return this.state;
  }

  async runAutonomousCycle(targetModuleId?: string): Promise<TrainingDashboardState> {
    if (this.trainingLock) {
      return this.state;
    }

    this.trainingLock = true;
    this.state.isTrainingNow = true;
    this.state.lastError = null;

    const pickedModule =
      (targetModuleId &&
        this.state.curriculum.find((m) => m.id === targetModuleId)) ||
      this.state.curriculum.find((m) => m.status === 'queued') ||
      this.state.curriculum.find((m) => m.status === 'needs_refinement') ||
      [...this.state.curriculum].sort((a, b) =>
        (a.lastTrainedAt ?? '').localeCompare(b.lastTrainedAt ?? '')
      )[0];

    this.state.activeModuleTitle = pickedModule.title;

    try {
      const previousStable =
        this.state.releases.find((r) => r.status === 'stable') ?? BASELINE_RELEASE;
      const previousScore = previousStable.score;
      const previousTestCount = previousStable.totalTests;

      const trainingInstruction = `Autonomous Training Task for module "${pickedModule.title}" (${pickedModule.targetPath}):
${pickedModule.objective}
Keep all existing modules and tests passing.`;

      const generated = await generateCodeWithGemini(
        trainingInstruction,
        this.state.files
      );

      let candidateFiles = mergeChangesIntoFiles(
        this.state.files,
        generated.changes
      );
      let combinedTrace: AgentTraceStep[] = [...(generated.agentTrace ?? [])];
      let sandboxRun = await runProjectInSandbox(candidateFiles);
      let repairAttempts = 0;

      while ((!sandboxRun.success || sandboxRun.score < 80) && repairAttempts < 2) {
        repairAttempts++;
        const fix = await fixCodeWithGemini(
          trainingInstruction,
          candidateFiles,
          sandboxRun.diagnostics,
          sandboxRun.logs,
          sandboxRun.testResults
        );
        candidateFiles = mergeChangesIntoFiles(candidateFiles, fix.fixes);
        if (Array.isArray(fix.agentTrace)) {
          combinedTrace = [...combinedTrace, ...fix.agentTrace];
        }
        sandboxRun = await runProjectInSandbox(candidateFiles);
      }

      const nowIso = new Date().toISOString();
      const passedTests = sandboxRun.testResults.filter((t) => t.passed).length;
      const totalTests = sandboxRun.testResults.length;
      const targetTestPrefix = pickedModule.targetPath
        .split('/')
        .pop()
        ?.replace(/\.(ts|js)$/, '');

      const moduleTests = sandboxRun.testResults.filter(
        (t) =>
          targetTestPrefix &&
          (t.file.toLowerCase().includes(targetTestPrefix.toLowerCase()) ||
            t.name.toLowerCase().includes(targetTestPrefix.toLowerCase()))
      );
      const modulePassed = moduleTests.filter((t) => t.passed).length;

      const promoted =
        sandboxRun.success &&
        sandboxRun.score >= 80 &&
        passedTests >= previousTestCount;

      const nextVersion = promoted
        ? `v0.1.${this.state.releases.length}`
        : this.state.currentVersion;

      this.state.curriculum = this.state.curriculum.map((m) => {
        if (m.id !== pickedModule.id) return m;
        if (!promoted) {
          return {
            ...m,
            status: m.status === 'mastered' ? 'mastered' : 'needs_refinement',
            lastTrainedAt: nowIso,
            attempts: m.attempts + 1,
          };
        }
        const computedModuleScore =
          moduleTests.length > 0
            ? Math.round(
                50 + (modulePassed / moduleTests.length) * 50
              )
            : sandboxRun.score;
        return {
          ...m,
          status: computedModuleScore >= 85 ? 'mastered' : 'needs_refinement',
          score: Math.max(m.score, computedModuleScore),
          passedTests: moduleTests.length > 0 ? modulePassed : passedTests,
          totalTests: moduleTests.length > 0 ? moduleTests.length : totalTests,
          lastTrainedAt: nowIso,
          attempts: m.attempts + 1,
        };
      });

      const stats = computeTrainingStats(this.state.curriculum);
      this.state.trainingPercent = stats.trainingPercent;
      this.state.masteredCount = stats.masteredCount;
      this.state.totalModules = stats.totalModules;
      this.state.latestTrace = combinedTrace;
      this.state.latestPlan = generated.plan;

      const releaseRecord: ReleaseVersion = {
        id: `rel-${Date.now()}`,
        version: promoted ? nextVersion : `v0.1.${this.state.releases.length}-failed`,
        label: `Auto-Train: ${pickedModule.title}`,
        instruction: trainingInstruction,
        createdAt: nowIso,
        score: sandboxRun.score,
        passedTests,
        totalTests,
        errorCount: sandboxRun.diagnostics.length,
        durationMs: sandboxRun.durationMs,
        status: promoted ? 'stable' : 'failed',
        files: promoted ? candidateFiles : this.state.files,
        lastRun: sandboxRun,
      };

      const changedPaths = generated.changes.map((c) => normalizePath(c.path));
      const commitRecord: GitHubCommitRecord = {
        id: `commit-${Date.now()}`,
        sha: shortCommitSha(`${nowIso}-${pickedModule.id}-${sandboxRun.score}`),
        branch: this.state.branch,
        version: nextVersion,
        message: promoted
          ? `feat(${pickedModule.domain.replace('/', '')}): train ${pickedModule.title} (${sandboxRun.score}/100)`
          : `chore(rollback): rejected ${pickedModule.title} regression (${sandboxRun.score}/100)`,
        moduleId: pickedModule.id,
        filesChanged: changedPaths,
        scoreBefore: previousScore,
        scoreAfter: sandboxRun.score,
        trainingPercentAfter: stats.trainingPercent,
        outcome: promoted ? 'promoted' : 'rolled_back',
        repairAttempts,
        createdAt: nowIso,
      };

      if (promoted) {
        this.state.files = candidateFiles;
        this.state.currentVersion = nextVersion;
        this.state.latestRun = sandboxRun;
      } else {
        // Automatic rollback to previous stable files
        this.state.latestRun = await runProjectInSandbox(this.state.files);
      }

      this.state.releases = [releaseRecord, ...this.state.releases].slice(0, 30);
      this.state.commits = [commitRecord, ...this.state.commits].slice(0, 50);
      this.state.schedule.lastRunAt = nowIso;
      if (this.state.schedule.enabled) {
        this.state.schedule.nextRunAt = computeNextRunAt(
          this.state.schedule.intervalHours
        );
      }

      await this.save();
      return this.state;
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Autonomous training cycle failed';
      this.state.lastError = msg;
      this.state.schedule.lastRunAt = new Date().toISOString();
      if (this.state.schedule.enabled) {
        this.state.schedule.nextRunAt = computeNextRunAt(
          this.state.schedule.intervalHours
        );
      }
      await this.save();
      throw err;
    } finally {
      this.trainingLock = false;
      this.state.isTrainingNow = false;
      this.state.activeModuleTitle = null;
      await this.save();
    }
  }
}

async function startServer() {
  const trainer = new TrainingStateManager();
  await trainer.init();

  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/training/state', (_req, res) => {
    res.json(trainer.getState());
  });

  app.post('/api/training/run-now', async (req, res) => {
    try {
      const { moduleId } = (req.body ?? {}) as { moduleId?: string };
      const updated = await trainer.runAutonomousCycle(moduleId);
      return res.json(updated);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Training cycle failed';
      return res.status(500).json({ error: message, state: trainer.getState() });
    }
  });

  app.post('/api/training/schedule', async (req, res) => {
    try {
      const { enabled, intervalHours } = (req.body ?? {}) as {
        enabled?: boolean;
        intervalHours?: 24 | 6 | 1;
      };
      if (
        intervalHours !== undefined &&
        intervalHours !== 24 &&
        intervalHours !== 6 &&
        intervalHours !== 1
      ) {
        return res.status(400).json({ error: 'Invalid schedule interval.' });
      }
      const updated = await trainer.updateSchedule(enabled, intervalHours);
      return res.json(updated);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unable to update schedule';
      return res.status(500).json({ error: message });
    }
  });

  app.post('/api/training/rollback', async (req, res) => {
    try {
      const { releaseId } = (req.body ?? {}) as { releaseId?: string };
      if (!releaseId) {
        return res.status(400).json({ error: 'releaseId is required.' });
      }
      const updated = await trainer.rollbackToRelease(releaseId);
      return res.json(updated);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Rollback failed';
      return res.status(500).json({ error: message });
    }
  });

  app.post('/api/training/sync-files', async (req, res) => {
    try {
      const { files, releaseLabel, runResult } = req.body as {
        files?: ProjectFile[];
        releaseLabel?: string;
        runResult?: SandboxRunResult;
      };
      if (!Array.isArray(files)) {
        return res.status(400).json({ error: 'files array is required.' });
      }
      const updated = await trainer.syncWorkspaceFiles(
        files,
        releaseLabel,
        runResult
      );
      return res.json(updated);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Sync failed';
      return res.status(500).json({ error: message });
    }
  });

  app.get('/api/github/export', (_req, res) => {
    const current = trainer.getState();
    const bundle = {
      repository: current.repoName,
      branch: current.branch,
      version: current.currentVersion,
      trainingPercent: current.trainingPercent,
      masteredModules: `${current.masteredCount}/${current.totalModules}`,
      exportedAt: new Date().toISOString(),
      commits: current.commits,
      files: current.files.map((f) => ({
        path: f.path,
        language: f.language,
        content: f.content,
      })),
    };
    res.setHeader('Content-Type', 'application/json');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="RAJ-AI-${current.currentVersion}-github-bundle.json"`
    );
    res.send(JSON.stringify(bundle, null, 2));
  });

  const parseGitHubOwnerRepo = (rawRepo: string): { owner: string; repo: string } | null => {
    const cleaned = rawRepo
      .trim()
      .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
      .replace(/^github\.com\//i, '')
      .replace(/\.git$/i, '')
      .replace(/^\/+|\/+$/g, '');
    const parts = cleaned.split('/').filter(Boolean);
    if (parts.length < 2) return null;
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, '');
    const validSegment = /^[a-zA-Z0-9._-]+$/;
    if (
      !validSegment.test(owner) ||
      !validSegment.test(repo) ||
      owner === '.' ||
      owner === '..' ||
      repo === '.' ||
      repo === '..'
    ) {
      return null;
    }
    return { owner, repo };
  };

  app.get('/api/github/status', async (req, res) => {
    try {
      const parsed = parseGitHubOwnerRepo(String(req.query.repo ?? ''));
      if (!parsed) {
        return res
          .status(400)
          .json({ error: 'Enter repository as owner/repo or a GitHub URL (for example: username/RAJ-AI).' });
      }
      const { owner, repo } = parsed;

      const headers = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'RAJ-AI-Core',
      };

      const [commitsRes, runsRes, treeRes] = await Promise.all([
        fetch(
          `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?per_page=5`,
          { headers, signal: AbortSignal.timeout(6000) }
        ),
        fetch(
          `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs?per_page=5`,
          { headers, signal: AbortSignal.timeout(6000) }
        ),
        fetch(
          `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/HEAD?recursive=1`,
          { headers, signal: AbortSignal.timeout(6000) }
        ),
      ]);

      if (!commitsRes.ok) {
        if (commitsRes.status === 409) {
          return res.status(409).json({
            error: `Repository "${owner}/${repo}" exists on GitHub, but it has no commits or files yet.`,
          });
        }
        if (commitsRes.status === 404) {
          let suggestion = '';
          try {
            const userReposRes = await fetch(
              `https://api.github.com/users/${encodeURIComponent(owner)}/repos?per_page=6&sort=updated`,
              { headers, signal: AbortSignal.timeout(4000) }
            );
            if (userReposRes.ok) {
              const userRepos = (await userReposRes.json()) as Array<{ full_name?: string }>;
              const names = userRepos.map((r) => r.full_name).filter(Boolean);
              if (names.length > 0) {
                suggestion = ` Public repos found for ${owner}: ${names.join(', ')}.`;
              }
            }
          } catch {
            // ignore suggestion lookup failure
          }
          return res.status(404).json({
            error: `Repository "${owner}/${repo}" was not found or is set to Private on GitHub. Make it Public in GitHub Settings -> Danger Zone -> Change visibility, or check the exact name.${suggestion}`,
          });
        }
        return res.status(commitsRes.status).json({
          error: `GitHub API returned status ${commitsRes.status}.`,
        });
      }

      const commitsData = (await commitsRes.json()) as Array<{
        sha: string;
        html_url: string;
        commit: { message: string; author?: { date?: string; name?: string } };
      }>;

      let workflowRuns: Array<{
        id: number;
        name: string;
        status: string;
        conclusion: string | null;
        created_at: string;
        html_url: string;
      }> = [];

      if (runsRes.ok) {
        const runsJson = (await runsRes.json()) as {
          workflow_runs?: Array<{
            id: number;
            name?: string;
            status: string;
            conclusion: string | null;
            created_at: string;
            html_url: string;
          }>;
        };
        workflowRuns = (runsJson.workflow_runs ?? []).map((r) => ({
          id: r.id,
          name: r.name ?? 'Workflow',
          status: r.status,
          conclusion: r.conclusion,
          created_at: r.created_at,
          html_url: r.html_url,
        }));
      }

      let repoFiles: Array<{ path: string; size: number }> = [];
      if (treeRes.ok) {
        const treeJson = (await treeRes.json()) as {
          tree?: Array<{ path?: string; type?: string; size?: number }>;
        };
        repoFiles = (treeJson.tree ?? [])
          .filter((item) => item.type === 'blob' && item.path)
          .slice(0, 60)
          .map((item) => ({
            path: item.path!,
            size: item.size ?? 0,
          }));
      }

      return res.json({
        repo: `${owner}/${repo}`,
        checkedAt: new Date().toISOString(),
        latestCommits: commitsData.map((c) => ({
          sha: c.sha.slice(0, 7),
          message: c.commit.message.split('\n')[0],
          date: c.commit.author?.date ?? '',
          author: c.commit.author?.name ?? owner,
          url: c.html_url,
        })),
        workflowRuns,
        repoFiles,
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unable to reach GitHub API';
      return res.status(500).json({ error: message });
    }
  });

  app.post('/api/github/import', async (req, res) => {
    try {
      const parsed = parseGitHubOwnerRepo(String((req.body ?? {}).repo ?? ''));
      if (!parsed) {
        return res
          .status(400)
          .json({ error: 'Valid owner/repo or GitHub URL is required.' });
      }
      const { owner, repo } = parsed;
      const headers = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'RAJ-AI-Core',
      };

      const treeRes = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/HEAD?recursive=1`,
        { headers, signal: AbortSignal.timeout(8000) }
      );
      if (!treeRes.ok) {
        return res.status(treeRes.status).json({
          error: `Could not read files from "${owner}/${repo}" (status ${treeRes.status}).`,
        });
      }

      const treeJson = (await treeRes.json()) as {
        tree?: Array<{ path?: string; type?: string; size?: number }>;
      };
      const supportedExt = /\.(ts|tsx|js|jsx|mjs|json|md|yml|yaml)$/i;
      const candidates = (treeJson.tree ?? [])
        .filter(
          (item) =>
            item.type === 'blob' &&
            item.path &&
            supportedExt.test(item.path) &&
            !item.path.includes('node_modules/') &&
            !item.path.startsWith('dist/') &&
            (item.size ?? 0) <= 120_000
        )
        .slice(0, 20);

      if (candidates.length === 0) {
        return res.status(400).json({
          error: 'No supported source files (.ts, .js, .json, .md) found in repository.',
        });
      }

      const fetchedFiles: ProjectFile[] = [];
      const nowIso = new Date().toISOString();

      await Promise.all(
        candidates.map(async (item) => {
          const filePath = item.path!;
          const encodedSegments = filePath
            .split('/')
            .map((seg) => encodeURIComponent(seg))
            .join('/');
          const contentRes = await fetch(
            `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedSegments}`,
            {
              headers: {
                Accept: 'application/vnd.github.raw+json',
                'User-Agent': 'RAJ-AI-Core',
              },
              signal: AbortSignal.timeout(8000),
            }
          );
          if (contentRes.ok) {
            const text = await contentRes.text();
            fetchedFiles.push({
              path: normalizePath(filePath),
              content: text,
              language: detectLanguage(filePath),
              updatedAt: nowIso,
            });
          }
        })
      );

      if (fetchedFiles.length === 0) {
        return res.status(400).json({
          error: 'Could not download file contents from GitHub.',
        });
      }

      const sandboxRun = await runProjectInSandbox(fetchedFiles);
      const updatedState = await trainer.syncWorkspaceFiles(
        fetchedFiles,
        `GitHub Sync: ${owner}/${repo}`,
        sandboxRun
      );

      return res.json({
        state: updatedState,
        importedCount: fetchedFiles.length,
        runResult: sandboxRun,
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'GitHub repository import failed';
      return res.status(500).json({ error: message });
    }
  });

  app.post('/api/sandbox/run', async (req, res) => {
    try {
      const { files, entryPath } = req.body as {
        files?: ProjectFile[];
        entryPath?: string;
      };
      if (!Array.isArray(files) || files.length === 0) {
        return res.status(400).json({ error: 'Project files array is required.' });
      }
      const result = await runProjectInSandbox(files, entryPath);
      return res.json(result);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Sandbox execution error';
      return res.status(500).json({ error: message });
    }
  });

  app.post('/api/engine/generate', async (req, res) => {
    try {
      const { instruction, files } = req.body as {
        instruction?: string;
        files?: ProjectFile[];
      };
      if (!instruction || !instruction.trim()) {
        return res.status(400).json({ error: 'Coding instruction is required.' });
      }
      if (!Array.isArray(files)) {
        return res
          .status(400)
          .json({ error: 'Project files context is required.' });
      }
      const parsed = await generateCodeWithGemini(instruction, files);
      return res.json(parsed);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Code generation failed';
      return res.status(500).json({ error: message });
    }
  });

  app.post('/api/engine/fix', async (req, res) => {
    try {
      const { instruction, files, diagnostics, logs, testResults } = req.body as {
        instruction?: string;
        files?: ProjectFile[];
        diagnostics?: Diagnostic[];
        logs?: SandboxLog[];
        testResults?: TestResult[];
      };

      if (!Array.isArray(files) || !Array.isArray(diagnostics)) {
        return res
          .status(400)
          .json({ error: 'Files and diagnostics are required.' });
      }
      const parsed = await fixCodeWithGemini(
        instruction || 'Fix failing sandbox diagnostics',
        files,
        diagnostics,
        logs ?? [],
        testResults ?? []
      );
      return res.json(parsed);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Automated fix failed';
      return res.status(500).json({ error: message });
    }
  });

  app.post('/api/engine/chat', async (req, res) => {
    try {
      const { message, history } = (req.body ?? {}) as {
        message?: string;
        history?: Array<{ role: 'user' | 'assistant'; text: string }>;
      };
      if (!message || !message.trim()) {
        return res.status(400).json({ error: 'Message is required.' });
      }

      const ai = getAiClient();
      const current = trainer.getState();
      const masteredModules = current.curriculum
        .filter((m) => m.status === 'mastered')
        .map((m) => `${m.title} (${m.targetPath}, score ${m.score}%)`)
        .join('; ');

      const recentHistory = Array.isArray(history)
        ? history
            .slice(-6)
            .map((h) => `${h.role === 'user' ? 'User' : 'RAJ AI'}: ${h.text}`)
            .join('\n')
        : '';

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `${recentHistory ? `Recent conversation:\n${recentHistory}\n\n` : ''}User: ${message.trim()}`,
        config: {
          systemInstruction: `You are RAJ AI Core (${current.currentVersion}), an autonomous coding & self-training AI.
Current verified training progress: ${current.trainingPercent.toFixed(1)}% (${current.masteredCount} of ${current.totalModules} modules mastered).
Mastered modules so far: ${masteredModules || 'Baseline initialization'}.
Respond directly, clearly, and concisely in the user's language (English, Hindi, or Hinglish if they write in Hinglish). If the user says "hi" or greets you, greet them warmly, confirm you are online, and briefly summarize what you have learned so far.`,
        },
      });

      const replyText = (response.text ?? '').trim();
      if (!replyText) {
        throw new Error('Empty reply received from model.');
      }

      return res.json({
        reply: replyText,
        version: current.currentVersion,
        trainingPercent: current.trainingPercent,
        respondedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Chat test failed';
      return res.status(500).json({ error: message });
    }
  });

  // Autonomous daily background training scheduler
  const checkAndTriggerScheduledTraining = async () => {
    if (!process.env.GEMINI_API_KEY) return;
    const current = trainer.getState();
    if (!current.schedule.enabled || current.isTrainingNow) return;
    if (!current.schedule.nextRunAt) return;
    if (Date.now() >= Date.parse(current.schedule.nextRunAt)) {
      try {
        console.log('[RAJ-AI Auto-Trainer] Running scheduled training cycle...');
        await trainer.runAutonomousCycle();
        console.log(
          `[RAJ-AI Auto-Trainer] Cycle complete. Training progress: ${trainer.getState().trainingPercent}%`
        );
      } catch (err) {
        console.error('[RAJ-AI Auto-Trainer] Scheduled cycle error:', err);
      }
    }
  };

  setTimeout(() => {
    void checkAndTriggerScheduledTraining();
  }, 5000);

  setInterval(() => {
    void checkAndTriggerScheduledTraining();
  }, 60_000);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RAJ AI Core server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start RAJ AI Core server:', err);
  process.exit(1);
});
