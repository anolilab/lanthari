/** Words and rules of the team screen that need no React: role names, what a better-auth refusal says to a person, dates. */
import type { I18n, MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";

import { rolesOf } from "../../lunora/lib/permissions";

const ROLE_LABEL: Record<string, MessageDescriptor> = { admin: msg`Admin`, client: msg`Kunde`, member: msg`Mitglied`, owner: msg`Inhaber`, viewer: msg`Betrachter` };

export const roleLabel = (role: string | undefined, i18n: I18n): string => i18n._(ROLE_LABEL[rolesOf(role)[0] ?? ""] ?? msg`Unbekannt`);

const BY_CODE: Record<string, MessageDescriptor> = {
    INVITATION_NOT_FOUND: msg`Diese Einladung gibt es nicht mehr oder sie ist abgelaufen.`,
    ORGANIZATION_MEMBERSHIP_LIMIT_REACHED: msg`Alle Plätze des Plans sind belegt.`,
    USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION: msg`Diese Person ist schon Mitglied.`,
    USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION: msg`Diese Adresse ist schon eingeladen. Du kannst die Einladung erneut senden.`,
    YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_MEMBER: msg`Dafür fehlt dir die Berechtigung.`,
    YOU_ARE_NOT_ALLOWED_TO_INVITE_USERS_TO_THIS_ORGANIZATION: msg`Dafür fehlt dir die Berechtigung.`,
    YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE: msg`Diese Rolle darfst du nicht vergeben.`,
    YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_MEMBER: msg`Dafür fehlt dir die Berechtigung.`,
    YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION: msg`Diese Einladung gilt für eine andere E-Mail-Adresse. Melde dich mit der eingeladenen Adresse an.`,
    YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER: msg`Als einziger Inhaber kannst du nicht gehen. Übertrage zuerst die Inhaberschaft.`,
    YOU_CANNOT_LEAVE_THE_ORGANIZATION_WITHOUT_AN_OWNER: msg`Eine Organisation braucht einen Inhaber. Übertrage zuerst die Inhaberschaft.`,
};

/** The shape of a failed better-auth call: its code when it has one, the server's message otherwise. */
export interface AuthFailure {
    code?: string | undefined;
    message?: string | undefined;
}

export const teamErrorMessage = (failure: AuthFailure | null | undefined, i18n: I18n): string => {
    const known = failure?.code && Object.hasOwn(BY_CODE, failure.code) ? BY_CODE[failure.code] : undefined;

    if (known) {
        return i18n._(known);
    }

    // The seat hold refuses with a message and no code (`lunora/seats.ts`).
    if (failure?.message?.includes("seat")) {
        return i18n._(BY_CODE["ORGANIZATION_MEMBERSHIP_LIMIT_REACHED"] as MessageDescriptor);
    }

    return i18n._(msg`Das hat nicht geklappt. Versuche es noch einmal.`);
};
