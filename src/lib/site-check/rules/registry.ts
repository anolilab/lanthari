import type { HttpScan } from "@/lib/site-check/http-types";
import aiCrawlers from "@/lib/site-check/rules/seo/ai-crawlers";
import blankNoopener from "@/lib/site-check/rules/technical/blank-noopener";
import brokenLinks from "@/lib/site-check/rules/seo/broken-links";
import canonicalEverywhere from "@/lib/site-check/rules/seo/canonical-everywhere";
import canonicalMissing from "@/lib/site-check/rules/seo/canonical-missing";
import canonicalOtherHost from "@/lib/site-check/rules/seo/canonical-other-host";
import faviconMissing from "@/lib/site-check/rules/seo/favicon-missing";
import h1Count from "@/lib/site-check/rules/seo/h1-count";
import hreflangInvalid from "@/lib/site-check/rules/seo/hreflang-invalid";
import hreflangNoReturn from "@/lib/site-check/rules/seo/hreflang-no-return";
import hreflangNoSelf from "@/lib/site-check/rules/seo/hreflang-no-self";
import hreflangXDefaultMissing from "@/lib/site-check/rules/seo/hreflang-x-default-missing";
import langMissing from "@/lib/site-check/rules/seo/lang-missing";
import legalPageArticleType from "@/lib/site-check/rules/seo/legal-page-article-type";
import linksChecked from "@/lib/site-check/rules/seo/links-checked";
import localBusinessSchemaMissing from "@/lib/site-check/rules/seo/local-business-schema-missing";
import metaDescriptionDuplicate from "@/lib/site-check/rules/seo/meta-description-duplicate";
import metaDescriptionLong from "@/lib/site-check/rules/seo/meta-description-long";
import metaDescriptionMissing from "@/lib/site-check/rules/seo/meta-description-missing";
import metaEmailMismatch from "@/lib/site-check/rules/seo/meta-email-mismatch";
import metaPhoneMismatch from "@/lib/site-check/rules/seo/meta-phone-mismatch";
import navPageNotInSitemap from "@/lib/site-check/rules/seo/nav-page-not-in-sitemap";
import noindexInSitemap from "@/lib/site-check/rules/seo/noindex-in-sitemap";
import notFoundStatus from "@/lib/site-check/rules/seo/not-found-status";
import ogImageMissing from "@/lib/site-check/rules/seo/og-image-missing";
import ogTagsMissing from "@/lib/site-check/rules/seo/og-tags-missing";
import placeholderContent from "@/lib/site-check/rules/seo/placeholder-content";
import productSchemaMissing from "@/lib/site-check/rules/seo/product-schema-missing";
import robotsSitemapOk from "@/lib/site-check/rules/seo/robots-sitemap-ok";
import sitemapBrokenUrls from "@/lib/site-check/rules/seo/sitemap-broken-urls";
import sitemapUrlsOk from "@/lib/site-check/rules/seo/sitemap-urls-ok";
import structuredDataIncomplete from "@/lib/site-check/rules/seo/structured-data-incomplete";
import structuredDataInvalid from "@/lib/site-check/rules/seo/structured-data-invalid";
import structuredDataOk from "@/lib/site-check/rules/seo/structured-data-ok";
import titleDuplicate from "@/lib/site-check/rules/seo/title-duplicate";
import titleMissing from "@/lib/site-check/rules/seo/title-missing";
import titleSiteNameOnly from "@/lib/site-check/rules/seo/title-site-name-only";
import utmOutboundLinks from "@/lib/site-check/rules/seo/utm-outbound-links";
import viewportMissing from "@/lib/site-check/rules/seo/viewport-missing";
import caaMissing from "@/lib/site-check/rules/technical/caa-missing";
import caaOk from "@/lib/site-check/rules/technical/caa-ok";
import certificateAlgorithmWeak from "@/lib/site-check/rules/technical/certificate-algorithm-weak";
import certificateAlgorithms from "@/lib/site-check/rules/technical/certificate-algorithms";
import certificateExpiry from "@/lib/site-check/rules/technical/certificate-expiry";
import cspWeak from "@/lib/site-check/rules/technical/csp-weak";
import certificateExpiryOk from "@/lib/site-check/rules/technical/certificate-expiry-ok";
import dmarcMissing from "@/lib/site-check/rules/technical/dmarc-missing";
import dmarcNone from "@/lib/site-check/rules/technical/dmarc-none";
import dnssecAlgorithmLegacy from "@/lib/site-check/rules/technical/dnssec-algorithm-legacy";
import dnssecAlgorithmsInfo from "@/lib/site-check/rules/technical/dnssec-algorithms";
import dnssecMissing from "@/lib/site-check/rules/technical/dnssec-missing";
import dnssecOk from "@/lib/site-check/rules/technical/dnssec-ok";
import domainExpiry from "@/lib/site-check/rules/technical/domain-expiry";
import domainExpiryOk from "@/lib/site-check/rules/technical/domain-expiry-ok";
import exposedBackupFile from "@/lib/site-check/rules/technical/exposed-backup-file";
import exposedConfigFile from "@/lib/site-check/rules/technical/exposed-config-file";
import exposedDirectoryListing from "@/lib/site-check/rules/technical/exposed-directory-listing";
import exposedRepository from "@/lib/site-check/rules/technical/exposed-repository";
import hstsPreload from "@/lib/site-check/rules/technical/hsts-preload";
import hstsPreloadOk from "@/lib/site-check/rules/technical/hsts-preload-ok";
import hstsPreloadPossible from "@/lib/site-check/rules/technical/hsts-preload-possible";
import hstsPresent from "@/lib/site-check/rules/technical/hsts-present";
import htmlWeight from "@/lib/site-check/rules/technical/html-weight";
import httpFirstRedirectOtherHost from "@/lib/site-check/rules/technical/http-first-redirect-other-host";
import httpNotRedirected from "@/lib/site-check/rules/technical/http-not-redirected";
import integrityPolicyMissing from "@/lib/site-check/rules/technical/integrity-policy-missing";
import isolationHeadersMissing from "@/lib/site-check/rules/technical/isolation-headers-missing";
import integrityPolicyOk from "@/lib/site-check/rules/technical/integrity-policy-ok";
import mailRecordsOk from "@/lib/site-check/rules/technical/mail-records-ok";
import manyRequests from "@/lib/site-check/rules/technical/many-requests";
import mixedContent from "@/lib/site-check/rules/technical/mixed-content";
import outdatedLibrary from "@/lib/site-check/rules/technical/outdated-library";
import mtaStsMissing from "@/lib/site-check/rules/technical/mta-sts-missing";
import mtaStsOk from "@/lib/site-check/rules/technical/mta-sts-ok";
import noCompression from "@/lib/site-check/rules/technical/no-compression";
import pqKeyExchangeMissing from "@/lib/site-check/rules/technical/pq-key-exchange-missing";
import pqKeyExchangeOk from "@/lib/site-check/rules/technical/pq-key-exchange-ok";
import redirectChainLong from "@/lib/site-check/rules/technical/redirect-chain-long";
import redirectChainThreeHops from "@/lib/site-check/rules/technical/redirect-chain-three-hops";
import redirectsSingleHop from "@/lib/site-check/rules/technical/redirects-single-hop";
import secretInScript from "@/lib/site-check/rules/technical/secret-in-script";
import securityHeadersMissing from "@/lib/site-check/rules/technical/security-headers-missing";
import sourceMapExposed from "@/lib/site-check/rules/technical/source-map-exposed";
import securityTxtContactMissing from "@/lib/site-check/rules/technical/security-txt-contact-missing";
import securityTxtExpired from "@/lib/site-check/rules/technical/security-txt-expired";
import securityTxtExpiresMissing from "@/lib/site-check/rules/technical/security-txt-expires-missing";
import securityTxtMissing from "@/lib/site-check/rules/technical/security-txt-missing";
import securityTxtOk from "@/lib/site-check/rules/technical/security-txt-ok";
import spfMissing from "@/lib/site-check/rules/technical/spf-missing";
import sriMissing from "@/lib/site-check/rules/technical/sri-missing";
import spfPermissive from "@/lib/site-check/rules/technical/spf-permissive";
import tlsModern from "@/lib/site-check/rules/technical/tls-modern";
import tls13NotOffered from "@/lib/site-check/rules/technical/tls13-not-offered";
import tlsRptMissing from "@/lib/site-check/rules/technical/tls-rpt-missing";
import wordpressUsersPublic from "@/lib/site-check/rules/technical/wordpress-users-public";
import wordpressVersionInAssets from "@/lib/site-check/rules/technical/wordpress-version-in-assets";
import wwwVariantNoRedirect from "@/lib/site-check/rules/technical/www-variant-no-redirect";
import type { RuleDefinition } from "@/lib/site-check/types";

