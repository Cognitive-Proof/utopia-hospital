import type { NextConfig } from 'next'

// The pages are plain React; Credo, BetterAuth and MongoDB run in server.ts, outside Next's bundles
const nextConfig: NextConfig = {
  reactStrictMode: true,
}

export default nextConfig
