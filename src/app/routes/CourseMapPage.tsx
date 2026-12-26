import { Link } from 'react-router';
import { lessonMetas, lessonStatus, nextLesson, type LessonStatus } from '../../lessons/registry';
import { useProgress, useProgressStore } from '../../progress/useProgress';
import { EmptyState } from '../../ui/common/EmptyState';
import { Page } from '../../ui/common/Page';
import { ProgressTools } from '../../ui/progress/ProgressTools';
import styles from './CourseMapPage.module.css';

const STATUS_LABEL: Record<LessonStatus, string> = { locked: 'Locked', available: 'Ready', done: 'Done' };

export function CourseMapPage() {
  const progress = useProgress();
  const store = useProgressStore();
  const next = nextLesson(lessonMetas, progress);
  const done = lessonMetas.filter((m) => lessonStatus(m, progress) === 'done').length;

  return (
    <Page
      title="Course map"
      subtitle="You just joined a tiny startup as its first platform engineer. Learn containers and Kubernetes one puzzle at a time."
    >
      {store.loadError && (
        <p className={styles.warning} role="alert">
          {store.loadError}
        </p>
      )}
      {lessonMetas.length === 0 ? (
        <EmptyState title="No lessons yet">Lessons will appear here as they are added.</EmptyState>
      ) : (
        <>
          <p className={styles.overall}>
            {done} of {lessonMetas.length} lessons done
          </p>
          <ol className={styles.lessons}>
            {lessonMetas.map((m) => {
              const status = lessonStatus(m, progress);
              const isNext = next?.id === m.id && status === 'available';
              const body = (
                <>
                  <span className={styles.order} aria-hidden="true">
                    {status === 'done' ? '✓' : m.order}
                  </span>
                  <span className={styles.text}>
                    <span className={styles.lessonTitle}>
                      <span className="visually-hidden">Lesson {m.order}: </span>
                      <span>{m.title}</span>
                    </span>
                    <span className={styles.summary}>{m.summary}</span>
                  </span>
                  <span className={styles.meta}>
                    <span className={styles[status]}>{STATUS_LABEL[status]}</span>
                    <span className={styles.minutes}>~{m.minutes} min</span>
                  </span>
                </>
              );
              return (
                <li key={m.id} className={isNext ? styles.next : undefined}>
                  {status === 'locked' ? (
                    <div className={`${styles.card} ${styles.cardLocked}`} aria-disabled="true">
                      {body}
                      <span className="visually-hidden">Finish the earlier lessons to unlock this one.</span>
                    </div>
                  ) : (
                    // No aria-label: the visible text (with a hidden "Lesson N:") is the
                    // link's name, so speech-input users can say what they see.
                    <Link className={styles.card} to={`/lesson/${m.id}`}>
                      {body}
                      {isNext && (
                        <span className={styles.continue}>
                          {progress.lessons[m.id] ? 'Continue' : 'Start'} →
                        </span>
                      )}
                    </Link>
                  )}
                </li>
              );
            })}
          </ol>
        </>
      )}
      <ProgressTools />
    </Page>
  );
}
