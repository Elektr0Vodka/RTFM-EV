import { Toaster as Sonner, toast } from 'sonner';

type ToasterProps = React.ComponentProps<typeof Sonner>;

// sonner injects its own CSS outside any cascade layer, so a plain Tailwind
// utility (in @layer utilities) always loses to it. Where sonner reads a colour
// variable, point it at the theme's token; elsewhere the utility needs `!`.
const themeColors = {
  '--normal-bg': 'hsl(var(--card))',
  '--normal-bg-hover': 'hsl(var(--muted))',
  '--normal-border': 'hsl(var(--border))',
  '--normal-border-hover': 'hsl(var(--border))',
  '--normal-text': 'hsl(var(--foreground))',
} as React.CSSProperties;

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="dark"
      className="toaster group"
      style={themeColors}
      toastOptions={{
        classNames: {
          // The outline is the keyboard focus mark: `shadow-lg!` beats sonner's own
          // focus-visible shadow.
          toast:
            'group toast group-[.toaster]:shadow-lg! focus-visible:outline-2! focus-visible:outline-solid! focus-visible:outline-ring! focus-visible:outline-offset-2!',
          // Not on error toasts: an `!` here could beat their description colour.
          description: 'group-[.toast:not([data-type=error])]:text-muted-foreground!',
          actionButton: 'group-[.toast]:bg-primary! group-[.toast]:text-primary-foreground!',
          cancelButton: 'group-[.toast]:bg-muted! group-[.toast]:text-muted-foreground!',
          // Error toasts follow the theme's --toast-error tokens. The variables are
          // for the close button, which takes them from its toast.
          error:
            'group-[.toaster]:bg-toast-error! group-[.toaster]:text-toast-error-foreground! group-[.toaster]:border-toast-error-border! **:data-description:text-toast-error-foreground! [--normal-bg:hsl(var(--toast-error))] [--normal-bg-hover:hsl(var(--toast-error))] [--normal-border:hsl(var(--toast-error-border))] [--normal-border-hover:hsl(var(--toast-error-foreground))] [--normal-text:hsl(var(--toast-error-foreground))]',
        },
      }}
      closeButton
      {...props}
    />
  );
};

export { Toaster, toast };
