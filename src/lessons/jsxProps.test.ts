import { expect, it } from 'vitest';
import { findComponents, parseJsxProps } from './jsxProps';

it('parses string, literal and bare props', () => {
  expect(
    parseJsxProps(
      ` docker lines={['a', "b's", \`c\`]} files={{ 'x.yaml': 'k: {v}' }} caption="It's {fine}" seed={3}`,
    ),
  ).toEqual({
    docker: true,
    lines: ['a', "b's", 'c'],
    files: { 'x.yaml': 'k: {v}' },
    caption: "It's {fine}",
    seed: 3,
  });
});

it('finds every component of a name, with props spanning lines', () => {
  const src = `text <Transcript
  workspace="sprout-api"
  lines={['docker build -t a .', '@wait 2']}
  docker={{ pulled: ['node:24-alpine'] }}
/> more <DockerView commands={['docker ps']} /> <Transcript lines={['x']} />`;
  expect(findComponents(src, 'Transcript')).toEqual([
    {
      workspace: 'sprout-api',
      lines: ['docker build -t a .', '@wait 2'],
      docker: { pulled: ['node:24-alpine'] },
    },
    { lines: ['x'] },
  ]);
  expect(findComponents(src, 'DockerView')).toEqual([{ commands: ['docker ps'] }]);
});
