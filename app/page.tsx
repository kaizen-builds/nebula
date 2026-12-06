"use client";

import { useState } from "react";
import { createPublicClient, formatUnits, http } from "viem";
import { base } from "viem/chains";
import { createBaseAccountSDK } from "@base-org/account";
import { ERC20_ABI, STOCKS, USDC } from "@/lib/tokens";

const client = createPublicClient({ chain: base, transport: http() });

type Row = { symbol: string; name: string; balance: string };

export default function Home() {
  const [address, setAddress] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function loadBalances(addr: `0x${string}`) {
    const tokens = [{ symbol: "USDC", name: "Dollars", address: USDC }, ...STOCKS];
    const out: Row[] = [];
    for (const t of tokens) {
      try {
        const [raw, dec] = await Promise.all([
          client.readContract({ address: t.address as `0x${string}`, abi: ERC20_ABI, functionName: "balanceOf", args: [addr] }),
          client.readContract({ address: t.address as `0x${string}`, abi: ERC20_ABI, functionName: "decimals" }),
        ]);
        out.push({ symbol: t.symbol, name: t.name, balance: Number(formatUnits(raw, dec)).toFixed(4) });
      } catch {
        out.push({ symbol: t.symbol, name: t.name, balance: "n/a" });
      }
    }
    setRows(out);
  }

  async function signIn() {
    setBusy(true);
    setError(null);
    try {
      const sdk = createBaseAccountSDK({ appName: "Nebula" });
      const provider = sdk.getProvider();
      const accounts = (await provider.request({ method: "eth_requestAccounts" })) as string[];
      const addr = accounts[0] as `0x${string}`;
      setAddress(addr);
      await loadBalances(addr);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ maxWidth: 420, margin: "0 auto", padding: 24 }}>
      <h1 style={{ fontSize: 32, marginBottom: 4 }}>Nebula</h1>
      <p style={{ color: "#9aa0b8", marginTop: 0 }}>From naira to Nvidia in one tap.</p>

      {!address ? (
        <button
          onClick={signIn}
          disabled={busy}
          style={{ width: "100%", padding: 16, fontSize: 18, borderRadius: 12, border: 0, background: "#6c5ce7", color: "#fff" }}
        >
          {busy ? "Opening passkey..." : "Sign in with passkey"}
        </button>
      ) : (
        <>
          <p style={{ color: "#9aa0b8", fontSize: 13, wordBreak: "break-all" }}>Account: {address}</p>
          {rows.map((r) => (
            <div
              key={r.symbol}
              style={{ display: "flex", justifyContent: "space-between", padding: "14px 0", borderBottom: "1px solid #20233a" }}
            >
              <span>
                {r.name} <small style={{ color: "#9aa0b8" }}>{r.symbol}</small>
              </span>
              <strong>{r.balance}</strong>
            </div>
          ))}
        </>
      )}
      {error && <p style={{ color: "#ff7675" }}>{error}</p>}
    </main>
  );
}
