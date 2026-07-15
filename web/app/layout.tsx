import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { headers } from "next/headers";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

function firstHeaderValue(value: string | null) {
  return value?.split(",")[0]?.trim() || null;
}

function originFromHost(host: string | null, forwardedProtocol: string | null) {
  if (!host || /[\\/@?#]/.test(host)) {
    return null;
  }

  const normalizedHost = host.toLowerCase();
  const isLocalHost =
    normalizedHost === "localhost" ||
    normalizedHost.startsWith("localhost:") ||
    normalizedHost === "127.0.0.1" ||
    normalizedHost.startsWith("127.0.0.1:") ||
    normalizedHost === "[::1]" ||
    normalizedHost.startsWith("[::1]:");
  const protocol =
    forwardedProtocol === "http" || forwardedProtocol === "https"
      ? forwardedProtocol
      : isLocalHost
        ? "http"
        : "https";

  try {
    const origin = new URL(`${protocol}://${host}`);
    return origin.pathname === "/" && !origin.username && !origin.password ? origin : null;
  } catch {
    return null;
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const forwardedProtocol = firstHeaderValue(requestHeaders.get("x-forwarded-proto"));
  const metadataBase =
    originFromHost(
      firstHeaderValue(requestHeaders.get("x-forwarded-host")),
      forwardedProtocol,
    ) ??
    originFromHost(firstHeaderValue(requestHeaders.get("host")), forwardedProtocol) ??
    new URL("http://localhost");
  const socialImage = new URL("/og.png", metadataBase).toString();

  return {
    title: "变更中心 · OpsPilot",
    description: "统一查询发布、配置和数据库变更，快速还原每一次生产变化。",
    metadataBase,
    icons: {
      icon: "/favicon.svg",
      shortcut: "/favicon.svg",
    },
    openGraph: {
      type: "website",
      title: "变更中心 · OpsPilot",
      description: "统一查询发布、配置和数据库变更，快速还原每一次生产变化。",
      images: [{ url: socialImage, width: 1200, height: 630 }],
    },
    twitter: {
      card: "summary_large_image",
      title: "变更中心 · OpsPilot",
      description: "统一查询发布、配置和数据库变更，快速还原每一次生产变化。",
      images: [socialImage],
    },
  };
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        {children}
      </body>
    </html>
  );
}
