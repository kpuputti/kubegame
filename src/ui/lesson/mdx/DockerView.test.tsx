// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { DockerView } from './DockerView';

afterEach(cleanup);

test('shows the images and containers a session ends with, cached layers marked', () => {
  render(
    <DockerView
      workspace="sprout-api"
      docker={{ pulled: ['node:24-alpine'] }}
      host="pebble"
      commands={[
        'docker build -t sprout-api:1.0 .',
        "@edit server.js VERSION = '1.0' -> VERSION = '1.1'",
        'docker build -t sprout-api:1.1 .',
        'docker run -d --name api -p 8080:8080 sprout-api:1.1',
      ]}
      caption="Two builds"
    />,
  );
  const diagram = screen.getByRole('img');
  expect(diagram.getAttribute('aria-label')).toContain('pebble.');
  expect(diagram.getAttribute('aria-label')).toContain('sprout-api:1.1 (5 layer blocks: 1 new, 3 cached)');
  expect(diagram.getAttribute('aria-label')).toContain('api running on 0.0.0.0:8080->8080/tcp');
  expect(diagram.textContent).toContain('RUN npm install --omit=dev');
  expect(screen.getByText('Two builds')).toBeTruthy();
});
