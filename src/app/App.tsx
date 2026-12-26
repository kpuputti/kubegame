import { useState } from 'react';
import { RouterProvider } from 'react-router';
import { ProgressStore } from '../progress/store';
import { browserStorage, ProgressProvider } from '../progress/useProgress';
import { createAppRouter } from './router';

export function App() {
  const [router] = useState(createAppRouter);
  const [progress] = useState(() => new ProgressStore(browserStorage()));
  return (
    <ProgressProvider store={progress}>
      <RouterProvider router={router} />
    </ProgressProvider>
  );
}
