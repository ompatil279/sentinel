import type { NextConfig } from "next";
const config: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  transpilePackages: ["@sentinel/shared-types"],
  experimental: { cpus: 2 },
};
export default config;
