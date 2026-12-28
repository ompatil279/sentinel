import type { NextConfig } from "next";
const config: NextConfig = {
  async rewrites() {
    return [
      {
        source: "/api/dashboard/:path*",
        destination:
          (process.env.GATEWAY_URL ?? "http://127.0.0.1:8000") +
          "/api/dashboard/:path*",
      },
      {
        source: "/api/auth/:path*",
        destination:
          (process.env.GATEWAY_URL ?? "http://127.0.0.1:8000") +
          "/api/auth/:path*",
      },
    ];
  },
  devIndicators: false,
  poweredByHeader: false,
  transpilePackages: ["@sentinel/shared-types", "@sentinel/ui"],
  experimental: { cpus: 2 },
};
export default config;
