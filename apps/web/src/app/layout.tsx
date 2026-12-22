import { dark, light } from "@rp/design-tokens";
import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";

import { BottomTabBar } from "@/components/bottom-tab-bar";
import { Providers } from "@/components/providers";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Rewards Planner", template: "%s · Rewards Planner" },
  description:
    "Add your credit cards, see where they overlap and where they leave gaps, know which card to use for what, and find the best card to get next. Not financial advice.",
};

export const viewport: Viewport = {
  // Lets the bottom tab bar pad itself for the iPhone home indicator.
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: light.colors.background },
    { media: "(prefers-color-scheme: dark)", color: dark.colors.background },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <Providers>
          <a
            href="#main"
            className="sr-only z-50 focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:rounded-lg focus:bg-background focus:px-4 focus:py-2.5 focus:shadow-md"
          >
            Skip to content
          </a>
          <SiteHeader />
          {/* On phones the page and footer stop above the fixed bottom tab bar. */}
          <div className="pb-tabbar flex flex-1 flex-col md:pb-0">
            <main
              id="main"
              tabIndex={-1}
              className="page-container flex-1 py-6 outline-none md:py-10"
            >
              {children}
            </main>
            <SiteFooter />
          </div>
          <BottomTabBar />
        </Providers>
      </body>
    </html>
  );
}
