/**
 * Client for the card recommendation API (the dockerized Flask EASE service, see `mtgit recsys/api`).
 *
 * Everything crossing the boundary goes through zod: requests are built by parsing them with their schema,
 * responses (errors included) are parsed before use. A mismatch fails loudly in the log instead of
 * propagating malformed data.
 *
 * The recommendation API returns every recommendable card at once, best first.
 */

import {z} from "zod";
import {TRPCError} from "@trpc/server";
import {
  CardCountsSchema,
  CardGroupSchema,
  OracleIdSchema,
  RecsysGroupSourceSchema,
  type DeckCardCounts,
  type RecsysGroupSource,
  type OracleId,
  type RecommendationModelInfo
} from "@mtgit/shared";

const RECSYS_API_URL = (process.env.RECSYS_API_URL ?? "http://127.0.0.1:5000").replace(/\/+$/, "");

const REQUEST_TIMEOUT_MS = 60_000;

export const NO_COMMANDER_MESSAGE = "Recommendations need a commander. Add one to the deck's Commander section.";

// ---------- recommendation API contract ----------

/** body of `POST /recommend` */
const RecommendRequestSchema = z.object({
  commander: OracleIdSchema,
  /** the whole deck including the commanders, oracle id -> count */
  deck: CardCountsSchema,
  /** one of `GET /models`, the service's default when left out */
  model: z.string().optional()
});

/** response of `GET /models` */
const ModelsResponseSchema = z.array(z.object({
  id: z.string(),
  description: z.string()
}));

/** response of `POST /recommend` */
const RecommendResponseSchema = z.object({
  commander: z.object({
    oracle_id: OracleIdSchema,
    name: z.string(),
    decks: z.number()
  }),
  additions: z.array(z.object({
    oracle_id: OracleIdSchema,
    score: z.number()
  }))
});

/** body of `POST /rank-new-cards`; the service picks the model, this side only says which cards */
const RankNewCardsRequestSchema = z.object({
  commander: OracleIdSchema,
  /** the whole deck including the commanders, oracle id -> count */
  deck: CardCountsSchema,
  cards: z.array(OracleIdSchema)
});

/** response of `POST /rank-new-cards` */
const RankNewCardsResponseSchema = z.object({
  commander: z.object({
    oracle_id: OracleIdSchema,
    name: z.string()
  }),
  /** the cards the service could rank, best first */
  ranked: z.array(OracleIdSchema),
  /** the rest of the requested cards, not in the deck */
  unknown: z.array(OracleIdSchema)
});

/** query parameters of `GET /neurons`, `GET /clusters` and `GET /otags` */
const GroupsRequestSchema = z.object({
  commander: OracleIdSchema
});

/** response of `GET /neurons`, `GET /clusters` and `GET /otags` (the latter two are served in the neurons' shape) */
const GroupsResponseSchema = z.object({
  commander: z.object({
    oracle_id: OracleIdSchema,
    name: z.string()
  }),
  model: z.object({
    setting: z.string(),
    embedding: z.string(),
    /** clusters only: how many decks were clustered */
    decks: z.number().int().optional()
  }),
  neurons: z.array(z.object({
    neuron: z.number().int(),
    label: z.string().optional(),
    coherent: z.boolean().optional(),
    explanation: z.string().optional(),
    // clusters only
    group: z.string().optional(),
    parent: z.string().nullable().optional(),
    decks: z.number().int().optional(),
    deck_share: z.number().optional(),
    cards: z.array(z.object({
      oracle_id: OracleIdSchema,
      activation: z.number(),
      // clusters only
      share: z.number().optional()
    }))
  }))
});

/** body of every non-2xx response */
const RecsysErrorSchema = z.object({
  error: z.string()
});

const GROUP_SOURCE_PATHS: Record<RecsysGroupSource, string> = {
  neurons: "/neurons",
  clustering: "/clusters",
  otags: "/otags"
};

/**
 * What recsys names a cluster that has no hand-written label: "Cluster 0: <its three top cards>"
 * or "Sub-theme 0.1: ...". Dropped, so the frontend names it by its number instead.
 */
const PLACEHOLDER_CLUSTER_LABEL = /^(Cluster|Sub-theme) \d+(\.\d+)?(: .*)?$/s;

