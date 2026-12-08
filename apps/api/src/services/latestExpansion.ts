/**
 * The latest released expansion and the cards first printed in it, from the Scryfall API.
 * The card database has no set codes (only the date of a card's newest printing, which reprints share),
 * so Scryfall is asked, and the answer is cached for {@link CACHE_MS}.
 */

import {z} from "zod";
import type {OracleId} from "@mtgit/shared";

const SCRYFALL_API = "https://api.scryfall.com";
const CACHE_MS = 12 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20_000;
/** set types counted as an expansion: premier sets, not commander decks, masters sets or promos */
const EXPANSION_SET_TYPES = new Set(["expansion", "core"]);

const SetsResponseSchema = z.object({
  data: z.array(z.object({
    code: z.string(),
    name: z.string(),
    set_type: z.string(),
    released_at: z.string().optional(),
    digital: z.boolean()
  }))
});

const CardsPageSchema = z.object({
  data: z.array(z.object({oracle_id: z.string().optional()})),
  has_more: z.boolean(),
  next_page: z.string().optional()
});

export interface LatestExpansion {
  code: string;
  name: string;
  releasedAt: string;
  /** cards first printed in the set */
  newCards: OracleId[];
}

let cached: {value: LatestExpansion, fetchedAt: number} | undefined;

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    // scryfall asks API clients to identify themselves
    headers: {"Accept": "application/json", "User-Agent": "mtgit/0.1"},
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });

  if (!response.ok) {
    throw new Error(`Scryfall responded with status ${response.status} for ${url}`);
  }

  return response.json();
}

async function fetchLatestExpansion(): Promise<LatestExpansion> {
  const today = new Date().toISOString().slice(0, 10);
  const sets = SetsResponseSchema.parse(await getJson(`${SCRYFALL_API}/sets`)).data
    .filter(set => EXPANSION_SET_TYPES.has(set.set_type) && !set.digital
      && set.released_at !== undefined && set.released_at <= today)
    .sort((a, b) => b.released_at!.localeCompare(a.released_at!));

  const latest = sets[0];
  if (!latest) {
    throw new Error("Scryfall lists no released expansion");
  }

  const newCards: OracleId[] = [];
  const search = new URL("/cards/search", SCRYFALL_API);
  search.searchParams.set("q", `e:${latest.code} not:reprint`);
  let next: string | undefined = search.toString();

  while (next) {
    const page = CardsPageSchema.parse(await getJson(next));
    newCards.push(...page.data.flatMap(card => card.oracle_id ? [card.oracle_id] : []));
    next = page.has_more ? page.next_page : undefined;
  }

  return {code: latest.code, name: latest.name, releasedAt: latest.released_at!, newCards: [...new Set(newCards)]};
}

/**
 * @throws Error when Scryfall cannot be reached or answers unexpectedly, unless an older answer is cached
 */
export async function getLatestExpansion(): Promise<LatestExpansion> {
  if (cached && Date.now() - cached.fetchedAt < CACHE_MS) {
    return cached.value;
  }

  try {
    cached = {value: await fetchLatestExpansion(), fetchedAt: Date.now()};
    return cached.value;
  }
  catch (error) {
    // a stale answer beats none
    if (cached) {
      console.error("Refreshing the latest expansion failed, using the cached one", error);
      return cached.value;
    }
    throw error;
  }
}
