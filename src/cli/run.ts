// The terminal's command router: one line in, one CommandResult out.
// Routes to kubectl, docker or a small set of shell builtins. Lessons
// switch kubectl/docker on or off through `context.enabled`.

import { runBuiltin, BUILTINS } from './builtins';
export { WORKDIR } from './builtins';
import { runDocker } from './docker';
import { runKubectl } from './kubectl';
import { tokenize } from './tokenize';
import { result, notSupported, type CommandContext, type CommandResult } from './types';

/** Shell operators the simulated shell doesn't implement, found outside quotes. */
function shellOperator(line: string): string | undefined {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === "'" || ch === '"') quote = ch;
    else if (ch === '|' || ch === ';' || ch === '<' || ch === '>' || ch === '&' || ch === '`') return ch;
    else if (ch === '$' && line[i + 1] === '(') return '$(';
  }
  return undefined;
}

function operatorName(op: string): string {
  if (op === '|') return 'Pipes (|)';
  if (op === '<' || op === '>') return 'Redirection (< and >)';
  if (op === '&') return 'Background jobs and && chains';
  if (op === ';') return 'Running several commands with ;';
  return 'Command substitution';
}

export function runCommand(line: string, context: CommandContext): CommandResult {
  const { state } = context;
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) return result(state, []);
  const op = shellOperator(trimmed);
  if (op) {
    return result(
      state,
      [{ stream: 'err', text: `${notSupported(operatorName(op))} Run one command at a time.` }],
      2,
    );
  }
  const tokens = tokenize(trimmed);
  if (!tokens.ok) return result(state, [{ stream: 'err', text: `kubegame: ${tokens.error}` }], 2);
  const [cmd, ...args] = tokens.words;
  if (!cmd) return result(state, []);
  switch (cmd) {
    case 'kubectl':
      if (context.enabled?.kubectl === false) return unavailable(context, 'kubectl');
      return runKubectl(state, args);
    case 'docker':
      return runDocker(args, context);
    default:
      if (cmd in BUILTINS) return runBuiltin(cmd, args, context);
      return result(
        state,
        [
          {
            stream: 'err',
            text: `kubegame: ${cmd}: command not found. Type \`help\` to see what you can run.`,
          },
        ],
        127,
      );
  }
}

function unavailable(context: CommandContext, cmd: string): CommandResult {
  return result(
    context.state,
    [{ stream: 'err', text: `kubegame: ${cmd} is not available in this lesson.` }],
    1,
  );
}
