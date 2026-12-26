// The shape of a lesson. Lessons live in src/content/lessons/NN-slug/ and
// only configure shared components: meta.ts, lesson.mdx, puzzle.ts, quiz.ts.

import type { MDXContent } from 'mdx/types';
import type { CommandContext } from '../cli/types';
import type { CharacterId } from '../content/cast';
import type { CommandRecord } from '../ui/sim/session';
import type { SimState } from '../sim/types';

export interface LessonSource {
  title: string;
  url: string;
}

export interface LessonTerm {
  term: string;
  /** One or two plain sentences, in the course's own words. */
  definition: string;
}

export interface LessonCommand {
  command: string;
  description: string;
}

export interface LessonMeta {
  /** Folder name, e.g. "06-pods". Used in URLs and progress. */
  id: string;
  order: number;
  title: string;
  /** One line for the course map. */
  summary: string;
  minutes: number;
  /** Lesson ids that must be completed first. */
  prerequisites: string[];
  objectives: string[];
  terms: LessonTerm[];
  commands: LessonCommand[];
  /** Official documentation backing every factual claim in the lesson. */
  sources: LessonSource[];
}

// ---------------------------------------------------------------- puzzle

export interface PuzzleContext {
  state: SimState;
  /** Every command run so far in this attempt (oldest first). */
  history: readonly CommandRecord[];
}

export interface Goal {
  id: string;
  /** Shown in the checklist, e.g. "3 pods labelled app=web are Running". */
  label: string;
  check: (ctx: PuzzleContext) => boolean;
}

export interface Rule {
  id: string;
  /** Shown under the goals, e.g. "Don't delete pods by hand". */
  label: string;
  /** Returns a message when the rule is broken, else undefined. */
  broken: (ctx: PuzzleContext) => string | undefined;
}

export interface PuzzleFile {
  path: string;
  content: string;
  /** Default: `manifest` for .yaml/.yml files (YAML, lint, Apply), else `file` (plain text, saved as you type). */
  kind?: 'manifest' | 'file';
}

export interface PuzzleAction {
  /** Button text, e.g. "Power node-3 back on". */
  label: string;
  /** The directive it runs: `@node-up <node>` or `@node-down <node>`. */
  line: string;
  /**
   * When set, the button stays disabled until this returns true, so a learner
   * can't press it at a moment that would leave the puzzle unsolvable.
   */
  availableWhen?: (state: SimState) => boolean;
  /** Shown beside the disabled button: what to wait for. Required with `availableWhen`. */
  waitLabel?: string;
}

export interface PuzzleDef {
  title: string;
  /** What the learner should achieve, in a sentence or two. */
  brief: string;
  /** Initial sim state. Must be deterministic (seeded). */
  setup: () => SimState;
  /** Which CLIs the terminal accepts. Defaults to both. */
  enabled?: CommandContext['enabled'];
  /** Files shown in editor tabs (and saved in the workspace). */
  editor?: PuzzleFile | PuzzleFile[];
  /** Show the diagram (default true). */
  diagram?: boolean;
  /** Docker lessons: show the Docker host (and optionally a registry) instead of the cluster. */
  docker?: { host: string; registry?: string };
  /** Offer the control plane layer toggle (lesson 5 onwards). */
  controlPlane?: boolean;
  /** Start the sim clock running (default true). */
  autoplay?: boolean;
  goals: Goal[];
  rules?: Rule[];
  /** Nudge, bigger nudge, the full answer. */
  hints: [string, string, string];
  /** Commands offered as clickable "type this for me" buttons (early lessons). */
  suggestions?: string[];
  /**
   * Buttons that change the world around the cluster, such as powering a node
   * back on. Each runs one script directive (`@node-up node-3`); a reference
   * solution presses one by including the same line.
   */
  actions?: PuzzleAction[];
  /** The small win the characters notice once it's solved (docs/STORY.md), shown in the "Puzzle solved" dialog. */
  win: { who: CharacterId; text: string }[];
  /**
   * Reference solution: terminal lines, run in order by a test. A line
   * `@write <path>` writes `solutionFiles[path]` into the workspace first.
   */
  solution: string[];
  solutionFiles?: Record<string, string>;
  /** Sim seconds the test lets the cluster run after the solution (default 120). */
  settleSeconds?: number;
}

// ---------------------------------------------------------------- quiz

export interface ChoiceOption {
  id: string;
  text: string;
  correct?: boolean;
  /** Why this option is right or wrong. Shown after answering. */
  explanation: string;
}

interface QuestionBase {
  id: string;
  prompt: string;
  /** Explainer step id to link back to when answered wrongly. */
  stepRef?: string;
}

export interface ChoiceQuestion extends QuestionBase {
  kind: 'choice';
  options: ChoiceOption[];
}

/** "Predict the outcome": the sim plays the scenario out after answering. */
export interface PredictQuestion extends QuestionBase {
  kind: 'predict';
  setup: () => SimState;
  /** Commands run after the learner answers (a function when they need names from the start state). */
  run: string[] | ((state: SimState) => string[]);
  /** Sim seconds to play after the commands. */
  seconds: number;
  /** The commands are meant to fail: the error is the outcome being predicted. */
  expectsError?: boolean;
  options: ChoiceOption[];
  /** Which option the final state proves right. A test checks it matches `correct`. */
  outcome: (state: SimState) => string;
}

/** "Fix the YAML / command": checked by applying it in the sim, never by string match. */
export interface FixQuestion extends QuestionBase {
  kind: 'fix';
  mode: 'yaml' | 'command';
  setup: () => SimState;
  /** The broken manifest or command the learner starts from. */
  initial: string;
  /** For yaml mode: the workspace path the manifest is applied from. */
  file?: string;
  /** Sim seconds to run after applying before checking. */
  seconds: number;
  /** Is the cluster now in the state the question asks for? */
  check: (state: SimState) => boolean;
  /** A correct answer, used by tests (and shown after a wrong attempt). */
  reference: string;
  /** Explanation shown after answering. */
  explanation: string;
}

export type Question = ChoiceQuestion | PredictQuestion | FixQuestion;

export interface QuizDef {
  questions: Question[];
  /** Fraction needed to pass (default 0.8). */
  passRatio?: number;
}

// ---------------------------------------------------------------- lesson

export interface Lesson {
  meta: LessonMeta;
  Content: MDXContent;
  puzzle: PuzzleDef;
  quiz: QuizDef;
}
