import type {BranchSnapshot, DeckCardCounts, OracleId} from "@mtgit/shared";

function presentCards(cards: DeckCardCounts): Set<OracleId> {
  const present = new Set<OracleId>();

  for (const section of Object.values(cards)) {
    for (const [oracleId, count] of Object.entries(section ?? {})) {
      if (count > 0) {
        present.add(oracleId);
      }
    }
  }

  return present;
}

/**
 * For each card in the latest snapshot, the time (ms) it last went from absent to present in the branch.
 * Cards absent from the latest snapshot are left out, so callers should treat missing cards as newest.
 * @param snapshots The branch history in any order.
 */
export function computeCardAddedAt(snapshots: BranchSnapshot[]): Map<OracleId, number> {
  const chronological = [...snapshots].sort(
    (left, right) => left.timestamp.getTime() - right.timestamp.getTime()
  );

  const addedAt = new Map<OracleId, number>();
  let previous = new Set<OracleId>();

  for (const snapshot of chronological) {
    const current = presentCards(snapshot.cards);

    for (const oracleId of current) {
      if (!previous.has(oracleId)) {
        addedAt.set(oracleId, snapshot.timestamp.getTime());
      }
    }

    for (const oracleId of addedAt.keys()) {
      if (!current.has(oracleId)) {
        addedAt.delete(oracleId);
      }
    }

    previous = current;
  }

  return addedAt;
}
