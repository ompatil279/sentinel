import type { NextConfig } from "next";
const config: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  transpilePackages: ["@sentinel/shared-types", "@sentinel/ui"],
  experimental: { cpus: 2 },
};
export default config;
