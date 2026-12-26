import { deploymentReady } from '../../../lessons/goals';
import { advanceBy, runLines } from '../../../lessons/scenario';
import type { QuizDef } from '../../../lessons/types';
import { normaliseImageRef } from '../../../sim/images';
import { isTerminating } from '../../../sim/kinds/pod';
import { createState } from '../../../sim/state';
import { getObject, listObjects } from '../../../sim/store';
import type { SimState } from '../../../sim/types';
import { SPROUT_API, sproutwiseImages } from '../../images';
import { sproutApiDeployment } from '../../manifests';

const FILE = 'sprout-api.yaml';

/** sprout-api from its manifest (3 × 1.1), running, then `lines`. */
const apiThen =
  (seed: number, lines: string[], seconds = 30) =>
  () => {
    const start = createState({
      seed,
      images: sproutwiseImages(),
      files: { [FILE]: sproutApiDeployment(3, '1.1') },
    });
    const deployed = advanceBy(runLines(start, [`kubectl apply -f ${FILE}`]).state, 30);
    return lines.length ? advanceBy(runLines(deployed, lines).state, seconds) : deployed;
  };

const live = (state: SimState) =>
  listObjects(state, 'Pod').filter((p) => !isTerminating(p) && p.metadata.labels?.app === 'sprout-api');

const imageOf = (state: SimState, podName: string) =>
  normaliseImageRef(getObject(state, 'Pod', podName)?.spec.containers[0]?.image ?? '');

