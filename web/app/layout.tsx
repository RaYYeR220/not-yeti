import type { Metadata, Viewport } from "next";
import { Newsreader } from "next/font/google";
import "./globals.css";

const newsreader = Newsreader({ subsets: ["latin"], axes: ["opsz"], variable: "--font" });

export const metadata: Metadata = {
  title: "Not Yeti",
  description: "A swap app on Sui. When you buy hot, Lofi freezes the trade on-chain for ten minutes.",
};
export const viewport: Viewport = { themeColor: "#191512" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={newsreader.variable}><body>{children}</body></html>;
}
