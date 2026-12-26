import { ran } from '../../../lessons/goals';
import { runLines } from '../../../lessons/scenario';
import { advanceBy } from '../../../lessons/scenario';
import type { PuzzleDef, Rule } from '../../../lessons/types';
import { isPodReady } from '../../../sim/kinds/pod';
import { normaliseImageRef } from '../../../sim/images';
import { createState } from '../../../sim/state';
import { getObject } from '../../../sim/store';
import { SPROUT_API, sproutwiseImages } from '../../images';

const IMAGE = `${SPROUT_API}:1.0`;
const FILE = 'sprout-api.yaml';

const manifest = (image: string) => `apiVersion: v1
kind: Pod
metadata:
  name: sprout-api
spec:
  containers:
    - name: sprout-api
      image: ${image}
      ports:
        - containerPort: 8080
`;

// Theo's manifest, with a typo in the image name.
const THEOS_MANIFEST = manifest(IMAGE.replace('sprout-api:', 'sprot-api:'));

/** Changes to the Pod must come from the manifest. Looking and deleting are fine. */
const fixTheManifest: Rule = {
  id: 'fix-the-manifest',
  label: `Make the fix in ${FILE} and apply it (kubectl apply -f)`,
  broken: ({ history }) => {
    const other = history.find(
      (h) =>
        h.exitCode === 0 &&
        h.calls.some(
          (c) => c.kind === 'Pod' && (c.verb === 'create' || c.verb === 'update' || c.verb === 'patch'),
        ) &&
        !/^kubectl\s+apply\b/.test(h.command),
    );
    return other
      ? `\`${other.command}\` changed the Pod without the manifest. Press Reset, then fix ${FILE} and apply it.`
      : undefined;
  },
};

export const puzzle: PuzzleDef = {
  title: 'Get sprout-api running',
  brief:
    `Theo's \`sprout-api\` Pod never starts. His manifest is open in the editor as \`${FILE}\`. ` +
    `Find out what's wrong, fix the manifest and apply it, then check in the app's logs that it's listening on port 8080. ` +
    `Theo pushed the image as \`${IMAGE}\`.`,
  setup: () => {
    const start = createState({ seed: 6, images: sproutwiseImages(), files: { [FILE]: THEOS_MANIFEST } });
    const run = runLines(start, [`kubectl apply -f ${FILE}`]);
    // Theo applied it a little while ago: the Pod is already in pull back-off.
    return advanceBy(run.state, 45);
  },
  enabled: { kubectl: true, docker: false },
  editor: { path: FILE, content: THEOS_MANIFEST },
  goals: [
    {
      id: 'describe',
      label: 'Find out why it fails: describe the Pod (kubectl describe pod sprout-api)',
      check: (ctx) => ran(ctx, /^kubectl\s+describe\s+(pods?|po)(\s|\/|$)/),
    },
    {
      id: 'image',
      label: `sprout-api uses the image ${IMAGE}`,
      check: ({ state }) => {
        const image = getObject(state, 'Pod', 'sprout-api')?.spec.containers[0]?.image;
        return image !== undefined && normaliseImageRef(image) === normaliseImageRef(IMAGE);
      },
    },
    {
      id: 'ready',
      label: 'sprout-api is Running with READY 1/1',
      check: ({ state }) => {
        const pod = getObject(state, 'Pod', 'sprout-api');
        return pod !== undefined && pod.status.phase === 'Running' && isPodReady(pod);
      },
    },
    {
      id: 'logs',
      label: 'Read its logs (kubectl logs sprout-api)',
      check: (ctx) => ran(ctx, /^kubectl\s+logs\s+(-\S+\s+)*(pod\/)?sprout-api(\s|$)/),
    },
  ],
  rules: [fixTheManifest],
  hints: [
    "`kubectl logs` can't help yet: the container has never run. In the `describe` output, read the Warning events near the bottom. What did the registry say about the image?",
    `The Failed event says the image was not found. Compare the image in ${FILE} with the one Theo pushed, letter by letter.`,
    `In the editor, change \`sprot-api\` to \`sprout-api\` on the image line and press Apply (or run \`kubectl apply -f ${FILE}\`). ` +
      'When `kubectl get pods` shows READY 1/1, run `kubectl logs sprout-api`.',
  ],
  win: [
    { who: 'theo', text: 'listening on port 8080. So it was one missing letter. Of course it was.' },
    { who: 'rosa', text: 'sprout-api lives in the cluster now! Telling the investors.' },
  ],
  suggestions: [
    'kubectl get pods',
    'kubectl describe pod sprout-api',
    `kubectl apply -f ${FILE}`,
    'kubectl logs sprout-api',
  ],
  solution: [
    'kubectl describe pod sprout-api',
    `@write ${FILE}`,
    `kubectl apply -f ${FILE}`,
    '@wait 15',
    'kubectl logs sprout-api',
  ],
  solutionFiles: { [FILE]: manifest(IMAGE) },
};
