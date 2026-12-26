// Components lesson.mdx files can use. Add new shared components here.

import type { ReactNode } from 'react';
import type { StepProps } from '../split';
import { Callout } from './Callout';
import { ClusterView } from './ClusterView';
import { Command } from './Command';
import { DockerView } from './DockerView';
import { Line, Story } from './Story';
import { Transcript } from './Transcript';

/** An explainer step. The lesson shell shows one step at a time. */
export function Step({ children }: StepProps) {
  return <>{children}</>;
}

/** Inline glossary term (styled; listed in the lesson's meta.terms). */
function Term({ children }: { children?: ReactNode }) {
  return <dfn className="term">{children}</dfn>;
}

export const lessonComponents = {
  Story,
  Line,
  Step,
  Callout,
  Command,
  ClusterView,
  DockerView,
  Transcript,
  Term,
};
