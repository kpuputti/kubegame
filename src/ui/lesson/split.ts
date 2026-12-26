// Splits a compiled lesson.mdx into its story and explainer steps.
// Without a `wrapper` component, an MDX module's default export returns the
// top-level content as a fragment, so the blocks can be picked out by type.

import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import type { MDXComponents, MDXContent } from 'mdx/types';

export interface StepBlock {
  id: string;
  title: string;
  content: ReactNode;
}

export interface LessonBlocks {
  story?: ReactNode;
  steps: StepBlock[];
  /** Top-level content that is neither a Story nor a Step (a mistake in the lesson file). */
  stray: number;
}

export interface StepProps {
  id: string;
  title: string;
  children?: ReactNode;
}

export function splitLesson(
  Content: MDXContent,
  components: MDXComponents & { Story: unknown; Step: unknown },
): LessonBlocks {
  const tree = Content({ components }) as ReactElement<{ children?: ReactNode }>;
  const blocks: LessonBlocks = { steps: [], stray: 0 };
  for (const child of Children.toArray(tree.props.children)) {
    if (typeof child === 'string' && !child.trim()) continue;
    if (isValidElement(child) && child.type === components.Story) {
      blocks.story = child;
    } else if (isValidElement<StepProps>(child) && child.type === components.Step) {
      blocks.steps.push({ id: child.props.id, title: child.props.title, content: child.props.children });
    } else {
      blocks.stray++;
    }
  }
  return blocks;
}
