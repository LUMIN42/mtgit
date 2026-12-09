import {useEffect, useState} from "react";
import {Badge, Button, Center, Group, Loader, Paper, Progress, SimpleGrid, Stack, Text, Title} from "@mantine/core";
import {IconChevronDown, IconChevronUp} from "@tabler/icons-react";
import {Card} from "./DeckViewScreen/Card.tsx";
import {useCardCache} from "../context/CardCacheContext.tsx";
import {useDeckUrlManager} from "../hooks/DeckUrlManager.tsx";
import type {CardLocation} from "../types/addressedCards.ts";
import type {FilteredCardGroup} from "@mtgit/shared";

/** Cards shown for a group until the user expands it. */
const COLLAPSED_CARD_COUNT = 10;
/** Cards added by each "show more". */
const EXPAND_STEP = 30;

/** a group whose cards are the ones matching the query, strongest first */
type GroupActivation = FilteredCardGroup;

/**
 * A cluster's path as shown to the user: `1` -> "Archetype 1", `1.2` -> "Archetype 1 · Variant 2".
 */
function archetypeName(path: string): string {
  const [archetype, variant] = path.split(".");
  return variant === undefined ? `Archetype ${archetype}` : `Archetype ${archetype} · Variant ${variant}`;
}

function percent(share: number): string {
  return `${Math.round(share * 100)}%`;
}

interface CommanderGroupsProps {
  groups: GroupActivation[];
  /** what a card's activation is, shown under the card */
  activationLabel?: string;
  /** show the activation as a percentage (a share of decks) */
  percentActivation?: boolean;
  /** overrides how a card's activation is shown, {@link activationLabel} and {@link percentActivation} are then unused */
  formatActivation?: (activation: number) => string;
  /** show the activation as a bar under the card */
  showActivationBar?: boolean;
  /** what the group's cards are called in its card count */
  cardNoun?: string;
  onCardSelect: (allLocations: CardLocation[], selected: CardLocation) => void;
}

/**
 * Card groups of the commander (neurons of its recommendation model or clusters of its decks),
 * each with its strongest cards, expandable to all of them.
 */
export function CommanderGroups({
  groups,
  activationLabel = "activation",
  percentActivation = false,
  formatActivation,
  showActivationBar = true,
  cardNoun = "active cards",
  onCardSelect
}: CommanderGroupsProps) {
  /** group index -> number of its cards shown, {@link COLLAPSED_CARD_COUNT} if missing */
  const [shownCounts, setShownCounts] = useState<Record<number, number>>({});

  const {fetchMissingCards} = useCardCache();

  const visibleCards = (group: GroupActivation) =>
    group.cards.slice(0, shownCounts[group.index] ?? COLLAPSED_CARD_COUNT);

  // joined so the effect reruns only when the shown cards change, not on every render
  const visibleIdsKey = groups.flatMap(group => visibleCards(group).map(card => card.oracleId)).join(",");

  useEffect(() => {
    if (visibleIdsKey) {
      fetchMissingCards(visibleIdsKey.split(","));
    }
  }, [visibleIdsKey, fetchMissingCards]);

  function showMore(index: number) {
    setShownCounts(previous => ({
      ...previous,
      [index]: (previous[index] ?? COLLAPSED_CARD_COUNT) + EXPAND_STEP
    }));
  }

  function collapse(index: number) {
    setShownCounts(previous => ({...previous, [index]: COLLAPSED_CARD_COUNT}));
  }

  return (
    <Stack gap={"lg"}>
      {groups.map(group => (
        <GroupSection
          key={group.index}
          group={group}
          cards={visibleCards(group)}
          onShowMore={() => showMore(group.index)}
          onCollapse={() => collapse(group.index)}
          formatActivation={formatActivation ?? (activation => `${activationLabel} ${percentActivation
            ? `${(activation * 100).toFixed(0)}%`
            : activation.toFixed(3)}`)}
          showActivationBar={showActivationBar}
          cardNoun={cardNoun}
          onCardSelect={onCardSelect}
        />
      ))}
    </Stack>
  );
}

interface GroupSectionProps {
  group: GroupActivation;
  cards: GroupActivation["cards"];
  onShowMore: () => void;
  onCollapse: () => void;
  formatActivation: (activation: number) => string;
  showActivationBar: boolean;
  cardNoun: string;
  onCardSelect: CommanderGroupsProps["onCardSelect"];
}

