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
 * Which model ranks the recommendations: the commander's model blended with its color identity's
 * (`order:rec`), or the color identity's ELSA alone (`order:color-elsa`).
 *
 * Experimental, for comparing model families: the color identity model of another family alone
 * (`order:color-rp3beta`, `order:color-lightgcn`, `order:color-vae`, or for short `order:rp3beta`,
 * `order:lightgcn`, `order:vae`; `order:teaser` is text-aware and also ranks cards no deck plays yet), or blended with the commander's
 * model in place of the ELSA (`order:rec-rp3beta`, `order:rec-lightgcn`, `order:rec-vae`, `order:rec-teaser`).
 */
export const RecommendationModelSchema = z.enum([
  "blend",
  "color-elsa",
  "color-rp3beta",
  "color-lightgcn",
  "color-vae",
  "color-teaser",
  "color-teaser-tags",
  "color-ials",
  "color-puresvd",
  "blend-rp3beta",
  "blend-lightgcn",
  "blend-vae",
  "blend-teaser",
  "blend-teaser-tags",
  "blend-ials",
  "blend-puresvd",
  "color-cold-elsa",
  "blend-cold-elsa",
  "color-cold-elsa-pure",
  "color-tower",
  "blend-tower"
]);

export type RecommendationModel = z.infer<typeof RecommendationModelSchema>;

/** The `order:` directive selecting each {@link RecommendationModel}. */
const RECOMMENDATION_ORDERS = new Map<string, RecommendationModel>([
  ["rec", "blend"],
  ["color-elsa", "color-elsa"],
  ["color-rp3beta", "color-rp3beta"],
  ["color-lightgcn", "color-lightgcn"],
  ["color-vae", "color-vae"],
  // short aliases: the family's color identity model alone
  ["rp3beta", "color-rp3beta"],
  ["lightgcn", "color-lightgcn"],
  ["vae", "color-vae"],
  ["teaser", "color-teaser"],
  ["color-teaser", "color-teaser"],
  ["teaser-tags", "color-teaser-tags"],
  ["color-teaser-tags", "color-teaser-tags"],
  ["rec-rp3beta", "blend-rp3beta"],
  ["rec-lightgcn", "blend-lightgcn"],
  ["rec-vae", "blend-vae"],
  ["rec-teaser", "blend-teaser"],
  ["rec-teaser-tags", "blend-teaser-tags"],
  ["ials", "color-ials"],
  ["color-ials", "color-ials"],
  ["rec-ials", "blend-ials"],
  ["puresvd", "color-puresvd"],
  ["color-puresvd", "color-puresvd"],
  ["rec-puresvd", "blend-puresvd"],
  ["cold-elsa", "color-cold-elsa"],
  ["color-cold-elsa", "color-cold-elsa"],
  ["rec-cold-elsa", "blend-cold-elsa"],
  ["cold-elsa-pure", "color-cold-elsa-pure"],
  ["tower", "color-tower"],
  ["color-tower", "color-tower"],
  ["rec-tower", "blend-tower"]
]);

/** Human-readable name of each {@link RecommendationModel}, shown next to the results. */
export const RECOMMENDATION_MODEL_LABELS: Record<RecommendationModel, string> = {
  "blend": "commander model + color identity ELSA",
  "color-elsa": "color identity ELSA only",
  "color-rp3beta": "color identity RP3beta only, experimental",
  "color-lightgcn": "color identity LightGCN only, experimental",
  "color-vae": "color identity Mult-VAE only, experimental",
  "color-teaser": "color identity TEASER (text-aware, includes cards no deck plays yet) only, experimental",
  "color-teaser-tags": "color identity TEASER on oracle tags (readable, includes cards no deck plays yet) only, experimental",
  "blend-rp3beta": "commander model + color identity RP3beta, experimental",
  "blend-lightgcn": "commander model + color identity LightGCN, experimental",
  "blend-vae": "commander model + color identity Mult-VAE, experimental",
  "blend-teaser": "commander model + color identity TEASER (text-aware), experimental",
  "blend-teaser-tags": "commander model + color identity TEASER on oracle tags (readable), experimental",
  "color-ials": "color identity iALS only, experimental",
  "blend-ials": "commander model + color identity iALS, experimental",
  "color-puresvd": "color identity PureSVD only, experimental",
  "blend-puresvd": "commander model + color identity PureSVD, experimental",
  "color-cold-elsa": "pooled ELSA + text-predicted embeddings of cards no deck plays yet, within your colors, experimental",
  "blend-cold-elsa": "commander model + pooled ELSA with text-predicted embeddings of new cards, experimental",
  "color-cold-elsa-pure": "text-predicted ELSA embeddings only (every card, deck included, as if no deck existed), within your colors, experimental",
  "color-tower": "content tower: card vectors from text alone, trained on decks (every card, deck included), within your colors, experimental",
  "blend-tower": "commander model + content tower (text only), experimental"
};

/**
 * @param order value of the query's `order:` directive
 * @returns the recommendation model it asks for, undefined if it is not a recommendation order
 */
export function recommendationModelForOrder(order: string | undefined): RecommendationModel | undefined {
  return order === undefined ? undefined : RECOMMENDATION_ORDERS.get(order);
}

export const RecommendationSearchInputSchema = z.object({
  deck: DeckCardCountsSchema,
  query: QuerySchema,
  model: RecommendationModelSchema.default("blend"),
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
  message: z.string().optional(),
  warnings: z.array(z.string())
});

export type RecommendationSearchInput = z.input<typeof RecommendationSearchInputSchema>;
export type RecommendationSearchOutput = z.infer<typeof RecommendationSearchOutputSchema>;

// ---------- recommendations.groups ----------

/**
 * Where the card groups come from: the sparse autoencoder neurons of the commander's recommendation
 * model (`order:neurons`), the clusters of the commander's decks (`order:clustering`), or the oracle tags its
 * decks play exceptionally many cards of compared with other commanders (`order:otags`).
 */
export const GroupSourceSchema = z.enum(["neurons", "clustering", "otags"]);

export type GroupSource = z.infer<typeof GroupSourceSchema>;

export const GroupCardSchema = z.object({
  oracleId: OracleIdSchema,
  /**
   * how strongly the card belongs to the group: neuron activation, cluster distinctiveness, or for otags
   * the share of the commander's decks playing the card
   */
  activation: z.number()
});

/** A neuron of the recommendation model or a cluster of the commander's decks, see {@link GroupSourceSchema}. */
export const CardGroupSchema = z.object({
  index: z.number().int(),
  label: z.string().optional(),
  coherent: z.boolean().optional(),
  explanation: z.string().optional(),
  /** cards in the group, strongest first */
  cards: z.array(GroupCardSchema)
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
