// Quick, screenshot-free playthroughs of each lesson, for the course-order
// specs (milestone gates: lessons played in sequence from a fresh profile).
// Each flow starts on the course map and ends with the lesson complete.

import { expect, type Page } from '@playwright/test';
import {
  answerChoice,
  answerPredict,
  playQuiz,
  replaceEditorText,
  terminalOutput,
  typeCommand,
} from './helpers';

export interface LessonFlow {
  /** Course map link text, e.g. /Lesson 1: It works on my laptop/. */
  link: RegExp;
  /** Lesson id, as in the URL. */
  id: string;
  /** Lesson title as shown on the course map. */
  title: string;
  steps: number;
  solve: (page: Page) => Promise<void>;
  quizTotal: number;
  /** Answers the question with this prompt (heading text), right or wrong. */
  answer: (page: Page, prompt: string, correct: boolean) => Promise<void>;
}

const REMINDERS = 'registry.sproutwise.example/sprout-reminders:1.0';
const PUSHED = 'registry.sproutwise.example/sprout-api:1.1';
const API = 'registry.sproutwise.example/sprout-api:1.1';
const WEB = 'registry.sproutwise.example/sprout-web:1.0';

export const SPROUT_API_DOCKERFILE = `FROM node:24-alpine
WORKDIR /app
COPY package.json .
RUN npm install --omit=dev
COPY server.js .
EXPOSE 8080
CMD ["node", "server.js"]
`;

/** server.js as lesson 2's puzzle starts it (src/content/world.ts). */
export const SERVER_JS = `const express = require('express');

const VERSION = '1.0';
const port = process.env.PORT || 8080;
const app = express();

app.get('/', (req, res) => {
  res.json({ status: 'ok', plants: 3 });
});

console.log(\`sprout-api \${VERSION} starting\`);
console.log('loaded 3 watering schedules');
app.listen(port, () => console.log(\`listening on port \${port}\`));
`;

const POD_FIXED = `apiVersion: v1
kind: Pod
metadata:
  name: sprout-api
spec:
  containers:
    - name: sprout-api
      image: registry.sproutwise.example/sprout-api:1.1
      ports:
        - containerPort: 8080
`;

export const NOTES_FIXED = `apiVersion: v1
kind: Pod
metadata:
  name: notes
spec:
  containers:
    - name: notes
      image: nginx:1.27
      ports:
        - containerPort: 80
`;

function unknown(prompt: string): never {
  throw new Error(`unknown question: ${prompt}`);
}

export const LESSON_01: LessonFlow = {
  link: /Lesson 1: It works on my laptop/,
  id: '01-works-on-my-laptop',
  title: 'It works on my laptop',
  steps: 4,
  solve: async (page) => {
    await typeCommand(page, `docker run ${REMINDERS}`);
    await expect(terminalOutput(page)).toContainText('fern: water today');
    await typeCommand(page, `docker run --name morning ${REMINDERS}`);
    await typeCommand(page, 'docker ps -a');
  },
  quizTotal: 5,
  answer: async (page, prompt, correct) => {
    if (prompt.includes('What does the image contain?')) {
      await answerChoice(page, correct ? 'The script, plus the Node.js runtime' : 'Only the script');
    } else if (prompt.includes('three times')) {
      await answerPredict(page, correct ? 'Three, all stopped' : 'One: the same container');
    } else if (prompt.includes('virtual machine')) {
      await answerChoice(page, correct ? "It's a process that shares" : 'Docker compiles');
    } else if (prompt.includes('no Node.js installed')) {
      await answerPredict(page, correct ? 'The reminders print' : 'The container fails');
    } else if (prompt.includes('Fix the command')) {
      if (correct) await page.getByRole('textbox', { name: 'Command' }).fill(`docker run ${REMINDERS}`);
      await page.getByRole('button', { name: 'Run and check' }).click();
    } else unknown(prompt);
  },
};

