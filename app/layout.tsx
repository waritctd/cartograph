import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Cartograph",
  description: "A dependency map of a public GitHub repo",
};

// Runs before paint so the saved theme never flashes. localStorage can throw
// and the stored value can be junk; either falls back to following the system.
const themeScript = `var t="system";try{var s=localStorage.getItem("theme");if(s==="light"||s==="dark")t=s}catch(e){}document.documentElement.dataset.theme=t`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-full flex flex-col">
        <ClerkProvider
          appearance={{
            variables: {
              colorBackground: "var(--background)",
              colorForeground: "var(--foreground)",
              colorMutedForeground: "var(--muted)",
              colorBorder: "var(--border)",
              colorInput: "var(--background)",
              colorInputForeground: "var(--foreground)",
              colorNeutral: "var(--foreground)",
              colorPrimary: "var(--accent)",
              colorPrimaryForeground: "var(--accent-foreground)",
              colorShadow: "transparent",
              fontFamily: "inherit",
              borderRadius: "2px",
            },
          }}
        >
          {children}
        </ClerkProvider>
      </body>
    </html>
  );
}