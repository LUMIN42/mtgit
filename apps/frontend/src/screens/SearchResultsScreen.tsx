import {useCallback, useEffect, useMemo, useRef, useState} from "react";
import {ActionIcon, Button, Center, Group, Loader, Stack, Text, TextInput} from "@mantine/core";
import {SearchBox} from "../components/SearchBox.tsx";
import {CardGroup} from "../components/DeckViewScreen/CardGroup.tsx";
import {CardDetailsModal} from "../components/DeckViewScreen/CardDetailsModal/CardDetailsModal.tsx";
import {useCardSelectionManager} from "../hooks/CardSelectionManager.ts";
import {useCardCache} from "../context/CardCacheContext.tsx";
import {useRepositoryPreferences} from "../context/RepositoryPreferencesContext.tsx";
import {IconCheck, IconPencil} from "@tabler/icons-react";
import {Link} from "react-router-dom";
import {useDeckUrlManager} from "../hooks/DeckUrlManager.tsx";
import {isDeckDependentQuery, groupSource, queryOrder, SCRYFALL_ORDERS, useScryfallCardRetriever} from "../utils/scryfallSearch.ts";
import {useCommanderGroups} from "../utils/groupSearch.ts";
import {useRecommendationModels} from "../utils/recommendationModels.ts";
import {CommanderGroups} from "../components/CommanderGroups.tsx";
import {useRepositoryContext} from "../context/RepositoryContext.tsx";
import type {DeckGroupCardLocation} from "../types/addressedCards.ts";
import {GroupSourceSchema, NEW_CARDS_ORDER, RECOMMEND_ORDER, type TaggedCard} from "@mtgit/shared";
import type {OracleCard} from "@mtgit/shared/scryfall";

