/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'www.gstatic.com' },              
      { protocol: 'https', hostname: 'lh3.googleusercontent.com' },    
      { protocol: 'https', hostname: 'i.scdn.co' },                    
      { protocol: 'https', hostname: 'i.ytimg.com' },                  
    ],
    formats: ['image/avif', 'image/webp'],
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [{ key: 'Permissions-Policy', value: 'camera=(self)' }],
      },
    ];
  },
};

export default nextConfig;
