import { createFileRoute } from "@tanstack/react-router";

import { OPERATOR_EMAIL } from "~/brand";
import { legalHead } from "~/components/legal/legal-head";
import { LegalPage } from "~/components/legal/legal-page";
import { useSiteFlags } from "~/hooks/use-site-flags";
import { activateLocale } from "~/lib/intl/client";

/** The English reading copy of `/terms`. The German text is the binding one and the one people agree to: change it first, then this one (`tests/unit/legal-copies.test.ts`). */
export const Route = createFileRoute("/en/terms")({
    loader: async ({ context }) => activateLocale(context.i18n, "en"),
    head: () => legalHead("Terms of use"),
    component: EnglishTermsPage,
});

function EnglishTermsPage() {
    const { referralsEnabled } = useSiteFlags();

    return (
        <LegalPage
            draft={false}
            intro="The terms for the use of the service by businesses and agencies. As of 28 December 2026, version 2026-12-28. You receive earlier versions on request."
            sections={[
                {
                    body: (
                        <p>
                            The provider of the Lanthari service is Daniel Bannert, Bäckergasse 37, 93059 Regensburg, Germany (“we”; the details are in the legal notice). These terms apply to every use of the service, on the Free plan and on the paid plans. You buy paid plans from Creem OÜ (until 18 December 2026 Armitage Labs OÜ; “Creem”), Rotermanni 14, 10111 Tallinn, Estonia. Creem sells them as the seller (merchant of record), issues the invoice and handles the payment; Creem's terms for buyers apply to this in addition. We provide the service itself, that is, the access and all functions; for the use, these terms apply between you and us. The contracting party is the business whose company or name is given when the organisation is created. In these terms “you” means this business and the people who act for it; whoever creates the organisation declares that they may represent the business. The customer's general terms and conditions do not apply, even if we do not expressly object to them.
                        </p>
                    ),
                    title: "Section 1 Provider and contracting party",
                },
                {
                    body: (
                        <p>
                            The service is open only to entrepreneurs within the meaning of section 14 of the German Civil Code (BGB), legal persons under public law and special funds under public law. By creating an organisation you confirm that you create and use it for a business or your self-employed professional activity and that you may represent this business. We may ask for proof, such as an extract from a register, a trade registration or the VAT identification number, and may refuse contracts for an organisation with consumers. The one-off free check without an account (section 7) is open to everyone, including consumers. Towards consumers only section 7 and section 16(4) apply to it; otherwise the statutory provisions apply.
                        </p>
                    ),
                    title: "Section 2 For businesses only",
                },
                {
                    body: (
                        <p>
                            The contract for the Free plan is concluded when you sign up and create an organisation. You book a paid plan in the settings under “Billing”; the purchase is concluded when you complete the order in Creem's order process, and the plan applies as soon as Creem confirms the payment to us. The language of the contract is German. You can open, print and save these terms at any time at lanthari.de/terms; we do not store the text of the contract separately for you. The duties under section 312i(1) sentence 1 nos. 1 to 3 BGB and Art. 246c EGBGB do not apply between us.
                        </p>
                    ),
                    title: "Section 3 Conclusion of the contract",
                },
                {
                    body: (
                        <>
                            <p>
                                The service automatically opens publicly accessible pages of the websites entered and, on the Agency plan, pages behind a stored test login, evaluates them by the rules described in the service and shows the results as observations with severity and basis. The scope of each plan (websites, team seats, pages per check, frequency of the regular check, checks on request, retention of the history, functions) is stated in the price overview on the public home page in the version at the time the contract is concluded. How the check opens websites and which limits it keeps is described in the <a className="underline underline-offset-[0.2em]" href="/scanning-terms">scanning terms</a>; they are part of the description of the service.
                            </p>
                            <p>
                                Every new organisation can try the Pro plan once for 14 days, free of charge and without payment details; the trial ends by itself, after which the Free plan applies. The trial exists only once per person and per website. The trial serves to test and evaluate the service for a limited period. Where it is an offer for testing and evaluation within the meaning of Art. 31(2) of Regulation (EU) 2023/2854, the duties of Chapter VI (switching and export) do not apply; independently of this, your data is kept on the Free plan after the trial and can be downloaded there under section 12.
                            </p>
                        </>
                    ),
                    title: "Section 4 Service",
                },
                {
                    body: (
                        <p>
                            The service checks websites with fixed rules for features that can be recognised technically, describes what it observed on a page, and names the provision or standard on which the respective rule is based. We do not provide a legal review of the individual case or legal advice; the service does not judge whether an observation amounts to an infringement in the individual case. The severity is a technical classification, not a legal assessment. Automatic checks can miss findings or report findings that turn out not to apply on closer inspection, for example because pages were not reachable, robots.txt blocked them, time limits were reached or contents appear only after a sign-in or an input. A report without findings does not mean that a website is lawful. Drafts that the service creates, such as the draft of the accessibility information, are suggestions that you must check and adapt yourself before publishing them.
                        </p>
                    ),
                    title: "Section 5 No legal advice, limits of the check",
                },
                {
                    body: (
                        <p>
                            You may only enter websites and have them checked regularly that you operate yourself or whose operator has instructed you to have them checked. Regular checks require proof of the domain by DNS record, file or meta tag. If you store a login for a website, you assure that the operator of this website has agreed to the access by the service and that it is a test account created specifically for the check, behind which there is no data that the service may not access. You keep credentials, personal accesses (tokens) and API keys secret. You indemnify us against claims of third parties that are based on your having entered a website without authorisation or stored a login without the consent of the website's operator, and reimburse us for the costs of legal defence necessary for this. This does not apply where you are not responsible for the breach of duty. We inform you of such claims without delay and do not acknowledge them without your consent.
                        </p>
                    ),
                    title: "Section 6 Your duties",
                },
                {
                    body: (
                        <p>
                            The one-off check without an account is free of charge and non-binding; there is no entitlement to it. It is limited per visitor (per hour and per day) and in total and runs only after a security check. Automated or mass requests, circumventing the limits, for example with changing IP addresses, and checks meant to disrupt a website are not permitted. The result stays available under a link for seven days; anyone who knows the link can read it (see privacy policy). Whoever checks a website that does not belong to them shares the result on their own responsibility. We may refuse, limit or temporarily stop checks for everyone without giving reasons, and delete results early.
                        </p>
                    ),
                    title: "Section 7 Check without an account",
                },
                {
                    body: (
                        <p>
                            We strive for trouble-free operation but do not promise a certain availability. Disruptions of the checked websites and of networks outside our influence do not count as downtime. We may temporarily suspend new checks where this is necessary for security, to prevent abuse, to limit exceptional costs or for maintenance; stored data stays available meanwhile.
                        </p>
                    ),
                    title: "Section 8 Availability",
                },
                {
                    body: (
                        <>
                            <p>
                                We continually adapt the rules of the check to changed laws, standards and technology; this is not a change of the contract. We make other changes to the scope of a paid plan only for good reason, for example because of a changed legal situation, for security reasons or when a third-party service ceases, and only where they are reasonable for you.
                            </p>
                            <p>
                                Price changes, and changes that substantially restrict the scope of your plan, that is, considerably reduce the plan's benefit for you, apply only if you agree to them. We offer them to you in text form at least six weeks before they are intended to take effect. If you do not agree, your plan continues on the previous terms; we can then terminate it with one month's notice to the end of a billing period (section 11).
                            </p>
                            <p>
                                We offer you other changes to these terms in text form at least six weeks before they take effect. They apply if you expressly agree to them in the service. If you do not agree, the previous terms continue to apply to you; we can then terminate the contract with one month's notice to the end of a billing period.
                            </p>
                        </>
                    ),
                    title: "Section 9 Changes",
                },
                {
                    body: (
                        <p>
                            The prices of the price overview apply per month plus statutory VAT. Billing is monthly in advance through Creem; Creem issues the invoice and calculates VAT by your billing address and your VAT identification number, where applicable under the reverse charge procedure. If a payment fails, the plan remains until seven days after the end of the paid period; after that the Free plan applies. Websites above the limit of the Free plan are then paused, not deleted. We delete reports older than the retention period of the Free plan 30 days after the change; until then you can download them. We delete stored test logins when you change to a plan without a login.
                        </p>
                    ),
                    title: "Section 10 Prices and payment",
                },
                {
                    body: (
                        <p>
                            Paid plans run monthly without a minimum term and are extended by one month at a time unless terminated beforehand. You terminate in the settings under “Billing” through “Manage payment details”; the termination takes effect at the end of the paid period, after which the Free plan applies. You end the Free plan at any time by deleting the organisation; the deletion is final and immediate, and you can download your data beforehand (section 12). If you delete an organisation with a paid plan, the plan ends at once. You can delete your account at any time. If you own an organisation alone, it then passes to the person with the admin role who has belonged to it longest, otherwise to the member who has belonged to it longest; a paid plan then ends at the end of the paid period. If there is nobody with one of these roles, the organisation is deleted with your account. If we terminate the contract, we keep your organisation for another 30 calendar days after the end so that you can retrieve your data. We can terminate the Free plan with four weeks' notice and paid plans with one month's notice to the end of a billing period, in text form. The right to terminate for good cause is unaffected; for us, good cause exists in particular if websites are checked without authorisation or the service is abused.
                        </p>
                    ),
                    title: "Section 11 Term and termination",
                },
                {
                    body: (
                        <>
                            <p>
                                The data that you enter or that the service creates for you is yours. On every plan you can download at any time yourself: for each check, the report with its findings as JSON; the findings of a check as CSV; the findings of the latest completed check of each website as CSV for the whole organisation; and, in the settings under “Data”, the entries of your organisation as a JSON file. It contains the organisation's settings, the websites with their settings and page lists, clients and contacts, recipients of alerts and monthly reports, open invitations, notification channels without credentials, status, notes and assignments on findings, results of manual tests, the details and the draft for the accessibility statement, the stored texts of legal notice and privacy policy of the checked websites, recorded changes of pages, the activity history, the team with roles, the acceptance of these terms, the counter of checks on request and the list of monthly reports sent to clients. At most 10,000 rows are exported per table (at most 300 of the stored texts); the file names a shortened table under “truncated”, and we provide the rest on request. The MCP server delivers findings and report texts on every plan; the HTTP interface (API) is available from the Pro plan on.
                            </p>
                            <p>
                                All data of your organisation can be transferred when you switch. What you cannot download yourself, above all the picture files of the page elements, we provide on request free of charge within the transition period. For security reasons we do not transfer passwords of stored test logins and credentials of notification channels (Art. 30(6) of Regulation (EU) 2023/2854); you know them yourself. Excluded, exhaustively, are the internal rule definitions, the counters for the prevention of abuse and the data of the Pro trial. The exports are structured, commonly used and machine-readable (JSON, CSV).
                            </p>
                            <p>
                                You can inform us at any time in text form at {OPERATOR_EMAIL} that you want to switch to another provider or to systems of your own, or have your data deleted. The transition period begins at the latest two months after we receive this notice (notice period), at your wish immediately. It lasts at most 30 calendar days; you can extend it once by a period you consider appropriate. During this time we support you and third parties you name in the switch and in your exit planning, keep the service running, inform you of known risks to uninterrupted performance and protect the data during the transfer. If we cannot technically meet the 30 days, we inform you of this with reasons within 14 working days of your notice and name another period of at most seven months.
                            </p>
                            <p>
                                After the transition period you can retrieve your data for at least 30 further calendar days, even if the contract has ended in the meantime. The contract ends as soon as the switch is completed or, if you only want deletion, when the notice period expires; we confirm this to you in text form. After the retrieval period we delete all data of your organisation completely, in backups at the latest 30 days later, also without a separate request, and confirm the deletion to you. Excepted are only the data we keep longer according to the privacy policy (records of referral commissions, data on granting the Pro trial once). If you delete your organisation yourself in the application, this is final and immediate; backups still contain copies for up to 30 days.
                            </p>
                            <p>
                                We charge no fees for switching, transfer and deletion. The information under Art. 28 of Regulation (EU) 2023/2854 (Data Act) is on the page <a className="underline underline-offset-[0.2em]" href="/sub-processors">Sub-processors</a> under “Infrastruktur und staatlicher Zugriff” (infrastructure and government access).
                            </p>
                        </>
                    ),
                    title: "Section 12 Your data, export, switching and deletion",
                },
                {
                    body: (
                        <>
                            <p>
                                What you enter or upload, such as names, notes and logo, remains yours. You grant us the rights we need to provide the service, in particular to show your logo on reports and share pages, and assure that you hold these rights. You may use, reproduce and pass on reports without time limit for your own purposes and for the websites you are instructed for, also after the contract has ended. The software, the rules and the texts of the rules remain ours; otherwise you receive a non-exclusive right to use the service, limited to the term.
                            </p>
                            <p>
                                On the Agency plan you may put your organisation's name and logo on reports and give them to your clients by share link or monthly report. You may not remove the notice that a report contains automatic observations and is not legal advice; you are responsible yourself for statements of your own towards your clients. A share link can be opened by anyone who knows it and cannot be withdrawn individually; it ends with its term or when the report or the website is deleted.
                            </p>
                        </>
                    ),
                    title: "Section 13 Rights to contents and reports; white label",
                },
                {
                    body: (
                        <p>
                            If you connect an AI assistant through the MCP server or use the interface, the service transmits the data requested to the provider you have chosen. You are responsible for this choice, for the processing by the provider and for actions the assistant triggers (such as starting checks or setting a status); they count towards the limits of your plan. The service itself creates its findings with fixed rules, not with AI models.
                        </p>
                    ),
                    title: "Section 14 Interface and AI assistants",
                },
                {
                    body: (
                        <p>
                            We provide the service in the condition described. You report defects to us as precisely as possible at {OPERATOR_EMAIL}; we remedy them within a reasonable time. Liability regardless of fault for defects that already existed when the contract was concluded (section 536a(1) alternative 1 BGB) is excluded. Our liability in case of fault is governed by section 16. On the Free plan and for the check without an account, liability for defects is governed by section 16(1) and (3); towards consumers section 16(4) applies.
                        </p>
                    ),
                    title: "Section 15 Defects",
                },
                {
                    body: (
                        <>
                            <p>
                                (1) We are liable without limitation for intent and gross negligence, for injury to life, body or health, under the Product Liability Act, where we have given a guarantee, for defects concealed fraudulently and in all other cases of mandatory liability.
                            </p>
                            <p>
                                (2) In case of slight negligence we are liable only if we breach an essential contractual duty, that is, a duty whose fulfilment makes the proper performance of the contract possible in the first place and on whose observance you may regularly rely, such as the duty to provide the service, to carry out the booked checks and to protect stored data against loss and unauthorised access. Liability is then limited to the damage that is foreseeable when the contract is concluded and typical for the contract.
                            </p>
                            <p>
                                (3) On the Free plan and for the check without an account, paragraph 2 applies; paragraph 1 is unaffected.
                            </p>
                            <p>
                                (4) Towards consumers who use the check without an account, statutory liability applies; paragraphs 2 and 3 do not apply to them.
                            </p>
                            <p>
                                (5) Paragraphs 1 to 4 also apply to the personal liability of our legal representatives, employees and vicarious agents. Our liability for intent and gross negligence of our vicarious agents is governed by paragraph 1.
                            </p>
                            <p>
                                (6) Mandatory statutory claims, in particular under Art. 82 GDPR towards data subjects, are unaffected.
                            </p>
                        </>
                    ),
                    title: "Section 16 Liability",
                },
                {
                    body: (
                        <p>
                            Where we process personal data on your behalf when the service is used, such as contact details of your clients, recipients of reports, data behind a test login or pictures of pages with personal data, the <a className="underline underline-offset-[0.2em]" href="/dpa">data processing agreement</a> applies; it is part of this contract. The sub-processors used are on the page <a className="underline underline-offset-[0.2em]" href="/sub-processors">Sub-processors</a>.
                        </p>
                    ),
                    title: "Section 17 Processing on your behalf",
                },
                {
                    body: referralsEnabled ? (
                        <p>
                            If an organisation refers a new organisation through its referral link, it receives 20 % of the net catalogue price of every paid period of the referred organisation, for 12 months from its first paid period. Self-referrals are excluded. Payment is made to the account stored as soon as the open amount reaches at least 25 euros; a smaller amount is carried over to the next month. Refunds and chargebacks are offset. We can end the programme for future referrals at any time; claims already earned remain.
                        </p>
                    ) : (
                        <p>There is currently no referral programme.</p>
                    ),
                    title: "Section 18 Referrals",
                },
                {
                    body: (
                        <p>
                            German law applies, excluding the UN Convention on Contracts for the International Sale of Goods. Should a provision of these terms be invalid, the others remain valid.
                        </p>
                    ),
                    title: "Section 19 Law and final provisions",
                },
                {
                    body: (
                        <p>
                            You may not store unlawful contents in the service or pass them on through share links. We can block contents, share links or access if they are unlawful or breach these terms (in particular sections 6, 7 and 11). The single point of contact for authorities, the Commission and the Board (Art. 11 of Regulation (EU) 2022/2065) and for users (Art. 12) is {OPERATOR_EMAIL}; we communicate in German and English. We receive notices of unlawful contents electronically at the same address (Art. 16). They should contain: an explanation of why the content is unlawful; the exact electronic location (such as the complete share link); name and e-mail address of the person giving notice (except for offences under Art. 3 to 7 of Directive 2011/93/EU); the statement that the details are correct and complete to the best of their knowledge. We confirm receipt without delay, examine every notice by hand in a timely, diligent, non-arbitrary and objective manner and inform the person giving notice of our decision without delay, with the possibilities of redress. If we block or restrict a content, a share link or access, the person concerned receives, where we know their contact details, a statement of reasons with the kind and scope of the measure, the facts, whether it is based on a notice or on our own examination, the legal or contractual ground and the possibilities of having the decision reviewed: you can have us review it again through the point of contact, and recourse to the courts is open to you (Art. 17). We decide by hand whether to block contents, share links or access because of a breach; we use no automated means for this. If there is a suspicion of a criminal offence that threatens the life or safety of a person, we inform the competent authorities (Art. 18).
                        </p>
                    ),
                    title: "Section 20 Unlawful contents, point of contact",
                },
            ]}
            title="Terms of use"
            translationOf="/terms"
        />
    );
}
