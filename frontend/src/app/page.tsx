import { Suspense } from "react";
import Link from "next/link";
import { auth } from "@clerk/nextjs/server";

async function NavAuthLinks() {
  const { userId } = await auth();

  if (!userId) {
    return (
      <>
        <Link href="/sign-in" className="border-2 border-black bg-white px-4 py-2 text-sm font-bold shadow-[3px_3px_0_#000] transition hover:translate-x-0.5 hover:translate-y-0.5 hover:shadow-[1px_1px_0_#000]">
          Sign in
        </Link>
        <Link href="/sign-up" className="border-2 border-black bg-[#b7f34a] px-4 py-2 text-sm font-black shadow-[3px_3px_0_#000] transition hover:translate-x-0.5 hover:translate-y-0.5 hover:shadow-[1px_1px_0_#000]">
          Open an account ↗
        </Link>
      </>
    );
  }

  return (
    <Link href="/dashboard" className="border-2 border-black bg-[#b7f34a] px-4 py-2 text-sm font-black shadow-[3px_3px_0_#000] transition hover:translate-x-0.5 hover:translate-y-0.5 hover:shadow-[1px_1px_0_#000]">
      Go to dashboard ↗
    </Link>
  );
}

const services = [
  { number: "01", title: "EVERYDAY BANKING", copy: "Your money, organized for actual life. Simple tools to see what’s coming in and going out.", color: "bg-[#b7f34a]", mark: "↗" },
  { number: "02", title: "BORROW WITH CLARITY", copy: "Explore credit and lending options with the details easy to find and understand.", color: "bg-[#ff8b71]", mark: "＋" },
  { number: "03", title: "SAVE FOR WHAT’S NEXT", copy: "Make room for your plans with savings and fixed deposit options in one place.", color: "bg-[#8bd9ff]", mark: "✳" },
];

