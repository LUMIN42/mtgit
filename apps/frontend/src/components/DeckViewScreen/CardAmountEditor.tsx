import React from "react";
import {useRepositoryContext} from "../../context/RepositoryContext.tsx";
import {DeckSectionName, maximumCardAmount, maximumCardAmountWithoutCard} from "@mtgit/shared";
import {useCardCache} from "../../context/CardCacheContext.tsx";
import {ActionIcon, Checkbox, Group, Text, Tooltip} from "@mantine/core";
import {IconMinus, IconPlus} from "@tabler/icons-react";

type CardAmountEditorProps = {
  branchName: string;
  oracleId: string;
  deckSection: DeckSectionName;
  originalCardAmount?: number;
  /** show a card missing from this branch but present in another one as an indeterminate (-) checkbox */
  markOtherBranches?: boolean;
};

function CardAmountEditor({
  branchName,
  oracleId,
  deckSection = "Main",
  originalCardAmount = undefined,
  markOtherBranches = false
}: CardAmountEditorProps) {
  const {repository, setCardAmount} = useRepositoryContext();
  const setAmountCurried = (newAmount: number) => setCardAmount(oracleId, branchName, newAmount, deckSection);

  const correspondingBranchContent = repository.branches?.[branchName] ?? {};

  const currentCount = correspondingBranchContent[deckSection]?.[oracleId] ?? 0;

  const totalCountInDeck = Object.values(correspondingBranchContent).reduce(
    (cum, cur) => cum + (cur[oracleId] ?? 0),
    0
  );


  const otherBranchesWithCard = markOtherBranches
    ? Object.entries(repository.branches ?? {})
      .filter(([name, content]) => name !== branchName
        && Object.values(content).some(section => (section[oracleId] ?? 0) > 0))
      .map(([name]) => name)
    : [];

  const inOtherBranchOnly = currentCount < 1 && otherBranchesWithCard.length > 0;

  const {tryGetCard} = useCardCache();

  const card = tryGetCard(oracleId);
  const maxCount = card ? maximumCardAmount(card, repository.format) : maximumCardAmountWithoutCard(repository.format);

  return (
    <>
      {maxCount === 1 && (
        <Tooltip
          label={`In ${otherBranchesWithCard.join(", ")}`}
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