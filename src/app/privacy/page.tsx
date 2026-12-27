import type { Metadata } from "next";
import Link from "next/link";
import { Brand, Wordmark } from "@/components/brand/brand";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What The Ultimatum collects, how it uses Gmail access, and how to get your data deleted.",
};

const CONTACT = "mohamedshariq98@gmail.com";
const link = "font-semibold text-primary underline underline-offset-4";

// Everything here describes what the code does today. If you change what is stored, who can see it or
// which services handle it, change this page in the same pull request.
export default function Privacy() {
  return (
    <Brand>
      <header className="bg-primary text-white">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between px-5 py-4">
          <Link href="/" className="inline-flex min-h-11 items-center"><Wordmark /></Link>
          <Link href="/login" className="inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-semibold hover:bg-white/10">Sign in</Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-5 py-12 lg:py-16">
        <div className="flex flex-col gap-3">
          <h1 className="text-4xl font-extrabold leading-tight lg:text-5xl">Privacy</h1>
          <p className="text-muted-foreground">Last updated 27 December 2026</p>
          <p className="text-lg">
            The Ultimatum is a service run from the UAE. It finds businesses that fit what our clients sell, emails them from the client&apos;s own mailbox,
            and shows the client who wants to talk. This page says what we hold and what we do with it.
          </p>
        </div>

        <Section title="If you are a client">
          <li>We store your email address, your password (kept as a one-way hash by our sign-in provider), and the answers you give in setup: your business, your offer, your ideal customers and your do-not-contact list.</li>
          <li>We store the emails we prepare and send for you, and the replies to them.</li>
          <li>If you turn on phone notifications, we store the address your browser gives us to deliver them.</li>
        </Section>

        <Section title="If you connect a Google mailbox">
          <li>We ask Google for your email address, permission to send email as you, and permission to read your email. We never see your password.</li>
          <li>We send the outreach emails, follow-ups and replies you use the service for.</li>
          <li>Every few minutes we check for new mail in your inbox, starting from when you connect. We save a message only if it is a reply to one of the emails we sent. Our system opens other new mail just long enough to see that it isn&apos;t one, and doesn&apos;t save it.</li>
          <li>The key Google gives us is encrypted before we store it.</li>
          <li>We don&apos;t sell this data, use it for advertising, or let it be used to train general AI models. People read it only to run the service for you, to keep it secure, or because the law requires it.</li>
          <li>You can cut our access at any time in your <a className={link} href="https://myaccount.google.com/connections">Google Account</a>.</li>
        </Section>

        <p className="rounded-xl border p-5">
          The Ultimatum&apos;s use and transfer of information received from Google APIs to any other app will adhere to the{" "}
          <a className={link} href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements.
        </p>

        <Section title="If we emailed you">
          <li>We hold business contact details such as your name, role, company, work email and website, with notes from public sources about why our client&apos;s offer might suit you. We also keep the emails we sent and any reply.</li>
          <li>If you don&apos;t want to hear from that client again, reply and say so. We put your address on a do-not-contact list, which is checked before every email.</li>
          <li>You can also ask us what we hold about you, or ask us to delete it.</li>
        </Section>

        <Section title="Who handles the data for us">
          <li>Supabase stores the database and runs sign-in.</li>
          <li>Vercel hosts the site.</li>
          <li>Inngest runs scheduled jobs.</li>
          <li>Google sends and receives the email.</li>
          <li>Anthropic&apos;s Claude researches companies, writes emails and sorts replies. To do that it sees the client&apos;s setup answers and the replies to our emails.</li>
          <li>These companies may process data outside the UAE.</li>
        </Section>

        <Section title="Cookies">
          <li>We use cookies only to keep you signed in. There are no advertising or tracking cookies, and our emails carry no tracking pixels.</li>
        </Section>

        <Section title="Keeping and deleting data">
          <li>We keep client data while we work together, and until the client asks us to delete it.</li>
          <li>To see, correct or delete your data, email <a className={link} href={`mailto:${CONTACT}`}>{CONTACT}</a>. If you ask us to stop contacting you, we keep your address on the do-not-contact list so that we don&apos;t write to you again.</li>
          <li>If this page changes in a way that matters to you, we&apos;ll tell our clients before the change takes effect.</li>
        </Section>
      </main>
    </Brand>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-2xl font-bold">{title}</h2>
      <ul className="flex list-disc flex-col gap-2 pl-5">{children}</ul>
    </section>
  );
}
