"use client";

import { useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { LIVE } from "./format";

const KEY = "dao-bet-voter";
let memory: string | null = null;

/**
 * Practice-mode identity: a random id kept in this browser. It never leaves
 * the API, and the leaderboard only ever shows the nickname.
 */
export function voterId(): string {
  try {
    const existing = window.localStorage.getItem(KEY);
    if (existing && /^test:[a-zA-Z0-9-]{8,80}$/.test(existing)) return existing;
    const created = `test:${crypto.randomUUID()}`;
    window.localStorage.setItem(KEY, created);
    return created;
  } catch {
    memory ??= `test:${crypto.randomUUID()}`;
    return memory;
  }
}

/**
 * Who is picking: the connected wallet whenever there is one, so picks follow
 * the wallet across devices. Without a wallet, picks are tied to this browser
 * until the token is live; after that a wallet is required.
 */
export function useVoter(): { voter: string | null; needsWallet: boolean; isWallet: boolean } {
  const { publicKey } = useWallet();
  const [practice, setPractice] = useState<string | null>(null);
  useEffect(() => {
    if (!LIVE) setPractice(voterId());
  }, []);
  if (publicKey) return { voter: publicKey.toBase58(), needsWallet: false, isWallet: true };
  if (LIVE) return { voter: null, needsWallet: true, isWallet: false };
  return { voter: practice, needsWallet: false, isWallet: false };
}

/** Sign text with the connected wallet and return the signature as base64. */
export async function signText(signMessage: ((message: Uint8Array) => Promise<Uint8Array>) | undefined, text: string): Promise<string> {
  if (!signMessage) throw new Error("This wallet can't sign messages. Try Phantom, Solflare, or Backpack.");
  const signature = await signMessage(new TextEncoder().encode(text));
  let binary = "";
  for (const byte of signature) binary += String.fromCharCode(byte);
  return btoa(binary);
}
