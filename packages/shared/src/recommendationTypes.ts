/**
 * Contract of the `recommendations` tRPC router, validated on both input and output,
 * so the frontend and the backend cannot silently drift apart.
 */

import {z} from "zod";
import {DeckCardCountsSchema, OracleIdSchema} from "./repositoryTypes.js";

export const RECOMMENDATIONS_PAGE_SIZE = 175;

const QuerySchema = z.string().max(1000).default("");

// ---------- recommendations.search ----------

/**
 * The `order:` values the app defines itself: `order:rec` recommends cards for the deck,
 * `order:new` ranks the latest expansion's new cards for it. The recommendation service picks the models behind both.
 *
 * Every other recommendation model the service offers is selected by `order:<its id>`, see {@link RecommendationModelInfoSchema};
 * the app keeps no list of them, they come from the service.
 */
export const RECOMMEND_ORDER = "rec";
export const NEW_CARDS_ORDER = "new";

/** a further model the recommendation service offers, for comparing models (`recommendations.models`) */
export const RecommendationModelInfoSchema = z.object({
  /** the `order:` value selecting it */
  order: z.string(),
  description: z.string()
});

export type RecommendationModelInfo = z.infer<typeof RecommendationModelInfoSchema>;

export const RecommendationSearchInputSchema = z.object({
  deck: DeckCardCountsSchema,
  /** its `order:` directive picks the ranking, see {@link RECOMMEND_ORDER} */
  query: QuerySchema,
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(1000).default(RECOMMENDATIONS_PAGE_SIZE)
});

export const RecommendationSearchOutputSchema = z.object({
  /** oracle ids of the page, best first */
  cards: z.array(OracleIdSchema),
  /** cards over all pages: the recommendations, then the other eligible cards */
  totalCards: z.number().int().nonnegative(),
  /** how many of {@link totalCards} are recommendations */
  recommendedCards: z.number().int().nonnegative(),
  hasMore: z.boolean(),
  nextPage: z.number().int().min(2).optional(),
  commanderName: z.string().optional(),
  /** `order:new` only: the expansion whose new cards these are */
  expansionName: z.string().optional(),
  message: z.string().optional(),
  warnings: z.array(z.string())
});

export type RecommendationSearchInput = z.input<typeof RecommendationSearchInputSchema>;
export type RecommendationSearchOutput = z.infer<typeof RecommendationSearchOutputSchema>;

// ---------- recommendations.groups ----------

/**
 * Where the card groups come from: the sparse autoencoder neurons of the commander's recommendation
 * model (`order:neurons`), the clusters of the commander's decks (`order:clustering`), or the oracle tags its
 * decks play exceptionally many cards of compared with other commanders (`order:otags`), all three served by the
 * recommendation service; or the deck's recommendations grouped by the role they fill (`order:roles`, see `DECK_ROLES`).
 */
export const RecsysGroupSourceSchema = z.enum(["neurons", "clustering", "otags"]);

export type RecsysGroupSource = z.infer<typeof RecsysGroupSourceSchema>;

export const GroupSourceSchema = z.enum([...RecsysGroupSourceSchema.options, "roles"]);

export type GroupSource = z.infer<typeof GroupSourceSchema>;

export const GroupCardSchema = z.object({
  oracleId: OracleIdSchema,
  /**
   * how strongly the card belongs to the group: neuron activation, cluster distinctiveness, or for otags
   * the share of the commander's decks playing the card
   */
  activation: z.number(),
  /** clustering only: share of the group's decks playing the card */
  share: z.number().optional()
});

/** A neuron of the recommendation model or a cluster of the commander's decks, see {@link GroupSourceSchema}. */
export const CardGroupSchema = z.object({
  index: z.number().int(),
  label: z.string().optional(),
  coherent: z.boolean().optional(),
  explanation: z.string().optional(),
  /** cards in the group, strongest first */
  cards: z.array(GroupCardSchema),
  /** clustering only: the cluster's position in the hierarchy, counted from 1, e.g. `1.2` for the second sub-theme of the first cluster */
  path: z.string().optional(),
  /** clustering only: {@link path} of the cluster this sub-theme belongs to */
  parent: z.string().optional(),
  /** clustering only: how many of the commander's decks are in the group */
  decks: z.number().int().nonnegative().optional(),
  /** clustering only: share of all the commander's decks in the group */
  deckShare: z.number().optional(),
  /** roles only: how many cards of the role the deck already has */
  deckCount: z.number().int().nonnegative().optional(),
  /** roles only: how many cards of the role a typical deck plays */
  target: z.number().int().nonnegative().optional()
});

/** A {@link CardGroupSchema} whose cards were filtered by the search query. */
export const FilteredCardGroupSchema = CardGroupSchema.extend({
  /** cards in the group before filtering by the query */
  activeCards: z.number().int().nonnegative()
});

export const CommanderGroupsInputSchema = z.object({
  deck: DeckCardCountsSchema,
  query: QuerySchema,
  source: GroupSourceSchema.default("neurons")
});

export const CommanderGroupsOutputSchema = z.object({
  groups: z.array(FilteredCardGroupSchema),
  commanderName: z.string().optional(),
  /** description of the model the groups come from */
  modelDescription: z.string().optional(),
  message: z.string().optional(),
  warnings: z.array(z.string())
});

export type GroupCard = z.infer<typeof GroupCardSchema>;
export type CardGroup = z.infer<typeof CardGroupSchema>;
export type FilteredCardGroup = z.infer<typeof FilteredCardGroupSchema>;
export type CommanderGroupsInput = z.input<typeof CommanderGroupsInputSchema>;
export type CommanderGroupsOutput = z.infer<typeof CommanderGroupsOutputSchema>;
