/**
 * Roles most commander decks need a few cards of (lands, ramp, removal, ...), used to group the
 * recommendations by the job a card does in the deck (`order:roles`).
 *
 * Each role is a card query in the app's scryfall-like syntax, mostly on scryfall oracle tags (`otag:`),
 * so tuning a role means editing its query string. A card can fill several roles and then shows in each.
 */
export interface DeckRole {
  key: string;
  label: string;
  /** cards suggested for the role */
  query: string;
  /** cards of the deck counted towards the role, {@link query} when missing (e.g. to count basic lands too) */
  deckQuery?: string;
  /** how many cards of the role a typical 100 card commander deck plays */
  target: number;
}

export const DECK_ROLES: readonly DeckRole[] = [
  {key: "lands", label: "Lands", query: "t:land -t:basic", deckQuery: "t:land", target: 36},
  {key: "ramp", label: "Ramp", query: "(otag:ramp or otag:mana-rock or otag:mana-dork or otag:land-ramp) -t:land -otag:spot-removal", target: 10},
  {key: "draw", label: "Card draw", query: "(-otag:cantrip or otag:repeatable-card-advantage) otag:card-advantage -otag:ramp -t:land", target: 10},
  {key: "removal", label: "Targeted removal", query: "otag:spot-removal", target: 8},
  {key: "artifact-enchantment-removal", label: "Artifact/enchantment removal", query: "otag:removal-artifact or otag:removal-enchantment", target: 3},
  {key: "sweepers", label: "Board wipes", query: "otag:sweeper", target: 3},
  {key: "protection", label: "Protection", query: "otag:protection", target: 3},
  {key: "tutors", label: "Tutors", query: "otag:tutor -otag:tutor-land", target: 2}
];
