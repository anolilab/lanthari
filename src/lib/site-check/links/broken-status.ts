/** The answers that say the address leads nowhere. Any other error (401, 403, 429) says the check may not look, not that a visitor sees nothing. */
const isBrokenStatus = (status: number): boolean => status === 404 || status === 410 || (status >= 500 && status <= 599);

export default isBrokenStatus;
