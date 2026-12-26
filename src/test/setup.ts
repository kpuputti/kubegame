// Shared Vitest setup. Component tests opt into jsdom with a
// `// @vitest-environment jsdom` pragma; sim and CLI tests run in node.

// jsdom has no ResizeObserver (the cluster diagram uses one to scale itself).
if (typeof window !== 'undefined' && !('ResizeObserver' in globalThis)) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

export {};
