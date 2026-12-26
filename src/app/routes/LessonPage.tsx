import { Link, useParams } from 'react-router';
import { EmptyState } from '../../ui/common/EmptyState';
import { Page } from '../../ui/common/Page';

export function LessonPage() {
  const { lessonId } = useParams();
  return (
    <Page title="Lesson">
      <EmptyState
        title={`Lesson "${lessonId ?? ''}" not found`}
        action={<Link to="/">Back to the course map</Link>}
      >
        This lesson doesn&apos;t exist yet.
      </EmptyState>
    </Page>
  );
}