/** Every rule that runs on an HTTP scan. A rule module adds itself here, one line each. */
const httpRules: ReadonlyArray<RuleDefinition<HttpScan>> = [
    blankNoopener,
    aiCrawlers,
    brokenLinks,
    canonicalEverywhere,
    canonicalMissing,
    canonicalOtherHost,
    h1Count,
    hreflangInvalid,
    hreflangNoReturn,
    hreflangNoSelf,
    hreflangXDefaultMissing,
    langMissing,
    legalPageArticleType,
    faviconMissing,
    linksChecked,
    localBusinessSchemaMissing,
    metaDescriptionDuplicate,
    metaDescriptionLong,
    metaDescriptionMissing,
    metaEmailMismatch,
    metaPhoneMismatch,
    navPageNotInSitemap,
    noindexInSitemap,
    notFoundStatus,
    ogImageMissing,
    ogTagsMissing,
    placeholderContent,
    productSchemaMissing,
    robotsSitemapOk,
    sitemapBrokenUrls,
    sitemapUrlsOk,
    structuredDataIncomplete,
    structuredDataInvalid,
    structuredDataOk,
    titleDuplicate,
    titleMissing,
    titleSiteNameOnly,
    utmOutboundLinks,
    viewportMissing,
    caaMissing,
    caaOk,
    certificateAlgorithmWeak,
    certificateAlgorithms,
    certificateExpiry,
    cspWeak,
    certificateExpiryOk,
    dmarcMissing,
    dmarcNone,
    dnssecAlgorithmLegacy,
    dnssecAlgorithmsInfo,
    dnssecMissing,
    dnssecOk,
    domainExpiry,
    domainExpiryOk,
    exposedBackupFile,
    exposedConfigFile,
    exposedDirectoryListing,
    exposedRepository,
    hstsPresent,
    hstsPreload,
    hstsPreloadOk,
    hstsPreloadPossible,
    htmlWeight,
    httpFirstRedirectOtherHost,
    httpNotRedirected,
    integrityPolicyMissing,
    integrityPolicyOk,
    isolationHeadersMissing,
    mailRecordsOk,
    manyRequests,
    mixedContent,
    outdatedLibrary,
    mtaStsMissing,
    mtaStsOk,
    noCompression,
    pqKeyExchangeMissing,
    pqKeyExchangeOk,
    redirectChainLong,
    redirectChainThreeHops,
    redirectsSingleHop,
    secretInScript,
    securityHeadersMissing,
    sourceMapExposed,
    securityTxtContactMissing,
    securityTxtExpired,
    securityTxtExpiresMissing,
    securityTxtMissing,
    securityTxtOk,
    spfMissing,
    spfPermissive,
    sriMissing,
    tlsModern,
    tls13NotOffered,
    tlsRptMissing,
    wordpressUsersPublic,
    wordpressVersionInAssets,
    wwwVariantNoRedirect,
];

export default httpRules;