// ---------- results of this service ----------

const RecommendationsSchema = z.object({
  /** oracle ids, best first */
  cards: z.array(OracleIdSchema),
  commanderName: z.string().optional(),
  message: z.string().optional()
});

export type Recommendations = z.infer<typeof RecommendationsSchema>;

const CommanderGroupsSchema = z.object({
  groups: z.array(CardGroupSchema),
  commanderName: z.string().optional(),
  /** description of the model the groups come from */
  modelDescription: z.string().optional(),
  message: z.string().optional()
});

export type CommanderGroups = z.infer<typeof CommanderGroupsSchema>;

// ---------- transport ----------

/**
 * Either the parsed response, or an expected failure (like no model for the commander)
 * whose message is meant for the user.
 */
type RecsysResult<Data> =
  | {status: "ok", data: Data}
  | {status: "failed", message: string};

function internalError(message: string): TRPCError {
  return new TRPCError({code: "INTERNAL_SERVER_ERROR", message});
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  }
  catch {
    // not JSON, the schema reports it
    return undefined;
  }
}

async function readRecsysError(response: Response): Promise<string> {
  const parsed = RecsysErrorSchema.safeParse(await readJson(response));

  if (parsed.success) {
    return parsed.data.error;
  }

  console.error(
    `Recommendation API error response (status ${response.status}) does not match its schema`,
    z.prettifyError(parsed.error)
  );
  return `Recommendation API responded with status ${response.status}.`;
}

/**
 * Calls the recommendation API and parses its response with {@link responseSchema}.
 *
 * @param expectedFailures statuses meaning the request cannot be served (not an error), see {@link RecsysResult}
 * @throws TRPCError when the API is unreachable, fails unexpectedly, or responds in an unexpected format
 */
async function callRecsys<Schema extends z.ZodType>(
  path: string,
  init: RequestInit,
  responseSchema: Schema,
  expectedFailures: readonly number[]
): Promise<RecsysResult<z.infer<Schema>>> {
  let response: Response;

  try {
    response = await fetch(`${RECSYS_API_URL}${path}`, {
      ...init,
      headers: {Accept: "application/json", ...init.headers},
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  }
  catch (error) {
    console.error("Recommendation API unreachable", error);
    throw internalError("The recommendation service is unreachable.");
  }

  if (expectedFailures.includes(response.status)) {
    return {status: "failed", message: await readRecsysError(response)};
  }

  if (!response.ok) {
    const message = await readRecsysError(response);
    console.error("Recommendation API error", response.status, message);
    throw internalError(message);
  }

  const parsed = responseSchema.safeParse(await readJson(response));

  if (!parsed.success) {
    console.error(`Recommendation API ${path} response does not match its schema`, z.prettifyError(parsed.error));
    throw internalError("The recommendation service returned an unexpected response format.");
  }

  return {status: "ok", data: parsed.data};
}

// ---------- recommendations ----------

/**
 * Tries the deck's commanders in order (partners have separate models) and uses the first one with a model.
 */
async function computeRecommendations(
  commanders: OracleId[],
  deck: z.infer<typeof CardCountsSchema>,
  model: string | undefined
): Promise<Recommendations> {
  const messages: string[] = [];

  for (const commander of commanders) {
    const body = RecommendRequestSchema.parse({commander, deck, model});

    // 404: no model for the commander, 422: no card of the deck is known to the model
    const result = await callRecsys(
      "/recommend",
      {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)},
      RecommendResponseSchema,
      [404, 422]
    );

    if (result.status === "ok") {
      const deckCards = new Set(Object.keys(deck));

      return {
        // the other partner is in the deck, but not necessarily known to this commander's model as a deck card
        cards: result.data.additions
          .map(card => card.oracle_id)
          .filter(id => !deckCards.has(id)),
        commanderName: result.data.commander.name
      };
    }

    messages.push(result.message);
  }

  return {cards: [], message: messages.join(" ")};
}

/**
 * @param model one of {@link getRecommendationModels}, the service's default ranking when left out
 * @returns the full recommendation ranking for a deck.
 */
export async function getRecommendations(
  deckCounts: DeckCardCounts,
  model?: string
): Promise<Recommendations> {
  const commanders = Object.keys(deckCounts.Commander ?? {});

  if (commanders.length === 0) {
    return {cards: [], message: NO_COMMANDER_MESSAGE};
  }

  return computeRecommendations(commanders, {
    ...deckCounts.Main,
    ...deckCounts.Commander
  }, model);
}

/**
 * @returns the models the service offers besides its default, each selected by `order:<its order>`;
 * none when the service cannot be reached
 */
export async function getRecommendationModels(): Promise<RecommendationModelInfo[]> {
  try {
    const result = await callRecsys("/models", {}, ModelsResponseSchema, []);
    return result.status === "ok"
      ? result.data.map(model => ({order: model.id, description: model.description}))
      : [];
  }
  catch (error) {
    console.error("Could not list the recommendation models", error);
    return [];
  }
}

export interface NewCardRanking {
  commanderName?: string;
  /** the cards ranked for the deck, best first */
  ranked: OracleId[];
  /** the cards that could not be ranked (no model knows them yet) */
  unknown: OracleId[];
}

/**
 * Ranks cards no deck plays yet (like a new set's) for the deck, from what the cards do.
 * Which model does that is the recommendation service's choice.
 * @param cards the cards to rank, cards of the deck are left out
 * @returns every requested card outside the deck, as unknown if the deck's commanders have no model to rank them
 */
export async function rankNewCards(deckCounts: DeckCardCounts, cards: OracleId[]): Promise<NewCardRanking> {
  const commanders = Object.keys(deckCounts.Commander ?? {});
  const deck = {...deckCounts.Main, ...deckCounts.Commander};
  const outsideDeck = cards.filter(id => !(id in deck));

  for (const commander of commanders) {
    const body = RankNewCardsRequestSchema.parse({commander, deck, cards: outsideDeck});

    // 404: no color identity known for the commander, try its partner
    const result = await callRecsys(
      "/rank-new-cards",
      {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)},
      RankNewCardsResponseSchema,
      [404]
    );

    if (result.status === "ok") {
      return {commanderName: result.data.commander.name, ranked: result.data.ranked, unknown: result.data.unknown};
    }
  }

  return {ranked: [], unknown: outsideDeck};
}

