/** What the search and technical rules look at: plain HTTP responses, no browser. */

/**
 * Why a page is in the scan. Rules use it to tell the start page from a page that was only probed. `legal` is a page
 * the start page links to as imprint, privacy policy, terms, withdrawal, shipping or accessibility statement, which the
 * navigation did not already bring in. `pinned` is a page the site's owner asked to have checked every time, read like a
 * navigation page. `sample` is a page the check chose from the site's page list (its sitemap, or the links it followed): one
 * per section, or the next in the rotation. Its failures are not reported as pages that could not be judged. `link` is an address a
 * page links to, asked for its status by the link check; it never enters the scan's pages.
 */
type PageRole =
    | "favicon"
    | "legal"
    | "link"
    | "navigation"
    | "not-found"
    | "pinned"
    | "probe"
    | "robots"
    | "sample"
    | "sitemap"
    | "sitemap-url"
    | "start"
    | "wordpress-users";

/** One redirect response on the way to the final page: the URL that answered and its status code. */
interface RedirectHop {
    status: number;
    url: string;
}

/** The public key and the signature algorithm of one certificate. `type` is `rsa`, `ec`, `ed25519`, `ed448` or whatever else OpenSSL names it; `bits` is the RSA modulus length; `curve` the named curve of an EC key; `signature` the signature algorithm as OpenSSL names it (`sha256WithRSAEncryption`), or its OID when the name is not known. */
interface CertificateKey {
    bits?: number | undefined;
    curve?: string | undefined;
    /** Missing when the certificate's bytes did not show it (`certificate-signature.ts`): no rule judges a certificate by an algorithm it could not read. */
    signature?: string | undefined;
    type: string;
}

/** The leaf certificate of the TLS connection a response came over. The dates are ISO 8601 instants. */
interface CertificateInfo {
    /**
     * The public keys and signature algorithms of the certificates the server sent, the leaf first and then the intermediates; the root is left out, since its own signature is
     * not what a visitor relies on. Missing when the socket gave no readable chain.
     */
    chain?: CertificateKey[] | undefined;
    /** Who issued it: the organisation, else the common name of the issuer. Empty when the certificate names neither. */
    issuer: string;
    validFrom: string;
    validTo: string;
}

/**
 * What the TLS handshake of a response showed besides the protocol version. `group` is the key exchange group the two sides agreed on, as OpenSSL names it (`X25519MLKEM768`,
 * `X25519`, `prime256v1`); it is missing when the socket could not tell. `hybridOffered` says whether this checker's TLS library offers a hybrid post-quantum group in its
 * ClientHello: when it does not, a classical group says nothing about the server.
 */
interface TlsFacts {
    group?: string | undefined;
    hybridOffered: boolean;
}

interface PageResponse {
    /** The response body as text, cut to a size limit by the fetcher. */
    body: string;
    /** The certificate of the final response. Missing for plain http and when the socket gave none. */
    certificate?: CertificateInfo | undefined;
    /** The redirect responses followed to reach this one, in order. Empty or missing when the URL answered directly. */
    chain?: RedirectHop[] | undefined;
    /** The URL after redirects. */
    finalUrl: string;
    /** Header names in lower case. */
    headers: Record<string, string>;
    /** Why the fetcher requested this URL. */
    role?: PageRole | undefined;
    status: number;
    /** The TLS protocol of the final response, for example `TLSv1.3`. Missing for plain http. */
    tls?: string | undefined;
    /** What the handshake of the final response showed besides the protocol. Missing for plain http. */
    tlsFacts?: TlsFacts | undefined;
    /** True when the body was cut at the size limit, so what is missing from it is not proof of absence. */
    truncated?: boolean | undefined;
    /** The URL that was requested. */
    url: string;
}

/**
 * Why a check did not run, as the rules put it into the values of a result. The report has a text for each code; see
 * `report/not-run.ts`. A request that produced no response gives the first five.
 */
