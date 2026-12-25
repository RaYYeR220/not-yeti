import path from "node:path";
import type { NextConfig } from "next";

const root = path.join(import.meta.dirname, "..");
export default {
  transpilePackages: ["notyeti"],
  turbopack: { root },
  outputFileTracingRoot: root,
} satisfies NextConfig;
