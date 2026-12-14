// src/app/(customer)/layout.tsx
// Shared layout for all authenticated customer pages

import { UserButton } from "@clerk/nextjs";
import { auth, currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import Link from "next/link";

const navLinks = [
  { href: "/dashboard", label: "Dashboard", icon: "🏠" },
  { href: "/apply", label: "Apply", icon: "📋" },
  { href: "/kyc", label: "KYC", icon: "🪪" },
  { href: "/notifications", label: "Notifications", icon: "🔔" },
  { href: "/support", label: "Support", icon: "💬" },
  { href: "/profile", label: "Profile", icon: "👤" },
];

export default async function CustomerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();
  if (!session.userId) redirect("/sign-in");

  // Automatically sync authenticated Clerk user to PostgreSQL via .NET backend
  try {
    const [user, token] = await Promise.all([currentUser(), session.getToken()]);
    if (user && token) {
      const apiUrl = process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";
      await fetch(`${apiUrl}/api/users/sync`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          clerkUserId: user.id,
          email: user.emailAddresses[0]?.emailAddress || "",
          phone: user.phoneNumbers[0]?.phoneNumber || null,
        }),
      });
    }
  } catch {
    // Ignore if backend is offline during standalone frontend preview
  }

  return (
    <div className="customer-shell min-h-screen bg-[#f5f0e6] text-black flex">
      {/* Sidebar */}
      <aside className="w-60 bg-[#b7f34a] border-r-2 border-black flex flex-col py-6 px-4 fixed h-full">
        {/* Logo */}
        <div className="flex items-center gap-3 px-2 mb-8">
          <div className="w-10 h-10 bg-[#ff8b71] border-2 border-black flex items-center justify-center shadow-[3px_3px_0_#000]">
            <span className="text-black font-black text-xs">INC</span>
          </div>
          <span className="font-black uppercase tracking-[-0.06em] text-black text-lg">INC Bank.</span>
        </div>

        {/* Nav Links */}
        <nav className="flex-1 space-y-1">
          {navLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="flex items-center gap-3 px-3 py-2.5 border-2 border-transparent text-black hover:border-black hover:bg-white hover:shadow-[3px_3px_0_#000] transition-all text-sm font-bold group"
            >
              <span className="text-base">{link.icon}</span>
              {link.label}
            </Link>
          ))}
        </nav>

        {/* User Button */}
        <div className="border-t-2 border-black pt-4 px-2">
          <UserButton
            appearance={{
              elements: {
                userButtonBox: "flex items-center gap-3",
                userButtonOuterIdentifier: "text-sm font-bold text-black",
              },
            }}
            showName
          />
        </div>
      </aside>

      {/* Main Content */}
      <main className="customer-app ml-60 min-w-0 flex-1 bg-[#f5f0e6] p-5 sm:p-8">{children}</main>
    </div>
  );
}