export const LESSON_02: LessonFlow = {
  link: /Lesson 2: Images and layers/,
  id: '02-images-and-layers',
  title: 'Images and layers',
  steps: 4,
  solve: async (page) => {
    await replaceEditorText(page, SPROUT_API_DOCKERFILE, 'Editor for Dockerfile');
    await typeCommand(page, 'docker build -t sprout-api:1.0 .');
    await expect(terminalOutput(page)).toContainText('naming to docker.io/library/sprout-api:1.0', {
      timeout: 10_000,
    });
    await page.getByRole('tab', { name: 'server.js' }).click();
    await replaceEditorText(
      page,
      SERVER_JS.replace("const VERSION = '1.0';", "const VERSION = '1.1';"),
      'Editor for server.js',
    );
    await typeCommand(page, 'docker build -t sprout-api:1.1 .');
    await expect(terminalOutput(page)).toContainText('CACHED [4/5] RUN npm install --omit=dev', {
      timeout: 10_000,
    });
    await typeCommand(page, `docker tag sprout-api:1.1 ${PUSHED}`);
    await typeCommand(page, `docker push ${PUSHED}`);
  },
  quizTotal: 5,
  answer: async (page, prompt, correct) => {
    if (prompt.includes('Which Dockerfile instruction')) {
      await answerChoice(page, correct ? 'CMD' : 'RUN');
    } else if (prompt.includes('to "1.1.0" in package.json')) {
      await answerPredict(page, correct ? 'and every step after it' : 'Only COPY server.js .');
    } else if (prompt.includes("Theo's Dockerfile has COPY . .")) {
      await answerPredict(page, correct ? 'and then npm install too' : 'None');
    } else if (prompt.includes('What does docker tag')) {
      await answerChoice(page, correct ? 'Adds a second name' : 'Uploads the image');
    } else if (prompt.includes('Fix the command')) {
      if (correct) await page.getByRole('textbox', { name: 'Command' }).fill(`docker push ${PUSHED}`);
      await page.getByRole('button', { name: 'Run and check' }).click();
    } else unknown(prompt);
  },
};

export const LESSON_03: LessonFlow = {
  link: /Lesson 3: Running containers/,
  id: '03-running-containers',
  title: 'Running containers',
  steps: 4,
  solve: async (page) => {
    await typeCommand(page, 'docker logs web');
    await expect(terminalOutput(page)).toContainText('API_URL is not set');
    await typeCommand(page, 'docker stop api');
    await typeCommand(page, 'docker rm api web');
    await typeCommand(page, `docker run -d --name api -p 8080:8080 ${API}`);
    await typeCommand(page, `docker run -d --name web -p 80:3000 -e API_URL=http://pebble:8080 ${WEB}`);
    await typeCommand(page, 'curl http://localhost');
    await expect(terminalOutput(page)).toContainText('<h1>Your plants</h1>');
  },
  quizTotal: 5,
  answer: async (page, prompt, correct) => {
    if (prompt.includes('What does curl http://localhost:8080')) {
      await answerPredict(page, correct ? 'It fails' : 'random port');
    } else if (prompt.includes('-p 8081:3000')) {
      await answerChoice(page, correct ? "machine's port 8081" : 'On both');
    } else if (prompt.includes('You run the same command again')) {
      await answerPredict(page, correct ? 'It fails with Conflict' : 'A new web starts');
    } else if (prompt.includes('Fix the command')) {
      if (correct) {
        await page
          .getByRole('textbox', { name: 'Command' })
          .fill(`docker run -d --name web -p 80:3000 -e API_URL=http://pebble:8080 ${WEB}`);
      }
      await page.getByRole('button', { name: 'Run and check' }).click();
    } else if (prompt.includes('power supply fails')) {
      await answerChoice(page, correct ? 'They stop with Pebble' : 'Docker moves them');
    } else unknown(prompt);
  },
};

const deployment = (replicas: number, version: string) => `apiVersion: apps/v1
kind: Deployment
metadata:
  name: sprout-api
spec:
  replicas: ${replicas}
  selector:
    matchLabels:
      app: sprout-api
  template:
    metadata:
      labels:
        app: sprout-api
    spec:
      containers:
        - name: sprout-api
          image: registry.sproutwise.example/sprout-api:${version}
`;

