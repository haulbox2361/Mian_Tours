import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: { default: "Mian Tours.pk", template: "%s | Mian Tours.pk" },
  description: "Explore breathtaking destinations and create unforgettable journeys with Mian Tours.pk.",
  openGraph: { type: "website", siteName: "Mian Tours.pk", locale: "en_PK" },
  twitter: { card: "summary_large_image" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className="h-full antialiased"
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