type NotRunReason =
    | "access-refused"
    | "address-not-public"
    | "address-unverified"
    | "banner-not-recognised"
    | "banner-wait-skipped"
    | "blocked"
    | "browser-unavailable"
    | "budget-exhausted"
    | "busy"
    | "button-missing"
    | "challenge-page"
    | "deadline"
    | "dialog-open"
    | "error"
    | "form-not-in-source"
    | "form-read-limit"
    | "law-elsewhere"
    | "login-captcha"
    | "login-failed"
    | "login-form-not-found"
    | "login-paused"
    | "login-success-check"
    | "login-two-factor"
    | "login-unavailable"
    | "login-unreadable"
    | "login-unsafe-form"
    | "login-unsafe-link"
    | "group-unknown"
    | "hybrid-not-offered"
    | "lookup-failed"
    | "malformed"
    | "method-note"
    | "no-checkout"
    | "no-checkout-capture"
    | "no-legal-page"
    | "no-order-button"
    | "no-product-page"
    | "no-shop"
    | "no-sitemap"
    | "no-subscription"
    | "no-text"
    | "no-wordpress"
    | "not-a-page"
    | "not-a-statement"
    | "not-in-free-check"
    | "not-german"
    | "not-throttled"
    | "not-triggered"
    | "not-verified"
    | "other-host"
    | "other-site"
    | "owner-answer"
    | "page-built-by-script"
    | "page-not-read"
    | "rate-limited"
    | "redirect-not-followed"
    | "redirects"
    | "served-as-page"
    | "shop-files-not-asked"
    | "site-differs"
    | "sitemap-cap"
    | "start-page"
    | "statement-as-document"
    | "timeout"
    | "too-large"
    | "truncated"
    | "unknown";

/**
 * A request that produced no answer the rules may judge. Its checks are reported as not tested, never as a clean result. That is a request that failed,
 * and the start page when it answered with a refusal: a 429 or a 503 with `Retry-After` (`rate-limited`), or a page that stands guard against automated
 * visits (`challenge-page`). What such an answer says is about the checker, not about the site, so no rule reads its headers or its text. A page that a check
 * which follows robots.txt did not ask for, because the site's robots.txt closes it to the check, is `page-not-read`: not tested, and never a page that is missing.
 */
interface IncompleteRequest {
    /**
     * For a request that failed before an answer: the name does not exist (`dns`), the connection was refused (`refused`) or broken
     * off (`reset`), or the certificate is not valid (`tls`). Missing when the cause is not known.
     */
    detail?: "dns" | "refused" | "reset" | "tls" | undefined;
    /** For `other-site`: the host name the address leads to, never its address, which may carry a sign-in token. */
    host?: string | undefined;
    reason:
        | "address-not-public"
        | "address-unverified"
        | "blocked"
        | "challenge-page"
        | "deadline"
        | "error"
        | "other-site"
        | "page-not-read"
        | "rate-limited"
        | "redirects"
        | "timeout";
    role: PageRole;
    url: string;
}

/** One page the site lists: its address, the section it belongs to and when it last changed, when the sitemap says. */
interface InventoryEntry {
    lastmod?: string | undefined;
    section: string;
    url: string;
}

/** Every page the check knows of on a site. `sitemap` when a usable sitemap listed them, `links` when they were found by following links. */
interface Inventory {
    /**
     * Addresses of the pages this scan tried to read, as they appear in `urls`: the ones it read, the ones it chose and did not
     * get an answer for (the deadline, a failed request, a redirect off the site) and the rotation addresses it could not use at
     * all (off the site, disallowed by robots.txt, no longer on the list). The service moves all of these to the back of its
     * rotation, so a page that never answers does not stay at its head.
     */
    attempted: string[];
    /** Addresses of the pages that were read in this scan, as they appear in `urls`. */
    read: string[];
    source: "links" | "sitemap";
    /** True when the list is cut at its cap, or the sitemap files were cut. */
    truncated: boolean;
    urls: InventoryEntry[];
}

/**
 * The page list as the service gets it: with the addresses of the pages this check could judge. A page that was read is not always
 * judged (it answered with an error, or its body was cut at the size limit), and a finding about a page counts as gone only when
 * the page is among these. Each address is the `finalUrl` of the page read, written as in a finding's `page`. A sitemap address that
 * was only asked for its status is not among them. The links of a page have an address of their own, the page's
 * with `#links` (`links/marker.ts`), listed after the pages when the link check answered every address it chose for the page.
 */
