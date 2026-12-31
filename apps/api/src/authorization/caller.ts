/** Who is signed in, whichever way they authenticated. Built only from a validated session. */
export interface Principal {
  userId: string;
  sessionId: string;
  /** The session's selected workspace. Membership is still checked on every use. */
  activeTenantId: string | null;
}

/** A principal together with the request they are making. */
export interface Caller {
  principal: Principal;
  requestId: string;
  ip: string | null;
}
