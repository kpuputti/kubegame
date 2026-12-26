import { createHashRouter } from 'react-router';
import { Layout } from './Layout';
import { CheatSheetPage } from './routes/CheatSheetPage';
import { CourseMapPage } from './routes/CourseMapPage';
import { NotFoundPage } from './routes/NotFoundPage';
import { RouteLoading } from './routes/RouteLoading';

// Hash routing keeps the build a plain static site that works from any
// sub-path without server rewrites (see docs/DECISIONS.md).
export function createAppRouter() {
  return createHashRouter([
    {
      element: <Layout />,
      children: [
        { index: true, element: <CourseMapPage /> },
        // Lessons pull in the simulator, CodeMirror and Motion: load them on demand.
        {
          path: 'lesson/:lessonId',
          lazy: async () => ({ Component: (await import('./routes/LessonPage')).LessonPage }),
          // Shown while the lesson code loads on a fresh page load straight into a lesson.
          HydrateFallback: RouteLoading,
        },
        { path: 'cheatsheet', element: <CheatSheetPage /> },
        // Dev-only sandbox; the production build leaves it out (see docs/DECISIONS.md).
        ...(import.meta.env.DEV
          ? [
              {
                path: 'playground',
                lazy: async () => ({ Component: (await import('./routes/PlaygroundPage')).PlaygroundPage }),
                HydrateFallback: RouteLoading,
              },
            ]
          : []),
        { path: '*', element: <NotFoundPage /> },
      ],
    },
  ]);
}
