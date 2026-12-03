/** Output rendering: console summary, JSON, PR comment markdown, agent prompt. */

import { formatScore } from './gate';
import { statusBreakdown } from './report';
import type { RunResult, Span, Survivor } from './types';

export const COMMENT_MARKER = '<!-- mutantgate:comment -->';
export const PRO_URL = 'https://polar.sh/mutantgate';

export function scopeString(spans: readonly Span[], limit = 8): string {
  const parts = spans.map((span) => (span.start === span.end ? `${span.path}:${span.start}` : `${span.path}:${span.start}-${span.end}`));
  if (parts.length <= limit) return parts.join(', ');
  return `${parts.slice(0, limit).join(', ')} … (+${parts.length - limit} more)`;
}

export function planLabel(result: RunResult): string {
  const map: Record<string, string> = {
    free: 'Free',
    solo: 'Solo Pro',
    team: 'Team',
    'self-hosted': 'Self-hosted',
  };
  return map[result.license.plan] ?? result.license.plan;
}

export interface ConsoleOptions {
  color?: boolean;
  verbose?: boolean;
}

export function renderConsole(result: RunResult, options: ConsoleOptions = {}): string {
  const color = options.color ?? false;
  const bold = (text: string) => (color ? `\u001b[1m${text}\u001b[0m` : text);
  const red = (text: string) => (color ? `\u001b[31m${text}\u001b[0m` : text);
  const green = (text: string) => (color ? `\u001b[32m${text}\u001b[0m` : text);
  const yellow = (text: string) => (color ? `\u001b[33m${text}\u001b[0m` : text);

  const lines: string[] = [];
  lines.push(`MutantGate ${result.version} — diff mutation score`);
  lines.push(`Range:   ${result.base}...${result.head} (${result.rangeMode})`);

  if (result.skipped) {
    lines.push(`Scope:   nothing to score — ${result.skipReason ?? 'no mutable files changed'}`);
    lines.push(`Result:  ${yellow('SKIPPED')} (exit ${result.gate.exitCode})`);
    return lines.join('\n');
  }

  lines.push(
    `Scope:   ${result.scope.files.length} file(s), ${result.scope.spans.length} range(s), ${result.scope.totalChangedLines} changed line(s)`,
  );
  lines.push(`         ${scopeString(result.scope.spans, 12) || '(none)'}`);
  if (result.profile) lines.push(`Profile: ${result.profile}`);

  const score = result.score;
  if (score) {
    const status = result.gate.passed ? green('PASS') : red('FAIL');
    lines.push(
      `Score:   ${bold(formatScore(score.score))} (threshold ${result.threshold}%, mode ${result.mode})  ${status}`,
    );
    lines.push(
      `Mutants: ${score.detected} detected, ${score.undetected} undetected, ${score.total} in scope` +
        (Object.keys(score.counts).length ? ` — ${statusBreakdown(score.counts)}` : ''),
    );
    if (score.missingReportFiles.length > 0) {
      lines.push(
        yellow(
          `Warning: no report entry for ${score.missingReportFiles.join(', ')} (stale or partial report).`,
        ),
      );
    }
    if (score.survivors.length > 0) {
      lines.push('');
      lines.push(`Surviving mutants (${score.survivors.length}):`);
      for (const survivor of score.survivors.slice(0, 20)) {
        const location = survivor.column === undefined ? `${survivor.file}:${survivor.line}` : `${survivor.file}:${survivor.line}:${survivor.column}`;
        lines.push(
          `  ${location.padEnd(34)} ${survivor.mutator.padEnd(20)} ${mutantArrow(survivor).padEnd(22)} ${survivor.status}`,
        );
      }
      if (score.survivors.length > 20) lines.push(`  … and ${score.survivors.length - 20} more (see the JSON report)`);
    }
  } else {
    lines.push(`Score:   n/a — no mutants inside the changed lines`);
  }

  lines.push(`Plan:    ${planLabel(result)}`);

  if (!result.license.pro) {
    lines.push('');
    lines.push(
      'Free mode: console/JSON summary and the threshold gate. PR comments, agent fix prompts and team policies need Pro ($12/repo/month, $99/repo/year).',
    );
    lines.push(`         ${PRO_URL}`);
  }
  if (result.commentUrl) {
    lines.push(`Comment: ${result.commentUrl}`);
  }

  for (const warning of result.warnings) {
    lines.push(yellow(`warning: ${warning}`));
  }
  for (const warning of result.license.warnings ?? []) {
    lines.push(yellow(`license: ${warning}`));
  }

  lines.push('');
  lines.push(`Verdict: ${result.gate.verdict} (exit ${result.gate.exitCode}) — ${result.gate.message}`);
  return lines.join('\n');
}

