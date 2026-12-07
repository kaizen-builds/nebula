import { NextResponse } from "next/server";
import { createPublicClient, formatUnits, http } from "viem";
import { base } from "viem/chains";
import { FEED_ABI, STOCKS } from "@/lib/tokens";

export const revalidate = 30;

const client = createPublicClient({ chain: base, transport: http("https://mainnet.base.org") });

async function getNgnRate(): Promise<number | null> {
  try {
    const r = await fetch("https://open.er-api.com/v6/latest/USD", { next: { revalidate: 600 } });
    const j = await r.json();
    return typeof j?.rates?.NGN === "number" ? j.rates.NGN : null;
  } catch {
    return null;
  }
}

async function getFeedMap(): Promise<Record<string, string>> {
  try {
    const r = await fetch("https://api.coinbase.com/v1/tokenized-stocks/nav-feeds", { next: { revalidate: 3600 } });
    const j = await r.json();
    const map: Record<string, string> = {};
    for (const e of j?.nav_feeds ?? []) map[String(e.contract_address).toLowerCase()] = e.nav_feed_address;
    return map;
  } catch {
    return {};
  }
}

async function getTokenUsd(address: string): Promise<number | null> {
  try {
    const r = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${address}`, { next: { revalidate: 30 } });
    const j = await r.json();
    const pairs = (j?.pairs ?? []).filter((p: any) => p.chainId === "base" && p.priceUsd);
    pairs.sort((a: any, b: any) => (b?.liquidity?.usd ?? 0) - (a?.liquidity?.usd ?? 0));
    return pairs[0] ? Number(pairs[0].priceUsd) : null;
  } catch {
    return null;
  }
}

async function getNavUsd(feed?: string): Promise<number | null> {
  if (!feed) return null;
  try {
    const [round, dec] = await Promise.all([
      client.readContract({ address: feed as `0x${string}`, abi: FEED_ABI, functionName: "latestRoundData" }),
      client.readContract({ address: feed as `0x${string}`, abi: FEED_ABI, functionName: "decimals" }),
    ]);
    return Number(formatUnits(round[1], dec));
  } catch {
    return null;
  }
}

export async function GET() {
  const [ngn, feeds] = await Promise.all([getNgnRate(), getFeedMap()]);
  const stocks = await Promise.all(
    STOCKS.map(async (s) => {
      const [tokenUsd, navUsd] = await Promise.all([
        getTokenUsd(s.address),
        getNavUsd(feeds[s.address.toLowerCase()]),
      ]);
      return { symbol: s.symbol, tokenUsd, navUsd };
    })
  );
  return NextResponse.json({ ngn, stocks, at: Date.now() });
}
