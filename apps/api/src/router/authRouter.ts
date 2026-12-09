import {z} from "zod";

import {protectedProcedure, publicProcedure, router} from "../trpc.js";
import {authService, getGoogleClientId, invalidateSession, linkGoogle, loginWithGoogle, register} from "../services/authService.js";
import type {Response} from "express";
import {TRPCError} from "@trpc/server";
import {getCollection} from "../db/mongo.js";
import {FrontendUserDataSchema, Session, SessionSchema} from "@mtgit/shared";
import {User} from "../dbTypes.js";

export const SESSION_COOKIE_NAME = "mtgit_session";

function setSessionCookie(res: Response, session: {sessionId: string, expiresAt: Date}) {
  res.cookie(SESSION_COOKIE_NAME, session.sessionId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    expires: session.expiresAt,
    path: "/"
  });
}

export const authRouter = router({
  /**
   * Public sign-in settings for the frontend: the Google client id, null when Google sign-in is off.
   */
  config: publicProcedure.query(() => ({
    googleClientId: getGoogleClientId()
  })),

  /**
   * Signs in (registering on first use) with the ID token of Google's sign-in button.
   * Sets cookies as per login.
   */
  loginWithGoogle: publicProcedure
    .input(z.object({credential: z.string().min(1)}))
    .mutation(async ({input, ctx}) => {
      const session = await loginWithGoogle(input.credential);
      setSessionCookie(ctx.res, session);
      return session;
    }),

  /**
   * Only sets cookies. Use /me endpoint for user info.
   */
  login: publicProcedure
    .input(
      z.object({
        username: z.string(),
        password: z.string()
      })
    )
    .mutation(async ({input, ctx}) => {
      const session = await authService(
        input.username,
        input.password
      );

      setSessionCookie(ctx.res, session);

      return session;
    }),

  /**
   * Registers a new User.
   * Also sets cookies as per login.
   */
  register: publicProcedure
    .input(
      z.object({
        username: z.string().min(3),
        password: z.string().min(6)
      })
    )
    .mutation(async ({input, ctx}) => {
      const session = await register(
        input.username,
        input.password
      );

      setSessionCookie(ctx.res, session);

      return session;
    }),

  /**
   * @returns the current session info in {@link FrontendUserDataSchema} based on the cookies sent.
   * @throws TRPCError if session is invalid or expired.
   */
  me: publicProcedure.query(async ({ctx}) => {
    const sessionId = ctx.req.cookies?.[SESSION_COOKIE_NAME];

    if (!sessionId) {
      return null;
    }

    const sessionsCollection = getCollection<Session>("sessions");
    const rawSession = await sessionsCollection.findOne({
      _id: sessionId,
      validity_ends: {$gt: new Date()}
    });

    if (!rawSession) {
      throw new TRPCError({
        code: "UNAUTHORIZED",
        message: "Session not found or expired."
      });
    }

    const session = SessionSchema.parse(rawSession);

    const userCollection = getCollection<User>("users");

    // todo handle deleted users
    const userRaw = await userCollection.findOne({_id: session.user_id});
    return {
      ...FrontendUserDataSchema.parse(userRaw),
      googleLinked: typeof userRaw?.google_sub === "string"
    };
  }),

  /**
   * Links a Google account to the logged-in user, who can then also sign in with it.
   */
  linkGoogle: protectedProcedure
    .input(z.object({credential: z.string().min(1)}))
    .mutation(async ({input, ctx}) => {
      await linkGoogle(ctx.user._id, input.credential);
      return {success: true};
    }),

  /**
   * Only clears cookies. Use /me endpoint for session info.
   */
  logout: protectedProcedure
    .mutation(async ({ctx}) => {
      await invalidateSession(ctx.session._id);

      ctx.res.clearCookie(SESSION_COOKIE_NAME, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/"
      });

      return {success: true};
    })
});