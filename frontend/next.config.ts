import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async redirects() {
    return [
      {
        source: "/change-password",
        destination: "/update-password",
        permanent: false,
      },
      {
        source: "/auth/change-password",
        destination: "/auth/update-password",
        permanent: false,
      },
      {
        source: "/user/settings/security/change-password",
        destination: "/user/settings/security/update-password",
        permanent: false,
      },
      {
        source: "/user/settings/security/change%20password",
        destination: "/user/settings/security/update-password",
        permanent: false,
      },
      {
        source: "/user/settings/security/change password",
        destination: "/user/settings/security/update-password",
        permanent: false,
      },
      {
        source: "/user/settings/security/update%20password",
        destination: "/user/settings/security/update-password",
        permanent: false,
      },
      {
        source: "/user/settings/security/update password",
        destination: "/user/settings/security/update-password",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
