import {DeckSectionName, HydratedDeck, HydratedDeckSection, TaggedDeckCard} from "@mtgit/shared";
import {CardAddedAt, CardGroupingMode, CardSortMode, SECTION_SCREEN_SORT_ORDER} from "../types/grouping.js";
import {handleSection, sortGroupHeadings} from "./cardGrouping.js";


export type DeckComparisonGroup = {
  heading: string;
  leftCards: TaggedDeckCard[];
  rightCards: TaggedDeckCard[];
};

export type DeckComparisonSection = {
  sectionName: DeckSectionName;
  groups: DeckComparisonGroup[];
};

export type DeckComparisonResult = DeckComparisonSection[];

export function compareSections(
  section1: HydratedDeckSection,
  section2: HydratedDeckSection,
  sectionName: DeckSectionName,
  cardGroupingMode: CardGroupingMode,
  cardSortingMode: CardSortMode,
  leftAddedAt?: CardAddedAt,
  rightAddedAt?: CardAddedAt
): DeckComparisonSection {
  const result: DeckComparisonSection = {sectionName, groups: []};

  // todo some work gets done twice here
  // further decomposition would be good here
  const leftGrouping = handleSection(
    section1,
    sectionName,
    cardGroupingMode,
    cardSortingMode,
    leftAddedAt
  );

  const leftGroupingLookup = Object.fromEntries(
    leftGrouping.groups.map(group => [
      group.heading,
      group.cards
    ])
  );

  const rightGrouping = handleSection(
    section2,
    sectionName,
    cardGroupingMode,
    cardSortingMode,
    rightAddedAt
  );

  const rightGroupingLookup = Object.fromEntries(
    rightGrouping.groups.map(group => [
      group.heading,
      group.cards
    ])
  );

  const unsortedGroupHeadings = new Set([...Object.keys(leftGroupingLookup), ...Object.keys(rightGroupingLookup)]);
  const groupHeadings = sortGroupHeadings([...unsortedGroupHeadings], cardGroupingMode);

  for (const groupHeading of groupHeadings) {
    result.groups.push(
      {
        heading: groupHeading,
        leftCards: leftGroupingLookup[groupHeading] ?? [],
        rightCards: rightGroupingLookup[groupHeading] ?? []
      }
    );
  }

  return result;
}

export function compareDecks(
  deck1: HydratedDeck,
  deck2: HydratedDeck,
  groupingMode: CardGroupingMode,
  sortingMode: CardSortMode,
  leftAddedAt?: CardAddedAt,
  rightAddedAt?: CardAddedAt): DeckComparisonResult {
  const output: DeckComparisonResult = [];

  const isEmpty = (obj: any) => Object.keys(obj).length === 0;

  for (const sectionName of SECTION_SCREEN_SORT_ORDER) {
    if (!isEmpty(deck2[sectionName] ?? {})) {
      output.push(
        compareSections(
          deck1[sectionName] ?? {},
          deck2[sectionName] ?? {},
          sectionName,
          groupingMode,
          sortingMode,
          leftAddedAt,
          rightAddedAt
        )
      );
    }
  }

  return output;
}