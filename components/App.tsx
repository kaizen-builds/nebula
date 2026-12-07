"use client";

import { useEffect, useRef, useState } from "react";
import { createPublicClient, formatUnits, http } from "viem";
import { base } from "viem/chains";
import { createBaseAccountSDK } from "@base-org/account";
import { ERC20_ABI, STOCKS, USDC, type Stock } from "@/lib/tokens";
import { buildCalls, getQuote, matchaLink, type Quote } from "@/lib/swap";

const client = createPublicClient({ chain: base, transport: http("https://mainnet.base.org") });
const PAYMASTER = process.env.NEXT_PUBLIC_PAYMASTER_URL;

type Market = {
  ngn: number | null;
  stocks: { symbol: string; tokenUsd: number | null; navUsd: number | null }[];
};

const card: React.CSSProperties = { background: "#14172a", borderRadius: 16, padding: 16, marginBottom: 12 };
const btn: React.CSSProperties = {
  width: "100%", padding: 14, fontSize: 17, borderRadius: 12, border: 0, background: "#6c5ce7", color: "#fff",
};
const muted: React.CSSProperties = { color: "#9aa0b8" };

const naira = (usd: number, rate: number | null) =>
  rate ? "₦" + Math.round(usd * rate).toLocaleString("en-NG") : "—";

