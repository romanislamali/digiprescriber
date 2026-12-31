import { SetMetadata } from '@nestjs/common';

export type RouteAccess = 'public' | 'signed-in';
export const ROUTE_ACCESS = 'digi:route-access';

/** Reachable by anyone, without a session. */
export const Public = () => SetMetadata(ROUTE_ACCESS, 'public' satisfies RouteAccess);

/** Needs a valid session. Tenant permissions are checked separately, by TenantDatabase.run. */
export const SignedIn = () => SetMetadata(ROUTE_ACCESS, 'signed-in' satisfies RouteAccess);
