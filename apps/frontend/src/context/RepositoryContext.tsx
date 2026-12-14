/**
 * Handles all the information concerning the selected repository.
 * No card details (card name, mana value etc.) are present here.
 * Use {@link useCardCache} or {@link useDeckDataContext} to obtain those.
 */

import {createContext, useContext, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore} from "react";
import type {ReactNode} from "react";
import {BranchSnapshotSchema, DeckCardCounts, DeckSectionName, OracleId, Repository} from "@mtgit/shared";
import {z} from "zod";
import {trpcHooks} from "../trpcClient.ts";
import {notifications} from "@mantine/notifications";
import {useDeckUrlManager} from "../hooks/DeckUrlManager.tsx";
import {computeCardAddedAt} from "../utils/cardHistory.ts";

type RepositoryContextValue = {
  repository: Repository;

  selectedBranchContent: DeckCardCounts | undefined;

  /**
   * When each card of the edited branch was last added (ms), from its saved history.
   * Undefined until the history loads in the background.
   * Cards missing from the map were added after the last loaded snapshot.
   */
  cardAddedAt: Map<OracleId, number> | undefined;

  setBranchValue: (branchName: string, branchValue: DeckCardCounts) => void;
  updateTag: (oracleId: string, tagName: string, value: boolean) => void;
  createBranch: (branchName: string, branchContent: DeckCardCounts) => void;
  setCardAmount: (oracleId: string, branchName: string, newAmount: number, deckSection: DeckSectionName) => void;
  updateRepository: (change: Partial<Repository>) => void;

  setRepositoryValue: (repository: Repository) => void;

  isLoading: boolean;
};

const RepositoryContext = createContext<RepositoryContextValue | undefined>(
  undefined
);

/**
 * The same repository, as a store that never changes identity:
 * {@link useRepositorySelector} re-renders a component only when the part of the repository it selects changes,
 * where {@link useRepositoryContext} re-renders it on every change.
 */
type RepositoryStore = {
  getRepository: () => Repository;
  subscribe: (listener: () => void) => () => void;
  /** stable, always acts on the latest repository */
  setCardAmount: RepositoryContextValue["setCardAmount"];
};

const RepositoryStoreContext = createContext<RepositoryStore | undefined>(undefined);

