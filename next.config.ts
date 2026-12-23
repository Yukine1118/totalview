import type { NextConfig } from "next";

/**
 * 全站安全標頭(登入頁、API、middleware 導向都會帶)。
 * - 不放 script-src 類 CSP:Next 的內嵌腳本與主題切換腳本需要 nonce,另案處理;
 *   這裡只鎖不影響現有功能的部分(禁止被嵌入 iframe、base / object)。
 * - X-Robots-Tag:私人網站,搜尋引擎不要收錄(robots.txt 被登入擋住,改用標頭)。
 */
const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
};

export default nextConfig;
