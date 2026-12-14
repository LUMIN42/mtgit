import {SegmentedControl, Select} from "@mantine/core";
import type {CardGroupingMode} from "../../../types/grouping.ts";
import {FieldSection} from "./FieldSection.tsx";
import {useDeckUiContext} from "../../../context/DeckUiContext.tsx";

const GROUPING_OPTIONS: {label: string; value: CardGroupingMode}[] = [
  {label: "None", value: "none"},
  {label: "Type", value: "type"},
  {label: "Mana Value", value: "manaValue"},
  {label: "Tags", value: "tags"},
  {label: "Color", value: "color"}
];

/**
 * @param compact Render a select instead of a segmented control, for rows without the room.
 */
export function DeckGroupingSection({compact = false}: {compact?: boolean}) {
  const {groupingMode, setGroupingMode} = useDeckUiContext();

  return (
    <FieldSection label="Card Grouping:">
      {compact
        ? <Select
          mt="xs"
          size="xs"
          allowDeselect={false}
          value={groupingMode}
          onChange={nextValue => nextValue && setGroupingMode(nextValue as CardGroupingMode)}
          data={GROUPING_OPTIONS}
        />
        : <SegmentedControl
          mt="xs"
          fullWidth
          size="xs"
          value={groupingMode}
          onChange={nextValue => setGroupingMode(nextValue as CardGroupingMode)}
          data={GROUPING_OPTIONS}
        />}
    </FieldSection>
  );
}