function mutantArrow(survivor: Survivor): string {
  return survivor.replacement ? `→ ${truncate(survivor.replacement, 20)}` : '(equivalent?)';
}

function truncate(text: string, limit: number): string {
  const clean = text.replace(/\s+/g, ' ');
  return clean.length <= limit ? clean : `${clean.slice(0, limit - 1)}…`;
}

export function renderJson(result: RunResult): string {
  return `${JSON.stringify(result, null, 2)}\n`;
}

export interface MarkdownOptions {
  repositoryUrl?: string;
  commitSha?: string;
  repository?: string;
  pullRequest?: number;
  maxSurvivors?: number;
  /** Text used instead of the survivor table when the plan is not Pro. */
  freeFallback?: boolean;
}

function escapeCell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function link(result: RunResult, file: string, line: number, options: MarkdownOptions): string {
  const label = `\`${file}:${line}\``;
  if (!options.repositoryUrl) return label;
  const sha = options.commitSha && /^[0-9a-f]{7,40}$/i.test(options.commitSha) ? options.commitSha : 'HEAD';
  return `[${label}](${options.repositoryUrl.replace(/\.git$/, '')}/blob/${sha}/${file}#L${line})`;
}

/**
 * The PR comment. It is deliberately short: a score, the one line that explains
 * it, and the survivors a reviewer should look at. Everything else goes into a
 * collapsed block.
 */
