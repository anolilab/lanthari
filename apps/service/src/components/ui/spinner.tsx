import { cn } from "~/lib/utils"

// One lit square per quarter of the turn, clockwise: top left, top right, bottom right, bottom left.
const CELL =
  "size-1.5 bg-current opacity-20 [animation:spinner-hop_1.2s_steps(1)_infinite] motion-reduce:animate-none motion-reduce:opacity-100"
const DELAYS = ["", "[animation-delay:0.3s]", "[animation-delay:0.9s]", "[animation-delay:0.6s]"]

/**
 * Four small squares, the shape of the app's marks, with one lit at a time that hops around the corners, for something that takes a while.
 * It is decorative: the words next to it say what is happening. With reduced motion nothing hops, the whole mark pulses. The keyframes live
 * in `styles/lanthari-theme.css`.
 */
function Spinner({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      aria-hidden="true"
      data-slot="spinner"
      className={cn("inline-grid shrink-0 grid-cols-[repeat(2,0.375rem)] gap-0.5 motion-reduce:animate-pulse", className)}
      {...props}
    >
      {DELAYS.map((delay) => (
        <i className={cn(CELL, delay)} key={delay} />
      ))}
    </span>
  )
}

export { Spinner }
