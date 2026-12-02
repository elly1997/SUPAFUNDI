import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/types/database";
import { isAuthPublicPath } from "@/lib/auth/paths";
import { getPublicSupabaseEnv } from "@/lib/env/public";
import { logger } from "@/lib/logger";

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  let response = NextResponse.next({ request });

  if (pathname.startsWith("/api")) {
    return response;
  }

  const env = getPublicSupabaseEnv();
  if (!env.ok) {
    return response;
  }

  const supabase = createServerClient<Database>(
    env.data.supabaseUrl,
    env.data.supabaseAnonKey,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => {
            request.cookies.set(name, value);
          });
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, options);
          });
        },
      },
    }
  );

  let user: { id: string } | null = null;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (!error && data.user) {
      user = data.user;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.service("middleware: auth refresh failed", {
      path: pathname,
      message: msg,
    });
  }

  const isPublic = isAuthPublicPath(pathname);

  if (!user) {
    if (!isPublic) {
      const login = new URL("/login", request.url);
      login.searchParams.set("next", pathname);
      return NextResponse.redirect(login);
    }
    return response;
  }

  let hasOrganization = false;
  let role: string | null = null;
  let mustChangeCredentials = false;
  let canAdjust = false;
  let canDownloadBackups = false;
  try {
    const { data: profile, error } = await supabase
      .from("profiles")
      .select(
        "organization_id, role, must_change_credentials, can_adjust, can_download_backups"
      )
      .eq("id", user.id)
      .maybeSingle();
    if (error) {
      const fallback = await supabase
        .from("profiles")
        .select("organization_id")
        .eq("id", user.id)
        .maybeSingle();
      hasOrganization = Boolean(fallback.data?.organization_id);
    } else {
      hasOrganization = Boolean(profile?.organization_id);
      role = profile?.role ?? null;
      mustChangeCredentials = Boolean(profile?.must_change_credentials);
      canAdjust = Boolean(profile?.can_adjust);
      canDownloadBackups = Boolean(profile?.can_download_backups);
    }
  } catch (err) {
    logger.service("middleware: profile lookup failed", {
      path: pathname,
      message: err instanceof Error ? err.message : String(err),
    });
  }

  if (!hasOrganization && pathname !== "/setup") {
    return NextResponse.redirect(new URL("/setup", request.url));
  }

  if (
    mustChangeCredentials &&
    !pathname.startsWith("/activate") &&
    !pathname.startsWith("/join") &&
    !pathname.startsWith("/auth")
  ) {
    return NextResponse.redirect(new URL("/activate", request.url));
  }

  if (role === "cashier" && hasOrganization && !mustChangeCredentials) {
    const allowed =
      pathname === "/" ||
      pathname.startsWith("/pos") ||
      pathname.startsWith("/sales") ||
      (canAdjust && pathname.startsWith("/inventory/stock"));
    if (!allowed && !isPublic) {
      return NextResponse.redirect(new URL("/pos", request.url));
    }
  }

  if (role === "manager" && pathname.startsWith("/settings/users")) {
    return NextResponse.redirect(new URL("/settings/general", request.url));
  }
  if (
    role === "manager" &&
    !canDownloadBackups &&
    pathname.startsWith("/settings/data")
  ) {
    return NextResponse.redirect(new URL("/settings/general", request.url));
  }

  // Signed-in staff leave public auth pages, except the invite setup screens.
  if (
    hasOrganization &&
    isPublic &&
    !mustChangeCredentials &&
    pathname !== "/set-password" &&
    !pathname.startsWith("/join")
  ) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
