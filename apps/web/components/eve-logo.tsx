import { cn } from "@/lib/utils";

export function EveLogo({ className = "size-7" }: { readonly className?: string }) {
  return (
    <img
      alt="eve logo"
      className={cn("rounded-lg object-cover", className)}
      src="/eve-logo.jpg"
    />
  );
}
