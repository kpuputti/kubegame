// The cheat sheet builds itself from the meta.ts of completed lessons.

import type { LessonCommand, LessonMeta, LessonTerm } from '../../lessons/types';
import type { Progress } from '../../progress/schema';

export interface CheatSheet {
  commands: (LessonCommand & { lesson: LessonMeta })[];
  terms: (LessonTerm & { lesson: LessonMeta })[];
}

export function buildCheatSheet(metas: readonly LessonMeta[], progress: Progress, query = ''): CheatSheet {
  const done = metas.filter((m) => progress.lessons[m.id]?.completedAt);
  const q = query.trim().toLowerCase();
  const hit = (...texts: string[]) => !q || texts.some((t) => t.toLowerCase().includes(q));
  const seenCommands = new Set<string>();
  const key = (command: string) => command.trim().replace(/\s+/g, ' ');
  const commands = done
    .flatMap((lesson) => lesson.commands.map((c) => ({ ...c, lesson })))
    // A command listed again by a later lesson keeps its first entry.
    .filter((c) => !seenCommands.has(key(c.command)) && seenCommands.add(key(c.command)))
    .filter((c) => hit(c.command, c.description));
  const seen = new Set<string>();
  const terms = done
    .flatMap((lesson) => lesson.terms.filter((t) => hit(t.term, t.definition)).map((t) => ({ ...t, lesson })))
    // A term introduced again later keeps its first definition.
    .filter((t) => !seen.has(t.term.toLowerCase()) && seen.add(t.term.toLowerCase()))
    .sort((a, b) => a.term.localeCompare(b.term));
  return { commands, terms };
}
