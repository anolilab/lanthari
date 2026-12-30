import { Children, Fragment, isValidElement } from "react";
import type { ComponentProps, ReactNode } from "react";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "~/components/ui/select";

/** Base UI reads an empty value as "nothing chosen" and shows no label, so the empty option travels under this stand-in. */
const EMPTY = "__empty__";

const toItem = (value: string): string => (value === "" ? EMPTY : value);
const fromItem = (value: string): string => (value === EMPTY ? "" : value);

interface Choice {
    disabled: boolean;
    label: ReactNode;
    value: string;
}

/** The `<option>` elements among the children, in order; a fragment of them counts as its contents. */
const choicesOf = (children: ReactNode): Choice[] =>
    Children.toArray(children).flatMap((child): Choice[] => {
        if (!isValidElement<ComponentProps<"option">>(child)) {
            return [];
        }

        if (child.type === Fragment) {
            return choicesOf(child.props.children);
        }

        if (child.type !== "option") {
            return [];
        }

        return [{ disabled: child.props.disabled === true, label: child.props.children, value: String(child.props.value ?? "") }];
    });

/**
 * The app's dropdown: the shadcn `Select`, fed by `<option>` children so a list reads like the markup it replaced. Base UI shows
 * the label of the chosen item only when it knows the items up front, which is why they are collected here.
 */
export const OptionSelect = <Value extends string = string>({
    children,
    className,
    disabled,
    id,
    onValueChange,
    size,
    value,
    ...aria
}: {
    "aria-describedby"?: string;
    "aria-label"?: string;
    children: ReactNode;
    className?: string;
    disabled?: boolean;
    id?: string;
    /** Called with one of the `<option>` values, so a caller whose options are a union gets that union. */
    onValueChange: (value: Value) => void;
    size?: "default" | "sm";
    value: Value;
}): ReactNode => {
    const choices = choicesOf(children);

    return (
        <Select
            disabled={disabled}
            items={choices.map(({ label, value: itemValue }) => ({ label, value: toItem(itemValue) }))}
            onValueChange={(next) => {
                if (next !== null) {
                    onValueChange(fromItem(next) as Value);
                }
            }}
            value={toItem(value)}
        >
            <SelectTrigger className={className} id={id} size={size} {...aria}>
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                {choices.map((choice) => (
                    <SelectItem disabled={choice.disabled} key={choice.value} value={toItem(choice.value)}>
                        {choice.label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
};
