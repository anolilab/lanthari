/**
 * The address a finding about a page's links is filed under: the page's address with `#links`. A page can be read in a check whose link
 * check did not finish (the deadline passed first), and then it says nothing about the page's links. The service closes a finding
 * about a page only when the page is among the check's judged addresses, so this address is judged only when the page's links were
 * all answered: a check that read the page but not its links leaves an earlier finding about them as it was.
 *
 * `listedAsOf` and the service match a page by its address without the fragment, so the finding still belongs to the page.
 */
const linksAddress = (page: string): string => `${page}#links`;

export default linksAddress;