export const quiz: QuizDef = {
  questions: [
    {
      id: 'scale-then-apply',
      kind: 'predict',
      prompt:
        'sprout-api was created from `sprout-api.yaml`, which says `replicas: 3`. During the rush you ran `kubectl scale deployment sprout-api --replicas=5`. Later, someone runs `kubectl apply -f sprout-api.yaml` with the file unchanged. How many sprout-api Pods are left running a minute later?',
      stepRef: 'scale',
      setup: apiThen(91, ['kubectl scale deployment sprout-api --replicas=5']),
      run: [`kubectl apply -f ${FILE}`],
      seconds: 60,
      options: [
        {
          id: 'three',
          text: 'Three: the file says 3, so apply sets replicas back to 3',
          correct: true,
          explanation:
            'Right. Apply makes the Deployment match the file, and the file still says `replicas: 3`. After a `kubectl scale`, change the file too.',
        },
        {
          id: 'five',
          text: "Five: the file didn't change, so apply leaves the Deployment alone",
          explanation:
            'Apply sets every field in the file to the file’s value wherever the cluster differs. The cluster says 5 and the file says 3, so apply sets it to 3. Whether the file changed since last time doesn’t matter.',
        },
        {
          id: 'eight',
          text: 'Eight: apply adds the file’s 3 Pods to the 5 already running',
          explanation:
            "There's only one Deployment, and apply changes its replicas field. The file asks for 3 in total, not 3 more.",
        },
      ],
      outcome: (state) => {
        const n = live(state).length;
        return n === 3 ? 'three' : n === 5 ? 'five' : 'eight';
      },
    },
    {
      id: 'surge-math',
      kind: 'choice',
      prompt:
        'A Deployment has `replicas: 4` and the default strategy (`maxSurge` and `maxUnavailable` both 25%). During a rolling update, not counting Pods that are already Terminating, what is the most Pods it can have, and the fewest available?',
      stepRef: 'strategy',
      options: [
        {
          id: 'five-three',
          text: 'At most 5 Pods, and at least 3 available',
          correct: true,
          explanation:
            'Right. 25% of 4 is exactly 1, so maxSurge is 1 (4 + 1 = 5) and maxUnavailable is 1 (4 − 1 = 3).',
        },
        {
          id: 'five-four',
          text: 'At most 5 Pods, and at least 4 available',
          explanation:
            'maxUnavailable rounds down, but 25% of 4 is exactly 1, so one Pod may be unavailable: at least 3, not 4.',
        },
        {
          id: 'four-four',
          text: 'At most 4 Pods, and at least 4 available',
          explanation:
            'That would need maxSurge and maxUnavailable both set to 0, which the API server refuses because the rollout could never make progress. 25% of 4 is 1 for each.',
        },
        {
          id: 'eight-zero',
          text: 'At most 8 Pods, and at least 0 available',
          explanation:
            'The percentages are of `replicas`: 25% of 4 is 1 extra Pod and 1 unavailable Pod, not a whole new set.',
        },
      ],
    },
    {
      id: 'stuck',
      kind: 'predict',
      prompt:
        'sprout-api runs 3 Pods of 1.1 with the default strategy. Someone runs `kubectl set image deployment/sprout-api sprout-api=registry.sproutwise.example/sprout-api:1.2`, but 1.2 was never pushed to the registry. What does `kubectl get pods` show a minute later?',
      stepRef: 'undo',
      setup: apiThen(92, []),
      run: [`kubectl set image deployment/sprout-api sprout-api=${SPROUT_API}:1.2`],
      seconds: 60,
      options: [
        {
          id: 'safe',
          text: 'The three 1.1 Pods still running, plus one new Pod that can’t pull its image',
          correct: true,
          explanation:
            'Right. With 3 replicas, maxUnavailable rounds down to 0, so no old Pod is removed until a new one is available, and the new one never is. The rollout is stuck, but the old Pods keep serving.',
        },
        {
          id: 'replaced',
          text: 'Three new Pods, all failing to pull the image',
          explanation:
            'With 3 replicas, maxUnavailable is 0, so the Deployment only removes an old Pod once a new one is available. The first new Pod never gets ready, so the rollout stops there.',
        },
        {
          id: 'down',
          text: 'Only one new Pod, failing: the old Pods were deleted first',
          explanation:
            'Deleting the old Pods first is what `type: Recreate` does, but it would then start three new Pods, not one. With 3 replicas the default rolling update can’t remove any old Pod first (maxUnavailable rounds down to 0), so all three keep running.',
        },
      ],
      outcome: (state) => {
        const pods = live(state);
        const old = pods.filter((p) => imageOf(state, p.metadata.name).endsWith(':1.1')).length;
        if (old === 3 && pods.length === 4) return 'safe';
        return old === 0 && pods.length === 1 ? 'down' : 'replaced';
      },
    },
    {
      id: 'undo-fix',
      kind: 'fix',
      mode: 'command',
      prompt:
        "Theo's release of `sprout-api:v2.0` is stuck: that tag doesn't exist. Change this command so it takes sprout-api back to the revision before.",
      stepRef: 'undo',
      setup: apiThen(93, [`kubectl set image deployment/sprout-api sprout-api=${SPROUT_API}:v2.0`]),
      initial: 'kubectl rollout history deployment/sprout-api',
      seconds: 30,
      check: (state) => {
        const image = getObject(state, 'Deployment', 'sprout-api')?.spec.template.spec.containers[0]?.image;
        return (
          image !== undefined &&
          normaliseImageRef(image) === normaliseImageRef(`${SPROUT_API}:1.1`) &&
          deploymentReady(state, 'sprout-api', 3)
        );
      },
      reference: 'kubectl rollout undo deployment/sprout-api',
      explanation:
        '`kubectl rollout history` only lists revisions. `kubectl rollout undo deployment/sprout-api` puts the previous revision’s Pod template back.',
    },
    {
      id: 'old-rs',
      kind: 'choice',
      prompt:
        'A rollout of sprout-api from 1.1 to 2.0 has finished. What happened to the ReplicaSet that ran the 1.1 Pods?',
      stepRef: 'rollout',
      options: [
        {
          id: 'kept',
          text: "It's still there with 0 replicas, so a rollback can scale it up again",
          correct: true,
          explanation:
            'Right. The Deployment keeps old ReplicaSets, scaled to 0, as its revision history. `kubectl rollout undo` makes one current again, and the Deployment scales it back up.',
        },
        {
          id: 'deleted',
          text: 'It was deleted when the rollout finished',
          explanation:
            'The Deployment keeps old ReplicaSets (up to 10 by default) at 0 replicas. `kubectl get rs` still lists it.',
        },
        {
          id: 'running',
          text: 'It still runs its 1.1 Pods next to the new ones',
          explanation: 'Once the rollout finishes, the old ReplicaSet is scaled to 0: all Pods run 2.0.',
        },
        {
          id: 'changed',
          text: 'Its Pod template was changed to 2.0',
          explanation:
            'A changed template means a new hash and a new ReplicaSet. The old ReplicaSet keeps its 1.1 template.',
        },
      ],
    },
  ],
};
