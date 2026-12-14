import {DeckSectionName} from "@mtgit/shared";

export type CardGroupingMode = "none" | "type" | "manaValue" | "tags" | "color";

export type CardSortMode = "name" | "priceUsd" | "manaValue" | "rarity" | "recentlyAdded";

/** When each card was last added to the branch (ms), see computeCardAddedAt */
export type CardAddedAt = Map<string, number>;

export const SECTION_SCREEN_SORT_ORDER: DeckSectionName[] =
  ["Commander", "Main", "Sideboard"];