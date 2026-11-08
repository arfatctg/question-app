import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

const AUTH_ENTRY_PAGES = new Set([
  "/login",
  "/forgot-password",
  "/reset-password",
]);

const PUBLIC_PAGES = new Set([
  ...AUTH_ENTRY_PAGES,
  "/accept-invite",
  "/no-access",
]);

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // NextAuth prefixes the session cookie with `__Secure-` over https. getToken
  // otherwise assumes the unprefixed name and returns null for a valid session,
  // bouncing a signed-in user back to /login.
  const secureCookie = request.cookies
    .getAll()
    .some(({ name }) => name.startsWith("__Secure-authjs.session-token"));

  const token = await getToken({
    req: request,
    secret: process.env.AUTH_SECRET,
    secureCookie,
  });
  const isPlatformAdmin = Boolean(token?.isPlatformAdmin);
  const landing = isPlatformAdmin ? "/master" : "/home";

  if (pathname === "/") {
    return NextResponse.redirect(
      new URL(token ? landing : "/login", request.url),
    );
  }

  if (AUTH_ENTRY_PAGES.has(pathname) && token) {
    return NextResponse.redirect(new URL(landing, request.url));
  }

  // Print previews carry a signed token that the page verifies itself; the
  // PDF worker has no session cookie to present.
  const isTokenPreview =
    /^\/papers\/[^/]+\/preview$/.test(pathname) && request.nextUrl.searchParams.has("t");

  if (!token && !PUBLIC_PAGES.has(pathname) && !isTokenPreview) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("callbackUrl", `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
