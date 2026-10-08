import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Tonight's games",
  description: "Split 100 points across tonight's games and watch the room's bet take shape.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