interface ReportedInventory extends Inventory {
    /**
     * The pages the accessibility scan really scanned, sample and batches together. The service settles an accessibility finding that names its
     * places only (no page of its own) by whether one of them was scanned. Absent when the scan did not run, so a check that scanned nothing is
     * told apart from one that scanned nothing of a finding's places.
     */
    a11yScanned?: string[] | undefined;
    judged: string[];

    /**
     * For a rule that reads a browser result of its own (the accessibility probes), the pages that result judged. A finding of such a rule
     * about a page settles only when its page is in the rule's list here, never by `judged`: the browser's pages are not the page loader's, and a
     * probe that timed out leaves its page out, so what it found on the page earlier carries over instead of closing. A rule that is not
     * in the map settles by `judged`; a rule that is in it with no list judged no page.
     */
    ruleJudged?: Record<string, string[]> | undefined;
}

/**
 * How much of a site a check read, as counts: the pages the check knows of, the pages it read, the pages it chose but did not
 * get to (the deadline passed, or the request failed) and the sections of the site. Nothing of a page's content.
 */
interface PageCounts {
    known: number;
    notReached: number;
    read: number;
    sections: number;
}

/** A secret pattern found in delivered script text. The kind and the line only, never a value. */
interface ScriptSecretHit {
    kind: ScriptSecretKind;
    line: number;
}

/** The kinds a secret pattern in delivered script text can have: the well-known formats and a named assignment that looks like one. */
type ScriptSecretKind = AiSecretKind | "generic-secret";

/** The verdict on one same-origin script the scan asked for, and nothing of its bytes: never a response body or header. */
interface ScriptFileEntry {
    outcome: "absent" | "found" | "not-tested";
    path: string;
    reason?: NotRunReason | undefined;
    secrets?: ScriptSecretHit[] | undefined;
}

/** A source map found reachable in production, with the script it belongs to. */
interface ExposedSourceMap {
    map: string;
    script: string;
}

/**
 * What the probe of delivered scripts made of a verified site: the scripts it asked for, the secrets seen in them (kind and line only) and any source maps it reachable.
 * `reason` means the probe did not run. A check that did not ask for it (the free check) has no `scriptScan` at all.
 */
type ScriptScanProbe =
    | { entries: ScriptFileEntry[]; mapNotTested?: { path: string; reason: NotRunReason }[]; origin: string; sourceMaps: ExposedSourceMap[] }
    | { reason: NotRunReason };

/** What a probed path is: a file of a version control system, a configuration file, a backup or dump, a directory listing or `.DS_Store`, or the security.txt. */
type ProbeKind = "backup-file" | "config-file" | "directory-listing" | "repository" | "security-txt";

/** What the first bytes of a security.txt say of its two fields. `unknown`: the file was cut before the field could be seen, so nothing is said of it. */
interface SecurityTxtFacts {
    contact: "missing" | "present" | "unknown";
    expires: "missing" | "passed" | "unknown" | "valid";
}

/**
 * The verdict on one path of the exposed-files probe, and nothing of the answer: never a byte of a file, a header or a status. `found` is an
 * exposed file (its first bytes match the file's signature) or, for the security.txt, a file that is there.
 */
interface ProbedPath {
    facts?: SecurityTxtFacts | undefined;
    kind: ProbeKind;
    outcome: "absent" | "found" | "not-tested";
    path: string;
    reason?: NotRunReason | undefined;
}

/**
 * What the probe of fixed paths made of a verified site: the verdict on each path asked for (`origin` is the one the start page landed on), or the reason the
 * probe did not run. A check that did not ask for the probe (the free check, which probes nothing) has no `exposedFiles` at all.
 */
type ExposedFilesProbe = { entries: ProbedPath[]; origin: string } | { reason: NotRunReason };

