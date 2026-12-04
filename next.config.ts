import { availableParallelism } from 'node:os';

import type { NextConfig } from 'next';

// `next build` starts one worker per CPU to collect page data, and each loads the
// whole server (Prisma client included). In a memory-capped container (a 2 GB
// preview or CI runner) that runs out of memory long before CPU matters, so allow
// roughly one worker per GB the container may use.
const memoryLimit = process.constrainedMemory?.() || 0;
const buildWorkers = memoryLimit
  ? Math.max(1, Math.min(availableParallelism() - 1, Math.floor(memoryLimit / 2 ** 30) - 1))
  : undefined;

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Stay inside this repo. A lockfile in a parent directory would otherwise become
  // the Turbopack root and the build would ignore this project's own lockfile.
  turbopack: { root: import.meta.dirname },
  // Both database drivers load native-ish assets at runtime (PGlite ships a WASM
  // Postgres build next to its JS), so they must be required from node_modules
  // rather than bundled.
  serverExternalPackages: ['@electric-sql/pglite', 'pg', 'pglite-prisma-adapter'],
  // Origins other than localhost that may load the dev server's scripts and hot reload:
  // the hosted preview, phones on the same Wi-Fi (private LAN ranges) and the usual
  // tunnels. Without these the page loads but never hydrates. No effect on production.
  allowedDevOrigins: [
    '*.preview.sant.ai',
    '192.168.*.*',
    '10.*.*.*',
    ...Array.from({ length: 16 }, (_, n) => `172.${16 + n}.*.*`),
    '*.ngrok-free.app',
    '*.ngrok.app',
    '*.trycloudflare.com',
    '*.loca.lt',
  ],
  // Next writes an AGENTS.md on dev/build for its own agent. This repo already has
  // its docs; don't drop a generated file into the tree.
  agentRules: false,
  experimental: {
    ...(buildWorkers ? { cpus: buildWorkers } : {}),
    agentUpgrade: false,
  },
};

export default nextConfig;