export function SearchResultsScreen() {

  // the submitted query lives in the URL, so a reload repeats the search
  const {buildDeckViewPath, searchQuery, navigateToSearch} = useDeckUrlManager();

  // text being typed into the search box, submitted into the URL on enter
  const [searchText, setSearchText] = useState(searchQuery);

  // follow the URL on back / forward navigation
  useEffect(() => {
    setSearchText(searchQuery);
  }, [searchQuery]);

  const {
    preferences: {defaultQuery},
    updatePreferences,
    isPending: arePreferencesLoading
  } = useRepositoryPreferences();

  // draft of the default query, only used while it is being edited
  const [defaultQueryDraft, setDefaultQueryDraft] = useState<string | null>(null);
  const editingDefaultQuery = defaultQueryDraft !== null;

  const saveDefaultQuery = () => {
    if (defaultQueryDraft !== null && defaultQueryDraft !== defaultQuery) {
      updatePreferences({defaultQuery: defaultQueryDraft.trim()});
    }
    setDefaultQueryDraft(null);
  };

  const {selectedBranchContent, isLoading: isRepositoryLoading} = useRepositoryContext();

  const {fetchMissingCards, tryGetCard} = useCardCache();

  const {
    oracleId,
    openModal,
    closeModal,
    moveLeft,
    moveRight,
    hasNextLeft,
    hasNextRight
  } = useCardSelectionManager();

  const {
    fetchNextPage,
    ids: cardIds,
    setQuery,
    isFetchingNextPage,
    isLoading: isLoadingScryfall,
    query: lockedInQuery,
    messages: searchMessages,
    isRecommendation,
    isGroups,
    deck: lockedInDeck
  } = useScryfallCardRetriever();

  const fullQuery = `${defaultQuery} ${searchQuery}`.trim();

  // which `order:` values are recommendation models is the backend's to tell
  const {data: models = [], isPending: areModelsLoading} = useRecommendationModels();

  // runs the search once everything it depends on is loaded (relevant after a page reload)
  // and again whenever the query or the default query changes
  useEffect(() => {
    if (arePreferencesLoading) {
      return;
    }

    // until the models are known, an `order:` could be one of them
    if (queryOrder(fullQuery) !== undefined && areModelsLoading) {
      return;
    }

    // recommendations are computed from the deck, so wait for it to load
    if (isDeckDependentQuery(fullQuery, models) && isRepositoryLoading) {
      return;
    }

    // the deck is deliberately not a dependency, so adding a card does not reshuffle the recommendations
    setQuery(fullQuery, selectedBranchContent);
  }, [fullQuery, arePreferencesLoading, areModelsLoading, isRepositoryLoading]);

  const groupQuery = useCommanderGroups(lockedInQuery, lockedInDeck, isGroups);
  const source = groupSource(lockedInQuery);
  const groupNoun = source === "clustering" ? "archetype" : source === "otags" ? "oracle tag" : source === "roles" ? "role" : "neuron";

  const groupMessages = isGroups
    ? [
      groupQuery.error?.message,
      groupQuery.data?.message ?? (groupQuery.data?.commanderName
        ? source === "clustering"
          ? `Archetypes of ${groupQuery.data.commanderName}: the kinds of decks people build around it, `
            + `found among ${groupQuery.data.modelDescription}, each with the cards that set it apart.`
          : source === "otags"
            ? `Oracle tags of ${groupQuery.data.commanderName} decks (${groupQuery.data.modelDescription}).`
            : source === "roles"
              ? `Recommendations for ${groupQuery.data.commanderName} by role, the roles your deck is shortest on first.`
            : `Neurons of ${groupQuery.data.commanderName}'s recommendation model (${groupQuery.data.modelDescription}).`
        : undefined),
      ...(groupQuery.data?.warnings ?? [])
    ].filter(message => message !== undefined)
    : [];

  // an order nothing knows went to scryfall, which only says it ignored it
  const order = queryOrder(lockedInQuery);
  const orderGroups = [
    {name: "recommendations", orders: [RECOMMEND_ORDER, NEW_CARDS_ORDER]},
    {name: "grouped", orders: GroupSourceSchema.options},
    {name: "card properties", orders: SCRYFALL_ORDERS},
    {name: "experimental models", orders: models.map(model => model.order)}
  ].filter(group => group.orders.length > 0);
  const isUnknownOrder = order !== undefined && !orderGroups.some(group => group.orders.includes(order));
  const orderHint = isUnknownOrder
    ? `Valid orders: ${orderGroups.map(group => `${group.orders.join(", ")} (${group.name})`).join("; ")}.`
    : undefined;

  const messages = isGroups ? groupMessages : orderHint ? [...searchMessages, orderHint] : searchMessages;

  useEffect(() => {
    document.title = `MTGit Card Search Results`;
  }, [lockedInQuery]);

  const redownloadedCards = useMemo(
    () => cardIds.map(tryGetCard).filter(card => card !== undefined),
    [cardIds, tryGetCard]
  );

  const isLoadingRedownloaded = redownloadedCards.length !== cardIds.length;

  // infinite scroll: load the next page once a sentinel below the results gets within a screen of the viewport,
  // observing instead of listening to scroll events, which re-rendered the whole result grid on every scrolled pixel
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;

    // the group view shows everything at once, its scryfall query is disabled
    if (!sentinel || isGroups) {
      return;
    }

    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          fetchNextPage();
        }
      },
      {rootMargin: "0px 0px 100% 0px"}
    );

    // observing reports the current state right away, so re-creating the observer after each loaded page
    // keeps loading while the sentinel is still in view
    observer.observe(sentinel);

    return () => observer.disconnect();
  }, [isGroups, fetchNextPage, cardIds.length]);

  const isLoading = isGroups ? groupQuery.isLoading : isLoadingScryfall || isLoadingRedownloaded;

  useEffect(() => {
    fetchMissingCards(cardIds);
  }, [cardIds]);


  // reuse the tagged object of every already shown card, so loading the next page re-renders only the new cards
  const taggedCardCache = useRef(new WeakMap<OracleCard, TaggedCard>());

  const cardsWithTags = useMemo(
    () => redownloadedCards.map(card => {
      let tagged = taggedCardCache.current.get(card);
      if (!tagged) {
        tagged = {...card, tags: []};
        taggedCardCache.current.set(card, tagged);
      }
      return tagged;
    }),
    [redownloadedCards]
  );


  const isDeckDependentResultEmpty = isGroups
    ? groupQuery.isError || groupQuery.data?.groups.length === 0
    : isRecommendation && cardIds.length === 0;

  // stable, so the memoized cards in the grid do not re-render when unrelated screen state changes
  const handleCardSelect = useCallback((location: DeckGroupCardLocation) => {
    openModal(
      // location set to empty, since there is only one location, thus is not needed
      cardIds.map(oracle_id => ({oracle_id, location: {}})),
      {oracle_id: location.oracle_id, location: {}}
    );
  }, [cardIds, openModal]);

  const handleSearchSubmit = (text: string) => {
    navigateToSearch(text.trim());
  };

  return (
    <Stack gap={"md"} maw={1200} mx={"auto"} w={"100%"}>
      <Button component={Link} to={buildDeckViewPath()} w={"fit-content"}>
        Return to Deck View
        {/*  todo rewrite as a chevron */}
      </Button>
      <SearchBox
        value={searchText}
        onChange={setSearchText}
        onSearch={handleSearchSubmit}
        label={"Scryfall Search Query"}
      />

      <Group w="100%" gap={"xs"} align="center" c={editingDefaultQuery ? "inherit" : "dimmed"}>
        <Text size={editingDefaultQuery ? "md" : "xs"} fw={500}>
          Query Defaults:
        </Text>

        {editingDefaultQuery ? (
          <>
            <TextInput
              value={defaultQueryDraft}
              onChange={event => setDefaultQueryDraft(event.currentTarget.value)}
              onKeyDown={e => {
                if (e.key === "Enter") {
                  saveDefaultQuery();
                }
              }}
              autoFocus
              style={{flex: 1}}
            />

            <ActionIcon
              variant={"gradient"}
              onClick={saveDefaultQuery}
            >
              <IconCheck/>
            </ActionIcon>
          </>
        ) : (
          <>
            <Text size="xs">
              {defaultQuery}
            </Text>
            <ActionIcon
              variant="white"
              size="xs"
              onClick={() => setDefaultQueryDraft(defaultQuery)}
            >
              <IconPencil size={14} color="var(--mantine-color-dimmed)"/>
            </ActionIcon>
          </>
        )}
      </Group>


      <Text size="sm" c="dimmed">
        {lockedInQuery
          ? isGroups
            ? `Showing ${groupQuery.data?.groups.length ?? 0} ${groupNoun}(s) for: ${lockedInQuery}`
            : `Showing ${cardIds.length} result(s) for: ${lockedInQuery}`
          : "Type a search and press Enter or click the search icon. Use order:rec for deck recommendations, "
            + "order:new for the newest expansion's cards ranked for your deck, "
            + (models.length > 0
              ? `experimentally ${models.map(model => `order:${model.order} (${model.description})`).join(", ")}, `
              : "")
            + "order:neurons to see what the recommendation model has learned about your commander, "
            + "order:clustering for the archetypes: the kinds of decks built around it, "
            + "order:otags for the oracle tags its decks play unusually many cards of, "
            + "order:roles for recommendations grouped by role (lands, ramp, removal, ...)."}
      </Text>
      {
        messages.map(message => (
          <Text key={message} size="sm" c={isDeckDependentResultEmpty ? "red" : "dimmed"}>
            {message}
          </Text>
        ))
      }
      {isGroups
        ? (
          <CommanderGroups
            groups={groupQuery.data?.groups ?? []}
            activationLabel={source === "otags" ? "share of decks" : source === "clustering" ? "distinctiveness" : "activation"}
            percentActivation={source !== "neurons"}
            {...(source === "roles" && {
              // how a card got into a role is an implementation detail, nothing is shown under it
              formatActivation: () => "",
              showActivationBar: false,
              cardNoun: "suggestions"
            })}
            {...(source === "clustering" && {cardNoun: "signature cards"})}
            onCardSelect={openModal}
          />
        )
        : <CardGroup
          cards={cardsWithTags}
          sectionName="Main"
          quicklyAdjustable
          markOtherBranches
          onCardSelect={handleCardSelect}
          minWidth={190}
          displayMode={"Images"}
        />}

      <div ref={loadMoreSentinelRef}/>

      {
        (isFetchingNextPage || isLoading) &&
        (<Center>
          <Loader size={"xl"}/>
        </Center>)
      }

      {
        oracleId &&
        (<CardDetailsModal onClose={closeModal}
          oracle_id={oracleId}
          onPrev={moveLeft}
          onNext={moveRight}
          hasPrevious={hasNextLeft}
          hasNext={hasNextRight}
        />)
      }

    </Stack>
  );
}