export const LESSON_04: LessonFlow = {
  link: /Lesson 4: Desired state/,
  id: '04-desired-state',
  title: 'Desired state',
  steps: 4,
  solve: async (page) => {
    await page.getByRole('combobox', { name: 'Speed' }).selectOption('8');
    await replaceEditorText(page, deployment(3, '1.1'));
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(page.getByRole('listitem').filter({ hasText: 'running and ready (done)' })).toBeVisible({
      timeout: 30_000,
    });
    await typeCommand(page, 'kubectl get pods');
    // Delete one of the 1.1 Pods (the 1.1 template hash comes first in the name).
    const text = (await terminalOutput(page).textContent()) ?? '';
    const name = /sprout-api-869c5749bf-[a-z0-9]{5}/.exec(text)?.[0];
    expect(name).toBeTruthy();
    await typeCommand(page, `kubectl delete pod ${name}`);
  },
  quizTotal: 5,
  answer: async (page, prompt, correct) => {
    if (prompt.includes('Which of these is declarative?')) {
      await answerChoice(page, correct ? 'A file that says' : 'Three docker run');
    } else if (prompt.includes('What does its controller do?')) {
      await answerChoice(page, correct ? 'Nothing, but it keeps watching' : 'It stops for good');
    } else if (prompt.includes('20 seconds after the delete')) {
      await answerPredict(page, correct ? 'Three: a new Pod' : 'Two: you deleted one');
    } else if (prompt.includes('One minute later')) {
      await answerPredict(page, correct ? 'the last thing' : 'already deleting it');
    } else if (prompt.includes('four copies')) {
      if (correct) await replaceEditorText(page, deployment(4, '1.1'));
      await page.getByRole('button', { name: 'Apply', exact: true }).click();
    } else unknown(prompt);
  },
};

export const LESSON_05: LessonFlow = {
  link: /Lesson 5: Cluster architecture/,
  id: '05-cluster-architecture',
  title: 'Cluster architecture',
  steps: 4,
  solve: async (page) => {
    await page.getByRole('combobox', { name: 'Speed' }).selectOption('8');
    await typeCommand(page, 'kubectl describe node node-3');
    await expect(terminalOutput(page)).toContainText('Kubelet stopped posting node status.');
    // Disabled until the control plane has replaced node-3's Pod.
    const plugIn = page.getByRole('button', { name: 'Plug node-3 back in' });
    await expect(plugIn).toBeDisabled();
    await expect(
      page.getByRole('listitem').filter({ hasText: 'may still show Terminating) (done)' }),
    ).toBeVisible({
      timeout: 30_000,
    });
    // The replacement's name is fixed by the puzzle's seed.
    await typeCommand(
      page,
      'kubectl get events --field-selector involvedObject.name=sprout-api-869c5749bf-l75nq',
    );
    await expect(terminalOutput(page)).toContainText(
      'Successfully assigned default/sprout-api-869c5749bf-l75nq',
    );
    await plugIn.click();
  },
  quizTotal: 5,
  answer: async (page, prompt, correct) => {
    if (prompt.includes('Where does the cluster keep it?')) {
      await answerChoice(page, correct ? 'In etcd' : 'In kubectl');
    } else if (prompt.includes('What gives it one?')) {
      await answerChoice(page, correct ? 'The scheduler, which' : 'The kubelets');
    } else if (prompt.includes('What in the cluster notices')) {
      await answerChoice(page, correct ? 'The node controller' : 'shutting down');
    } else if (prompt.includes('A minute later, where')) {
      await answerPredict(page, correct ? 'They stay on node-1' : 'moves back to node-3 to spread');
    } else if (prompt.includes('that machine crashes')) {
      await answerChoice(page, correct ? 'They keep running' : 'They all stop');
    } else unknown(prompt);
  },
};

export const LESSON_06: LessonFlow = {
  link: /Lesson 6: Pods/,
  id: '06-pods',
  title: 'Pods',
  steps: 4,
  solve: async (page) => {
    await page.getByRole('combobox', { name: 'Speed' }).selectOption('8');
    await typeCommand(page, 'kubectl describe pod sprout-api');
    await expect(terminalOutput(page)).toContainText('sprot-api:1.1: not found');
    await replaceEditorText(page, POD_FIXED);
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(page.getByRole('listitem').filter({ hasText: 'READY 1/1 (done)' })).toBeVisible({
      timeout: 30_000,
    });
    await typeCommand(page, 'kubectl logs sprout-api');
  },
  quizTotal: 5,
  answer: async (page, prompt, correct) => {
    if (prompt.includes('crashy')) {
      await answerPredict(page, correct ? 'Running' : 'Failed');
    } else if (prompt.includes('Which phase is the Pod in?')) {
      await answerChoice(page, correct ? 'Pending' : 'Running');
    } else if (prompt.includes('kubectl delete pod hello')) {
      await answerPredict(page, correct ? 'No Pods at all' : 'A new hello Pod');
    } else if (prompt.includes('notes')) {
      if (correct) await replaceEditorText(page, NOTES_FIXED);
      await page.getByRole('button', { name: 'Apply', exact: true }).click();
    } else if (prompt.includes('delete the hello Pod')) {
      if (correct) await page.getByRole('textbox', { name: 'Command' }).fill('kubectl delete pod hello');
      await page.getByRole('button', { name: 'Run and check' }).click();
    } else unknown(prompt);
  },
};

