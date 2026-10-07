import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Today's slate",
  description: "Split 100 points across tonight's games and watch the group ticket take shape.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
