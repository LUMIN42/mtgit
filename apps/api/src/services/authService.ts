import {getCollection} from "../db/mongo.js";
import type {Session, User} from "../dbTypes.js";
import {UserSchema} from "../dbTypes.js";

import {randomUUID} from "node:crypto";
import argon2 from "argon2";
import {TRPCError} from "@trpc/server";
import {OAuth2Client, type TokenPayload} from "google-auth-library";

export const hashPassword = (password: string) =>
  argon2.hash(password);

export const verifyPassword = (password: string, hash: string) =>
  argon2.verify(hash, password);

/**
 * You need to check whether the user is real before calling this.
 */
async function createSession(userId: string) {
  const sessionsCollection = getCollection<Session>("sessions");

  const validityEnds = new Date(
    Date.now() + 1000 * 3600 * 24 * 14 // 14 days
  );

  const sessionId = randomUUID();

  await sessionsCollection.insertOne({
    _id: sessionId,
    user_id: userId,
    validity_ends: validityEnds
  });

  return {
    sessionId,
    expiresAt: validityEnds
  };
}

export async function authService(username: string, password: string) {
  const userCollection = getCollection<User>("users");

  const rawUser = await userCollection.findOne({username});

  if (!rawUser) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Invalid credentials"
    });
  }

  const user = UserSchema.parse(rawUser);

  // Google-only users have no password
  const correctPassword = user.password_hash !== undefined && await verifyPassword(
    password,
    user.password_hash
  );

  if (!correctPassword) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Invalid credentials"
    });
  }

  const session = await createSession(user._id);

  return {
    userId: user._id,
    username: user.username,
    ...session
  };
}

/**
 * Fires after registration form submit.
 * Edits DB directly.
 *
 * @returns session info
 */
export async function register(username: string, password: string) {
  const userCollection = getCollection<User>("users");

  const existingUser = await userCollection.findOne({username});

  if (existingUser) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "Username already exists"
    });
  }

  const password_hash = await hashPassword(password);
  const userId = randomUUID();

  const newUser: User = {
    _id: userId,
    username,
    password_hash
  };

  await userCollection.insertOne(newUser);

  const session = await createSession(userId);

  return {
    userId,
    username,
    ...session
  };
}

/**
 * @returns the OAuth client id of the Google sign-in, or null when Google sign-in is not configured.
 */
export function getGoogleClientId(): string | null {
  return process.env.GOOGLE_CLIENT_ID || null;
}

let googleClient: OAuth2Client | null = null;
let googleSubIndexReady: Promise<string> | null = null;

/**
 * @returns a username derived from the email's local part that no user has yet ("name", "name-2", "name-3", ...).
 */
async function freeUsernameFrom(email: string | undefined, fallback: string): Promise<string> {
  const userCollection = getCollection<User>("users");
  const local = (email?.split("@")[0] ?? "").replace(/[^a-zA-Z0-9._-]/g, "");
  const base = local.length >= 3 ? local : fallback;

  for (let i = 1; ; i++) {
    const candidate = i === 1 ? base : `${base}-${i}`;

    if (!await userCollection.findOne({username: candidate})) {
      return candidate;
    }
  }
}

/**
 * Checks a Google ID token (signature, issuer, audience, expiry) and makes sure
 * the unique index on users.google_sub exists.
 *
 * @returns the token's claims
 * @throws TRPCError if Google sign-in is not configured or the token is invalid
 */
async function verifyGoogleCredential(credential: string): Promise<TokenPayload & {sub: string}> {
  const clientId = getGoogleClientId();

  if (!clientId) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Google sign-in is not configured"
    });
  }

  googleClient ??= new OAuth2Client(clientId);

  let payload: TokenPayload | undefined;

  try {
    const ticket = await googleClient.verifyIdToken({idToken: credential, audience: clientId});
    payload = ticket.getPayload();
  }
  catch {
    payload = undefined;
  }

  if (!payload?.sub) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Invalid Google credential"
    });
  }

  googleSubIndexReady ??= getCollection<User>("users").createIndex(
    {google_sub: 1},
    {unique: true, partialFilterExpression: {google_sub: {$type: "string"}}}
  ).catch((error: unknown) => {
    googleSubIndexReady = null;
    throw error;
  });
  await googleSubIndexReady;

  return {...payload, sub: payload.sub};
}

/**
 * Signs in with a Google ID token (the credential of Google's sign-in button).
 * Users are matched on Google's account id only, never on email,
 * so an existing password account with the same name or email is never taken over.
 * Creates the user on first sign-in.
 *
 * @returns session info, as {@link authService}
 */
export async function loginWithGoogle(credential: string) {
  const payload = await verifyGoogleCredential(credential);
  const userCollection = getCollection<User>("users");

  const existingUser = await userCollection.findOne({google_sub: payload.sub});

  if (existingUser) {
    const user = UserSchema.parse(existingUser);
    const session = await createSession(user._id);

    return {
      userId: user._id,
      username: user.username,
      ...session
    };
  }

  const userId = randomUUID();
  const newUser: User = {
    _id: userId,
    username: await freeUsernameFrom(payload.email, "player"),
    google_sub: payload.sub,
    ...(payload.email ? {email: payload.email} : {})
  };

  await userCollection.insertOne(newUser);

  const session = await createSession(userId);

  return {
    userId,
    username: newUser.username,
    ...session
  };
}

/**
 * Lets an existing (e.g. password) user also sign in with Google from now on.
 * The caller must already be authenticated as userId.
 *
 * @throws TRPCError CONFLICT if the Google account already belongs to some user, or this user already has one linked
 */
export async function linkGoogle(userId: string, credential: string) {
  const payload = await verifyGoogleCredential(credential);
  const userCollection = getCollection<User>("users");

  const owner = await userCollection.findOne({google_sub: payload.sub});

  if (owner) {
    throw new TRPCError({
      code: "CONFLICT",
      message: owner._id === userId
        ? "This Google account is already linked to your account"
        : "This Google account already belongs to another user"
    });
  }

  const result = await userCollection.updateOne(
    {_id: userId, google_sub: {$exists: false}},
    {$set: {google_sub: payload.sub, ...(payload.email ? {email: payload.email} : {})}}
  );

  if (result.matchedCount === 0) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "Your account already has a Google account linked"
    });
  }
}

/**
 * Invalidates one DB entry. Does not unset cookies.
 */
export async function invalidateSession(sessionId: string) {
  const sessionsCollection = getCollection<Session>("sessions");
  await sessionsCollection.deleteOne({_id: sessionId});
}