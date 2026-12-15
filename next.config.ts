import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // 로컬 설치판 빌드(npm run build:local): 실행에 필요한 파일만 모은 standalone 출력
  ...(process.env.LOCAL_BUILD === "1" ? { output: "standalone" as const } : {}),
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
