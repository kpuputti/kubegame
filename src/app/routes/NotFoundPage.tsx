import { Link } from 'react-router';
import { EmptyState } from '../../ui/common/EmptyState';
import { Page } from '../../ui/common/Page';

export function NotFoundPage() {
  return (
    <Page title="404">
      <EmptyState
        title='Error from server (NotFound): pages "this-one" not found'
        action={<Link to="/">Back to the course map</Link>}
      />
    </Page>
  );
}
