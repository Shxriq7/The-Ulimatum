import Link from "next/link";
import { Answers } from "@/components/brand/answers";
import { Brand, Wordmark } from "@/components/brand/brand";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const STEPS = [
  { title: "You set the terms", text: "Tell us what you sell, who your ideal customer is, and who we must never contact. It takes a few minutes on your phone." },
  { title: "We do the asking", text: "We research each business, write to the person who decides, and follow up. The emails go out from your own mailbox, in your name." },
  { title: "You get the yes", text: "Every reply gets sorted. When someone wants to talk, you see who they are, what they said, and why they fit." },
];

// Each of these is enforced in the product today. Don't add one that isn't.
const RULES = [
  { title: "Every email gets checked", text: "Automatic checks look for made-up numbers, unfilled blanks, wrong names and anything you told us never to say." },
  { title: "One reply ends the sequence", text: "The moment someone answers, the follow-ups stop. If they ask not to be contacted, we don't write to them again." },
  { title: "Your mailbox stays yours", text: "We never see your password, and you can cut our access whenever you like." },
  { title: "No invented proof", text: "We only use results and credentials you can show. If you don't have one yet, the email does without it." },
];

export default function Home() {
  return (
    <Brand>
      <div className="flex flex-col bg-primary text-white lg:min-h-[92dvh]">
        <header className="mx-auto flex w-full max-w-7xl items-center justify-between px-5 py-4 lg:px-10 lg:py-6">
          <Wordmark />
          <Link href="/login" className="inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-semibold outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white">Sign in</Link>
        </header>
        <div className="mx-auto grid w-full max-w-7xl flex-1 items-center gap-10 px-5 pb-10 pt-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:px-10 lg:py-10">
          <div className="flex flex-col gap-6">
            <h1 className="text-5xl font-extrabold leading-[1.02] sm:text-6xl xl:text-7xl">Only the yes reaches you.</h1>
            <p className="max-w-xl text-lg leading-relaxed text-white/90 lg:text-xl">
              The Ultimatum finds the right businesses, writes to the person who decides, and works through every no. You just meet the ones who want to talk.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Button asChild size="lg" className="bg-white text-deep hover:bg-secondary focus-visible:ring-white focus-visible:ring-offset-primary"><Link href="/login">Sign in</Link></Button>
              <Button asChild size="lg" variant="ghost" className="text-white hover:bg-white/10 hover:text-white focus-visible:ring-white focus-visible:ring-offset-primary"><a href="#how">See how it works</a></Button>
            </div>
            <p className="text-sm text-white/80">By invitation while we work with our first clients in the UAE.</p>
          </div>
          <div className="relative -mx-5 h-80 overflow-hidden lg:mask-l-from-75% sm:h-96 lg:mx-0 lg:-mr-10 lg:h-full lg:min-h-[30rem]"><Answers /></div>
        </div>
      </div>

      <main>
        <section className="mx-auto grid w-full max-w-7xl gap-10 px-5 py-16 lg:grid-cols-2 lg:items-center lg:px-10 lg:py-28">
          <div className="flex flex-col gap-5">
            <h2 className="text-3xl font-extrabold leading-tight lg:text-5xl">A contact list is where the work starts. This is where it ends.</h2>
            <p className="max-w-lg text-lg text-muted-foreground">Anyone can sell you ten thousand email addresses. What you need is the short list of people who read about your offer and answered.</p>
          </div>
          <figure className="flex flex-col gap-3">
            <div className="flex flex-col gap-4 rounded-xl border p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="display text-xl font-bold">Operations manager</p>
                  <p className="text-muted-foreground">Restaurant group, Dubai</p>
                </div>
                <Badge className="bg-yes text-sm text-foreground">Interested</Badge>
              </div>
              <blockquote className="rounded-lg bg-muted p-4 text-lg">We open our second branch in March and still need the kitchen. Can you call me Tuesday at 11?</blockquote>
              <p><span className="font-semibold">Why it&apos;s a good fit:</span> <span className="text-muted-foreground">new location this year, decides on suppliers, asked for a call.</span></p>
            </div>
            <figcaption className="text-sm text-muted-foreground">An example of what lands in your portal, not a real client.</figcaption>
          </figure>
        </section>

        <section id="how" className="scroll-mt-4 bg-muted">
          <div className="mx-auto flex w-full max-w-7xl flex-col gap-10 px-5 py-16 lg:px-10 lg:py-28">
            <h2 className="text-3xl font-extrabold leading-tight lg:text-5xl">How it works</h2>
            <ol className="grid gap-8 lg:grid-cols-3 lg:gap-12">
              {STEPS.map((s, i) => (
                <li key={s.title} className="flex flex-col gap-3 border-t-4 border-primary pt-5">
                  <h3 className="display flex items-center gap-2.5 text-2xl font-bold">
                    {s.title}
                    {i === STEPS.length - 1 && <span aria-hidden className="size-3.5 rounded-full bg-yes" />}
                  </h3>
                  <p className="text-lg text-muted-foreground">{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto grid w-full max-w-7xl gap-10 px-5 py-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:px-10 lg:py-28">
          <div className="flex flex-col gap-5">
            <h2 className="text-3xl font-extrabold leading-tight lg:text-5xl">The ultimatum is on us.</h2>
            <p className="text-lg text-muted-foreground">We never give your customers one. These are the terms we hold ourselves to.</p>
          </div>
          <dl className="grid gap-x-12 gap-y-9 sm:grid-cols-2">
            {RULES.map((r) => (
              <div key={r.title} className="flex flex-col gap-2">
                <dt className="display text-xl font-bold">{r.title}</dt>
                <dd className="text-muted-foreground">{r.text}</dd>
              </div>
            ))}
          </dl>
        </section>
      </main>

      <footer className="mt-auto bg-primary text-white">
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-x-8 gap-y-3 px-5 py-8 lg:px-10">
          <Wordmark />
          <nav aria-label="Footer" className="flex gap-6 text-sm">
            <Link href="/login" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">Sign in</Link>
            <Link href="/privacy" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">Privacy</Link>
            <Link href="/setup" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">System status</Link>
          </nav>
        </div>
      </footer>
    </Brand>
  );
}
