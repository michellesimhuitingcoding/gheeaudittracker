import { withAuth } from "next-auth/middleware";

// Send logged-out visitors to /login. Pages still check on the server.
// Images in public/ (such as logo.png) load without signing in, so the logo
// can show on the login page.
export default withAuth({ pages: { signIn: "/login" } });

export const config = {
  matcher: ["/((?!api/auth|api/cron|login|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp|ico)$).*)"],
};
