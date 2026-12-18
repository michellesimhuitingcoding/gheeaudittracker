import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { recordAudit } from "@/lib/audit";
import { checkCredentials, normaliseEmail } from "@/lib/authenticate";
import { LOCKED_CODE, clearFailedLogins, recordFailedLogin } from "@/lib/login-lock";
import { db } from "@/lib/db";

export const authOptions: NextAuthOptions = {
  session: { strategy: "jwt", maxAge: 8 * 60 * 60 },
  pages: { signIn: "/login" },
  providers: [
    CredentialsProvider({
      name: "Email and password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const result = await checkCredentials(credentials, (email) =>
          db.staff.findUnique({ where: { email } }),
        );
        if (result.ok) {
          await clearFailedLogins(result.staff.id);
          await recordAudit(db, { action: "LOGIN_SUCCEEDED", actorId: result.staff.id, entityType: "Staff", entityId: result.staff.id });
          return result.staff;
        }
        const attempted = typeof credentials?.email === "string" ? normaliseEmail(credentials.email) : "";
        await recordAudit(db, { action: "LOGIN_FAILED", detail: attempted.slice(0, 200) });
        // A locked account is told so; every other failure looks the same.
        if (result.reason === "locked") throw new Error(LOCKED_CODE);
        if (result.staffId && (await recordFailedLogin(result.staffId))) throw new Error(LOCKED_CODE);
        return null;
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.staffId = user.id;
      }
      return token;
    },
    session({ session, token }) {
      session.staffId = token.staffId;
      return session;
    },
  },
};
