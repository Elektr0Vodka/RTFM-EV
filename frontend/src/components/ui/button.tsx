import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center whitespace-nowrap rounded-md ring-offset-background transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/90',
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
        outline: 'border border-input bg-background hover:bg-accent hover:text-accent-foreground',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        ghost: 'hover:bg-accent hover:text-accent-foreground',
        /** A text link: primary colour, underline on hover. Pair with size="inline". */
        link: 'text-primary hover:underline',
      },
      size: {
        default: 'h-10 px-4 py-2 text-sm font-medium',
        sm: 'h-9 rounded-md px-3 text-sm font-medium',
        /** Dense toolbars and table rows: 28px, 12px text. */
        xs: 'h-7 rounded-md px-2 text-xs font-medium',
        /** Compact text action in a pane or table row: 24px, 12px text, normal weight. */
        '2xs': 'h-6 rounded px-2 text-xs',
        /** Text inside a sentence or a table cell: no height or padding, the
         *  surrounding font size and weight. Used with variant="link". */
        inline: 'h-auto whitespace-normal rounded-sm p-0',
        lg: 'h-11 rounded-md px-8 text-sm font-medium',
        icon: 'h-10 w-10 text-sm font-medium',
        /** Small icon-only button: 24px square, for a 14-16px icon. */
        'icon-sm': 'h-6 w-6 rounded text-sm font-medium',
        /** Smallest icon-only button: 20px square, for a 12-16px icon in a dense row. */
        'icon-xs': 'h-5 w-5 rounded text-sm font-medium',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        data-slot="button"
        data-variant={variant ?? 'default'}
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';

export { Button, buttonVariants };