/**
 * The requests the check of a verified site makes to see what it offers AI assistants and agents: the `llms.txt`, the start page for Markdown, the file of the text and data mining reservation, the
 * well-known files of the standards for agents (the API catalogue, the metadata of an OAuth authorization server and of a protected resource, the AI catalogue, the A2A agent card and the agent skills
 * index), the files of the two commerce protocols for a shop (`ucp`, `acp`), and the skill files of an index (`skill-file`, at most three, for the digest each states).
 */
type AiFileKind =
    | "acp"
    | "agent-card"
    | "ai-catalog"
    | "api-catalog"
    | "llms-txt"
    | "markdown"
    | "oauth-resource"
    | "oauth-server"
    | "skill-file"
    | "skills-index"
    | "tdmrep"
    | "ucp";

/** The kinds of what looks like a key or token in a file, by the format it has. Never the value. */
type AiSecretKind =
    | "anthropic-key"
    | "aws-access-key"
    | "github-token"
    | "google-api-key"
    | "npm-token"
    | "openai-key"
    | "private-key"
    | "sendgrid-key"
    | "slack-token"
    | "stripe-key";

/**
 * What the first bytes of an answer say of the file, and nothing else of it. `broken`: a text that shows signs of an `llms.txt` (a link or a section) but does not start with the heading the format asks for.
 * `status` is the status of a Markdown request that failed while the normal page worked. `reservation` is what the rules of a `tdmrep.json` say of the start page: 1 reserved, 0 not reserved, missing when
 * no rule covers the path `/`. The file's other rules are not kept. `invalid`: a JSON file with status 200 that does not parse (`not-json`) or lacks a member its standard requires (`member`, with that member's
 * name from the standard in `field`). `mismatch`: the member (`issuer`, `resource`) that is not the address the file was requested for. `secret`: the kind of what looks like a key or token. `digest`: a skill file
 * whose hash is not the one its index states. `redirect`: the address answered with a redirect, which is not followed.
 */
interface AiFileFacts {
    broken?: true | undefined;
    digest?: "mismatch" | undefined;
    field?: string | undefined;
    invalid?: "member" | "not-json" | undefined;
    mismatch?: "issuer" | "resource" | undefined;
    redirect?: true | undefined;
    reservation?: 0 | 1 | undefined;
    secret?: AiSecretKind | undefined;
    status?: number | undefined;
}

/** The verdict on one request of the AI probe, and nothing of the answer: never a byte of a body. `found` is the file (or, for `markdown`, Markdown offered, or an error answered when `facts.status` is set). */
interface AiProbedFile {
    facts?: AiFileFacts | undefined;
    kind: AiFileKind;
    outcome: "absent" | "found" | "not-tested";
    /** The address that was asked, which a finding names. */
    path: string;
    reason?: NotRunReason | undefined;
}

/**
 * What the AI probe made of a verified site: the verdict on each request (`origin` is the one the start page landed on), or the reason it did not run. `isShop` is set when the check recognised a shop and so
 * asked for the files of the commerce protocols. A check that did not ask for the probe (the free check) has no `aiFiles` at all, and its report has no `ai` row.
 */
type AiFilesProbe = { entries: AiProbedFile[]; isShop?: true | undefined; origin: string } | { reason: NotRunReason };

/** What the start page answered to one crawler's name: let in, turned away (a refusal or a challenge page while the control got through), could not be judged, or not asked because the site's robots.txt closes the page to that crawler. */
type CrawlerVisitOutcome = "let-in" | "not-asked" | "turned-away" | "unjudged";

/** The visit under AI crawlers' names (`probe/ai-crawler-visit.server.ts`): the day it was made (milliseconds since the epoch, the service's own clock) and the outcome for each crawler, by its robots.txt token. Nothing the site sent is kept. */
interface CrawlerVisit {
    at: number;
    outcomes: { crawler: string; outcome: CrawlerVisitOutcome }[];
}

/** How much text the browser saw on the start page: the length of what a visitor can read, never the text. Or why there is no such result. */
type BrowserPageText = { page: string; textLength: number } | { reason: NotRunReason };

/**
 * What the registry says about when a domain expires. Looked up only by a service run, so a scan from the public check has
 * none. `no-date` is a registry that publishes no expiry date (DENIC for `.de`): there is nothing to report. `failed` is a
 * lookup that gave no answer in time or an answer that could not be read.
 */
