import { compare, hash } from "bcryptjs";
import { z } from "zod";

export const DUMMY_PASSWORD_HASH =
  "$2b$12$2QQDROFKjYZTd9dKpf4GI.vz2gu/MXJ6fZPfyigsz7/Bs2/xl68hO";

export const passwordSchema = z
  .string()
  .min(8, "Use at least 8 characters.")
  .max(72, "Use at most 72 characters.")
  .regex(/[a-zA-Z]/, "Include at least one letter.")
  .regex(/[0-9]/, "Include at least one number.");

export function hashPassword(password: string) {
  return hash(password, 12);
}

export function verifyPassword(password: string, passwordHash: string) {
  return compare(password, passwordHash);
}
