import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isPlaceholderLogo, matchTeam, normalizeTeamName, parseEspnTeams } from "../src/logos";

const directory = {
  sports: [
    {
      leagues: [
        {
          teams: [
            {
              team: {
                abbreviation: "HOU",
                displayName: "Houston Rockets",
                shortDisplayName: "Rockets",
                name: "Rockets",
                location: "Houston",
                color: "ce1141",
                logos: [
                  { href: "https://cdn/hou.png", rel: ["full", "default"] },
                  { href: "https://cdn/hou-dark.png", rel: ["full", "dark"] },
                ],
              },
            },
            {
              team: {
                abbreviation: "ATM",
                displayName: "Atlético Madrid",
                name: "Atlético Madrid",
                logos: [{ href: "https://cdn/atm.png", rel: ["full", "default"] }],
              },
            },
            { team: { abbreviation: "LAL", displayName: "Los Angeles Lakers", name: "Lakers", location: "Los Angeles", logos: [{ href: "https://cdn/lal.png" }] } },
            { team: { abbreviation: "LAC", displayName: "LA Clippers", name: "Clippers", location: "Los Angeles", logos: [{ href: "https://cdn/lac.png" }] } },
            { team: { abbreviation: "NOP", displayName: "No Logo", logos: [] } },
          ],
        },
      ],
    },
  ],
};

describe("team logos", () => {
  const teams = parseEspnTeams(directory);

  it("reads ESPN's directory, preferring the dark-background logo", () => {
    assert.equal(teams.length, 4, "a team without a logo is skipped");
    assert.equal(teams[0].logo, "https://cdn/hou-dark.png");
    assert.equal(teams[0].color, "#ce1141");
    assert.equal(teams[1].color, null);
  });

  it("normalizes accents, club suffixes, and punctuation", () => {
    assert.equal(normalizeTeamName("Atlético Madrid FC"), "atletico madrid");
    assert.equal(normalizeTeamName("A.F.C. Bournemouth"), "a f c bournemouth");
    assert.equal(normalizeTeamName("  Inter Miami CF "), "inter miami");
  });

  it("matches the names markets use", () => {
    assert.equal(matchTeam(teams, ["Rockets"])?.abbr, "HOU");
    assert.equal(matchTeam(teams, ["Houston Rockets"])?.abbr, "HOU");
    assert.equal(matchTeam(teams, ["Atletico Madrid"])?.abbr, "ATM");
    assert.equal(matchTeam(teams, ["Clippers"])?.abbr, "LAC");
  });

  it("falls back to the abbreviation, then an unambiguous partial name", () => {
    assert.equal(matchTeam(teams, ["Something Else"], "hou")?.abbr, "HOU");
    assert.equal(matchTeam(teams, ["Atletico"])?.abbr, "ATM");
    // "Los Angeles" alone could be either team; nothing is guessed.
    assert.equal(matchTeam(teams, ["Los Angeles"]), null);
    assert.equal(matchTeam(teams, ["Nobody"], "XYZ"), null);
  });

  it("spots Polymarket's placeholder tiles", () => {
    assert.equal(isPlaceholderLogo("https://polymarket-upload.s3.us-east-2.amazonaws.com/NBA+Team+Logos/HOU.png"), true);
    assert.equal(isPlaceholderLogo(null), true);
    assert.equal(isPlaceholderLogo("https://a.espncdn.com/i/teamlogos/nba/500/hou.png"), false);
  });
});