type DomainExpiry =
    | { domain: string; expiresOn: string; status: "found" }
    | { domain: string; reason: "error" | "timeout"; status: "failed" }
    | { domain: string; status: "no-date" };

/** What one DNS query gave: the records (none when the name has none), or why no answer came. */
type DnsAnswer = { reason: "error" | "timeout"; status: "failed" } | { records: string[]; status: "ok" };

/**
 * What the DNS of the site's registrable domain says about its mail: the mail exchangers, the SPF record and the DMARC
 * record. A TXT answer holds the records as text, each with its chunks joined.
 */
interface MailRecords {
    dmarc: DnsAnswer;
    domain: string;
    mx: DnsAnswer;
    spf: DnsAnswer;
}

/**
 * What a query for the DS records of a domain gave (RFC 4034 section 5): the delegation signer records at the parent zone that tie the domain's keys into the chain of trust
 * (DNSSEC, RFC 4033). `signed` is true when there is at least one. An algorithm or digest type that could not be read from an answer is missing from its list.
 * `not-asked` is a run that does not ask a public DNS service for it (the free check): the rules report it as not tested, never as a record that is missing.
 */
type DnssecAnswer =
    | { reason: "error" | "timeout"; status: "failed" }
    | { algorithms: number[]; digestTypes: number[]; signed: boolean; status: "ok" }
    | { status: "not-asked" };

/**
 * What the DNS of the site's registrable domain says beyond the mail records `MailRecords` holds. Every field is missing when that query was not made (a DNS client
 * that cannot ask it, a site on a shared hosting suffix whose zone belongs to the provider); `dnssec` says `not-asked` when the run chose not to ask (the free check). A TXT answer holds the records as text, each with its chunks joined.
 */
interface DomainRecords {
    /** The CAA records (RFC 8659) of the site's host or the nearest name above it up to the domain, each as text such as `0 issue "ca.example"`. None when no name on the way has one. */
    caa?: DnsAnswer | undefined;
    /** The DS records of the domain at its parent zone. */
    dnssec?: DnssecAnswer | undefined;
    /** The registrable domain by the Public Suffix List. */
    domain: string;
    /** The TXT records at `_mta-sts.` plus the domain (RFC 8461 section 3.1). */
    mtaSts?: DnsAnswer | undefined;
    /** The TXT records at `_smtp._tls.` plus the domain (RFC 8460 section 3). */
    tlsRpt?: DnsAnswer | undefined;
}

/**
 * What a page loads, by the element or the kind of request: the ones that load a file by `src`, `data` or `srcset`, and a stylesheet.
 * The ones a browser blocks on an HTTPS page when the address is HTTP are `embed`, `iframe`, `object`, `script` and `stylesheet`.
 */
type MixedContentKind = "audio" | "embed" | "iframe" | "img" | "object" | "script" | "source" | "stylesheet" | "video";

/** The front-end libraries the running start page states a version for, from the first load without a click. */
interface BrowserLibraries {
    items: { library: string; version: string }[];
    /** The `finalUrl` of the page. */
    page: string;
}

/** What the browser saw an HTTPS page load over HTTP: the start page only, from the first load without a click. */
interface BrowserMixedContent {
    items: { isBlocked?: boolean | undefined; kind: MixedContentKind; url: string }[];
    /** The `finalUrl` of the page. */
    page: string;
}

/**
 * Why a link target counts as broken: its name does not exist, it redirects in a circle, it answers 404, 410 or 5xx, it refused the
 * connection or broke it off (twice, with a retry between), it did not answer in time (same site only), or its certificate is not valid.
 */
type LinkProblem = "dns" | "loop" | "refused" | "reset" | "status" | "timeout" | "tls";

/** An address a page links to that the link check found broken. */
interface BrokenLink {
    /** The target is on the site that was checked (with or without `www.`), not another one. */
    isInternal: boolean;
    problem: LinkProblem;
    /** The status that was answered, for `status`. */
    status?: number | undefined;
    url: string;
}

/** What the link check found for one page it read. */
interface LinkedPage {
    broken: BrokenLink[];

