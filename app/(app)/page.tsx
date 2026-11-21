import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";

// orgId comes from the session token, so no Clerk API call and it is in the
// server HTML. The org name isn't in the token and isn't fetched.
async function CurrentOrg() {
  const { orgId } = await auth();
  return (
    <>
      org <code className="font-mono">{orgId ?? "no organization"}</code>
    </>
  );
}

export default function Home() {
  return (
    <p className="text-muted">
      <Suspense fallback={null}>
        <CurrentOrg />
      </Suspense>
    </p>
  );
}
