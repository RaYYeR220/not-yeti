import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Not Yeti",
  description: "A swap app on Sui where Lofi puts your hot-headed buys on ice for ten minutes.",
};
export const viewport: Viewport = { themeColor: "#efeee9" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