function GroupSection({
  group,
  cards,
  onShowMore,
  onCollapse,
  formatActivation,
  showActivationBar,
  cardNoun,
  onCardSelect
}: GroupSectionProps) {
  const {tryGetCard} = useCardCache();
  // read once per group, not in every card, see `Card`
  const {editedBranchName} = useDeckUrlManager();

  const maxActivation = group.cards[0]?.activation ?? 1;
  // the same card can activate several groups, the location tells them apart for the modal
  const location = {group: String(group.index)};
  const locations = cards.map(card => ({oracle_id: card.oracleId, location}));

  const loadedCards = cards.flatMap(card => {
    const details = tryGetCard(card.oracleId);
    return details ? [{...card, details}] : [];
  });

  const filtered = group.cards.length !== group.activeCards;

  // clusters of the commander's decks are shown as archetypes, their sub-themes indented under them
  const isArchetype = group.path !== undefined;
  const isSubTheme = isArchetype && group.parent !== undefined;

  return (
    <Paper
      withBorder
      p={"md"}
      ml={isSubTheme ? "xl" : 0}
      style={isSubTheme ? {borderLeft: "3px solid var(--mantine-primary-color-light-color)"} : undefined}
    >
      <Stack gap={"xs"}>
        {/* a named archetype keeps its number above the name, an unnamed one is titled by it */}
        {isArchetype && group.label && (
          <Text size={"xs"} c={"dimmed"} tt={"uppercase"} fw={600}>
            {archetypeName(group.path!)}
          </Text>
        )}
        <Group gap={"xs"} align={"center"}>
          <Title order={isSubTheme ? 4 : 3}>
            {group.label ?? (isArchetype ? archetypeName(group.path!) : `Group ${group.index}`)}
          </Title>
          {group.label && group.target === undefined && !isArchetype && <Text c={"dimmed"} size={"sm"}>group {group.index}</Text>}
          {isArchetype && group.decks !== undefined && (
            <Badge variant={"light"} color={"gray"}>
              {group.deckShare !== undefined
                ? `${group.decks} decks · ${percent(group.deckShare)}`
                : `${group.decks} decks`}
            </Badge>
          )}
          {group.coherent === false && <Badge color={"gray"} variant={"light"}>incoherent</Badge>}
          {group.target !== undefined && group.deckCount !== undefined && (
            <Badge color={group.deckCount >= group.target ? "green" : "orange"} variant={"light"}>
              {`${group.deckCount} / ${group.target} in deck`}
            </Badge>
          )}
          <Text c={"dimmed"} size={"sm"} ml={"auto"}>
            {filtered
              ? `${group.cards.length} of ${group.activeCards} ${cardNoun} match`
              : `${group.activeCards} ${cardNoun}`}
          </Text>
        </Group>

        {/* an archetype's explanation only lists its top cards, which are shown right below anyway */}
        {group.explanation && !isArchetype && <Text size={"sm"} c={"dimmed"}>{group.explanation}</Text>}

        <SimpleGrid cols={{base: 2, xs: 3, sm: 4, md: 5}} spacing={"xs"} verticalSpacing={"sm"}>
          {loadedCards.map(card => (
            <Stack key={card.oracleId} gap={4}>
              <Card
                card={card.details}
                displayMode={"Images"}
                quicklyAdjustable
                markOtherBranches
                branchName={editedBranchName}
                deckSection={"Main"}
                onSelect={() => onCardSelect(locations, {oracle_id: card.oracleId, location})}
              />
              {card.share !== undefined
                ? (
                  <>
                    <Progress value={card.share * 100} size={"xs"} mx={"xs"}/>
                    <Text size={"xs"} c={"dimmed"} ta={"center"}>
                      {`in ${percent(card.share)} of these decks`}
                    </Text>
                  </>
                )
                : (
                  <>
                    {showActivationBar && <Progress value={card.activation / maxActivation * 100} size={"xs"} mx={"xs"}/>}
                    {formatActivation(card.activation) && (
                      <Text size={"xs"} c={"dimmed"} ta={"center"}>
                        {formatActivation(card.activation)}
                      </Text>
                    )}
                  </>
                )}
            </Stack>
          ))}
        </SimpleGrid>

        {loadedCards.length !== cards.length && (
          <Center>
            <Loader size={"md"}/>
          </Center>
        )}

        <Group justify={"center"} gap={"xs"}>
          {cards.length < group.cards.length && (
            <Button variant={"subtle"} onClick={onShowMore} leftSection={<IconChevronDown size={16}/>}>
              {`Show ${Math.min(EXPAND_STEP, group.cards.length - cards.length)} more `
                + `(${cards.length} of ${group.cards.length} shown)`}
            </Button>
          )}
          {cards.length > COLLAPSED_CARD_COUNT && (
            <Button variant={"subtle"} color={"gray"} onClick={onCollapse} leftSection={<IconChevronUp size={16}/>}>
              Show fewer
            </Button>
          )}
        </Group>
      </Stack>
    </Paper>
  );
}