    /**
     * True when every address of this page that the check chose to ask got an answer before the deadline. Addresses the budget left
     * out do not count against it: the choice is the same in every check, so a link that is fixed is seen to be fixed. Only a page that
     * is covered lets the service close an earlier finding about its links.
     */
    isCovered: boolean;
    /** The `finalUrl` of the page. */
    page: string;
}

/** A link target the service knows from earlier checks: its address, the pages that linked to it, and what it was found to be when it was broken. */
interface KnownLink {
    broken?: { problem: LinkProblem; status?: number | undefined } | undefined;
    /** The `finalUrl` of the pages that linked to it, a few of them. */
    pages: string[];
    url: string;
}

/**
 * What the service sends a check about the links it knows of, so that the link check goes through all of them over several checks
 * (as the page rotation does): `window` is the addresses to ask first, the ones never asked and then the ones asked longest ago;
 * `known` is every address with what it holds, the window and every broken one, and `isKnownCut` says the list of broken ones was cut.
 */
interface LinkRotation {
    isKnownCut: boolean;
    known: KnownLink[];
    window: string[];
}

/** What asking for one address came to, for the service's link list. `unanswered` is an address the deadline cut off. */
interface AskedLink {
    isInternal: boolean;
    /** A few of the pages that link to it (`finalUrl`, a long address shortened), so the address has a page even when its page was cut from `LinkReport.found`. */
    pages: string[];
    problem?: LinkProblem | undefined;
    /** How many requests the address used (hops and retries included, the host's robots.txt not): one that used some and got no answer was still tried. */
    requests: number;
    state: "broken" | "excluded" | "ok" | "unanswered" | "unclear";
    status?: number | undefined;
    url: string;
}

/** What the link check tells the service to keep: what it asked, the targets each page it read links to, and the ones a page no longer links to. */
interface LinkReport {
    asked: AskedLink[];
    /** A known address that a page read in this check no longer links to. */
    dropped: { page: string; url: string }[];
    /** Every target of each page that was read, cut at a total. */
    found: { page: string; targets: string[] }[];
    /** `found` was cut: some pages' targets are missing from it. */
    isFoundCut: boolean;
}

/**
 * What the link check made of the pages a scan read: the addresses their links point to, asked for their status. Only a service run
 * makes it. The counts are of distinct addresses.
 */
interface LinkCheck {
    /** Addresses that were asked. */
    checked: number;
    /** Addresses not asked because the robots.txt of their site disallows them for the check, or could not be read. */
    excluded: number;
    /** Addresses left out by the budget (200 on the site, 100 elsewhere, 4 for each other host). */
    notAsked: number;
    pages: LinkedPage[];
    /** What the service keeps of this check. */
    report: LinkReport;
    /** Addresses that got no answer: the deadline cut them off, or the requests to their host were used up. */
    unanswered: number;
    /** Addresses whose answer says nothing about the link: 401, 403, 429, another 4xx, a timeout on another site, a private address, an unknown failure. */
    unclear: number;
}

/**
 * What the robots.txt of the site the start page landed on said, as the scan took it: `rules` with the file, `open` when it has no
 * usable one (not found, not a robots.txt), `closed` when it could not be read (a server error or no answer, which RFC 9309 treats as
 * a ban), `other-site` when the start page landed on another site, whose robots.txt was not read.
 */
type ScanRobots = { body: string; kind: "rules" } | { kind: "closed" | "open" | "other-site" };

/** Why a check that follows robots.txt did not read the start page: the site's file closes it (`disallowed`) or cannot be read (`unreadable`). */
type RobotsBlock = "disallowed" | "unreadable";

/** Legal page addresses the owner named for the imprint and the privacy policy; they replace the page found by link for that kind. */
type LegalPageOverrides = Partial<Record<"imprint" | "privacy", string>>;

