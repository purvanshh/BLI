import type { Metadata, Viewport } from "next";
import "@fontsource-variable/source-serif-4/index.css";
import "@fontsource-variable/source-serif-4/wght-italic.css";
import "@fontsource-variable/ibm-plex-sans/index.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./globals.css";

const DESCRIPTION =
  "Compare two depositions from one witness: every changed answer cited to its question, sorted into direct or inferred, scored by rules you can read.";

export const metadata: Metadata = {
  title: "Contradiction Review: deposition contradiction finder for trial lawyers",
  description: DESCRIPTION,
  openGraph: {
    title: "Contradiction Review",
    description: DESCRIPTION,
    type: "website",
  },
  twitter: { card: "summary", title: "Contradiction Review", description: DESCRIPTION },
};

export const viewport: Viewport = {
  themeColor: "#f7f6f2",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
