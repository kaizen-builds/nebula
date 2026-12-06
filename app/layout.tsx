import type { ReactNode } from "react";

export const metadata = {
  title: "Nebula — from naira to Nvidia in one tap",
  description: "Buy tokenized US stocks from $1 on Base. No broker, no wire fees.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          background: "#0b0d17",
          color: "#f2f3f8",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        {children}
      </body>
    </html>
  );
}
