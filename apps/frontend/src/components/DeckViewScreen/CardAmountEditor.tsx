import React from "react";
import {useRepositorySelector, useSetCardAmount} from "../../context/RepositoryContext.tsx";
import {DeckSectionName, maximumCardAmount, maximumCardAmountWithoutCard} from "@mtgit/shared";
import type {OracleCard} from "@mtgit/shared/scryfall";
import {ActionIcon, Checkbox, Group, Text, Tooltip} from "@mantine/core";
import {IconMinus, IconPlus} from "@tabler/icons-react";

type CardAmountEditorProps = {
  branchName: string;
  oracleId: string;
  /** the card's details, undefined while they load (the format's usual limit applies until then) */
  card: OracleCard | undefined;
  deckSection: DeckSectionName;
  originalCardAmount?: number;
  /** show a card missing from this branch but present in another one as an indeterminate (-) checkbox */
  markOtherBranches?: boolean;
};

/**
 * Rendered once per shown card, so it subscribes only to the numbers it shows (see {@link useRepositorySelector}):
 * changing one card's amount re-renders only that card's editor.
 */
function CardAmountEditor({
  branchName,
  oracleId,
  card,
  deckSection = "Main",
  originalCardAmount = undefined,
  markOtherBranches = false
}: CardAmountEditorProps) {
  const setCardAmount = useSetCardAmount();
  const setAmountCurried = (newAmount: number) => setCardAmount(oracleId, branchName, newAmount, deckSection);

  const format = useRepositorySelector(repository => repository.format);

  const currentCount = useRepositorySelector(
    repository => repository.branches?.[branchName]?.[deckSection]?.[oracleId] ?? 0
  );

  const totalCountInDeck = useRepositorySelector(
    repository => Object.values(repository.branches?.[branchName] ?? {}).reduce(
      (cum, cur) => cum + (cur[oracleId] ?? 0),
      0
    )
  );

  // joined into a string, so an unchanged list compares equal
  const otherBranchesWithCard = useRepositorySelector(repository => markOtherBranches
    ? Object.entries(repository.branches ?? {})
      .filter(([name, content]) => name !== branchName
        && Object.values(content).some(section => (section[oracleId] ?? 0) > 0))
      .map(([name]) => name)
      .join(", ")
    : ""
  );

  const inOtherBranchOnly = currentCount < 1 && otherBranchesWithCard !== "";

  const maxCount = card ? maximumCardAmount(card, format) : maximumCardAmountWithoutCard(format);

  return (
    <>
      {maxCount === 1 && (
        <Tooltip
          label={`In ${otherBranchesWithCard}`}
          disabled={!inOtherBranchOnly}
          openDelay={300}
        >
          <Checkbox
            checked={currentCount >= 1}
            indeterminate={inOtherBranchOnly}
            onChange={event =>
              setAmountCurried(event.currentTarget.checked ? 1 : 0)
            }

            disabled={totalCountInDeck >= maxCount && currentCount < 1}
          />
        </Tooltip>
        // todo make the disabling less of a fuck you thing to the user
      )}
      {maxCount > 1 && (
        <Group gap="xs" justify="flex-end" wrap={"nowrap"}>
          <ActionIcon
            variant="light"
            onClick={() =>
              setAmountCurried(currentCount - 1)
            }
            disabled={currentCount <= 0}
            size={"sm"}
          >
            <IconMinus size={10}/>
          </ActionIcon>

          <Text fw={500} w={"fit-content"} ta="center" size={"sm"}>
            {currentCount}

            {
              originalCardAmount && ` / ${originalCardAmount}`
            }
          </Text>

          <ActionIcon
            variant="light"
            onClick={() =>
              setAmountCurried(currentCount + 1)
            }
            disabled={totalCountInDeck >= maxCount}
            size={"sm"}
          >
            <IconPlus size={10}/>
          </ActionIcon>
        </Group>
      )}
    </>
  );
}

export default CardAmountEditor;