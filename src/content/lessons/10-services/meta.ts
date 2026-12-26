import type { LessonMeta } from '../../../lessons/types';

export const meta: LessonMeta = {
  id: '10-services',
  order: 10,
  title: 'Services',
  summary:
    'See why Pod addresses make poor settings, give a group of Pods one stable address and DNS name with a Service, and open an app to the outside with a NodePort.',
  minutes: 25,
  prerequisites: ['09-scaling-and-rolling-updates'],
  objectives: [
    'Explain why a Pod IP stops working when the Pod is replaced.',
    'Write a ClusterIP Service with a selector, port and targetPort, and read its endpoints.',
    "Reach a Service by its DNS name from inside the cluster, and point an app's setting at that name.",
    'Expose a Deployment with a NodePort Service and reach it on a node’s address.',
  ],
  terms: [
    {
      term: 'Service',
      definition:
        'An object that gives a group of Pods, chosen by a label selector, one stable address and DNS name, and forwards connections to one of the ready Pods.',
    },
    {
      term: 'ClusterIP',
      definition:
        "The default Service type: a virtual IP address that's only reachable from inside the cluster and stays the same for as long as the Service exists.",
    },
    {
      term: 'EndpointSlice',
      definition:
        'An object that lists the Pods behind a Service, with their addresses, ports and whether each one is ready. The control plane keeps it up to date as Pods come and go.',
    },
    {
      term: 'NodePort',
      definition:
        'A Service type that also opens one port, the same on every node (by default from 30000–32767), and forwards connections to it to the Service’s Pods.',
    },
  ],
  commands: [
    { command: 'kubectl get services', description: 'List Services with their type, cluster IP and ports.' },
    {
      command: 'kubectl describe service <name>',
      description: "Show a Service's selector, ports and endpoints (the Pod addresses it forwards to).",
    },
    { command: 'kubectl get endpointslices', description: 'List the Pod addresses behind each Service.' },
    {
      command: 'kubectl expose deployment <name> --port=<port> --target-port=<port>',
      description:
        "Create a Service with a Deployment's selector (add --type=NodePort to open it on every node).",
    },
  ],
  sources: [
    { title: 'Service', url: 'https://kubernetes.io/docs/concepts/services-networking/service/' },
    {
      title: 'Service: type NodePort',
      url: 'https://kubernetes.io/docs/concepts/services-networking/service/#type-nodeport',
    },
    {
      title: 'Virtual IPs and Service Proxies',
      url: 'https://kubernetes.io/docs/reference/networking/virtual-ips/',
    },
    {
      title: 'DNS for Services and Pods',
      url: 'https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/',
    },
    {
      title: 'EndpointSlices',
      url: 'https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/',
    },
    {
      title: 'Cluster Networking (the Kubernetes network model)',
      url: 'https://kubernetes.io/docs/concepts/services-networking/',
    },
    {
      title: 'Define Environment Variables for a Container',
      url: 'https://kubernetes.io/docs/tasks/inject-data-application/define-environment-variable-container/',
    },
    {
      title: 'kubectl expose',
      url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_expose/',
    },
  ],
};
