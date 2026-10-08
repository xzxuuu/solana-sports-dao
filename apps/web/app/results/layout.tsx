import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Results",
  description: "Every day the room bet, every team it backed, and the top pickers.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
