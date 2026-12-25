import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import { config } from "@/lib/env";
import "./globals.css";

const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"], axes: ["wdth"] });

const description = "Qualified B2B opportunities, not contact lists. We do the research, the asking and the follow-up. You get the people who want to talk.";

export const metadata: Metadata = {
  metadataBase: new URL(config.appUrl()),
  title: { default: "The Ultimatum: only the yes reaches you", template: "%s · The Ultimatum" },
  description,
  applicationName: "The Ultimatum",
  openGraph: { siteName: "The Ultimatum", title: "Only the yes reaches you", description, type: "website" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = { themeColor: "#2016cc", colorScheme: "light" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${archivo.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
