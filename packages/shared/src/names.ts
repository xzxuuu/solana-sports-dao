const ADJECTIVES = [
  "Lucky", "Sharp", "Wild", "Golden", "Rapid", "Sneaky", "Bold", "Clutch", "Frosty", "Turbo",
  "Cosmic", "Iron", "Neon", "Silent", "Mighty", "Swift", "Brave", "Stormy", "Jolly", "Rogue",
];

const ANIMALS = [
  "Otter", "Falcon", "Badger", "Mantis", "Panther", "Moose", "Gecko", "Bison", "Raven", "Lynx",
  "Walrus", "Cobra", "Heron", "Yak", "Ferret", "Orca", "Jackal", "Puffin", "Ibex", "Koala",
];

/** A stable, friendly handle for a voter id so the leaderboard never shows the id itself. */
export function nicknameFor(id: string): string {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  const adjective = ADJECTIVES[hash % ADJECTIVES.length];
  const animal = ANIMALS[Math.floor(hash / ADJECTIVES.length) % ANIMALS.length];
  const number = (hash >>> 16) % 100;
  return `${adjective} ${animal} ${number}`;
}

export function cleanNickname(raw: string): string | null {
  const name = raw.replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 24) return null;
  if (!/^[\p{L}\p{N} ._'-]+$/u.test(name)) return null;
  return name;
}
