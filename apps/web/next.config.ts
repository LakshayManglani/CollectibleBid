import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@auction/sdk'],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
