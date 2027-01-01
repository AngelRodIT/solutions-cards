import type { Metadata } from "next";
import { Courier_Prime, Gelasio, Lato } from "next/font/google";
import type { ReactNode } from "react";
import {
  ContentReplacedNotice,
  SiteFooter,
  SiteHeader,
  StorageUnavailableBanner,
} from "@/components/site-chrome";
import "./globals.css";

const lato = Lato({
  subsets: ["latin"],
  weight: ["400", "700", "900"],
  variable: "--font-lato",
  display: "swap",
});

const gelasio = Gelasio({
  subsets: ["latin"],
  weight: ["400"],
  style: ["normal", "italic"],
  variable: "--font-gelasio",
  display: "swap",
});

const courierPrime = Courier_Prime({
  subsets: ["latin"],
  weight: ["700"],
  variable: "--font-courier-prime",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Solutions-cards",
    template: "%s · Solutions-cards",
  },
  description:
    "Entrenador de inglés laboral para personas de TI que hablan español. Practica presentarse y explicar un proyecto por texto sobre hechos confirmados.",
};

interface RootLayoutProps {
  readonly children: ReactNode;
}

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html
      lang="es"
      className={`${lato.variable} ${gelasio.variable} ${courierPrime.variable}`}
    >
      <body>
        <div className="site-shell">
          <SiteHeader />
          <main className="site-main">
            <StorageUnavailableBanner />
            <ContentReplacedNotice />
            {children}
          </main>
          <SiteFooter />
        </div>
      </body>
    </html>
  );
}
