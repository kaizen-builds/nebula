"use client";

import dynamic from "next/dynamic";

// Load the wallet code only in the browser (its server entry needs packages we don't use).
const App = dynamic(() => import("@/components/App"), { ssr: false });

export default function Page() {
  return <App />;
}
