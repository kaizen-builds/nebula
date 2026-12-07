import { encodeFunctionData, parseUnits } from "viem";
import { ERC20_ABI, USDC } from "./tokens";

const API = "https://api.paraswap.io"; // Velora (ParaSwap) aggregator, no API key needed
const USDC_DECIMALS = 6;

export type Quote = {
  priceRoute: any;
  destAmount: string;
  destDecimals: number;
  usdcAmount: bigint;
};

export async function getQuote(stockAddress: string, stockDecimals: number, usd: number): Promise<Quote> {
  const usdcAmount = parseUnits(usd.toString(), USDC_DECIMALS);
  const qs = new URLSearchParams({
    srcToken: USDC,
    srcDecimals: String(USDC_DECIMALS),
    destToken: stockAddress,
    destDecimals: String(stockDecimals),
    amount: usdcAmount.toString(),
    side: "SELL",
    network: "8453",
    version: "6.2",
  });
  const r = await fetch(`${API}/prices?${qs}`);
  const j = await r.json();
  if (!r.ok || !j?.priceRoute) throw new Error(j?.error ?? "No route found for this token");
  return { priceRoute: j.priceRoute, destAmount: j.priceRoute.destAmount, destDecimals: stockDecimals, usdcAmount };
}

// Returns the two calls the user approves in their wallet: allow USDC, then swap.
export async function buildCalls(q: Quote, stockAddress: string, user: string) {
  const r = await fetch(`${API}/transactions/8453?ignoreChecks=true`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      srcToken: USDC,
      srcDecimals: USDC_DECIMALS,
      destToken: stockAddress,
      destDecimals: q.destDecimals,
      srcAmount: q.usdcAmount.toString(),
      priceRoute: q.priceRoute,
      userAddress: user,
      slippage: 100, // 1% max
    }),
  });
  const tx = await r.json();
  if (!r.ok || !tx?.to) throw new Error(tx?.error ?? "Could not build the swap");
  const approve = encodeFunctionData({
    abi: ERC20_ABI,
    functionName: "approve",
    args: [q.priceRoute.tokenTransferProxy, q.usdcAmount],
  });
  return [
    { to: USDC, data: approve, value: "0x0" },
    { to: tx.to, data: tx.data, value: "0x0" },
  ];
}

export function matchaLink(stockAddress: string) {
  return `https://matcha.xyz/tokens/base/${stockAddress}`;
}
