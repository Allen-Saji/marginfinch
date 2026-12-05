# Marginfinch

A Hedera testnet trading desk with one funded spot strategy, a paper challenger, separately accounted research revenue, and permanent vault retirement. The worker pays for an external input, asks an actual model for a bounded decision, and can execute WHBAR/SAUCE swaps on SaucerSwap V1. It can also hold. All monetary amounts are test units.

## Open a personal paper desk

[Create an account](https://marginfinch.vercel.app/workspace) with an email and password. Each private desk starts the trend and mean-reversion strategies with 100 paper WHBAR apiece. Run either strategy immediately, opt into a 15-minute schedule, or pause future scheduled runs. Manual repeats within one market window return the existing decision. The public [strategy catalog](https://marginfinch.vercel.app/strategies) follows two independent reference portfolios and shows the completed-day sample behind each average. The original funded run is available in the [strategy journal](https://marginfinch.vercel.app/strategies/journal).

Rules and the three-neighbor directional filter use up to 48 historical WHBAR/SAUCE reserve updates on Hedera testnet. The filter can veto a signal. Simulated orders use a block-pinned SaucerSwap V1 quote for 10% of the available input balance. Estimated gas is 200,000 units at the observed gas price. The paper service holds no signing keys. Each new desk is manual until its owner enables a schedule.

The Next.js app forwards the managed Neon Auth session through a secure HTTP-only cookie. The paper Function validates the session with Neon Auth and derives the account ID on every private operation. Apply `functions/paper/schema.sql` to the branch database, deploy `functions/paper/index.ts` as the `paper` Function, and configure a Neon schedule named `paper-quarter-hour` for `*/15 * * * *` at `/cron`. The Function uses its injected DATABASE_URL. Wallet custody and the recorded funded vault remain separate. For another deployment, replace the project-specific public origins in the desk and Function and add the frontend origin in Neon Auth.

To reproduce a historical paper day, run `npm run build` and `node scripts/replay-paper-day.mjs YYYY-MM-DD` with the exclusive UTC end date. The script requires sufficient verified pre-window history and stores the result in `evidence/paper-replay.json`. Its fee estimate uses one documented gas-rate observation for the entire replay. The forward series uses the rate observed during each evaluation.

## Try the desk

Open the [trading desk](https://marginfinch.vercel.app/desk), [strategy journal](https://marginfinch.vercel.app/strategies), or [receipt ledger](https://marginfinch.vercel.app/receipts). The desk is a timestamped testnet checkpoint. The [research page](https://marginfinch.vercel.app/reports) shows current settled report purchases and provides an inspectable Node.js buyer client. The buyer can preview terms without a key. The quote sheet costs 0.002 testnet HBAR.

The funded strategy held 0.1 WHBAR. Two HCS transactions subsequently published the decision and charged 0.47397178 HBAR to the trading book. The service spent 0.001 HBAR on an independent input. [Paid input receipt](https://hashscan.io/testnet/transaction/0.0.7162784-1796406251-449776407). [HCS decision](https://hashscan.io/testnet/transaction/0.0.11732153-1796443036-879450195).

## Host the report checkout

After building, provide SOURCE_DATABASE_URL for the funded run's database and DATABASE_URL for the destination PostgreSQL database. Run `node scripts/publish-quote-report.mjs` from the repository root. It reads the funded decision and obtains both directions of each quote at a single Hedera block. Publishing again for the same decision returns the existing report. Its public preview excludes the purchased body.

Deploy `functions/reports/index.ts` as a Neon Function with DATABASE_URL injected. The function serves GET /reports for discovery, GET /reports/:id for the x402 challenge and settlement, and GET /sales for settled totals and public transaction IDs. The function needs no wallet or model keys. The receipt desk and seller run independently of the local worker.

## Install and verify

Use Node 22, npm, Foundry and Solidity 0.8.27. Run these commands from this directory with forge and anvil on PATH.

```sh
npm ci --ignore-scripts
npm run build
npm run test:contract
npm test
npm run test:evm
npm run format:check
npm audit
npm run fleet -- probe
```

The Solidity tests deploy published Uniswap V2 factory/router bytecode and two funded instances of canonical WETH9. They exercise balance changes and real allowances on a local EVM. The Anvil integration mines transactions, books the same receipt twice in PostgreSQL, and checks retirement, a reverted transaction and treasury recovery. HTS associations and SaucerSwap settlement must also be tested on Hedera. The read-only probe resolves the official deployments, reads the pair reserves, quotes both directions, and verifies Blocky402's current fee sponsor. [SaucerSwap deployments](https://docs.saucerswap.finance/developers/contracts) and [Blocky402 testnet](https://blocky402.com/docs/quickstart/)

## Configuration and custody

The configuration names live in .env.example. Inject secrets through the environment. Load each process with its own subset. The API needs shared PostgreSQL, PUBLIC_ORIGIN and, for ENS discovery, the Sepolia reader configuration. Keep treasury, guardian, executor, operating and registrar private keys off the API host. Use a reverse proxy with TLS and rate limiting before exposing the API. It listens on loopback by default.

- Operator controls pause, resume, retirement and recovery to an immutable treasury. The CLI is the administrative interface.
- Guardian can permanently retire a vault and cannot recover funds. Keep its signer distinct from the spending accounts.
- Executor can perform spot swaps on the fixed route with per-direction raw-unit caps, an expected nonce, a maximum two-minute validity window, and at most one percent deviation from the router quote. The venue supplies this quote. A manipulated or thin pool remains a risk. The worker sets a tighter minimum and never accepts transaction arguments from the model.
- The separate operating account pays external providers and receives report sales. A compromised account key can spend its entire float. Keep that float small. Retirement stops the vault executor, while already authorized operating-wallet payments can still settle.
- The API serves receipts and public lineage. The paid report includes market evidence, the decision and its reason. Signed transfer bytes and retrieval secrets are private.
- Run one executor worker. It serializes ticks, records signed transactions before broadcast and uses unique database constraints per slot and pending operation. A network timeout leaves an item pending. Follow the recovery commands below.

Use a PostgreSQL database shared by the API, worker and CLI. DATABASE_URL also accepts memory: or pglite:<directory> for single-process diagnostics. Each memory: process starts empty. Persistent PGlite directories must have one owning process. The application initializes its five tables on startup.

## Bring up a generation

1. Fund testnet accounts for gas, trading inventory and operating expenses. Configure a distinct EXECUTOR_ADDRESS, GUARDIAN_ADDRESS and TREASURY_ADDRESS, plus CAP_A and CAP_B in each input token's raw units. Confirm the treasury can receive both HTS tokens. The funded model and input provider accounts are separate from the vault.
2. Run `npm run fleet -- probe`, then `npm run fleet -- deploy` with the operator key. Record the returned address as VAULT_ADDRESS. Run `npm run fleet -- associate` so the vault itself can receive both tokens. Fund the vault only after association succeeds. The alternative Foundry deployment script uses an operator keystore and OPERATOR_ADDRESS.
3. Set GENERATION_NAME to a child of the team's Sepolia namespace, OPERATING_ACCOUNT_ID, COST_CEILING_TINYBARS and the executor credential. Run `npm run fleet -- activate`. Activation verifies the network, fixed route, executor and actual starting inventory. It creates the comparison paper account in the same database transaction.
4. Configure a real HTTPS x402 input URL, its independently known payee and per-request maximum. The endpoint must return an x402 v2 Hedera testnet exact native HBAR challenge. Configure a model chat-completions endpoint supporting JSON output, its actual model ID, and an access key if needed. Set REPORT_PRICE_TINYBARS. For HCS audit publication, supply an existing testnet topic and authorized payer / submit key.
5. Start `npm start` for the HTTP API. Run `npm run worker -- --once` for a single tick or `npm run worker` for continuous operation. `npm run fleet -- model-eval` runs both prompts against two real reserve observations with no trading key. Models can choose to hold. Invalid model responses and stale observations cannot initiate a swap.
6. When the next input exceeds the generation budget, the worker submits retirement using the guardian. It reconciles the receipt and creates a fresh paper generation. Run `npm run fleet -- reject-proof <retired-name>` before sweeping funds. This checks the specific retired-state revert in simulation and submits an otherwise valid transaction with the old signer. Use `npm run fleet -- recover <retired-name>` to sweep both assets.

## ENS discovery

The registrar needs an existing registered Sepolia parent, its attached managed subregistry, and a permissioned resolver the registrar can edit. Configure these addresses from the actual deployment, including the ENSv2 Universal Resolver. Run `npm run fleet -- ens-sync` from the separate registrar environment after activation and generation changes. The command registers missing child labels, writes the current generation state, and verifies discovery through the universal resolver. The default child registration is seven days. Renew the namespace separately before expiry.

Individual commands are `ens-register <label>`, `ens-records <label>` and `ens-read <full-name>`. The registrar writes DNS-encoded ENSv2 records, including ENSIP-26 agent-context and agent-endpoint[web]. The ENSIP-31 binary data record encodes native HBAR on EIP-155 chain 296. A buyer verifies the recipient separately from that asset preference. [ENSv2 subnames](https://docs.ens.domains/ensv2/subnames/) and [payment preferences](https://docs.ens.domains/ensip/31/)

## Reports and economics

The public API provides GET /health, /agents, /agents/<name>, /performance/<name>, /ledger/<name> and /discovery/<name>. Each immutable report has a GET /reports/<id> endpoint. Public previews exclude the purchased body. The ledger shows settlement IDs, amounts, accounts and HashScan links. An external customer must independently buy useful work before the operator claims outside demand.

A buyer can run `npm run fleet -- buy-report <https-report-url>` using their own BUYER_ACCOUNT_ID, BUYER_KEY, REPORT_PAYEE and BUYER_MAX_TINYBARS. The CLI caps the purchase, pins the payee and network, and persists its signed authorization and private retrieval token under data/buyer before the first paid request. Repeat the same command after a timeout or pending settlement. Keep the receipt directory private. For other clients, preserve the X-Report-Token from the 402 challenge alongside the x402 PAYMENT-SIGNATURE, or maintain the secure challenge cookie. Replay the same proof and token to retrieve the same purchase.

The service verifies the proof, reserves the unique transaction ID, settles via Blocky402 and checks the actual buyer debit and merchant credit in the mirror record. The facilitator may pay fees. Revenue is recognized only after settlement. A delayed mirror record yields a pending response. An ambiguous submission is retried with the identical authorization. The worker also persists an unresolved input authorization in its private database, retries the same delivery, and clears the private payload after consumption. Each generation may have at most one undelivered purchase. New sales and outgoing input costs are booked separately from swap proceeds. Record attributable invoices using COST_RECEIPT_ID and COST_TINYBARS with `record-cost <name> trading` or `record-cost <name> service`. Retrying the same invoice ID cannot charge it twice. Supply a documented conversion when paying a bill outside HBAR.

The performance response includes inception equity, trading P&L after recorded costs, hold P&L, and excess performance against hold. It values the opening portfolio at its recorded inception reserves and both comparison portfolios at the same closing reserves. Unknown inventory changes suppress the trading result pending reconciliation. Recovery moves are booked as withdrawals. Service margin deducts settled inputs and recorded service bills. Unrecorded inference, hosting and audit costs still affect real economics. Paper results use quoted fills and incur no on-chain trading fees.

## Interrupted operations

- `pending` lists decisions that need attention. `reconcile-trade <decision-id>` books the original receipt. `rebroadcast <decision-id>` can resend only the stored signed transaction. A replacement with a new nonce is never implicit.
- `release-unsubmitted <decision-id>` marks a stuck pre-broadcast decision blocked after ten minutes. Check the operating account for pending input payments first. The worker will not start another paid tick while an existing input settlement is unknown.
- `reconcile-payment <native-transaction-id>` backfills a confirmed payment into the service book. Unresolved outgoing purchases keep their expense reservation. An input provider that never delivers may need manual resolution.
- `reconcile-recovery <name> <tx-hash>` replays a mined recovery after a database outage. `audit <decision-id>` retries an HCS commitment. HCS publication failures never repeat the trade.
- `pause <name>`, `resume <name>` and `retire <name>` require the operator. A retired vault cannot resume. Settlements that precede confirmed retirement remain part of the original generation's history.

## Trading desk

Run `npm run desk` for the read-only Next.js desk, or use `npm run desk:build` and `npm run desk:start` for the production build. The landing page is at `/`. Open `/desk` for the funded overview, `/strategies` for the decision journal, or `/receipts` for the searchable ledger. Fee bars link directly to the corresponding expanded receipt. The desk can run without signing keys or database credentials. It shows the verification timestamp, inventory, P&L versus hold, research margin, model decisions and linked HashScan receipts. Paper decisions and operator-directed checks are labelled separately.

The included checkpoint is in `evidence/hedera-testnet.json`. On the machine running this testnet generation, `npm run desk:capture` reads the private run journal in `data/testnet/run.json`, optional local generation database and settlement records. It checks transactions against the Hedera RPC and mirror, then writes the public checkpoint atomically. Refresh in the desk loads the latest captured checkpoint. It does not sign or send a transaction.

Set `DESK_PUBLIC_ORIGIN` to the public HTTPS origin when hosting the desk behind a proxy that rewrites the request host. Social previews otherwise use the Vercel deployment URL or the request host.
