import type { Prisma } from "@prisma/client";

/**
 * The single gate between a draft extraction and what an institution reads.
 * Every institution-side book query spreads this into its `where`.
 */
export function publishedBookWhere(): Prisma.BookWhereInput {
    return { status: "PUBLISHED", isActive: true };
}
