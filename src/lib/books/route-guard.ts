import type { Session } from "next-auth";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { PERMISSIONS } from "@/lib/permissions";
import { getBooksEnabled } from "@/lib/platform-settings";
import { canMaster } from "@/lib/session";

function sameOrigin(request: Request) {
    const site = request.headers.get("sec-fetch-site");
    if (site && site !== "same-origin" && site !== "none") return false;

    const origin = request.headers.get("origin");
    if (!origin) return true;

    try {
        const given = new URL(origin).host;
        const host = request.headers.get("host");
        if (host && given === host) return true;
        const configured = process.env.APP_URL;
        return Boolean(configured && new URL(configured).host === given);
    } catch {
        return false;
    }
}

/**
 * The middleware matcher skips `/api`, so every Books route proves its own
 * caller: same-origin, signed in, and allowed to manage books.
 */
export async function bookAdminRequest(
    request: Request,
): Promise<
    | { ok: true; session: Session }
    | { ok: false; response: NextResponse }
> {
    if (!sameOrigin(request)) {
        return {
            ok: false,
            response: NextResponse.json(
                { error: "That request came from another site." },
                { status: 403 },
            ),
        };
    }

    const session = await auth();
    if (!session?.user?.id) {
        return {
            ok: false,
            response: NextResponse.json(
                { error: "Sign in again to continue." },
                { status: 401 },
            ),
        };
    }
    if (!canMaster(session, PERMISSIONS.bookManage)) {
        return {
            ok: false,
            response: NextResponse.json(
                { error: "You cannot manage textbooks." },
                { status: 403 },
            ),
        };
    }
    if (!(await getBooksEnabled())) {
        return {
            ok: false,
            response: NextResponse.json(
                { error: "Textbooks are turned off." },
                { status: 404 },
            ),
        };
    }

    return { ok: true, session };
}
