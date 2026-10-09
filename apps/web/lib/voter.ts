"use client";

import { useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { readMessage } from "@dao-bet/shared";
import { LIVE } from "./format";
import type { ReadAuth } from "./api";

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

const READ_KEY = "lockroom-read";
/** A day, less a margin, so a signature is never sent just as it expires. */
const READ_TTL_MS = 23 * 60 * 60 * 1000;

/**
 * Proof that the connected wallet is the one asking for its open picks. The
 * wallet signs once and the signature is reused for a day, so it doesn't
 * prompt on every visit. Practice browsers need no proof: their id is the secret.
 */
export async function readAuth(voter: string, signMessage?: (message: Uint8Array) => Promise<Uint8Array>): Promise<ReadAuth | undefined> {
  if (voter.startsWith("test:")) return undefined;
  // The wallet shows this text, and the server only honors the site it names, so a read is never valid on another site.
  const site = window.location.host;
  try {
    const saved = JSON.parse(window.localStorage.getItem(READ_KEY) ?? "null") as (ReadAuth & { voter: string }) | null;
    if (saved && saved.voter === voter && saved.site === site && Date.now() - Date.parse(saved.signedAt) < READ_TTL_MS) {
      return { signedAt: saved.signedAt, signature: saved.signature, site };
    }
  } catch {
    // Storage blocked: sign each time instead.
  }
  const signedAt = new Date().toISOString();
  const signature = await signText(signMessage, readMessage({ voter, signedAt, site }));
  try {
    window.localStorage.setItem(READ_KEY, JSON.stringify({ voter, signedAt, signature, site }));
  } catch {
    // Not remembered; the wallet will ask again next visit.
  }
  return { signedAt, signature, site };
}

/** Drop a remembered read, e.g. when the server refused it (often a device clock that's far off). */
export function forgetReadAuth(): void {
  try {
    window.localStorage.removeItem(READ_KEY);
  } catch {
    // Nothing to forget.
  }
}
