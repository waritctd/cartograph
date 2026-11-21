import { SignUp } from "@clerk/nextjs";
import { Suspense } from "react";

export default function SignUpPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-4">
      <p className="text-sm font-semibold tracking-tight">Cartograph</p>
      <Suspense>
        <SignUp />
      </Suspense>
    </div>
  );
}