// ---------- groups ----------

/**
 * @param source the sparse autoencoder neurons, the deck clusters or the oracle tag profile, see {@link GroupSourceSchema}
 * @returns the card groups of the first of the deck's commanders that has them,
 * each with its cards. They do not depend on the deck's other cards.
 */
export async function getCommanderGroups(
  deckCounts: DeckCardCounts,
  source: RecsysGroupSource = "neurons"
): Promise<CommanderGroups> {
  const commanders = Object.keys(deckCounts.Commander ?? {});

  if (commanders.length === 0) {
    return {groups: [], message: NO_COMMANDER_MESSAGE};
  }

  const path = GROUP_SOURCE_PATHS[RecsysGroupSourceSchema.parse(source)];
  const messages: string[] = [];

  for (const commander of commanders) {
    const params = new URLSearchParams(GroupsRequestSchema.parse({commander}));

    // 404: no model (or clustering, or otag profile) for the commander
    const result = await callRecsys(`${path}?${params}`, {}, GroupsResponseSchema, [404]);

    if (result.status === "ok") {
      const {data} = result;

      return {
        commanderName: data.commander.name,
        modelDescription: source === "neurons"
          ? `${data.model.embedding}, SAE ${data.model.setting}`
          : source === "clustering" && data.model.decks !== undefined
            ? `${data.model.decks} decks`
            : data.model.embedding,
        groups: data.neurons.map(neuron => ({
          index: neuron.neuron,
          coherent: neuron.coherent,
          explanation: neuron.explanation,
          label: source === "clustering" && neuron.label && PLACEHOLDER_CLUSTER_LABEL.test(neuron.label)
            ? undefined
            : neuron.label,
          path: neuron.group,
          parent: neuron.parent ?? undefined,
          decks: neuron.decks,
          deckShare: neuron.deck_share,
          cards: neuron.cards.map(card => ({oracleId: card.oracle_id, activation: card.activation, share: card.share}))
        }))
      };
    }

    messages.push(result.message);
  }

  return {groups: [], message: messages.join(" ")};
}
