import { createState } from '../state';
import { seedRng } from '../rng';
import { contentHash, digestOf, randomHex64, shortId } from './hash';
import {
  basename,
  byteLength,
  dirname,
  exists,
  globToRegExp,
  hasGlob,
  isDir,
  isFile,
  listDir,
  matchPath,
  mkdir,
  normPath,
  resolvePath,
} from './fs';
import { findLocalImage, imageSizes, tagImage } from './localImages';
import { fullRef, normaliseRef, parseRef } from './refs';
import { enableDocker, makeRegistryImage } from './setup';
import { envToVars, expandTemplate, mergeEnv } from './template';
import { buildkitSize, humanSize } from './units';

describe('units', () => {
  it('formats like go-units HumanSizeWithPrecision', () => {
    expect(humanSize(0)).toBe('0B');
    expect(humanSize(999)).toBe('999B');
    expect(humanSize(8192)).toBe('8.19kB');
    expect(humanSize(12288)).toBe('12.3kB');
    expect(humanSize(1_000_000)).toBe('1MB');
    expect(humanSize(226_000_000)).toBe('226MB');
    expect(humanSize(1_234_567_890)).toBe('1.23GB');
    expect(buildkitSize(3_623_710)).toBe('3.624MB');
  });
});

describe('hash', () => {
  it('is deterministic and hex', () => {
    expect(digestOf('a')).toBe(digestOf('a'));
    expect(digestOf('a')).not.toBe(digestOf('b'));
    expect(digestOf('a')).toMatch(/^[0-9a-f]{64}$/);
    expect(randomHex64(seedRng('x'))).toMatch(/^[0-9a-f]{64}$/);
    expect(shortId('sha256:0123456789abcdef')).toBe('0123456789ab');
    expect(contentHash('x')).toBe(contentHash('x'));
  });
});

describe('refs', () => {
  it('parses familiar and qualified references', () => {
    expect(parseRef('nginx')).toEqual({
      ok: true,
      value: {
        ref: 'nginx:latest',
        repo: 'nginx',
        tag: 'latest',
        host: 'docker.io',
        path: 'library/nginx',
        full: 'docker.io/library/nginx:latest',
        defaultTag: true,
      },
    });
    const local = parseRef('localhost:5000/team/hello:1.0');
    expect(local.ok && local.value).toMatchObject({
      repo: 'localhost:5000/team/hello',
      path: 'team/hello',
      host: 'localhost:5000',
    });
    expect(normaliseRef('docker.io/library/node:24')).toBe('node:24');
    expect(normaliseRef('index.docker.io/user/app')).toBe('user/app:latest');
    expect(fullRef('user/app:2')).toBe('docker.io/user/app:2');
    expect(fullRef('BAD REF')).toBe('BAD REF');
  });

  it('rejects invalid references', () => {
    expect(parseRef('')).toEqual({ ok: false, error: 'invalid reference format' });
    expect(parseRef('a b')).toEqual({ ok: false, error: 'invalid reference format' });
    expect(parseRef('img@sha256:x')).toEqual({ ok: false, error: 'invalid reference format' });
    expect(parseRef('img:-bad')).toEqual({ ok: false, error: 'invalid reference format' });
    expect(parseRef('my_-app')).toEqual({ ok: false, error: 'invalid reference format' });
    expect(parseRef('MyApp:1')).toEqual({
      ok: false,
      error: 'invalid reference format: repository name (library/MyApp) must be lowercase',
    });
  });
});

describe('template', () => {
  it('expands $VAR, ${VAR} and nested defaults', () => {
    const vars = { PORT: '8080', EMPTY: '' };
    expect(expandTemplate('port $PORT/${PORT}', vars)).toBe('port 8080/8080');
    expect(expandTemplate('${MISSING:-${PORT}}', vars)).toBe('8080');
    expect(expandTemplate('${EMPTY:-fallback}', vars)).toBe('fallback');
    expect(expandTemplate('${MISSING}x$MISSING', vars)).toBe('x');
    expect(expandTemplate('cost: $5 and $', vars)).toBe('cost: $5 and $');
    expect(envToVars(['A=1', 'B=x=y', 'C'])).toEqual({ A: '1', B: 'x=y' });
    expect(mergeEnv(['A=1', 'B=2'], ['B=3', 'C=4'])).toEqual(['A=1', 'B=3', 'C=4']);
  });
});

