import {useQuery} from "@tanstack/react-query";
import {trpcRaw} from "../trpcClient.ts";

/**
 * The further recommendation models the backend offers for comparison, each selected by `order:<its order>`.
 * The frontend keeps no list of them: only `order:rec` and `order:new` are its own, see `RECOMMEND_ORDER`.
 */
export function useRecommendationModels() {
  return useQuery({
    queryKey: ["recommendation-models"],
    queryFn: () => trpcRaw.recommendations.models.query()
  });
}
