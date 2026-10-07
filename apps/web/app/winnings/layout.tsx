import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Winnings",
  description: "What the treasury has bet and paid back, and your share of it.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
