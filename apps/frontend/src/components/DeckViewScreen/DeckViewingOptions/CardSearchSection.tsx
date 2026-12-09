import {Anchor, Button, Group, Stack} from "@mantine/core";
import {useState} from "react";
import {Tip} from "../../Tip.tsx";
import {SearchBox} from "../../SearchBox.tsx";
import {FieldSection} from "./FieldSection.tsx";
import {useDeckUrlManager} from "../../../hooks/DeckUrlManager.tsx";
import {useRepositoryContext} from "../../../context/RepositoryContext.tsx";

/** a button starting a search */
interface SearchShortcut {
  label: string;
  /** the search query it starts */
  query: string;
}

/** shortcuts to the deck-dependent searches, see `scryfallSearch.ts` */
const RECOMMENDATION_BUTTONS: readonly SearchShortcut[] = [
  {label: "Recommend", query: "order:rec"},
  {label: "By role", query: "order:roles"},
  // the clusters of the commander's decks: the kinds of decks built around it
  {label: "Archetypes", query: "order:clustering"}
];

export function CardSearchSection() {
  const [searchString, setSearchString] = useState("");

  const {navigateToSearch} = useDeckUrlManager();

  // the recommendations are built around a commander, other formats have none
  const isCommanderDeck = useRepositoryContext().repository.format === "Commander";

  function startSearch(rawValue: string) {
    navigateToSearch(rawValue.trim());
  }

  return (
    <FieldSection
      label={
        <Group gap="xs">
          <span>Scryfall Search</span>
          <Tip>
            syntax guide at:{" "}
            <Anchor href="https://scryfall.com/docs/syntax" target="_blank">
              scryfall.com/docs/syntax
            </Anchor>
          </Tip>
          :
        </Group>
      }
    >
      <Stack gap="xs">
        <SearchBox
          value={searchString}
          onChange={setSearchString}
          onSearch={startSearch}
          size="xs"
        />
        {isCommanderDeck && <Button.Group>
          {RECOMMENDATION_BUTTONS.map(({label, query}) => (
            <Button
              key={query}
              size="xs"
              variant="default"
              flex={1}
              px={4}
              onClick={() => startSearch(query)}
            >
              {label}
            </Button>
          ))}
        </Button.Group>}
      </Stack>
    </FieldSection>
  );
}
