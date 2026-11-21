import { clerkMiddleware } from "@clerk/nextjs/server";

// Everything except sign-in/up and the account-free preview is protected here,
// so a signed-out document request is redirected (to
// NEXT_PUBLIC_CLERK_SIGN_IN_URL) before any render.
const isPublic = (path: string) => /^\/(sign-(in|up)|preview)(\/|$)/.test(path);

export default clerkMiddleware(async (auth, req) => {
  if (!isPublic(req.nextUrl.pathname)) await auth.protect();
});

// Only Next's own assets and the one root file are skipped, by exact path.
// An extension-based exclusion would let routes like /repos/vercel/next.js
// bypass auth.protect(). Anything new in public/ is protected until listed here.
export const config = {
  matcher: ["/((?!_next/|favicon\\.ico$).*)", "/(api|trpc)(.*)"],
};
