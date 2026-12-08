/**
 * The latest expansion's new cards for a deck (`order:new`, and the first section of `order:roles`).
 */

import type {CardQuery, DeckCardCounts, OracleId} from "@mtgit/shared";
import {rankNewCards} from "./recommendations.js";
import {getLatestExpansion} from "./latestExpansion.js";
import {filterOracleIds, listEligibleOracleIdsByEdhrec} from "./cardQuery/cardFiltering.js";

export interface NewCards {
  expansionName: string;
  commanderName?: string;
  /** the new cards matching the filter: the ones ranked for the deck best first, then the rest by EDHREC rank */
  cards: OracleId[];
  /** how many of {@link cards} were ranked for the deck */
  ranked: number;
}

/**
 * @param filter the search query, applied before ranking
 * @returns the new cards within the commanders' identity and not in the deck
 * @throws Error when the latest expansion cannot be told (Scryfall unreachable and nothing cached)
 */
export async function getNewCards(deck: DeckCardCounts, filter: CardQuery | null): Promise<NewCards> {
  const expansion = await getLatestExpansion();
  const commanders = Object.keys(deck.Commander ?? {});
  const newCards = new Set(expansion.newCards);

  const ranking = await rankNewCards(deck, expansion.newCards);
  const ranked = await filterOracleIds(ranking.ranked, filter);

  // the ones the recommendation service cannot rank yet, also limited to the commanders' identity
  const exclude = new Set([...Object.keys(deck.Main ?? {}), ...commanders, ...ranked]);
  const others = (await listEligibleOracleIdsByEdhrec(commanders, filter, exclude)).filter(id => newCards.has(id));

  return {
    expansionName: expansion.name,
    commanderName: ranking.commanderName,
    cards: [...ranked, ...others],
    ranked: ranked.length
  };
}
