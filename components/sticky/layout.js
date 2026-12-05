// Shared sizing for sticky note walls (My Sticky Notes, a project's Sticky tab, the Overview board).
// Per RESPONSIVE_GUIDELINES.md: no fixed card heights and no fixed column counts. Cards keep a paper-like
// 5:4 shape, and wider screens get more notes per row instead of wider, flatter notes.

/** As many columns as fit at 240px or more each. auto-fill keeps empty tracks, so 1–2 notes don't stretch. */
export const STICKY_GRID = "grid items-start gap-4 sm:gap-5 grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))]";

/** The note's shape: follows its width, never shorter than the content needs on a phone. */
export const STICKY_CARD_SHAPE = "aspect-[5/4] min-h-[190px]";

/** Note text: 14.5px on laptops, growing to 17px at 1920px+, so it isn't small or faint on wide monitors. */
// (Underscores become the spaces CSS needs around "+"; "length:" tells Tailwind this is a size, not a colour.)
export const STICKY_TEXT = "text-[length:clamp(14.5px,0.35rem_+_0.62vw,17px)]";
