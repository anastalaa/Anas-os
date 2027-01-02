import { NextResponse, type NextRequest } from "next/server";
import { updateSupabaseSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  // Cloudflare backend mode (slice C5a): auth is the API session token,
  // guarded client-side per page and server-side per API route. The
  // Supabase session middleware only runs in legacy Supabase mode.
  if (process.env.NEXT_PUBLIC_OPERAVIA_API_URL) {
    return NextResponse.next({ request });
  }
  return updateSupabaseSession(request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).* )".replace(" ", ""),
  ],
};
