# kubegame story

## The startup

**Sproutwise** is a five-person startup that reminds people to water their
houseplants. It has a web app (`sprout-web`), a small API (`sprout-api`) and
a lot of optimism. Until now everything has run on one machine in the office
cupboard. You have just joined as the first platform engineer.

Over the course you take Sproutwise from "it runs on Theo's laptop" to a
small Kubernetes cluster that survives launch day.

All names are made up. No real companies, products or people appear.

## Cast

| Character | Role | Voice |
| --- | --- | --- |
| **Rosa Lindqvist** (she/her) | Co-founder and CEO. Not technical, very enthusiastic, always about to announce something. | Short, excited, slightly too many exclamation marks. Asks the "but why?" questions a beginner would ask. |
| **Theo Mbeki** (he/him) | Backend developer, wrote most of the code. Proud of it, wary of anything that sounds like extra work. | Dry, practical. Says "it works on my laptop" without irony at first. Comes round to each idea once he sees it work. |
| **Kit Arden** (they/them) | Part-time infrastructure contractor and your mentor. Has seen every outage twice. | Calm, precise, kind. Explains with small analogies, then gets exact. Never makes you feel silly. |
| **Pebble** | The office server, a dusty tower in the cupboard. | Doesn't speak. Appears as status lines (`pebble: fan speed 100%`). Fails at the worst moment. |

You (the learner) are never given lines; characters talk to you.

## Tone guide

- Light humour that comes from the startup's situation: deadlines, Rosa's
  announcements, Pebble's age. Never jokes at the learner's expense, and no
  jokes that make a concept look silly or pointless.
- Story lines are short: at most two sentences each, at most about six lines
  per story hook. The story frames the problem; the explainer teaches it.
- Kit's lines are where accurate wording matters most. When Kit states a
  fact about Kubernetes or Docker it must be correct, not just "true in the
  sim".
- No pop-culture references, no real brands, no memes. Plain English,
  friendly, readable by someone new to the field.
- Every lesson ends with a small win the characters notice ("Rosa refreshed
  the page five times. Still up.").

## Beats

1. **It works on my laptop**: Theo's app runs fine for him and crashes on
   Rosa's machine. Different language versions and libraries. Kit packs it
   into a container so it runs the same everywhere.
2. **Images and layers**: You write a Dockerfile for `sprout-api`, see which
   layers rebuild when Theo changes one line, and push a tagged image to the
   team registry.
3. **Running containers**: You run the API and web containers on Pebble,
   publish ports, read logs and fix a crash. Then Pebble dies at 3am and
   everything is down until someone drives to the office. "There has to be a
   better way."
4. **Desired state**: Kit explains the idea behind orchestrators: you
   declare what you want, and a loop keeps making reality match. Like a
   thermostat, but for servers.
5. **Cluster architecture**: Kit has set up a small cluster. You tour it:
   the control plane, the worker nodes, and what each component does when
   you run a command (the control plane layer).
6. **Pods**: You run `sprout-api` as your first Pod, look inside it with
   `describe` and `logs`, fix a typo in the image name, and write your first
   Pod manifest.
7. **Labels and selectors**: Rosa wants to know which Pods belong to the web
   app and which to the API. You label them and query by label.
8. **ReplicaSets and Deployments**: A hand-made Pod disappears and nobody
   brings it back. You find the ReplicaSet that did the healing in lesson 4,
   see how a Deployment owns it, and move the Pod under a Deployment.
9. **Scaling and rolling updates**: A gardening newsletter mentions
   Sproutwise and traffic jumps. You scale up, ship v2 without downtime, and
   roll back a release with a typo in its image tag.
10. **Services**: `sprout-web` can't find `sprout-api` because Pod IPs keep
    changing. You add a Service, use its DNS name, and expose the web app
    with a NodePort for an investor demo.
11. **Launch day**: Rosa announces the launch. A bad image, a failed node
    and a Service that points at nothing, all at once. You fix it using
    everything from the course.
