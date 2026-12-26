import { EmptyState } from '../../ui/common/EmptyState';
import { Page } from '../../ui/common/Page';

export function CourseMapPage() {
  return (
    <Page
      title="Course map"
      subtitle="You just joined a tiny startup as its first platform engineer. Learn containers and Kubernetes one puzzle at a time."
    >
      <EmptyState title="No lessons yet">Lessons will appear here as they are added.</EmptyState>
    </Page>
  );
}
