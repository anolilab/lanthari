/**
 * The assistants the integrations page has a guide for, and where each one's directory lists Lanthari. The address is the switch: without one the
 * page shows the steps with the server address, with one it adds a "connect" button. Fill in an address only once that listing is public.
 */
export const ASSISTANTS = ["chatgpt", "claude", "gemini", "grok-bot", "grok-build", "cursor", "other"] as const;

export type AssistantId = (typeof ASSISTANTS)[number];

export const LISTINGS: Readonly<Partial<Record<AssistantId, string>>> = { claude: "https://claude.ai/directory/lanthari" };
