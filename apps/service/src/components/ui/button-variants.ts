import { cva } from "class-variance-authority"

import { cn } from "~/lib/utils"

const variants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-sm border border-transparent bg-clip-padding font-label text-label font-semibold tracking-label whitespace-nowrap uppercase transition-[background-color,border-color,color,transform] duration-150 select-none active:scale-[0.97] motion-reduce:active:scale-100 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "btn-cut bg-primary text-primary-foreground [@media(hover:hover)]:hover:bg-[color-mix(in_oklab,var(--color-primary)_86%,var(--color-surface-inverse))]",
        outline:
          "btn-cut btn-cut-line border-input bg-card text-foreground hover:bg-muted aria-expanded:bg-muted",
        secondary:
          "btn-cut bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
        destructive:
          "btn-cut bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:focus-visible:ring-destructive/40",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default:
          "h-12 gap-2 px-6 [--cut-x:9.6px] [--cut-y:14px] has-data-[icon=inline-end]:pr-5 has-data-[icon=inline-start]:pl-5 max-[359px]:h-auto max-[359px]:min-h-12 max-[359px]:py-2 max-[359px]:text-center max-[359px]:whitespace-normal",
        xs: "h-6 gap-1 [--cut-x:4px] [--cut-y:6px] rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-10 gap-2 px-4 [--cut-x:8px] [--cut-y:11.5px] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 max-[359px]:h-auto max-[359px]:min-h-10 max-[359px]:py-1.5 max-[359px]:text-center max-[359px]:whitespace-normal [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-1.5 px-2.5 [--cut-x:7px] [--cut-y:10px] has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        icon: "btn-flat size-11",
        "icon-xs":
          "btn-flat size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "btn-flat size-7 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "btn-flat size-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

/**
 * The button's classes, merged: a variant's border colour replaces the base's `border-transparent`. Without the merge, a
 * link styled as a button (`className={buttonVariants(...)}`) kept both and drew its outline transparent.
 */
export const buttonVariants = (...args: Parameters<typeof variants>): string => cn(variants(...args))
