import {z} from "zod";
import {TRPCError} from "@trpc/server";
import {
  CommanderGroupsInputSchema,
  CommanderGroupsOutputSchema,
  NEW_CARDS_ORDER,
  parseCardQuery,
  RECOMMEND_ORDER,
  RecommendationModelInfoSchema,
  RecommendationSearchInputSchema,
  RecommendationSearchOutputSchema,
  type OracleId,
  type RecommendationSearchInput
} from "@mtgit/shared";
import {protectedProcedure, router} from "../trpc.js";
import {getCommanderGroups, getRecommendationModels, getRecommendations, NO_COMMANDER_MESSAGE} from "../services/recommendations.js";
import {filterOracleIds, listEligibleOracleIdsByEdhrec} from "../services/cardQuery/cardFiltering.js";
import {getRoleGroups} from "../services/deckRoles.js";
import {getNewCards, type NewCards} from "../services/newCards.js";

/** one page of the ranked cards, in the shape of a scryfall search page */
function page(cards: OracleId[], input: Required<Pick<RecommendationSearchInput, "page" | "pageSize">>) {
  const start = (input.page - 1) * input.pageSize;
  const end = start + input.pageSize;
  const hasMore = end < cards.length;

  return {
    cards: cards.slice(start, end),
    totalCards: cards.length,
    hasMore,
    nextPage: hasMore ? input.page + 1 : undefined
  };
}

/**
 * Inputs and outputs are validated by the schemas in `@mtgit/shared`, an output not matching its schema
 * fails the request with INTERNAL_SERVER_ERROR instead of reaching the frontend.
 */
export const recommendationsRouter = router({
  /**
   * The models the recommendation service offers besides the ones behind `order:rec` and `order:new`,
   * for comparing them, each selected by `order:<its order>`. Empty when the service cannot be reached.
   */
  models: protectedProcedure
    .output(z.array(RecommendationModelInfoSchema))
    .query(() => getRecommendationModels()),

  /**
   * Paginated cards for a deck, best first, filtered by a scryfall-like query. The query's `order:` picks the ranking:
   * `order:rec` (or none) the deck's recommendations, `order:new` the latest expansion's new cards,
   * or any order of {@link recommendationsRouter.models}.
   * Other directives are ignored, unsupported parts are reported in `warnings`.
   * After the ranked cards, every other eligible card (commander legal, within the commanders' identity) follows by EDHREC rank;
   * for `order:new` only the other new cards.
   * Mirrors the shape of a scryfall search page so the search screen can treat both alike.
   */
  search: protectedProcedure
    .input(RecommendationSearchInputSchema)
    .output(RecommendationSearchOutputSchema)
    .query(async ({input}) => {
      const {filter, warnings, directives} = parseCardQuery(input.query);
      const order = directives.order ?? RECOMMEND_ORDER;
      const commanders = Object.keys(input.deck.Commander ?? {});

      if (order === NEW_CARDS_ORDER) {
        if (commanders.length === 0) {
          return {...page([], input), recommendedCards: 0, message: NO_COMMANDER_MESSAGE, warnings};
        }

        let newCards: NewCards;
        try {
          newCards = await getNewCards(input.deck, filter);
        }
        catch (error) {
          console.error("Could not get the latest expansion's new cards", error);
          throw new TRPCError({code: "INTERNAL_SERVER_ERROR", message: "Could not find out which expansion is the latest."});
        }

        return {
          ...page(newCards.cards, input),
          recommendedCards: newCards.ranked,
          commanderName: newCards.commanderName,
          expansionName: newCards.expansionName,
          message: newCards.cards.length === 0 ? "No new cards match the query." : undefined,
          warnings
        };
      }

      if (order !== RECOMMEND_ORDER && !(await getRecommendationModels()).some(model => model.order === order)) {
        throw new TRPCError({code: "BAD_REQUEST", message: `order:${order} is not a recommendation order.`});
      }

      const recommendations = await getRecommendations(input.deck, order === RECOMMEND_ORDER ? undefined : order);
      const recommended = await filterOracleIds(recommendations.cards, filter);

      // after the recommendations run out, continue with every other eligible card by EDHREC rank,
      // so niche queries whose cards no model knows still find something
      const exclude = new Set([
        ...recommendations.cards,
        ...Object.keys(input.deck.Main ?? {}),
        ...commanders
      ]);
      const others = await listEligibleOracleIdsByEdhrec(commanders, filter, exclude);

      const cards = [...recommended, ...others];
      const noMatches = commanders.length > 0 && cards.length === 0;
      const fallbackNote = others.length > 0
        ? `${recommended.length} recommended cards, then other cards that fit the deck, most played first.`
        : undefined;

      return {
        ...page(cards, input),
        recommendedCards: recommended.length,
        commanderName: recommendations.commanderName,
        message: recommendations.message ?? (noMatches ? "No eligible cards match the query." : undefined),
        warnings: fallbackNote ? [...warnings, fallbackNote] : warnings
      };
    }),

  /**
   * Card groups of the deck's commander: the sparse autoencoder neurons of its recommendation model
   * (`order:neurons`, `source: "neurons"`), or the clusters of its decks (`order:clustering`, `source: "clustering"`),
   * or its exceptional oracle tags (`order:otags`, `source: "otags"`),
   * or the deck's recommendations by the role they fill (`order:roles`, `source: "roles"`, see `getRoleGroups`),
   * each with its cards, strongest first, filtered by a scryfall-like query.
   * Groups without any matching card are left out.
   */
  groups: protectedProcedure
    .input(CommanderGroupsInputSchema)
    .output(CommanderGroupsOutputSchema)
    .query(async ({input}) => {
      const {filter, warnings} = parseCardQuery(input.query);

      // roles take the query into account before picking their top cards, so `order:roles mv<=2` still fills them
      if (input.source === "roles") {
        const result = await getRoleGroups(input.deck, filter);

        return {
          groups: result.groups,
          commanderName: result.commanderName,
          message: result.message,
          warnings
        };
      }

      const result = await getCommanderGroups(input.deck, input.source);

      const allCards = [...new Set(result.groups.flatMap(group => group.cards.map(card => card.oracleId)))];
      const matching = new Set(await filterOracleIds(allCards, filter));

      const groups = result.groups
        .map(group => ({
          ...group,
          activeCards: group.cards.length,
          cards: group.cards.filter(card => matching.has(card.oracleId))
        }))
        .filter(group => group.cards.length > 0);

      const noMatches = result.groups.length > 0 && groups.length === 0;

      return {
        groups,
        commanderName: result.commanderName,
        modelDescription: result.modelDescription,
        message: result.message ?? (noMatches ? "No cards in the groups match the query." : undefined),
        warnings
      };
    })
});