export default function App() {
  const [address, setAddress] = useState<string | null>(null);
  const [market, setMarket] = useState<Market | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [bal, setBal] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [buying, setBuying] = useState<Stock | null>(null);
  const [usd, setUsd] = useState("1");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const providerRef = useRef<any>(null);
  const injectedRef = useRef(false);
  const decimalsRef = useRef<Record<string, number>>({});

  useEffect(() => {
    fetch("/api/market").then((r) => r.json()).then(setMarket).catch(() => {});
    fetch("/api/geo").then((r) => r.json()).then((g) => setBlocked(!!g.blocked)).catch(() => {});
  }, []);

  async function getDecimals(addr: string) {
    if (decimalsRef.current[addr] != null) return decimalsRef.current[addr];
    const d = Number(
      await client.readContract({ address: addr as `0x${string}`, abi: ERC20_ABI, functionName: "decimals" })
    );
    decimalsRef.current[addr] = d;
    return d;
  }

  async function loadBalances(addr: string) {
    const tokens = [{ symbol: "USDC", address: USDC as string }, ...STOCKS.map((s) => ({ symbol: s.symbol, address: s.address as string }))];
    const next: Record<string, number> = {};
    for (const t of tokens) {
      try {
        const dec = t.symbol === "USDC" ? 6 : await getDecimals(t.address);
        const raw = await client.readContract({
          address: t.address as `0x${string}`, abi: ERC20_ABI, functionName: "balanceOf", args: [addr as `0x${string}`],
        });
        next[t.symbol] = Number(formatUnits(raw, dec));
      } catch {
        next[t.symbol] = 0;
      }
    }
    setBal(next);
  }

  async function signIn() {
    setBusy(true);
    setError(null);
    try {
      const sdk = createBaseAccountSDK({ appName: "Nebula" });
      const provider = sdk.getProvider();
      providerRef.current = provider;
      const accounts = (await provider.request({ method: "eth_requestAccounts" })) as string[];
      setAddress(accounts[0]);
      await loadBalances(accounts[0]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  }

  async function connectWallet() {
    setBusy(true);
    setError(null);
    try {
      const eth = (window as any).ethereum;
      if (!eth) throw new Error("No wallet found. Open this page inside the Phantom or Coinbase Wallet app browser.");
      const accounts = (await eth.request({ method: "eth_requestAccounts" })) as string[];
      try {
        await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x2105" }] });
      } catch {}
      providerRef.current = eth;
      injectedRef.current = true;
      setAddress(accounts[0]);
      await loadBalances(accounts[0]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Wallet connection failed");
    } finally {
      setBusy(false);
    }
  }

  // Refresh the quote whenever the stock or amount changes.
  useEffect(() => {
    setQuote(null);
    setQuoteErr(null);
    const v = Number(usd);
    if (!buying || !(v >= 1)) return;
    let live = true;
    const t = setTimeout(async () => {
      try {
        const dec = await getDecimals(buying.address);
        const q = await getQuote(buying.address, dec, v);
        if (live) setQuote(q);
      } catch (e) {
        if (live) setQuoteErr(e instanceof Error ? e.message : "No quote");
      }
    }, 400);
    return () => { live = false; clearTimeout(t); };
  }, [buying, usd]);

  async function confirmBuy() {
    if (!buying || !quote || !address || !providerRef.current) return;
    setStatus("Approve in your wallet...");
    setError(null);
    try {
      const calls = await buildCalls(quote, buying.address, address);
      if (injectedRef.current) {
        // Normal wallet: two separate approvals (allow USDC, then swap).
        for (let i = 0; i < calls.length; i++) {
          setStatus(i === 0 ? "Step 1 of 2: allow USDC in your wallet..." : "Step 2 of 2: confirm the swap...");
          const hash = await providerRef.current.request({
            method: "eth_sendTransaction",
            params: [{ from: address, to: calls[i].to, data: calls[i].data, value: "0x0" }],
          });
          await client.waitForTransactionReceipt({ hash });
        }
      } else {
        const params: any = { version: "2.0.0", from: address, chainId: "0x2105", atomicRequired: true, calls };
        if (PAYMASTER) params.capabilities = { paymasterService: { url: PAYMASTER } };
        await providerRef.current.request({ method: "wallet_sendCalls", params: [params] });
      }
      setStatus("Sent! Your balance will update in a few seconds.");
      setTimeout(() => loadBalances(address), 8000);
    } catch (e) {
      setStatus(null);
      setError(e instanceof Error ? e.message : "Buy failed or was cancelled");
    }
  }

  const rate = market?.ngn ?? null;
  const m = (sym: string) => market?.stocks.find((s) => s.symbol === sym);
  const received = quote ? Number(formatUnits(BigInt(quote.destAmount), quote.destDecimals)) : null;

  return (
    <main style={{ maxWidth: 440, margin: "0 auto", padding: 20 }}>
      <h1 style={{ fontSize: 30, margin: "8px 0 2px" }}>Nebula</h1>
      <p style={{ ...muted, marginTop: 0 }}>From naira to Nvidia in one tap.</p>
      {rate && <p style={{ ...muted, fontSize: 13 }}>$1 = ₦{rate.toLocaleString("en-NG", { maximumFractionDigits: 0 })} (live)</p>}

      {blocked && (
        <div style={{ ...card, background: "#3a1d24" }}>
          Buying isn't available in the United States. You can still look around.
        </div>
      )}

      {!address ? (
        <>
          <button style={btn} onClick={signIn} disabled={busy}>
            {busy ? "Opening..." : "Sign in with passkey"}
          </button>
          <button style={{ ...btn, marginTop: 10, background: "#252a45" }} onClick={connectWallet} disabled={busy}>
            Use my wallet (Phantom / Coinbase Wallet)
          </button>
        </>
      ) : (
        <div style={{ ...card, ...muted, fontSize: 13, wordBreak: "break-all" }}>
          Account {address}
          <div style={{ color: "#f2f3f8", fontSize: 16, marginTop: 6 }}>
            Cash: ${(bal.USDC ?? 0).toFixed(2)} ({naira(bal.USDC ?? 0, rate)})
          </div>
        </div>
      )}

      <h3 style={{ marginBottom: 8 }}>Stocks</h3>
      {STOCKS.map((s) => {
        const d = m(s.symbol);
        const price = d?.tokenUsd ?? null;
        const nav = d?.navUsd ?? null;
        let premium: number | null = null;
        if (price && nav && nav > 0) {
          const p = (price / nav - 1) * 100;
          if (Math.abs(p) < 25) premium = p;
        }
        const held = bal[s.symbol] ?? 0;
        return (
          <div key={s.symbol} style={card}>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <strong>{s.name} <small style={muted}>{s.symbol}</small></strong>
              <strong>{price ? naira(price, rate) : "…"}</strong>
            </div>
            <div style={{ ...muted, fontSize: 13, marginTop: 4 }}>
              {price ? `$${price.toFixed(2)}` : ""}
              {premium !== null && (
                <span style={{ marginLeft: 8, color: premium > 1 ? "#fdcb6e" : "#55efc4" }}>
                  {premium >= 0 ? "+" : ""}{premium.toFixed(2)}% vs real share value
                </span>
              )}
            </div>
            {held > 0 && <div style={{ fontSize: 13, marginTop: 4 }}>You hold {held.toFixed(4)} ({naira(held * (price ?? 0), rate)})</div>}
            <button
              style={{ ...btn, marginTop: 10, padding: 10, fontSize: 15, opacity: !address || blocked ? 0.4 : 1 }}
              disabled={!address || blocked}
              onClick={() => { setBuying(s); setStatus(null); setError(null); }}
            >
              {address ? "Buy" : "Sign in to buy"}
            </button>
          </div>
        );
      })}

      <div style={{ ...card, opacity: 0.7 }}>
        <strong>Pay in naira</strong> <small style={muted}>coming soon</small>
        <div style={{ ...muted, fontSize: 13 }}>Bank transfer to USDC where partners are available.</div>
      </div>
      <div style={{ ...card, opacity: 0.7 }}>
        <strong>Cash out to naira</strong> <small style={muted}>coming soon</small>
        <div style={{ ...muted, fontSize: 13 }}>Sell and withdraw to your bank.</div>
      </div>

      {error && <p style={{ color: "#ff7675" }}>{error}</p>}

      {buying && (
        <div style={{ position: "fixed", inset: 0, background: "#000a", display: "flex", alignItems: "flex-end" }}>
          <div style={{ background: "#14172a", width: "100%", maxWidth: 440, margin: "0 auto", padding: 20, borderRadius: "20px 20px 0 0" }}>
            <strong style={{ fontSize: 18 }}>Buy {buying.name}</strong>
            <div style={{ display: "flex", gap: 8, margin: "12px 0" }}>
              {["1", "5"].map((v) => (
                <button key={v} onClick={() => setUsd(v)} style={{ ...btn, padding: 10, fontSize: 15, background: usd === v ? "#6c5ce7" : "#252a45" }}>
                  ${v}
                </button>
              ))}
              <input
                value={usd}
                onChange={(e) => setUsd(e.target.value)}
                inputMode="decimal"
                style={{ flex: 1, minWidth: 0, borderRadius: 12, border: 0, padding: 10, fontSize: 16, background: "#252a45", color: "#fff" }}
              />
            </div>
            <div style={{ ...muted, fontSize: 14 }}>
              {Number(usd) >= 1 ? `≈ ${naira(Number(usd), rate)}` : "Minimum $1"}
            </div>
            <div style={{ margin: "8px 0", minHeight: 40 }}>
              {received !== null && <div>You get about {received.toFixed(6)} {buying.symbol}</div>}
              {quoteErr && (
                <div style={{ color: "#ff7675", fontSize: 14 }}>
                  {quoteErr}. <a style={{ color: "#a29bfe" }} href={matchaLink(buying.address)} target="_blank" rel="noreferrer">Buy on Matcha instead</a>
                </div>
              )}
              <div style={{ ...muted, fontSize: 12 }}>
                Swap fee about 0.25%. {PAYMASTER ? "Network fee sponsored." : "Network fee under $0.01 in ETH."} You approve every purchase yourself.
              </div>
            </div>
            {status && <div style={{ marginBottom: 8 }}>{status}</div>}
            <button style={{ ...btn, opacity: quote ? 1 : 0.4 }} disabled={!quote} onClick={confirmBuy}>Confirm buy</button>
            <button style={{ ...btn, background: "transparent", color: "#9aa0b8" }} onClick={() => setBuying(null)}>Close</button>
          </div>
        </div>
      )}
    </main>
  );
}
