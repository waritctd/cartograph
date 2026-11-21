import { OrganizationSwitcher, UserButton } from "@clerk/nextjs";
import { ThemeControl } from "./theme-control";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <header className="flex h-10 shrink-0 items-center gap-3 border-b border-border bg-surface px-3 text-xs">
        <span className="font-semibold tracking-tight">Cartograph</span>
        <span aria-hidden="true" className="h-4 w-px bg-border" />
        <OrganizationSwitcher
          hidePersonal
          afterSelectOrganizationUrl="/"
          afterCreateOrganizationUrl="/"
          afterLeaveOrganizationUrl="/"
        />
        <div className="ml-auto flex items-center gap-3">
          <ThemeControl />
          <UserButton />
        </div>
      </header>
      <main className="min-w-0 flex-1 text-xs">{children}</main>
    </>
  );
}
