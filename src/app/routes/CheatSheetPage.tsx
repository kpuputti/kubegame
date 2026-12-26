import { Link } from 'react-router';
import { EmptyState } from '../../ui/common/EmptyState';
import { Page } from '../../ui/common/Page';

export function CheatSheetPage() {
  return (
    <Page title="Cheat sheet" subtitle="Commands and terms from the lessons you have completed.">
      <EmptyState title="Nothing here yet" action={<Link to="/">Start the first lesson</Link>}>
        Finish a lesson and its commands and terms show up here.
      </EmptyState>
    </Page>
  );
}
