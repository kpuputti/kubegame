// Manifests the story reuses across lessons.

import { SPROUT_API } from './images';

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
