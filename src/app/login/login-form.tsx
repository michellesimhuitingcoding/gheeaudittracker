"use client";

import Link from "next/link";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

export function LoginForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    const form = new FormData(event.currentTarget);
    const result = await signIn("credentials", {
      email: form.get("email"),
      password: form.get("password"),
      redirect: false,
    });
    setPending(false);
    if (!result || result.error) {
      setError(result?.error === "ACCOUNT_LOCKED" ? "This account is locked. Ask the Master Admin to unlock it." : "Email or password is incorrect.");
      return;
    }
    router.replace("/");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5">
      <label className="flex flex-col gap-1.5 text-sm font-medium text-navy">
        Email
        <input
          name="email"
          type="email"
          autoComplete="email"
          required
          className="rounded-md border border-line bg-white px-3.5 py-2.5 text-base text-navy focus:border-cobalt focus:ring-2 focus:ring-cobalt/20 focus:outline-none"
        />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-navy">
        Password
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className="rounded-md border border-line bg-white px-3.5 py-2.5 text-base text-navy focus:border-cobalt focus:ring-2 focus:ring-cobalt/20 focus:outline-none"
        />
      </label>
      {error && (
        <p role="alert" className="rounded-md border border-navy bg-navy px-3 py-2 text-sm font-medium text-gold">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="mt-2 rounded-md bg-cobalt px-4 py-3 text-base font-semibold text-white shadow-sm hover:bg-navy disabled:opacity-50"
      >
        {pending ? "Signing in…" : "Sign In"}
      </button>
      <Link href="/login/forgot-password" className="text-center text-sm text-cobalt underline">
        Forgot password?
      </Link>
    </form>
  );
}
