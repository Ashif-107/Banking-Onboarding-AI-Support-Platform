// src/app/onboarding/page.tsx
import { redirect } from "next/navigation";

export default function OnboardingRedirectPage() {
  redirect("/kyc");
}
