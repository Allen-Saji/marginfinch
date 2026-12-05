<p align="center"><img src="desk/public/images/marginfinch-logo.png" width="64" height="64" alt="Marginfinch logo"></p>

# Marginfinch

**Would a trading strategy have done better than holding?** Marginfinch gives you two paper agents, the same starting balance, and a market they can both observe. Run them on Hedera testnet and see what each decided, what a trade would have cost, and how much it would have left.

[Open your paper desk](https://marginfinch.vercel.app/workspace) | [Compare the strategies](https://marginfinch.vercel.app/strategies) | [Inspect the funded pilot](https://marginfinch.vercel.app/desk)

## Try it in a minute

1. Sign up with an email and password. Each strategy starts with **100 paper WHBAR**. You can try both without connecting a wallet.
2. Click **Run now**. Read the decision and its reason, then open the Hedera block behind it. A hold is a recorded decision.
3. Choose **Run every 15 min** to keep an agent running after you close the tab. Return to compare its balance with holding the original WHBAR, or pause its schedule.

## What the agents do

Both watch the WHBAR/SAUCE pool on SaucerSwap V1. Giving them the same market and starting balance makes it easier to tell whether a trading rule helped.

| Agent | When it acts |
| --- | --- |
| Trend following | Looks for a crossover between the short and long moving averages. It buys into strength and reduces its position when the trend reverses. |
| Mean reversion | Looks for a dip of at least 1% below the recent average. It buys a qualifying dip and sells as the price returns to its average. |

Before a simulated trade, a three-neighbor model checks how similar recent price moves ended. A signal can be vetoed. Each paper fill uses a quote for the actual order size at a specific block and includes a modeled gas cost. The catalog shows returns, drawdown, fills, and the number of completed days behind each average. Historical replays are labeled separately. [Strategy rules](src/paper/rules.ts) | [Historical replay](evidence/paper-replay.json)

![WHBAR/SAUCE pool reserves feed the trend and dip strategies. Each signal passes through a three-neighbor filter and a quote and gas check before the agent records a paper fill or a hold.](docs/images/paper-strategy-flow.png)

## What ran on Hedera

The funded pilot records actual testnet activity alongside the paper product. Its service account paid **0.001 test HBAR** for external lending research. After the vault received **0.1 WHBAR**, the model chose to hold. Publishing that decision to Hedera Consensus Service, including topic creation, cost **0.47397178 HBAR**. Inventory stayed flat while those costs reduced the strategy's result. The funded checkpoint contains no confirmed swap. [Paid input receipt](https://hashscan.io/testnet/transaction/0.0.7162784-1796406251-449776407) | [Decision receipt](https://hashscan.io/testnet/transaction/0.0.11732153-1796443036-879450195)

Research has its own books. A buyer can inspect the terms for a three-size WHBAR/SAUCE quote sheet and pay **0.002 test HBAR** through x402. The service counts a sale after settlement. Trading performance and research income are reported separately. [Research checkout](https://marginfinch.vercel.app/reports) | [Receipt ledger](https://marginfinch.vercel.app/receipts)

## How it fits together

| Component | Responsibility |
| --- | --- |
| [Next.js desk](desk/app) | Signup, private portfolios, strategy comparisons, and receipt views. |
| [Paper worker](functions/paper) | Validates Neon Auth sessions, schedules decisions, reads market data, and records balances in PostgreSQL. The paper service holds no wallet keys. |
| [StrategyVault](contracts/src/StrategyVault.sol) | Restricts funded orders to a fixed signer, route, and order caps. Supports pause, permanent retirement, and recovery to the treasury. |
| [Report service](functions/reports) | Offers research over x402, verifies settlement through Blocky402 and Hedera's mirror node, and delivers the purchased report. |

## Run locally

With Node.js 22 and npm, run the following from the repository root.

```sh
npm ci --ignore-scripts
npm test
npm run desk
```

Open [localhost:3000](http://localhost:3000). For your own deployment, configure hosted authentication and the paper worker. The operations guide also covers vault deployment, Foundry tests, report settlement, and recovery. [Operations guide](docs/operations.md) | [Configuration example](.env.example)
