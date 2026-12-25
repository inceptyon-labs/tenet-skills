import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { createMiddleware } from "hono/factory";
import { db } from "../db/client";
import { users } from "../db/schema";

export type Env = { Variables: { userId: number } };

export const requireUser = createMiddleware<Env>(async (c, next) => {
  const token = c.req.header("authorization")?.replace(/^Bearer /, "");
  if (!token) return c.json({ error: "unauthorized" }, 401);
  const sessionHash = createHash("sha256").update(token).digest("hex");
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.sessionHash, sessionHash)).limit(1);
  if (!user) return c.json({ error: "unauthorized" }, 401);
  c.set("userId", user.id);
  await next();
});
