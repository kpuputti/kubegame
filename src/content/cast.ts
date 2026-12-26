// The story's characters (see docs/STORY.md). Lessons refer to them by id in <Line who="…">.

export interface Character {
  id: string;
  name: string;
  role: string;
  /** Accent hue for the card. */
  hue: number;
  /** Machine characters speak in status lines. */
  machine?: boolean;
}

export const CAST = {
  rosa: { id: 'rosa', name: 'Rosa Lindqvist', role: 'Co-founder & CEO', hue: 330 },
  theo: { id: 'theo', name: 'Theo Mbeki', role: 'Backend developer', hue: 35 },
  kit: { id: 'kit', name: 'Kit Arden', role: 'Infrastructure mentor', hue: 190 },
  pebble: { id: 'pebble', name: 'Pebble', role: 'The office server', hue: 90, machine: true },
} as const satisfies Record<string, Character>;

export type CharacterId = keyof typeof CAST;
