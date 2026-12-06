import { cn } from "cn";
import { supportUrl } from "../../shared/support";

/** Shown with an API error so that a user who cannot recover knows where to report it. */
export function SupportContact({ className }: { className?: string }) {
  return (
    <span className={cn("text-sm text-muted-foreground", className)}>
      解決しない場合は{" "}
      <a
        href={supportUrl}
        target="_blank"
        rel="noreferrer"
        className="underline underline-offset-3 hover:text-foreground"
      >
        GitHub Issues
      </a>{" "}
      でお知らせください。
    </span>
  );
}
