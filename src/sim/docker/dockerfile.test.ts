import { parseDockerfile, parseJsonArray, parseKeyValues } from './dockerfile';

function instrs(text: string) {
  const r = parseDockerfile(text);
  if (!r.ok) throw new Error(r.error.message);
  return r;
}

function error(text: string) {
  const r = parseDockerfile(text);
  if (r.ok) throw new Error('expected an error');
  return r.error;
}

describe('parseDockerfile', () => {
  it('splits instructions, skipping comments, directives and blank lines', () => {
    const r = instrs('# syntax=docker/dockerfile:1\n\nFROM node:24-alpine\n# a comment\nWORKDIR /app\n');
    expect(r.instructions.map((i) => [i.name, i.args, i.line])).toEqual([
      ['FROM', 'node:24-alpine', 3],
      ['WORKDIR', '/app', 5],
    ]);
  });

  it('joins line continuations like BuildKit (indentation kept, comments dropped)', () => {
    const r = instrs('FROM alpine:3.22\nRUN apk add \\\n    curl \\\n# comment\n    git\n');
    expect(r.instructions[1]!.args).toBe('apk add     curl     git');
    expect(r.instructions[1]!.display).toBe('RUN apk add     curl     git');
    expect(r.instructions[1]!.line).toBe(2);
  });

  it('detects exec form vs shell form', () => {
    const r = instrs('FROM a\nCMD ["node", "server.js"]\nENTRYPOINT node app.js\nCMD [not json\n');
    expect(r.instructions[1]!.json).toEqual(['node', 'server.js']);
    expect(r.instructions[2]!.json).toBeUndefined();
    expect(r.instructions[3]!.json).toBeUndefined();
  });

  it('upper-cases keywords for display and warns about inconsistent casing', () => {
    const r = instrs('FROM a\nRUN x\nrun y\nCOPY a b\n');
    expect(r.instructions[2]!.display).toBe('RUN y');
    expect(r.warnings).toEqual([
      {
        rule: 'ConsistentInstructionCasing',
        line: 3,
        message: "Command 'run' should match the case of the command majority (uppercase)",
      },
    ]);
    const lower = instrs('from a\nrun x\nRUN y\n');
    expect(lower.warnings[0]!.message).toBe(
      "Command 'RUN' should match the case of the command majority (lowercase)",
    );
  });

  it('warns about shell-form CMD/ENTRYPOINT and legacy ENV', () => {
    const r = instrs('FROM a\nENV PORT 3000\nCMD node server.js\n');
    expect(r.warnings.map((w) => `${w.rule}:${w.line}`)).toEqual([
      'LegacyKeyValueFormat:2',
      'JSONArgsRecommended:3',
    ]);
  });

  it('reports unknown instructions with a suggestion', () => {
    expect(error('FROM a\nCOPPY . .\n')).toEqual({
      line: 2,
      message: 'dockerfile parse error on line 2: unknown instruction: COPPY (did you mean copy?)',
    });
    expect(error('FROM a\nFROBNICATE x\n').message).toBe(
      'dockerfile parse error on line 2: unknown instruction: FROBNICATE',
    );
  });

  it('checks argument counts', () => {
    expect(error('FROM\n').message).toBe(
      'dockerfile parse error on line 1: FROM requires either one or three arguments',
    );
    expect(error('FROM a b\n').message).toMatch(/FROM requires either one or three arguments/);
    expect(instrs('FROM a AS build\n').instructions).toHaveLength(1);
    expect(error('FROM a\nWORKDIR\n').message).toBe(
      'dockerfile parse error on line 2: WORKDIR requires exactly one argument',
    );
    expect(error('FROM a\nCOPY x\n').message).toBe(
      'dockerfile parse error on line 2: COPY requires at least two arguments, but only one was provided. Destination could not be determined',
    );
    expect(error('FROM a\nADD\n').message).toMatch(
      /ADD requires at least two arguments, but only zero were provided/,
    );
    expect(error('FROM a\nENV\n').message).toMatch(/ENV requires at least one argument/);
    expect(error('FROM a\nRUN\n').message).toMatch(/RUN requires at least one argument/);
  });

  it('rejects empty Dockerfiles', () => {
    expect(error('# only a comment\n\n')).toEqual({ line: 0, message: 'the Dockerfile cannot be empty' });
  });
});

describe('parseKeyValues', () => {
  it('parses key=value pairs with quotes and escapes', () => {
    expect(parseKeyValues('A=1 B="two words" C=\'x y\' D=a\\ b E=')).toEqual([
      ['A', '1'],
      ['B', 'two words'],
      ['C', 'x y'],
      ['D', 'a b'],
      ['E', ''],
    ]);
    expect(parseKeyValues('Q="say \\"hi\\""')).toEqual([['Q', 'say "hi"']]);
  });

  it('parses the legacy "key value" form', () => {
    expect(parseKeyValues('GREETING hello world')).toEqual([['GREETING', 'hello world']]);
    expect(parseKeyValues('ALONE')).toEqual([['ALONE', '']]);
  });
});

describe('parseJsonArray', () => {
  it('accepts only arrays of strings', () => {
    expect(parseJsonArray(' ["a","b"] ')).toEqual(['a', 'b']);
    expect(parseJsonArray('[1]')).toBeUndefined();
    expect(parseJsonArray('{"a":1}')).toBeUndefined();
    expect(parseJsonArray('node app.js')).toBeUndefined();
  });
});
