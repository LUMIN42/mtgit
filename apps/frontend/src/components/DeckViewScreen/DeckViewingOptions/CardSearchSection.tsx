import {Anchor, Button, Group, Stack} from "@mantine/core";
import {useState} from "react";
import {Tip} from "../../Tip.tsx";
import {SearchBox} from "../../SearchBox.tsx";
import {FieldSection} from "./FieldSection.tsx";
import {useDeckUrlManager} from "../../../hooks/DeckUrlManager.tsx";

export function CardSearchSection() {
  const [searchString, setSearchString] = useState("");

  const {navigateToSearch} = useDeckUrlManager();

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
        <Button
          size="xs"
          variant="light"
          onClick={() => startSearch("order:rec")}
        >
          Recommend me cards
        </Button>
      </Stack>
    </FieldSection>
  );
}
