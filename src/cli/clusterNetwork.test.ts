import { expect, it } from 'vitest';
import { sproutwiseImages } from '../content/images';
import { sproutApiDeployment } from '../content/manifests';
import { runLines } from '../lessons/scenario';
import { createState } from '../sim/state';
import { getObject, listObjects } from '../sim/store';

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

const web = (apiUrl?: string) => `apiVersion: apps/v1
kind: Deployment
metadata:
  name: sprout-web
spec:
  replicas: 1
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
${apiUrl ? `          env:\n            - name: API_URL\n              value: ${apiUrl}\n` : ''}`;

const WEB_NODEPORT = `apiVersion: v1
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

const cluster = (webYaml: string, extra: string[] = []) =>
  runLines(
    createState({ seed: 3, images: sproutwiseImages() }),
    [
      '@write api.yaml',
      '@write api-svc.yaml',
      '@write web.yaml',
      '@write web-svc.yaml',
      'kubectl apply -f api.yaml',
      'kubectl apply -f api-svc.yaml',
      'kubectl apply -f web.yaml',
      'kubectl apply -f web-svc.yaml',
      '@wait 30',
      ...extra,
    ],
    {
      files: {
        'api.yaml': sproutApiDeployment(2, '2.0'),
        'api-svc.yaml': API_SERVICE,
        'web.yaml': webYaml,
        'web-svc.yaml': WEB_NODEPORT,
      },
    },
  );

const last = (r: ReturnType<typeof cluster>) => r.history.at(-1)!;

it('sprout-web 1.1 without API_URL logs an error and exits 1', () => {
  const r = cluster(web());
  const pod = listObjects(r.state, 'Pod').find((p) => p.metadata.labels?.app === 'sprout-web')!;
  expect(pod.status.containerStatuses?.[0]?.restartCount).toBeGreaterThan(0);
  const logs = runLines(r.state, [`kubectl logs ${pod.metadata.name} --previous`]);
  expect(last(logs).output).toContain('API_URL is not set');
});

it('sprout-web 1.1 with a Service DNS name serves the plant list, from a Pod and through a NodePort', () => {
  const r = cluster(web('http://sprout-api'), [
    'kubectl run t --image=busybox:1.37 --rm -i --restart=Never -- wget -qO- http://sprout-web',
    'curl http://172.18.0.3:30080',
  ]);
  expect(r.history.at(-2)!.output).toContain('Fern: water today');
  expect(last(r).exitCode).toBe(0);
  expect(last(r).output).toContain('Fern: water today');
  const pod = listObjects(r.state, 'Pod').find((p) => p.metadata.labels?.app === 'sprout-web')!;
  const logs = runLines(r.state, [`kubectl logs ${pod.metadata.name}`]);
  expect(last(logs).output).toContain('using API at http://sprout-api');
});

it('sprout-web 1.1 pointing at a Pod IP that no longer exists answers 502', () => {
  const r = cluster(web('http://10.244.9.9:8080'), [
    'kubectl run t --image=busybox:1.37 --rm -i --restart=Never -- wget -qO- http://sprout-web',
    'curl http://172.18.0.2:30080',
  ]);
  expect(r.history.at(-2)!.output).toContain('wget: server returned error: HTTP/1.1 502 Bad Gateway');
  // curl prints the error page's body (no -f), and exits 0.
  expect(last(r).exitCode).toBe(0);
  expect(last(r).output).toContain("Can't reach the plant service at http://10.244.9.9:8080");
});

it('curl from the terminal only reaches NodePorts on node IPs', () => {
  const r = cluster(web('http://sprout-api'));
  const svc = getObject(r.state, 'Service', 'sprout-api')!;
  const wrongPort = runLines(r.state, ['curl http://172.18.0.2:31999']);
  expect(last(wrongPort).exitCode).toBe(7);
  expect(last(wrongPort).output).toContain('Failed to connect to 172.18.0.2 port 31999');
  const clusterIP = runLines(r.state, [`curl http://${svc.spec.clusterIP}`]);
  expect(last(clusterIP).exitCode).toBe(28);
  const podIP = listObjects(r.state, 'Pod')[0]!.status.podIP!;
  expect(last(runLines(r.state, [`curl http://${podIP}:8080`])).exitCode).toBe(28);
});
