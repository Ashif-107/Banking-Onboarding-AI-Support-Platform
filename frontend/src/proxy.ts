// Next.js 16 calls this convention `proxy.ts` (previously `middleware.ts`).
import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

const isCustomerRoute = createRouteMatcher([
  "/dashboard(.*)",
  "/apply(.*)",
  "/kyc(.*)",
  "/notifications(.*)",
  "/profile(.*)",
  "/onboarding(.*)",
]);

const isAgentRoute = createRouteMatcher(["/agent(.*)"]);
const isAdminRoute = createRouteMatcher(["/admin(.*)"]);

export default clerkMiddleware(
  async (auth, req) => {
    if (isCustomerRoute(req) || isAgentRoute(req) || isAdminRoute(req)) {
      await auth.protect();
    }
  },
  {
    clockSkewInMs: 300_000,
  }
);

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
