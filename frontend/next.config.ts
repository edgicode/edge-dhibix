import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async redirects() {
    return [
      {
        source: "/user/settings/security/change%20password",
        destination: "/user/settings/security/change-password",
        permanent: false,
      },
      {
        source: "/user/settings/security/change password",
        destination: "/user/settings/security/change-password",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