export const LESSON_07: LessonFlow = {
  link: /Lesson 7: Labels and selectors/,
  id: '07-labels-and-selectors',
  title: 'Labels and selectors',
  steps: 4,
  solve: async (page) => {
    await typeCommand(page, 'kubectl describe pod web-old');
    await expect(terminalOutput(page)).toContainText('sprout-api:1.0');
    await typeCommand(page, 'kubectl label pod web-1 app=sprout-web');
    await typeCommand(page, 'kubectl label pod api-2 app=sprout-web');
    await typeCommand(page, 'kubectl label pod web-2 app=sprout-web --overwrite');
    await typeCommand(page, 'kubectl label pod web-old app=sprout-api --overwrite');
    await typeCommand(page, 'kubectl get pods -l app=sprout-web');
  },
  quizTotal: 5,
  answer: async (page, prompt, correct) => {
    if (prompt.includes('app=debug')) {
      await answerPredict(
        page,
        correct ? 'Three: the relabelled Pod' : 'Two: the relabelled Pod is replaced',
      );
    } else if (prompt.includes('tier!=frontend')) {
      await answerChoice(page, correct ? 'api-1 and scratch' : 'Only api-1');
    } else if (prompt.includes('and nothing else')) {
      await answerChoice(
        page,
        correct ? "'app in (sprout-web,sprout-api)'" : 'app=sprout-web,app=sprout-api',
      );
    } else if (prompt.includes('removes the run label')) {
      await answerChoice(page, correct ? 'kubectl label pod web-1 run-' : 'run= --overwrite');
    } else if (prompt.includes('sprout-wbe')) {
      if (correct)
        await page
          .getByRole('textbox', { name: 'Command' })
          .fill('kubectl label pod web-2 app=sprout-web --overwrite');
      await page.getByRole('button', { name: 'Run and check' }).click();
    } else unknown(prompt);
  },
};

/** A sprout-web Deployment, as lesson 8 writes it (template label `app: <templateApp>`). */
export const webDeployment = (replicas: number, templateApp = 'sprout-web') => `apiVersion: apps/v1
kind: Deployment
metadata:
  name: sprout-web
spec:
  replicas: ${replicas}
  selector:
    matchLabels:
      app: sprout-web
  template:
    metadata:
      labels:
        app: ${templateApp}
    spec:
      containers:
        - name: sprout-web
          image: ${WEB}
`;

export const LESSON_08: LessonFlow = {
  link: /Lesson 8: ReplicaSets and Deployments/,
  id: '08-replicasets-and-deployments',
  title: 'ReplicaSets and Deployments',
  steps: 4,
  solve: async (page) => {
    await page.getByRole('combobox', { name: 'Speed' }).selectOption('8');
    await typeCommand(page, 'kubectl describe pod sprout-api-869c5749bf-7wcn8');
    await expect(terminalOutput(page)).toContainText('ReplicaSet/sprout-api-869c5749bf');
    await replaceEditorText(page, webDeployment(3));
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(page.getByRole('listitem').filter({ hasText: 'running sprout-web:1.0 (done)' })).toBeVisible(
      { timeout: 30_000 },
    );
    await typeCommand(page, 'kubectl delete pod web-1 api-2');
    await typeCommand(page, 'kubectl get pods');
    const text = (await terminalOutput(page).textContent()) ?? '';
    const name = /sprout-web-[a-z0-9]{8,10}-[a-z0-9]{5}/.exec(text)?.[0];
    expect(name).toBeTruthy();
    await typeCommand(page, `kubectl delete pod ${name}`);
  },
  quizTotal: 5,
  answer: async (page, prompt, correct) => {
    if (prompt.includes('Which controller creates its replacement?')) {
      await answerChoice(page, correct ? 'The ReplicaSet controller' : 'The Deployment controller, directly');
    } else if (prompt.includes('kubectl delete deployment sprout-api')) {
      await answerPredict(page, correct ? 'No Pods at all' : 'The same 3 Pods');
    } else if (prompt.includes('hand-made Pod')) {
      await answerPredict(page, correct ? 'Three: web-1 and two new Pods' : 'Two: web-1 is adopted');
    } else if (prompt.includes('Applying this Deployment fails')) {
      if (correct) await replaceEditorText(page, webDeployment(2));
      await page.getByRole('button', { name: 'Apply', exact: true }).click();
    } else if (prompt.includes('Why do you normally write a Deployment')) {
      await answerChoice(page, correct ? 'replaces the Pods with new ones' : 'puts them all on one node');
    } else unknown(prompt);
  },
};

