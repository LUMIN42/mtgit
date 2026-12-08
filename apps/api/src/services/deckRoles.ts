/**
 * The deck's recommendations grouped by the role they fill (`order:roles`), see `DECK_ROLES`.
 * Computed here from the recommendation ranking and the card database, the recommendation service knows nothing about roles.
 */

import {DECK_ROLES, parseCardQuery, type CardQuery, type DeckCardCounts, type DeckRole, type FilteredCardGroup, type OracleId} from "@mtgit/shared";
import {getRecommendations} from "./recommendations.js";
import {getNewCards, type NewCards} from "./newCards.js";
import {filterOracleIds, listEligibleOracleIdsByEdhrec} from "./cardQuery/cardFiltering.js";

/** cards suggested for each role, recommended ones first, then popular ones by EDHREC rank */
const CARDS_PER_ROLE = 60;

export interface RoleGroups {
  /** roles the deck is furthest from filling first */
  groups: FilteredCardGroup[];
  commanderName?: string;
  message?: string;
}

function parseRoleQuery(query: string): CardQuery | null {
  const parsed = parseCardQuery(query);

  if (parsed.warnings.length > 0) {
    // the role queries are written by us, a warning means a typo in DECK_ROLES
    console.error(`Deck role query "${query}" is not fully supported:`, parsed.warnings);
  }

  return parsed.filter;
}

function both(a: CardQuery | null, b: CardQuery | null): CardQuery | null {
  if (a === null) {
    return b;
  }
  if (b === null) {
    return a;
  }
  return {kind: "and", children: [a, b]};
}

/** how far the deck is from the role's target, 0 when it is filled */
function shortfall(group: FilteredCardGroup): number {
  return Math.max(0, (group.target ?? 0) - (group.deckCount ?? 0)) / Math.max(1, group.target ?? 1);
}

/**
 * @param userFilter the rest of the search query, applied to every role before taking its top cards
 * @returns a group per role with at least one matching card, the roles the deck has fewest cards of (relative to their target) first.
 * Each card's activation is 1 for a recommended card, 0 for one added by EDHREC rank after the recommendations ran out.
 */
export async function getRoleGroups(deck: DeckCardCounts, userFilter: CardQuery | null): Promise<RoleGroups> {
  const recommendations = await getRecommendations(deck);
  const commanders = Object.keys(deck.Commander ?? {});

  // without a model for the commander the roles still fill up by EDHREC rank, only without a commander there is nothing to show
  if (commanders.length === 0) {
    return {groups: [], message: recommendations.message};
  }

  const main = deck.Main ?? {};
  const mainIds = Object.keys(main);
  const exclude = new Set<OracleId>([...recommendations.cards, ...mainIds, ...commanders]);

  async function roleGroup(role: DeckRole, index: number): Promise<FilteredCardGroup> {
    const roleFilter = parseRoleQuery(role.query);
    const filter = both(roleFilter, userFilter);

    const [recommended, inDeck] = await Promise.all([
      filterOracleIds(recommendations.cards, filter),
      filterOracleIds(mainIds, role.deckQuery ? parseRoleQuery(role.deckQuery) : roleFilter)
    ]);

    const topRecommended = recommended.slice(0, CARDS_PER_ROLE);
    const popular = topRecommended.length < CARDS_PER_ROLE
      ? (await listEligibleOracleIdsByEdhrec(commanders, filter, exclude)).slice(0, CARDS_PER_ROLE - topRecommended.length)
      : [];

    const cards = [
      ...topRecommended.map(oracleId => ({oracleId, activation: 1})),
      ...popular.map(oracleId => ({oracleId, activation: 0}))
    ];

    return {
      index,
      label: role.label,
      cards,
      activeCards: cards.length,
      deckCount: inDeck.reduce((sum, id) => sum + (main[id] ?? 0), 0),
      target: role.target
    };
  }

  /** the latest expansion's new cards, undefined when Scryfall cannot tell the expansion: the roles are shown anyway */
  async function newCardsGroup(index: number): Promise<FilteredCardGroup | undefined> {
    let newCards: NewCards;
    try {
      newCards = await getNewCards(deck, userFilter);
    }
    catch (error) {
      console.error("Could not get the latest expansion's new cards", error);
      return undefined;
    }

    const cards = newCards.cards.slice(0, CARDS_PER_ROLE).map((oracleId, rank) => ({
      oracleId,
      activation: rank < newCards.ranked ? 1 : 0
    }));

    return {
      index,
      label: `New in ${newCards.expansionName}`,
      cards,
      activeCards: cards.length
    };
  }

  const [groups, newCards] = await Promise.all([
    Promise.all(DECK_ROLES.map(roleGroup)),
    newCardsGroup(DECK_ROLES.length)
  ]);

  const roles = groups
    .filter(group => group.cards.length > 0)
    // stable, so equally short roles keep the order of DECK_ROLES
    .sort((a, b) => shortfall(b) - shortfall(a));

  return {
    // the new cards first, they are not a role and have no target to sort by
    groups: newCards && newCards.cards.length > 0 ? [newCards, ...roles] : roles,
    commanderName: recommendations.commanderName,
    message: recommendations.message
  };
}
