import {Grid} from "@mantine/core";
import {Card} from "./Card.tsx";
import type {DeckSectionName, TaggedCard} from "@mtgit/shared";
import {CardDisplayMode} from "../../context/DeckUiContext.tsx";
import type {CardSortMode} from "../../types/grouping.ts";
import {useElementSize} from "@mantine/hooks";
import {memo, useMemo} from "react";
import {DeckGroupCardLocation} from "../../types/addressedCards.ts";
import {useDeckUrlManager} from "../../hooks/DeckUrlManager.tsx";

interface CardGroupProps {
  cards: TaggedCard[];
  sectionName?: DeckSectionName;
  sortingMode?: CardSortMode;
  groupKey?: string;
  onCardSelect?: (location: DeckGroupCardLocation) => void;
  onCardHover?: (imageUrl: string | null) => void;
  quicklyAdjustable?: boolean;
  rightToLeft?: boolean;
  sticky?: boolean;
  minWidth?: number;
  widthOverride?: number | undefined;
  displayMode: CardDisplayMode;
  comparison?: boolean;
  /** see `CardAmountEditor` */
  markOtherBranches?: boolean;
}

/**
 * Memoized: re-renders only when its props change, so pass stable callbacks and card arrays.
 */
export const CardGroup = memo(function CardGroup({
  cards,
  sectionName = undefined,
  groupKey = "",
  onCardSelect,
  onCardHover = undefined,
  quicklyAdjustable = false,
  rightToLeft = false,
  sticky = false,
  minWidth = 150,
  widthOverride,
  displayMode,
  comparison = false,
  markOtherBranches = false
}: CardGroupProps) {
  const {ref, height, width} = useElementSize();
  // read once here, not in every card, see `Card`
  const {editedBranchName} = useDeckUrlManager();

  if (displayMode === "Text") {
    minWidth = 250;

    if (quicklyAdjustable) {
      minWidth += 80;
    }
  }


  const calculationWidth = widthOverride ?? width;
  let columnCount = Math.floor(calculationWidth / minWidth);


  if (columnCount === 0 && calculationWidth > 0) columnCount = 1;

  const isTall = useMemo(() => {
    if (typeof window === "undefined") {
      return false;
    }
    return height >= window.innerHeight * 0.9;
  }, [height]);

  // if (displayMode === "Text") {
  //   return (
  //     <Stack w={"100%"} gap="xs">
  //       {cards.map((card, index) => (
  //         <Card
  //           key={`${sectionName}-${groupKey}-${card.id}-${index}`}
  //           card={card}
  //           displayMode={displayMode}
  //           onSelect={
  //             onCardSelect &&
  //             ((_: OracleCard) => onCardSelect({
  //               oracle_id: card.oracle_id,
  //               location: {
  //                 group: groupKey,
  //                 section: sectionName ?? null
  //               }
  //             }))
  //           }
  //           onHoverImage={onCardHover}
  //         />
  //       ))}
  //     </Stack>
  //   );
  // }

  return (
    <Grid
      ref={ref}
      pos={"sticky"}
      bottom={sticky && isTall ? "1em" : "initial"}
      top={sticky && !isTall ? "8em" : "initial"}

      w={"100%"}
      justify={rightToLeft ? "right" : "left"}
      gap={0}
      columns={columnCount}


      mt={sticky && isTall ? "auto" : 0}

      // top={sticky ? 0 : "initial"}
      style={{
        justifySelf: "flex-end",
        justifyContent: "end"
      }}>

      {!!columnCount &&
        cards.map(card => (
          <Grid.Col key={card.oracle_id} span={1}>
            <CardGroupItem
              card={card}
              displayMode={displayMode}
              onCardHover={onCardHover}
              onCardSelect={onCardSelect}
              groupKey={groupKey}
              sectionName={sectionName}
              quicklyAdjustable={quicklyAdjustable}
              comparison={comparison}
              markOtherBranches={markOtherBranches}
              branchName={editedBranchName}
            />
          </Grid.Col>
        ))}

    </Grid>
  );
});

interface CardGroupItemProps {
  card: TaggedCard;
  displayMode: CardDisplayMode;
  onCardHover?: (imageUrl: string | null) => void;
  onCardSelect?: (location: DeckGroupCardLocation) => void;
  groupKey: string;
  sectionName?: DeckSectionName;
  quicklyAdjustable: boolean;
  comparison: boolean;
  markOtherBranches: boolean;
  branchName: string | undefined;
}

/**
 * Memoized, so a group re-renders only the cards whose props changed (e.g. only the newly loaded search results),
 * as long as the callbacks passed to the group are stable.
 */
const CardGroupItem = memo(function CardGroupItem({
  card,
  displayMode,
  onCardHover,
  onCardSelect,
  groupKey,
  sectionName,
  quicklyAdjustable,
  comparison,
  markOtherBranches,
  branchName
}: CardGroupItemProps) {
  return (
    <Card
      card={card}
      displayMode={displayMode}
      onHoverImage={onCardHover}
      onSelect={
        onCardSelect &&
        (() =>
          onCardSelect({
            oracle_id: card.oracle_id,
            location: {
              group: groupKey,
              section: sectionName ?? null
            }
          }))
      }
      quicklyAdjustable={quicklyAdjustable}
      deckSection={sectionName}
      comparison={comparison}
      markOtherBranches={markOtherBranches}
      branchName={branchName}
    />
  );
});