export default function LandingPage() {
  return (
    <main className="min-h-screen overflow-hidden bg-[#f5f0e6] text-[#111] selection:bg-[#b7f34a]">
      <header className="mx-auto flex max-w-7xl items-center justify-between border-x-2 border-black px-5 py-4 sm:px-8">
        <Link href="/" aria-label="INC Bank home" className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center border-2 border-black bg-[#ff8b71] text-xs font-black shadow-[3px_3px_0_#000]">INC</span>
          <span className="text-lg font-black uppercase tracking-[-0.06em]">INC Bank<span className="text-[#2453ff]">.</span></span>
        </Link>
        <nav aria-label="Main navigation" className="hidden items-center gap-7 text-xs font-black uppercase tracking-wide md:flex">
          <Link href="/apply" className="decoration-2 underline-offset-4 hover:underline">Personal</Link>
          <Link href="/apply" className="decoration-2 underline-offset-4 hover:underline">Products</Link>
          <a href="#about" className="decoration-2 underline-offset-4 hover:underline">About us</a>
        </nav>
        <div className="flex items-center gap-2 sm:gap-3">
          <Suspense fallback={<Link href="/sign-in" className="border-2 border-black bg-white px-4 py-2 text-sm font-bold">Sign in</Link>}>
            <NavAuthLinks />
          </Suspense>
        </div>
      </header>

      <section className="mx-auto grid max-w-7xl border-x-2 border-black lg:grid-cols-[1.03fr_.97fr]">
        <div className="flex flex-col justify-center border-b-2 border-black px-6 py-14 sm:px-10 sm:py-20 lg:border-b-0 lg:border-r-2 lg:px-14">
          <div className="mb-7 flex w-fit -rotate-2 items-center gap-2 border-2 border-black bg-[#8bd9ff] px-3 py-1.5 text-[11px] font-black uppercase tracking-wide shadow-[3px_3px_0_#000]">
            <span aria-hidden="true">✳</span> Banking, without the fluff
          </div>
          <h1 className="max-w-2xl text-[3.6rem] font-black uppercase leading-[0.86] tracking-[-0.085em] sm:text-7xl lg:text-[6.2rem]">
            Big plans.<br />
            <span className="relative z-0 inline-block text-[#2453ff] after:absolute after:bottom-1 after:left-0 after:-z-10 after:h-[24%] after:w-full after:bg-[#b7f34a]">Better banking.</span>
          </h1>
          <p className="mt-8 max-w-lg border-l-4 border-[#2453ff] pl-4 text-base font-medium leading-7 sm:text-lg">
            A straightforward place to manage your money, explore products, and take your next step with confidence.
          </p>
          <div className="mt-8 flex flex-wrap gap-4">
            <Link href="/sign-up" className="border-2 border-black bg-[#b7f34a] px-6 py-3.5 text-sm font-black uppercase shadow-[5px_5px_0_#000] transition hover:translate-x-1 hover:translate-y-1 hover:shadow-[2px_2px_0_#000]">
              Get started <span aria-hidden="true" className="ml-2">↗</span>
            </Link>
            <Link href="/apply" className="border-2 border-black bg-white px-6 py-3.5 text-sm font-black uppercase shadow-[5px_5px_0_#000] transition hover:translate-x-1 hover:translate-y-1 hover:shadow-[2px_2px_0_#000]">
              Browse products
            </Link>
          </div>
          <div className="mt-12 flex items-center gap-3 text-[11px] font-black uppercase tracking-wide">
            <span className="flex h-8 w-8 rotate-6 items-center justify-center rounded-full border-2 border-black bg-[#ff8b71] text-lg">✓</span>
            Built for the life you’re building
          </div>
        </div>

        <div className="relative flex min-h-[430px] items-center justify-center overflow-hidden bg-[#2453ff] px-6 py-12 sm:min-h-[550px] sm:px-10">
          <div aria-hidden="true" className="absolute -right-10 -top-10 h-56 w-56 rotate-12 border-2 border-black bg-[#ff8b71] sm:h-72 sm:w-72" />
          <div aria-hidden="true" className="absolute -bottom-16 -left-12 h-56 w-56 -rotate-12 rounded-full border-2 border-black bg-[#b7f34a] sm:h-72 sm:w-72" />
          <div className="absolute left-6 top-6 rotate-[-5deg] border-2 border-black bg-white px-3 py-2 text-[10px] font-black uppercase shadow-[3px_3px_0_#000] sm:left-10 sm:top-10">Money stuff, made clearer</div>
          <div className="relative w-full max-w-[390px] rotate-[-3deg] border-[3px] border-black bg-[#f5f0e6] p-5 shadow-[12px_12px_0_#111] transition-transform duration-300 hover:rotate-0 sm:p-7">
            <div className="flex items-start justify-between border-b-2 border-black pb-4">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.18em]">Your money, in view</p>
                <p className="mt-1 text-xs font-medium">A simple snapshot of your account.</p>
              </div>
              <span className="flex h-9 w-9 items-center justify-center border-2 border-black bg-[#ff8b71] text-lg font-black">↗</span>
            </div>
            <div className="mt-5 flex aspect-[1.58] flex-col justify-between border-2 border-black bg-[#b7f34a] p-4 sm:p-5">
              <div className="flex items-start justify-between">
                <span className="text-sm font-black uppercase tracking-tight">INC Bank</span>
                <span className="text-xl font-black">◉</span>
              </div>
              <div>
                <p className="text-[9px] font-black uppercase tracking-[0.17em]">Everyday account</p>
                <div className="mt-2 flex items-center justify-between">
                  <span className="text-xs font-bold tracking-[0.14em]">•••• &nbsp;•••• &nbsp;2048</span>
                  <span className="text-[10px] font-black uppercase">INC</span>
                </div>
              </div>
            </div>
            <div className="mt-5 flex items-center justify-between text-[10px] font-black uppercase">
              <span>Made for real life</span><span>01 / 03</span>
            </div>
          </div>
          <div className="absolute bottom-7 right-6 rotate-3 border-2 border-black bg-[#ff8b71] px-4 py-2 text-[10px] font-black uppercase shadow-[3px_3px_0_#000] sm:bottom-10 sm:right-10">No fuss. Just forward.</div>
        </div>
      </section>

      <section id="about" className="mx-auto max-w-7xl border-x-2 border-b-2 border-black">
        <div className="flex flex-col justify-between gap-5 border-b-2 border-black bg-[#b7f34a] px-6 py-8 sm:flex-row sm:items-end sm:px-10">
          <div>
            <p className="mb-2 text-[10px] font-black uppercase tracking-[0.2em]">The essentials, done well</p>
            <h2 className="text-3xl font-black uppercase leading-none tracking-[-0.06em] sm:text-4xl">A clearer way forward.</h2>
          </div>
          <Link href="/apply" className="w-fit border-2 border-black bg-white px-4 py-2 text-xs font-black uppercase shadow-[3px_3px_0_#000] transition hover:translate-x-0.5 hover:translate-y-0.5 hover:shadow-[1px_1px_0_#000]">See all products ↗</Link>
        </div>
        <div className="grid md:grid-cols-3">
          {services.map((service, index) => (
            <article key={service.number} className={`border-b-2 border-black p-6 sm:p-8 md:border-b-0 ${index < services.length - 1 ? "md:border-r-2" : ""}`}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-black">{service.number} / 03</span>
                <span className={`flex h-9 w-9 items-center justify-center border-2 border-black text-lg font-black ${service.color}`}>{service.mark}</span>
              </div>
              <h3 className="mt-8 text-xl font-black uppercase tracking-[-0.04em]">{service.title}</h3>
              <p className="mt-3 max-w-xs text-sm font-medium leading-6 text-black/70">{service.copy}</p>
            </article>
          ))}
        </div>
      </section>

      <footer className="mx-auto flex max-w-7xl flex-col gap-2 border-x-2 border-black px-6 py-6 text-[10px] font-black uppercase tracking-wide sm:flex-row sm:items-center sm:justify-between sm:px-10">
        <span>INC Bank<span className="text-[#2453ff]">.</span></span>
        <span>Banking for the life you’re building.</span>
      </footer>
    </main>
  );
}
