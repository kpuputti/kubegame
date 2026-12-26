// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { App } from './App';

afterEach(cleanup);

test('renders the shell with navigation and the course map', () => {
  window.location.hash = '#/';
  render(<App />);
  expect(screen.getByRole('navigation', { name: 'Main' })).toBeTruthy();
  expect(screen.getByRole('heading', { level: 1, name: 'Course map' })).toBeTruthy();
});

test('unknown routes show the not-found page', () => {
  window.location.hash = '#/nope';
  render(<App />);
  expect(screen.getByRole('heading', { level: 1, name: '404' })).toBeTruthy();
});