export function RepositoryProvider({
  children,
  repositoryId
}: {
  children: ReactNode;
  repositoryId: string;
}) {
  const utils = trpcHooks.useUtils();

  const {editedBranchName, setEditedBranchName} = useDeckUrlManager();

  const deckQuery = trpcHooks.decks.get.useQuery(
    {deckId: repositoryId}
  );

  // prefetched in the background, nothing waits for it: isLoading below ignores it
  const historyQuery = trpcHooks.decks.branchHistory.useQuery(
    {repositoryId, branchName: editedBranchName!},
    {enabled: !!editedBranchName}
  );

  const cardAddedAt = useMemo(() => {
    const parsed = z.array(BranchSnapshotSchema).safeParse(historyQuery.data);
    return parsed.success ? computeCardAddedAt(parsed.data) : undefined;
  }, [historyQuery.data]);

  const repository: Repository = deckQuery.data ?? {
    _id: repositoryId, branches: {}, format: "Standard", name: "", owner_id: "", tags: {}
  };

  const updateTagEndpoint = trpcHooks.decks.setTag.useMutation({
    async onMutate(variables) {
      if (!variables) {
        return;
      }

      const {deckId, tagKey, value, oracleId} = variables;

      // 1. stop conflicting refetches
      // await utils.decks.get.cancel({deckId});

      // 2. snapshot previous state
      const previousDeck = utils.decks.get.getData({deckId});

      // 3. optimistic update
      utils.decks.get.setData({deckId}, old => {
        if (!old) {
          return old;
        }

        const current = old.tags[oracleId] ?? [];

        return {
          ...old,
          tags: {
            ...old.tags,
            [oracleId]: value
              ? [...current, tagKey]
              : current.filter(tag => tag !== tagKey)
          }
        };
      });

      // 4. return rollback context
      return {previousDeck, deckId};
    },

    onError(_err, _vars, ctx) {
      if (!ctx) {
        return;
      }

      // rollback
      utils.decks.get.setData(
        {deckId: ctx.deckId},
        ctx.previousDeck
      );
    }

    // onSettled(_data, _err, vars) {
    //   if (!vars) {
    //     return;
    //   }
    //
    // //   optional: ensure server truth
    //   utils.decks.get.invalidate({deckId: vars.deckId});
    // }
  });


  const updateDeck = trpcHooks.decks.update.useMutation({
    networkMode: "always",

    onMutate: async (updatedRepo: Repository) => {
      const queryKey = {deckId: updatedRepo._id};

      await utils.decks.get.cancel(queryKey);

      const previousRepo = utils.decks.get.getData(queryKey);

      utils.decks.get.setData(queryKey, updatedRepo);

      return {
        queryKey,
        previousRepo
      };
    },

    onError: (_error, _updatedRepo, context) => {
      // rollback
      if (context?.previousRepo) {
        utils.decks.get.setData(
          context.queryKey,
          context.previousRepo
        );
      }

      notifications.show({
        title: "Update failed",
        message: "The deck could not be updated. Please check your internet connection and try again later.",
        color: "red",
        autoClose: 5000
      });
    }
  });

  function updateRepository(change: Partial<Repository>) {
    if (repository !== null) {
      setRepositoryValue(
        {
          ...repository,
          ...change
        }
      );
    }
  }


  const selectedBranchContent =
    repository && editedBranchName
      ? repository.branches[editedBranchName] ?? {}
      : {};

  const setBranchValue = (
    branchName: string,
    branchValue: DeckCardCounts
  ) => {
    if (!repository) {
      return;
    }

    const repoCopy = structuredClone(repository);

    repoCopy.branches[branchName] = branchValue;

    setRepositoryValue(repoCopy);
  };

  const updateTag = async (oracleId: string, tagName: string, value: boolean) => {
    updateTagEndpoint.mutateAsync(
      {deckId: repository._id, tagKey: tagName, oracleId, value}
    );
  };

  const createBranch = async (
    branchName: string,
    branchContent: DeckCardCounts
  ) => {
    const newRepo = structuredClone(repository);


    newRepo.branches[branchName] = branchContent;

    await setRepositoryValue(newRepo);
    setEditedBranchName(branchName);
  };

  const setCardAmount = async (
    oracleId: string,
    branchName: string,
    newAmount: number,
    deckSection = "Main"
  ) => {
    const repoCopy = structuredClone(repository);

    repoCopy.branches[branchName][deckSection] ??= {};

    const section = repoCopy.branches[branchName][deckSection];

    if (newAmount > 0) {
      section[oracleId] = newAmount;
    }
    else {
      delete section[oracleId];
    }

    await setRepositoryValue(repoCopy);
  };

  const setRepositoryValue = async (repository: Repository) => {
    await updateDeck.mutateAsync(repository);
  };

  // latest values for the store, which is created once
  const latest = useRef({repository, setCardAmount});
  latest.current = {repository, setCardAmount};

  const listeners = useRef(new Set<() => void>());

  const [store] = useState<RepositoryStore>(() => ({
    getRepository: () => latest.current.repository,
    subscribe: listener => {
      listeners.current.add(listener);
      return () => listeners.current.delete(listener);
    },
    setCardAmount: (...args) => latest.current.setCardAmount(...args)
  }));

  // components skipped by memo in this render still learn about the change
  useLayoutEffect(() => {
    listeners.current.forEach(listener => listener());
  }, [repository]);

  return (
    <RepositoryStoreContext.Provider value={store}>
    <RepositoryContext.Provider
      value={{
        repository,

        setCardAmount,

        selectedBranchContent,
        cardAddedAt,

        setBranchValue,
        createBranch,
        updateTag,

        setRepositoryValue,
        updateRepository,
        isLoading: deckQuery.isLoading || !deckQuery.data
      }}
    >
      {children}
    </RepositoryContext.Provider>
    </RepositoryStoreContext.Provider>
  );
}

/**
 * Handles all the information concerning the selected repository.
 * No card details (card name, mana value etc.) are present here.
 * Use {@link useCardCache} or {@link useDeckDataContext} to obtain those.
 */
export function useRepositoryContext() {
  const ctx = useContext(RepositoryContext);
  if (!ctx) {
    throw new Error(
      "useRepositoryContext must be used within RepositoryProvider"
    );
  }
  return ctx;
}

function useRepositoryStore() {
  const store = useContext(RepositoryStoreContext);
  if (!store) {
    throw new Error(
      "useRepositorySelector must be used within RepositoryProvider"
    );
  }
  return store;
}

/**
 * Subscribes to one value derived from the repository: the component re-renders only when that value changes
 * (compared with Object.is, so select primitives such as numbers or strings, not new objects or arrays).
 * For components rendered many times, e.g. one per card, where {@link useRepositoryContext} would re-render
 * all of them on every change of the repository.
 */
export function useRepositorySelector<T>(selector: (repository: Repository) => T): T {
  const store = useRepositoryStore();
  return useSyncExternalStore(store.subscribe, () => selector(store.getRepository()));
}

/**
 * Stable version of the context's `setCardAmount`, it never changes identity.
 */
export function useSetCardAmount() {
  return useRepositoryStore().setCardAmount;
}
