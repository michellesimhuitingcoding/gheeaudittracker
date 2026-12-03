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
      setError("Email or password is incorrect.");
      return;
    }
    router.replace("/");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm text-navy">
        Email
        <input
          name="email"
          type="email"
          autoComplete="email"
          required
          className="rounded border border-line px-3 py-2 text-navy focus:border-cobalt focus:outline-none"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm text-navy">
        Password
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className="rounded border border-line px-3 py-2 text-navy focus:border-cobalt focus:outline-none"
        />
      </label>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="rounded bg-cobalt px-3 py-2 text-sm font-medium text-white hover:bg-navy disabled:opacity-50"
      >
        {pending ? "Signing in…" : "Sign In"}
      </button>
      <Link href="/login/forgot-password" className="text-center text-sm text-cobalt underline">
        Forgot password?
      </Link>
    </form>
  );
}