export function renderMarkdownReport(result: RunResult, options: MarkdownOptions = {}): string {
  const maxSurvivors = options.maxSurvivors ?? 25;
  const score = result.score;
  const lines: string[] = [COMMENT_MARKER];
  const thresholdNote = `threshold ${result.threshold}% · mode ${result.mode}`;

  if (result.skipped) {
    lines.push(
      `### MutantGate — nothing to score`,
      '',
      `No mutable TypeScript/JavaScript file changed in this pull request (${result.skipReason ?? 'no changed source files'}).`,
      '',
      `<sub>${thresholdNote} · ${planLabel(result)}</sub>`,
    );
    return lines.join('\n');
  }

  if (!score || score.score === null) {
    lines.push(
      `### MutantGate — no mutants in the changed lines`,
      '',
      `The diff (${result.scope.totalChangedLines} changed line(s) in ${result.scope.files.length} file(s)) produced no mutants. Nothing to score.`,
      '',
      `Scope: ${scopeString(result.scope.spans) || 'none'}`,
      '',
      `<sub>${thresholdNote} · ${planLabel(result)}</sub>`,
    );
    return lines.join('\n');
  }

  const verdict = result.gate.passed
    ? result.gate.verdict === 'weak'
      ? '⚠️ below threshold (not blocking)'
      : '✅ pass'
    : '❌ below threshold';

  lines.push(`### MutantGate — diff mutation score: **${formatScore(score.score)}** ${verdict}`);
  lines.push('');
  lines.push(
    `**${score.detected} of ${score.total}** injected bugs in the changed lines were caught by the test suite.`,
  );
  lines.push('');
  lines.push(`| Metric | Value |`);
  lines.push(`| --- | --- |`);
  lines.push(`| Diff mutation score | **${formatScore(score.score)}** (${thresholdNote}) |`);
  lines.push(`| Changed lines scored | ${result.scope.totalChangedLines} in ${result.scope.files.length} file(s) |`);
  lines.push(`| Detected / undetected | ${score.detected} / ${score.undetected} |`);
  lines.push(`| Statuses | ${statusBreakdown(score.counts) || 'none'} |`);
  lines.push('');

  if (score.survivors.length === 0) {
    lines.push(`No surviving mutants in the changed lines. `);
  } else {
    lines.push(`#### Surviving mutants (${score.survivors.length})`);
    lines.push('');
    lines.push(`Each row is a behaviour your tests did not notice. Review the test that should have caught it.`);
    lines.push('');
    lines.push(`| # | Location | Mutation | Status |`);
    lines.push(`| ---: | --- | --- | --- |`);
    score.survivors.slice(0, maxSurvivors).forEach((survivor, index) => {
      const location = link(result, survivor.file, survivor.line, options);
      const mutation = `${escapeCell(survivor.mutator)}${survivor.replacement ? ` → \`${escapeCell(truncate(survivor.replacement, 40))}\`` : ''}`;
      lines.push(`| ${index + 1} | ${location} | ${mutation} | ${survivor.status} |`);
    });
    if (score.survivors.length > maxSurvivors) {
      lines.push(`| … | ${score.survivors.length - maxSurvivors} more | see the JSON report artifact | |`);
    }
    lines.push('');
    lines.push(
      options.freeFallback
        ? '_Free mode shows the first survivors only. Pro adds the agent fix prompt that turns each survivor into a test task._'
        : '_Ask your agent to fix these: `mutantgate-fix-prompt.md` was generated for this run._',
    );
  }

  lines.push('');
  lines.push('<details><summary>Scope and run details</summary>');
  lines.push('');
  lines.push(`- Range: \`${result.base}...${result.head}\` (${result.rangeMode})`);
  lines.push(`- Stryker scope: \`${result.scope.mutateArgs || 'n/a'}\``);
  if (result.profile) lines.push(`- Profile: ${result.profile}`);
  for (const warning of result.warnings) lines.push(`- Warning: ${warning}`);
  for (const warning of result.license.warnings ?? []) lines.push(`- License: ${warning}`);
  lines.push('');
  lines.push('</details>');
  lines.push('');
  lines.push(
    `<sub>${planLabel(result)} · mutation testing only covers changed lines; a high score is evidence, not a guarantee. · [MutantGate](${PRO_URL})</sub>`,
  );
  return lines.join('\n');
}

export interface PromptOptions {
  maxSurvivors?: number;
  repository?: string;
  runCommand?: string;
}

/**
 * The agent fix prompt (Pro). Written for Claude Code / Codex / any coding
 * agent: one survivor, one behaviour that is untested, one instruction that
 * forbids declaring victory without a failing-then-passing test.
 */
export function renderAgentPrompt(result: RunResult, options: PromptOptions = {}): string {
  const survivors = result.score?.survivors ?? [];
  const max = options.maxSurvivors ?? 50;
  const lines: string[] = [];
  const repo = options.repository ?? 'this repository';
  const command =
    options.runCommand ??
    `npx mutantgate --base ${result.base} --head ${result.head} --threshold ${result.threshold} --report reports/mutation/mutation.json`;

  lines.push(`# MutantGate fix prompt`);
  lines.push('');
  lines.push(
    `Mutation testing found ${survivors.length} mutant(s) inside the lines changed by \`${result.base}...${result.head}\` in ${repo} that your test suite does not catch. A surviving mutant is a small, mechanical change to the production code that keeps every existing test green — in other words, a behaviour that is currently untested.`,
  );
  lines.push('');
  lines.push(`Diff mutation score: ${formatScore(result.score?.score ?? null)} (threshold ${result.threshold}%).`);
  lines.push('');
  lines.push('## Task');
  lines.push('');
  lines.push('For each surviving mutant below:');
  lines.push('');
  lines.push('1. Open the production file at the given line and read the exact expression that was mutated.');
  lines.push(
    '2. Add or strengthen a unit test that fails when the mutation is applied and passes with the original code. Assert on observable behaviour (return value, thrown error, emitted call), not on implementation details.',
  );
  lines.push(
    '3. Do not change production code just to raise the score. Change it only if the mutant exposes a real bug; in that case fix the bug, explain it, and keep the test.',
  );
  lines.push('4. Keep tests deterministic: no network, no sleeps, no reliance on the current date or random values.');
  lines.push(
    '5. If a mutant is equivalent (the change cannot alter behaviour), say so explicitly instead of writing a test for it.',
  );
  lines.push('');
  lines.push('## Surviving mutants');
  lines.push('');

  survivors.slice(0, max).forEach((survivor, index) => {
    const location = survivor.column === undefined
      ? `${survivor.file}:${survivor.line}`
      : `${survivor.file}:${survivor.line}:${survivor.column}`;
    lines.push(`### ${index + 1}. ${location} — ${survivor.mutator}`);
    lines.push('');
    lines.push(`- Mutation: ${survivor.replacement ? `\`${survivor.replacement}\`` : '(see report)'}`);
    lines.push(`- Status: ${survivor.status}${survivor.status === 'NoCoverage' ? ' (no test even executed this line)' : ' (tests ran and still passed)'}`);
    if (survivor.endLine && survivor.endLine !== survivor.line) lines.push(`- Mutation spans lines ${survivor.line}-${survivor.endLine}`);
    lines.push('');
  });

  if (survivors.length > max) {
    lines.push(`_(${survivors.length - max} more survivors are in the JSON report; fix these first.)_`);
    lines.push('');
  }

  lines.push('## Definition of done');
  lines.push('');
  lines.push('- Each new test fails if the listed mutation is applied by hand.');
  lines.push(
    '- The suite still passes, and the diff mutation score for this range rises to at least the threshold.',
  );
  lines.push('- Report which mutants you covered, which you judged equivalent (with a reason), and any production bug you found.');
  lines.push('');
  lines.push('## Re-run');
  lines.push('');
  lines.push('```bash');
  lines.push(command);
  lines.push('```');
  return lines.join('\n');
}
