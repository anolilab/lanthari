/*
 * The admin tables are a table in a wide column and a stack of cards below 40rem of the column (not of the window), as the list of websites is. The
 * classes are written out in full so Tailwind finds them; every table in the admin view shares them.
 */
export const TABLE = "@max-[40rem]:block";
export const HEAD = "@max-[40rem]:sr-only";
export const BODY = "@max-[40rem]:block";
/** `relative`: the row's button covers the whole row (`RowButton`). */
export const ROW = "relative @max-[40rem]:grid @max-[40rem]:grid-cols-2 @max-[40rem]:gap-x-4 @max-[40rem]:gap-y-2 @max-[40rem]:p-4";
export const CELL = "p-4 @max-[40rem]:block @max-[40rem]:p-0 @max-[40rem]:whitespace-normal";
/** The cell's own label, shown above its value in a card (the head row is hidden there). */
export const LABEL =
    "@max-[40rem]:before:block @max-[40rem]:before:text-caption @max-[40rem]:before:text-muted-foreground @max-[40rem]:before:content-[attr(data-label)]";
/** A cell that takes the whole card row. */
export const WIDE = "@max-[40rem]:col-span-2";
/** A column that is only there while the list has the room; its value is in the details too. */
export const ROOMY = "hidden @min-[56rem]:table-cell";
/** One soft pill for every status: the word (and, where there is one, its shape) tells them apart, never a colour. */
export const PILL = "rounded-md border-transparent bg-tint";
