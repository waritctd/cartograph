import { OrganizationSwitcher, UserButton } from "@clerk/nextjs";
import { ThemeControl } from "./theme-control";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <header className="flex h-9 items-center gap-3 border-b border-border px-3 text-xs">
        <span className="font-semibold">Cartograph</span>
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
      <main className="flex-1 p-3 text-xs">{children}</main>
    </>
  );
}
