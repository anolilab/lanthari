/**
 * The version of the rule set a report was made with. Bump `RULES_VERSION` whenever any rule, severity, threshold or
 * message changes, so that two reports can be compared: the same version means the same rules. Set `RULES_AS_OF` to
 * the date of that change.
 *
 * 44: forms that ask for personal data without a note about the privacy policy, and the question about the confirmation of a newsletter sign-up.
 *
 * 45: two owner questions, product safety details in a shop's offers and how reviews are checked.
 *
 * 46: exposed files (version control folders, configuration files, archives and dumps, directory listings) and the security.txt, asked for in the checks of verified domains only.
 *
 * 47: the texts for a check the bot protection turned away or limited say how the owner of a verified website lets it through (the header X-Lanthari-Check); the check sends that header to the verified website's own addresses.
 *
 * 48: a note when the site loads the widget of an accessibility overlay vendor, and four notes on the page with the accessibility information (how the service meets the requirements, known barriers, a way to report barriers, a complaint or conciliation procedure).
 *
 * 49: the check of the domain's expiry reads the registrable domain from the Public Suffix List: a site on a shared hosting name (github.io, netlify.app) gets no expiry note, as the date would be the provider's, and a site under a suffix the earlier guess did not know is asked about its own domain.
 *
 * 50: three owner questions for shops, asked only when a product page names a reason: the energy label and the product information sheet of products in a group with an energy label, the fibre composition of textile products, and the information on waste batteries of a shop that sells batteries (Germany only).
 *
 * 51: notes on the DNS records of the domain (CAA, MTA-STS and TLS-RPT for a domain with mail, DNSSEC and its algorithms) and on the encryption of the start page's connection (TLS 1.3, the hybrid post-quantum key exchange group, the key and signature algorithms of the certificate chain). All are low-severity observations or information with the severity ok, in every legal area.
 *
 * 52: the questions about product safety, the WEEE registration number, the age check for nicotine products, a subscription and the verification of reviews are one stable question per shop: the example page is the first address in code-point order and no longer part of the finding's anchor, and the result names that page.
 *
 * 53: five wordings made precise, no new finding and no threshold changed: the end of the ODR platform, the presumption of conformity in the accessibility statutes, the language and form of product safety warnings, the take-back duty for waste batteries.
 *
 * 54: a group "AI assistants" for verified domains only: whether the start page's text needs a script, whether pages ask to stay out of AI answers (noindex, nosnippet), which explicit signals about the use of the content for AI training the site gives and whether they contradict each other, the file llms.txt and the answer to a request for Markdown. Three more requests, never in the free check.
 *
 * 55: the group "AI assistants" also reports which files and markers for AI agents a verified site has (API catalogue, OAuth metadata of a server and of a protected resource, AI catalogue, A2A agent card, agent skills index, declarative WebMCP forms, and for a shop the UCP and ACP files), in one information row, and finds a file of these that is not valid, one whose issuer or resource does not match its address, a skill file that does not match the fingerprint its index states, and a key or token in a file. Six more requests for every verified site, two for a shop and at most three for the skill files of an index, never in the free check.
 *
 * 56: the group "AI assistants" also says, in one information row that is never a finding, how the start page answers a request under the name of the AI crawlers OAI-SearchBot and PerplexityBot from the check's own address, for a verified site, at most once in 30 days and with up to four requests as the last step of the check. Being turned away is normal for a well protected site and says nothing about the real crawler.
 *
 * 57: a measured finding for images on the measured pages that do not load because their address answers 404, 410 or a server error, and two owner questions about advertising claims (Germany and Austria): general environmental and climate claims, and claims to the first place in a market.
 *
 * 58: three notes on the attributes of cookies, read from what the browser held and the start page set: own cookies without Secure (one per site), a cookie with SameSite=None that the browser discards because Secure is missing, and a cookie of the server that looks like a session or login cookie and has no HttpOnly.
 *
 * 59: two measured findings for Germany: a privacy policy that still names the TTDSG, which has been called TDDDG since 14 May 2024, and a placeholder from a template in the place of the VAT identification number in the imprint. A placeholder no longer counts as a VAT identification number.
 */
const RULES_VERSION = 59;

/** As YYYY-MM-DD. */
const RULES_AS_OF = "2026-12-27";

export { RULES_AS_OF, RULES_VERSION };