export const LESSON_09: LessonFlow = {
  link: /Lesson 9: Scaling and rolling updates/,
  id: '09-scaling-and-rolling-updates',
  title: 'Scaling and rolling updates',
  steps: 4,
  solve: async (page) => {
    await page.getByRole('combobox', { name: 'Speed' }).selectOption('8');
    await typeCommand(page, 'kubectl rollout undo deployment/sprout-api');
    await typeCommand(page, 'kubectl scale deployment sprout-api --replicas=5');
    await typeCommand(
      page,
      'kubectl set image deployment/sprout-api sprout-api=registry.sproutwise.example/sprout-api:2.0',
    );
    await typeCommand(page, 'kubectl rollout status deployment/sprout-api');
    await expect(terminalOutput(page)).toContainText('successfully rolled out');
  },
  quizTotal: 5,
  answer: async (page, prompt, correct) => {
    if (prompt.includes('with the file unchanged')) {
      await answerPredict(page, correct ? 'Three: the file says 3' : "Five: the file didn't change");
    } else if (prompt.includes('replicas: 4')) {
      await answerChoice(
        page,
        correct ? 'At most 5 Pods, and at least 3 available' : 'At most 5 Pods, and at least 4 available',
      );
    } else if (prompt.includes('never pushed')) {
      await answerPredict(page, correct ? 'The three 1.1 Pods still running' : 'Three new Pods, all failing');
    } else if (prompt.includes('back to the revision before')) {
      if (correct)
        await page
          .getByRole('textbox', { name: 'Command' })
          .fill('kubectl rollout undo deployment/sprout-api');
      await page.getByRole('button', { name: 'Run and check' }).click();
    } else if (prompt.includes('What happened to the ReplicaSet')) {
      await answerChoice(page, correct ? "It's still there with 0 replicas" : 'It was deleted when');
    } else unknown(prompt);
  },
};

/** sprout-web.yaml with API_URL pointing at the sprout-api Service by name (lesson 10's fix). */
export const LESSON_10_WEB_FILE = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: sprout-web
spec:
  replicas: 2
  selector:
    matchLabels:
      app: sprout-web
  template:
    metadata:
      labels:
        app: sprout-web
    spec:
      containers:
        - name: sprout-web
          image: registry.sproutwise.example/sprout-web:1.1
          env:
            - name: API_URL
              value: http://sprout-api
`;

export const LESSON_10: LessonFlow = {
  link: /Lesson 10: Services/,
  id: '10-services',
  title: 'Services',
  steps: 4,
  solve: async (page) => {
    await page.getByRole('combobox', { name: 'Speed' }).selectOption('8');
    await typeCommand(page, 'kubectl expose deployment sprout-api --port=80 --target-port=8080');
    await typeCommand(
      page,
      'kubectl expose deployment sprout-web --type=NodePort --port=80 --target-port=3000',
    );
    await replaceEditorText(page, LESSON_10_WEB_FILE);
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await typeCommand(page, 'kubectl rollout status deployment/sprout-web');
    await expect(terminalOutput(page)).toContainText('successfully rolled out', { timeout: 15_000 });
    await typeCommand(page, 'kubectl get service sprout-web');
    await expect(terminalOutput(page)).toContainText(/80:\d+\/TCP/);
    const port = /80:(\d+)\/TCP/.exec((await terminalOutput(page).textContent()) ?? '')![1];
    await typeCommand(page, `curl http://172.18.0.3:${port}`);
    await expect(terminalOutput(page)).toContainText('Fern: water today');
  },
  quizTotal: 4,
  answer: async (page, prompt, correct) => {
    if (prompt.includes('After the 2.0 rollout')) {
      await answerChoice(
        page,
        correct ? 'The rollout replaced every sprout-api Pod' : 'listens on a different port',
      );
    } else if (prompt.includes('its selector is')) {
      await answerPredict(page, correct ? 'the connection is refused' : 'wget reports a bad address');
    } else if (prompt.includes('which URL reaches the API')) {
      await page
        .getByRole('radio', { name: correct ? 'http://sprout-api' : 'http://sprout-api:8080', exact: true })
        .check();
      await page.getByRole('button', { name: 'Check answer' }).click();
    } else if (prompt.includes('Fix this Service')) {
      if (correct)
        await replaceEditorText(
          page,
          'apiVersion: v1\nkind: Service\nmetadata:\n  name: sprout-web\nspec:\n  type: NodePort\n  selector:\n    app: sprout-web\n  ports:\n    - port: 80\n      targetPort: 3000\n      nodePort: 30080\n',
        );
      await page.getByRole('button', { name: 'Apply' }).click();
    } else unknown(prompt);
  },
};

