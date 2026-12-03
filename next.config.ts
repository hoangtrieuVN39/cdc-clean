import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // The @logiup packages ship TypeScript source, not a build.
  transpilePackages: ['@logiup/ui', '@logiup/icons', '@logiup/frontend-core', '@logiup/di'],
}

export default nextConfig
