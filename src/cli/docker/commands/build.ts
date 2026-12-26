// docker build (BuildKit: `docker buildx build`).

import { buildImage } from '../../../sim/docker/build';
import { arr, bool, str } from '../../flags';
import { notSupported } from '../../types';
import { renderBuildError, renderPlain, renderTty } from '../buildOutput';
import { argCountError, DockerError, parse, type Dctx } from '../context';

export function build(ctx: Dctx, words: string[]): number {
  const { flags, args } = parse(
    words,
    [
      { name: 'tag', short: 't', type: 'stringArray' },
      { name: 'file', short: 'f', type: 'string' },
      { name: 'no-cache', type: 'bool' },
      { name: 'progress', type: 'string' },
      { name: 'quiet', short: 'q', type: 'bool' },
      { name: 'pull', type: 'bool', unsupported: true },
      { name: 'build-arg', type: 'stringArray', unsupported: true },
      { name: 'platform', type: 'string', unsupported: true },
      { name: 'target', type: 'string', unsupported: true },
      { name: 'secret', type: 'stringArray', unsupported: true },
      { name: 'label', type: 'stringArray', unsupported: true },
      { name: 'push', type: 'bool', unsupported: true },
      { name: 'load', type: 'bool' },
    ],
    'build',
  );
  if (args.length !== 1) throw argCountError('build', 'exactly 1 argument');
  const progress = str(flags, 'progress') ?? 'auto';
  if (!['auto', 'tty', 'plain', 'quiet'].includes(progress)) {
    throw new DockerError(notSupported(`--progress=${progress}`));
  }
  const quiet = bool(flags, 'quiet') || progress === 'quiet';
  const file = str(flags, 'file');
  const report = buildImage(ctx.state, {
    tags: arr(flags, 'tag'),
    context: args[0]!,
    ...(file !== undefined ? { file } : {}),
    noCache: bool(flags, 'no-cache'),
  });
  if (report.unsupported) throw new DockerError(notSupported(report.unsupported));
  // The build takes simulated time: running containers keep going meanwhile.
  for (let i = 0; i < Math.round(report.totalSeconds); i++) ctx.advance();
  if (quiet) {
    if (report.ok) ctx.out(`sha256:${report.image!.id}`);
    else ctx.err(renderBuildError(report));
    return report.ok ? 0 : 1;
  }
  const progressText = progress === 'plain' ? renderPlain(report) : renderTty(report);
  if (progressText) ctx.out(progressText);
  if (!report.ok) {
    ctx.err(renderBuildError(report));
    return 1;
  }
  return 0;
}
