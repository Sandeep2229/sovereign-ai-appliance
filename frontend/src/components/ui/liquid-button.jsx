import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva } from "class-variance-authority"
import { motion } from "framer-motion"
import { cn } from "@/lib/utils"

const liquidButtonVariants = cva(
  "relative inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full font-display font-semibold tracking-tight isolate overflow-hidden disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 shrink-0 outline-none focus-visible:ring-2 focus-visible:ring-cobalt/60",
  {
    variants: {
      size: {
        default: "h-11 px-6 text-sm",
        lg: "h-12 px-8 text-base",
      },
    },
    defaultVariants: {
      size: "lg",
    },
  }
)

const LiquidButton = React.forwardRef(
  ({ className, size, asChild = false, children, ...props }, ref) => {
    const Comp = asChild ? Slot : motion.button
    const motionProps = asChild
      ? {}
      : {
          whileHover: { scale: 1.04, rotateX: -6, y: -2 },
          whileTap: { scale: 0.96, rotateX: 0, y: 0 },
          transition: { type: "spring", stiffness: 400, damping: 17 },
          style: { transformPerspective: 600 },
        }

    return (
      <Comp
        ref={ref}
        className={cn(
          liquidButtonVariants({ size, className }),
          "bg-gradient-to-b from-[#7fa0ff] via-[#5478f0] to-[#3556d9]",
          "shadow-[0_10px_24px_-4px_rgba(53,86,217,0.65),inset_0_1.5px_0_rgba(255,255,255,0.65),inset_0_-3px_6px_rgba(0,0,0,0.2)]"
        )}
        {...motionProps}
        {...props}
      >
        <div className="absolute inset-x-1.5 top-1 h-[45%] rounded-full bg-gradient-to-b from-white/60 to-transparent pointer-events-none" />
        <div className="absolute inset-x-3 bottom-0.5 h-px bg-white/20 pointer-events-none" />
        <span className="relative z-10 flex items-center gap-2 text-white">
          {children}
        </span>
      </Comp>
    )
  }
)
LiquidButton.displayName = "LiquidButton"

export { LiquidButton }