interface HttpScan {
    /** What the probe of the files for AI assistants made of the site. Only a check of a verified domain asks for it, and it runs after the exposed files. */
    aiFiles?: AiFilesProbe | undefined;
    /** The visit under AI crawlers' names: the one this check made, or the last one the service holds. Missing when there is none (the free check never has one). */
    crawlerVisit?: CrawlerVisit | undefined;
    /** How much text the browser saw on the start page, for the rule that compares it with the text in the HTML. Missing in a check that did not run the browser steps. */
    browserText?: BrowserPageText | undefined;
    /** The versions of front-end libraries read in the running start page, when a browser capture of it was available. */
    browserLibraries?: BrowserLibraries | undefined;
    /** What the browser saw load over HTTP on the start page, when a browser capture of it was available. */
    browserMixedContent?: BrowserMixedContent | undefined;
    /** The instant the scan was made, as an ISO 8601 string. Rules that count days read it, so a test can fix the date. Missing means now. */
    checkedAt?: string | undefined;
    /** The registry's expiry date of the site's domain. Only a service run looks it up. */
    domainExpiry?: DomainExpiry | undefined;
    /** The CAA, DNSSEC, MTA-STS and TLS-RPT records in the site's DNS. Missing when the lookup was not made. */
    domainRecords?: DomainRecords | undefined;
    /** What the probe of fixed paths made of the site. Only a check of a verified domain asks for it, and it runs after everything else is read. */
    exposedFiles?: ExposedFilesProbe | undefined;
    /** What the probe of delivered scripts made of the site: secret patterns and reachable source maps. Only a check of a verified domain asks for it. */
    scriptScan?: ScriptScanProbe | undefined;
    /** Requests that produced no response. */
    incomplete?: IncompleteRequest[] | undefined;
    /** The page list of the site, when the scan was asked to find it. */
    inventory?: Inventory | undefined;
    /** The status of the addresses the pages link to. Only a service run makes it. */
    linkCheck?: LinkCheck | undefined;
    /** Legal page addresses the site's owner named, resolved on the site; the rules read them in place of the page found by link. Missing when none was named. */
    legalPageOverrides?: LegalPageOverrides | undefined;
    /** The mail records in the site's DNS. Missing when the lookup was not made (an IP address, a reserved test name). */
    mailRecords?: MailRecords | undefined;
    /** Pages chosen for the sample that got no answer (the deadline passed, or the request failed). */
    notReached?: string[] | undefined;
    origin: string;
    pages: PageResponse[];
    /** The robots.txt decision of the site, which the link check applies to the addresses on it. Missing in a scan that did not read it. */
    robots?: ScanRobots | undefined;
    /** Set by a check that follows robots.txt when the start page redirected, after the gate saw it answer, to an address the file of that host closes (`disallowed`) or cannot be read (`unreadable`): the start page was not read. */
    robotsBlocked?: RobotsBlock | undefined;
    /** True when the sitemap files hold more page URLs than the fetcher read. */
    sitemapTruncated?: boolean | undefined;
    /** The page URLs the fetcher read from the sitemap files, at most 200. */
    sitemapUrls?: string[] | undefined;
}

export type {
    AiFileFacts,
    AiFileKind,
    AiFilesProbe,
    AiProbedFile,
    AiSecretKind,
    AskedLink,
    BrokenLink,
    BrowserLibraries,
    BrowserMixedContent,
    BrowserPageText,
    CertificateInfo,
    CertificateKey,
    CrawlerVisit,
    CrawlerVisitOutcome,
    DnsAnswer,
    DnssecAnswer,
    DomainExpiry,
    DomainRecords,
    ExposedSourceMap,
    ExposedFilesProbe,
    HttpScan,
    IncompleteRequest,
    Inventory,
    InventoryEntry,
    KnownLink,
    LegalPageOverrides,
    LinkCheck,
    LinkedPage,
    LinkProblem,
    LinkReport,
    LinkRotation,
    MailRecords,
    MixedContentKind,
    NotRunReason,
    PageCounts,
    PageResponse,
    PageRole,
    ProbedPath,
    ProbeKind,
    RedirectHop,
    ReportedInventory,
    RobotsBlock,
    ScanRobots,
    SecurityTxtFacts,
    TlsFacts,
    ScriptFileEntry,
    ScriptScanProbe,
    ScriptSecretHit,
    ScriptSecretKind,
};
