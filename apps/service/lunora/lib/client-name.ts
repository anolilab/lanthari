/**
 * The name of a client (plan 034) and the key that makes two spellings of it one client: trimmed, runs of white space
 * collapsed, case-folded. `clients.nameKey` holds the key, so a name is unique per organisation by it.
 */

/** The longest name a client or a website's label has. */
export const MAX_CLIENT_NAME = 120;

/** The name as it is shown and stored: trimmed, runs of white space reduced to one space. Empty when nothing is left. */
export const clientDisplayName = (value: string): string => value.normalize("NFC").trim().replaceAll(/\s+/g, " ");

/** The key two spellings of one name share. */
export const clientNameKey = (value: string): string => clientDisplayName(value).toLowerCase();
