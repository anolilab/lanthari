import type { CountryArea } from "../../lunora/lib/legal-area";
import type { ReportView } from "../../lunora/lib/report";

/** Whether the check behind a report ran the rules of one country's own law: the report is of a site in that area, and the area's rules were on in the check. */
export const ranOwnRules = (report: Pick<ReportView, "areaRules" | "legalArea">, area: CountryArea): boolean => report.legalArea === area && report.areaRules.includes(area);
