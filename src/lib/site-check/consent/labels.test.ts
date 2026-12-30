import { describe, expect, it } from "vitest";

import type { BannerButtonKind } from "@/lib/site-check/consent/labels";
import { classifyBannerButton } from "@/lib/site-check/consent/labels";

type Case = [label: string, expected: BannerButtonKind];

const german: Case[] = [
    ["Alle akzeptieren", "accept"],
    ["Akzeptieren", "accept"],
    ["Zustimmen", "accept"],
    ["Alle ablehnen", "reject"],
    ["Ablehnen", "reject"],
    ["Nur notwendige", "reject"],
    ["Nur notwendige Cookies akzeptieren", "reject"],
    ["Weiter ohne Einwilligung", "reject"],
    ["Einstellungen ansehen", "settings"],
    ["Einstellungen oder Ablehnen", "settings"],
    ["Mehr erfahren", "other"],
    ["Speichern", "other"],
];

const english: Case[] = [
    ["Accept all", "accept"],
    ["Accept", "accept"],
    ["Agree", "accept"],
    ["Reject all", "reject"],
    ["Reject", "reject"],
    ["Necessary only", "reject"],
    ["Accept only necessary cookies", "reject"],
    ["Continue without consent", "reject"],
    ["View settings", "settings"],
    ["Settings or reject", "settings"],
    ["Learn more", "other"],
    ["Save", "other"],
];

/** Labels the maintained classifier gets wrong or does not know; our layer decides them. */
const germanGaps: Case[] = [
    ["Nicht akzeptieren", "reject"],
    ["Cookies nicht akzeptieren", "reject"],
    ["Ich stimme nicht zu", "reject"],
    ["Nein danke", "reject"],
    ["Keine akzeptieren", "reject"],
    ["Akzeptieren und weiter zur Website", "accept"],
    ["Alle Dienste akzeptieren", "accept"],
    ["Alle Cookies und Dienste akzeptieren", "accept"],
    ["Tracking akzeptieren", "accept"],
    ["Ja, ich stimme zu", "accept"],
    ["Ja, alle akzeptieren", "accept"],
    ["Auswahl speichern", "other"],
    ["Meine Auswahl speichern", "other"],
    ["Einstellungen speichern", "other"],
    ["Cookie-Einstellungen speichern", "other"],
    ["Datenschutzeinstellungen speichern", "other"],
    ["Präferenzen speichern", "other"],
    ["Auswahl bestätigen", "other"],
    ["Auswahl akzeptieren", "other"],
    ["Ausgewählte Cookies zulassen", "other"],
    ["Alle auswählen", "other"],
    ["Privatsphäre-Einstellungen", "settings"],
    ["Zweck-Einstellungen", "settings"],
    ["Weitere Optionen", "settings"],
    ["Anpassen oder ablehnen", "settings"],
    ["Ablehnen oder Einstellungen", "settings"],
    ["Einstellungen & Ablehnen", "settings"],
    ["Cookies verwalten oder ablehnen", "settings"],
];

const englishGaps: Case[] = [
    ["Customize or decline", "settings"],
    ["Manage or reject", "settings"],
    ["Settings and decline", "settings"],
    ["Save choices", "other"],
    ["Save settings", "other"],
    ["Save preferences", "other"],
    ["Save cookie settings", "other"],
    ["Accept selection", "other"],
];

/** Near misses: a settings word or a joiner is present, but the button is still a plain accept or reject. */
const nearMisses: Case[] = [
    ["Optionale Cookies ablehnen", "reject"],
    ["Reject optional cookies", "reject"],
    ["Ablehnen und weiter", "reject"],
    ["Alle ablehnen und schließen", "reject"],
    ["Alle akzeptieren und weiter", "accept"],
    ["Accept and continue", "accept"],
];

const decorated: Case[] = [
    ["  Ablehnen \n", "reject"],
    ["ALLE ABLEHNEN", "reject"],
    ["Alle akzeptieren", "accept"],
    ["✓ Alle akzeptieren", "accept"],
    ["Alle akzeptieren »", "accept"],
    ["Ablehnen ×", "reject"],
];

const acknowledge: Case[] = [
    ["OK", "other"],
    ["Verstanden", "other"],
    ["Got it", "other"],
    ["Schließen", "other"],
    ["", "other"],
    [" ".repeat(3), "other"],
];

describe("classifyBannerButton", () => {
    it.each(german)("classifies the German label %j as %s", (label, expected) => {
        expect(classifyBannerButton(label)).toBe(expected);
    });

    it.each(english)("classifies the English label %j as %s", (label, expected) => {
        expect(classifyBannerButton(label)).toBe(expected);
    });

    it.each(germanGaps)("fixes the German label %j: %s", (label, expected) => {
        expect(classifyBannerButton(label)).toBe(expected);
    });

    it.each(englishGaps)("fixes the English label %j: %s", (label, expected) => {
        expect(classifyBannerButton(label)).toBe(expected);
    });

    it.each(nearMisses)("keeps %j as %s", (label, expected) => {
        expect(classifyBannerButton(label)).toBe(expected);
    });

    it("does not turn a reject that also saves settings into a settings button", () => {
        expect(classifyBannerButton("Reject all and save settings")).not.toBe("settings");
    });

    it.each(decorated)("ignores decoration around %j", (label, expected) => {
        expect(classifyBannerButton(label)).toBe(expected);
    });

    it.each(acknowledge)("does not take %j for an accept or a reject", (label, expected) => {
        expect(classifyBannerButton(label)).toBe(expected);
    });
});