describe('fs', () => {
  it('normalises and resolves paths', () => {
    expect(normPath('/a/./b/../c/')).toBe('/a/c');
    expect(normPath('a//b')).toBe('a/b');
    expect(resolvePath('/app', 'src/x.js')).toBe('/app/src/x.js');
    expect(resolvePath('/app', '/etc/x')).toBe('/etc/x');
    expect(dirname('/app/x.js')).toBe('/app');
    expect(dirname('/x')).toBe('/');
    expect(basename('/app/x.js')).toBe('x.js');
    expect(byteLength('héllo')).toBe(6);
  });

  it('answers file and directory questions', () => {
    const fs = { '/app/a.js': { content: '' }, '/app/lib/b.js': { content: '' }, '/data/': { content: '' } };
    expect(isFile(fs, '/app/a.js')).toBe(true);
    expect(isDir(fs, '/app')).toBe(true);
    expect(isDir(fs, '/data')).toBe(true);
    expect(isDir(fs, '/usr')).toBe(true);
    expect(isDir(fs, '/nope')).toBe(false);
    expect(exists(fs, '/app/lib')).toBe(true);
    expect(listDir(fs, '/app')).toEqual(['a.js', 'lib']);
    mkdir(fs, '/srv/www');
    expect(isDir(fs, '/srv/www')).toBe(true);
  });

  it('matches Dockerfile-style globs', () => {
    expect(hasGlob('*.js')).toBe(true);
    expect(hasGlob('src/a.js')).toBe(false);
    expect(globToRegExp('package*.json').test('package-lock.json')).toBe(true);
    expect(matchPath('*.js', 'a.js')).toBe(true);
    expect(matchPath('*.js', 'src/a.js')).toBe(false);
    expect(matchPath('src/**/*.ts', 'src/a/b/c.ts')).toBe(true);
    expect(matchPath('**/node_modules', 'node_modules')).toBe(true);
    expect(matchPath('file?.txt', 'file1.txt')).toBe(true);
    expect(matchPath('[ab].txt', 'a.txt')).toBe(true);
  });
});

describe('setup and local images', () => {
  it('pre-pulls images and registers lesson images built on a base', () => {
    const s = enableDocker(createState(), {
      pulled: ['nginx:1.27', 'acme/site:1'],
      registryImages: [
        {
          ref: 'acme/site:1',
          base: 'nginx:1.27',
          layers: [{ createdBy: 'COPY site/ /usr/share/nginx/html/ # buildkit', sizeBytes: 20_000 }],
          fs: { '/usr/share/nginx/html/index.html': { content: '<h1>Acme</h1>\n' } },
        },
      ],
    });
    const site = findLocalImage(s.docker!, 'acme/site:1')!;
    const nginx = findLocalImage(s.docker!, 'nginx:1.27')!;
    expect(site.layers.length).toBe(nginx.layers.length + 1);
    expect(site.behaviour.staticRoot).toBe('/usr/share/nginx/html');
    expect(site.fs['/usr/share/nginx/html/index.html']!.content).toBe('<h1>Acme</h1>\n');
    expect(findLocalImage(s.docker!, site.id.slice(0, 6))).toBe(site);
    expect(findLocalImage(s.docker!, `sha256:${site.id}`)).toBe(site);
    expect(imageSizes(site).diskUsage).toBeGreaterThan(imageSizes(site).contentSize);
  });

  it('throws on bad lesson configuration', () => {
    expect(() => enableDocker(createState(), { pulled: ['nope:1'] })).toThrow(/unknown image to pre-pull/);
    expect(() => makeRegistryImage({ ref: 'Bad Ref' }, {}, 0)).toThrow(/invalid registry image ref/);
    expect(() => makeRegistryImage({ ref: 'a:1', base: 'missing:1' }, {}, 0)).toThrow(/unknown base image/);
    expect(makeRegistryImage({ ref: 'a:1' }, {}, 0).config.workdir).toBe('/');
  });

  it('tagging moves a tag and prunes the untagged image', () => {
    const s = enableDocker(createState(), { pulled: ['busybox:1.37', 'alpine:3.22'] });
    const d = s.docker!;
    const alpine = findLocalImage(d, 'alpine:3.22')!;
    tagImage(d, alpine, 'busybox:1.37');
    expect(findLocalImage(d, 'busybox:1.37')).toBe(alpine);
    expect(d.images).toHaveLength(1);
  });
});
