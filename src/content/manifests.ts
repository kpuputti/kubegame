// Manifests the story reuses across lessons.

import { SPROUT_API, SPROUT_WEB } from './images';

/** The sprout-api Deployment from lesson 4 onwards. */
export const sproutApiDeployment = (replicas: number, version: string): string => `apiVersion: apps/v1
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
          image: ${SPROUT_API}:${version}
`;

/** The sprout-web Deployment (lesson 8 onwards); from 1.1 it needs API_URL (lesson 10). */
export const sproutWebDeployment = (replicas: number, version: string, apiUrl?: string): string => {
  const env = apiUrl ? `          env:\n            - name: API_URL\n              value: ${apiUrl}\n` : '';
  return `apiVersion: apps/v1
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
        app: sprout-web
    spec:
      containers:
        - name: sprout-web
          image: ${SPROUT_WEB}:${version}
${env}`;
};

/** A ClusterIP Service for sprout-api (lesson 10): port 80 to the app's 8080. */
export const sproutApiService = (): string => `apiVersion: v1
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

/** A NodePort Service for sprout-web (lesson 10): port 80 to the app's 3000, opened on every node. */
export const sproutWebNodePort = (nodePort?: number): string => `apiVersion: v1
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
${nodePort ? `      nodePort: ${nodePort}\n` : ''}`;
