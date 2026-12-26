import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { lessonMetas } from '../../lessons/registry';
import { useProgress } from '../../progress/useProgress';
import { EmptyState } from '../../ui/common/EmptyState';
import { Page } from '../../ui/common/Page';
import { buildCheatSheet } from '../../ui/cheatsheet/cheatsheet';
import styles from './CheatSheetPage.module.css';

export function CheatSheetPage() {
  const progress = useProgress();
  const [query, setQuery] = useState('');
  const sheet = useMemo(() => buildCheatSheet(lessonMetas, progress, query), [progress, query]);
  const anyDone = lessonMetas.some((m) => progress.lessons[m.id]?.completedAt);

  return (
    <Page title="Cheat sheet" subtitle="Commands and terms from the lessons you have completed.">
      {!anyDone ? (
        <EmptyState title="Nothing here yet" action={<Link to="/">Start the first lesson</Link>}>
          Finish a lesson and its commands and terms show up here.
        </EmptyState>
      ) : (
        <>
          <label className={styles.search}>
            <span className="visually-hidden">Filter the cheat sheet</span>
            <input
              type="search"
              name="cheatsheet-filter"
              placeholder="Filter commands and terms…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div className={styles.columns}>
            <section aria-labelledby="cs-commands">
              <h2 id="cs-commands">Commands</h2>
              {sheet.commands.length === 0 ? (
                <p className={styles.none}>No matching commands.</p>
              ) : (
                <dl className={styles.list}>
                  {sheet.commands.map((c) => (
                    <div key={`${c.lesson.id}:${c.command}`} className={styles.item}>
                      <dt>
                        <code>{c.command}</code>
                      </dt>
                      <dd>
                        {c.description} <span className={styles.from}>Lesson {c.lesson.order}</span>
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </section>
            <section aria-labelledby="cs-terms">
              <h2 id="cs-terms">Glossary</h2>
              {sheet.terms.length === 0 ? (
                <p className={styles.none}>No matching terms.</p>
              ) : (
                <dl className={styles.list}>
                  {sheet.terms.map((t) => (
                    <div key={`${t.lesson.id}:${t.term}`} className={styles.item}>
                      <dt>{t.term}</dt>
                      <dd>
                        {t.definition} <span className={styles.from}>Lesson {t.lesson.order}</span>
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </section>
          </div>
        </>
      )}
    </Page>
  );
}
