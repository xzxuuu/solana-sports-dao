import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Your season",
  description: "Your picks, your score, and your share of the group's winnings.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
