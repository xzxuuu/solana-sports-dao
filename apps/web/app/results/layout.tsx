import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Results",
  description: "Every day the crowd bet, every line it backed, and the sharpest pickers.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
