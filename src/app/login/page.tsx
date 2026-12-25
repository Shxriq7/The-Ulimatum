import type { Metadata } from "next";
import { Suspense } from "react";
import { Answers } from "@/components/brand/answers";
import { Brand, Wordmark } from "@/components/brand/brand";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <Brand className="md:grid md:grid-cols-2">
      <div className="relative h-[34dvh] min-h-52 overflow-hidden bg-primary md:h-auto">
        <Answers className="top-14 md:top-0" />
        <Wordmark className="absolute left-5 top-5 text-white md:left-10 md:top-10" />
      </div>
      <main className="flex flex-1 flex-col px-5 py-8 md:justify-center md:px-14 lg:px-24">
        <div className="w-full max-w-sm">
          <Suspense>
            <LoginForm />
          </Suspense>
        </div>
      </main>
    </Brand>
  );
}
