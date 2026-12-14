import {SegmentedControl, Select} from "@mantine/core";
import {FieldSection} from "./FieldSection.tsx";
import {useDeckUiContext} from "../../../context/DeckUiContext.tsx";
import type {CardSortMode} from "../../../types/grouping.ts";

const SORTING_OPTIONS: {label: string; value: CardSortMode}[] = [
  {label: "Name", value: "name"},
  {label: "Price", value: "priceUsd"},
  {label: "Mana Value", value: "manaValue"},
  {label: "Recent", value: "recentlyAdded"}
  // {label: "Rarity", value: "rarity"},
];

/**
 * @param compact Render a select instead of a segmented control, for rows without the room.
 */
export function SortingSelector({compact = false}: {compact?: boolean}) {
  const {sortingMode, setSortingMode} = useDeckUiContext();

  return (
    <FieldSection label="Card Sorting:">
      {compact
        ? <Select
          mt="xs"
          size="xs"
          allowDeselect={false}
          value={sortingMode}
          onChange={nextValue => nextValue && setSortingMode(nextValue as CardSortMode)}
          data={SORTING_OPTIONS}
        />
        : <SegmentedControl
          mt="xs"
          fullWidth
          size="xs"
          value={sortingMode}
          onChange={nextValue => setSortingMode(nextValue as CardSortMode)}
          data={SORTING_OPTIONS}
        />}
    </FieldSection>
  );
}
