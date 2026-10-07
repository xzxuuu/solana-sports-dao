import path from "path";
import type { NextConfig } from "next";

// The monorepo keeps one .env at the root. Values already in the environment win.
try {
  process.loadEnvFile(path.resolve(__dirname, "../../.env"));
} catch {
  // No root .env; defaults below apply.
}

const backend = process.env.BACKEND_URL ?? "http://127.0.0.1:8787";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Lets a verification build run beside `next dev` without sharing its output folder.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  outputFileTracingRoot: path.resolve(__dirname, "../.."),
  env: {
    NEXT_PUBLIC_EXECUTION_MODE: process.env.NEXT_PUBLIC_EXECUTION_MODE ?? "paper",
    NEXT_PUBLIC_SOLANA_RPC: process.env.NEXT_PUBLIC_SOLANA_RPC ?? "http://127.0.0.1:8899",
    NEXT_PUBLIC_PROGRAM_ID: process.env.NEXT_PUBLIC_PROGRAM_ID ?? "AnPAy93SKwXmGTcZ6dWJpVkkhec6DbfydsF1ptrzPojw",
    NEXT_PUBLIC_GOVERNANCE_MINT: process.env.NEXT_PUBLIC_GOVERNANCE_MINT ?? "",
    NEXT_PUBLIC_USDC_MINT: process.env.NEXT_PUBLIC_USDC_MINT ?? "",
  },
  async rewrites() {
    return [{ source: "/backend/:path*", destination: `${backend}/:path*` }];
  },
  async redirects() {
    return [
      { source: "/history", destination: "/results", permanent: true },
      { source: "/claim", destination: "/winnings", permanent: true },
    ];
  },
};

export default nextConfig;