/** sprout-web's NodePort Service on Rosa's port 30080. */
export const WEB_NODE_PORT_SERVICE = `apiVersion: v1
kind: Service
metadata:
  name: sprout-web
spec:
  type: NodePort
  selector:
    app: sprout-web
  ports:
    - port: 80
      targetPort: 3000
      nodePort: 30080
`;

/** sprout-api's ClusterIP Service. */
const API_SERVICE = `apiVersion: v1
kind: Service
metadata:
  name: sprout-api
spec:
  selector:
    app: sprout-api
  ports:
    - port: 80
      targetPort: 8080
`;

/** Lesson 11's services.yaml with the selector put back. */
export const LESSON_11_SERVICES = `${API_SERVICE}---
${WEB_NODE_PORT_SERVICE}`;

/** Lesson 11's sprout-api.yaml back on the image that exists. */
export const LESSON_11_API_FILE = deployment(5, '2.0');

export const LESSON_11: LessonFlow = {
  link: /Lesson 11: Launch day/,
  id: '11-launch-day',
  title: 'Launch day',
  steps: 3,
  solve: async (page) => {
    await page.getByRole('combobox', { name: 'Speed' }).selectOption('8');
    await page.getByRole('button', { name: 'Plug node-3 back in' }).click();
    await page.getByRole('tab', { name: 'services.yaml' }).click();
    await replaceEditorText(page, LESSON_11_SERVICES);
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(terminalOutput(page)).toContainText('service/sprout-web configured');
    await page.getByRole('tab', { name: 'sprout-api.yaml' }).click();
    await replaceEditorText(page, LESSON_11_API_FILE);
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(terminalOutput(page)).toContainText('deployment.apps/sprout-api configured');
    await typeCommand(page, 'kubectl rollout status deployment/sprout-api');
    await expect(terminalOutput(page)).toContainText('successfully rolled out', { timeout: 30_000 });
    await typeCommand(page, 'curl http://172.18.0.2:30080');
    await expect(terminalOutput(page)).toContainText('Fern: water today');
  },
  quizTotal: 5,
  answer: async (page, prompt, correct) => {
    if (prompt.includes('Which problem stops the link')) {
      await answerChoice(
        page,
        correct ? 'The sprout-web Service with no endpoints' : 'The stuck 2.1 rollout',
      );
    } else if (prompt.includes('lost power a minute ago')) {
      await answerChoice(
        page,
        correct ? 'The control plane marked the Pod not ready' : 'The Deployment’s count is out of date',
      );
    } else if (prompt.includes('Fix the Service.')) {
      if (correct) await replaceEditorText(page, API_SERVICE);
      await page.getByRole('button', { name: 'Apply' }).click();
    } else if (prompt.includes('empty Endpoints line')) {
      await answerChoice(page, correct ? 'selector doesn' : 'image can');
    } else if (prompt.includes('A teammate runs')) {
      await answerPredict(
        page,
        correct ? 'The 2.1 rollout starts again' : 'Nothing: the Deployment remembers',
      );
    } else unknown(prompt);
  },
};

/** Play a lesson from the course map to "Lesson complete!" with every answer right. */
export async function playLesson(page: Page, flow: LessonFlow) {
  await page.getByRole('link', { name: flow.link }).click();
  await page.getByRole('button', { name: "Let's go" }).click();
  for (let i = 0; i < flow.steps - 1; i++)
    await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('button', { name: 'On to the puzzle' }).click();
  await flow.solve(page);
  await expect(page.getByRole('dialog', { name: 'Puzzle solved' })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Take the quiz' }).click();
  await playQuiz(page, flow.quizTotal, (prompt, correct) => flow.answer(page, prompt, correct));
  await page.goto('/');
}
