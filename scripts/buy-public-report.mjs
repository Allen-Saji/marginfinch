import { buyReport } from "../src/lib/buyer.ts";
const url =
  "https://br-withered-frog-bcyve5zv-reports.compute.c-16.us-east-1.aws.neon.tech/reports/whbar-sauce-43947162";
process.env.REPORT_PAYEE = "0.0.11732154";
process.env.BUYER_MAX_TINYBARS = "200000";
if (process.argv.includes("--terms")) {
  const response = await fetch(url, { redirect: "error" });
  if (response.status !== 402) throw new Error("Checkout unavailable");
  console.log(JSON.stringify(await response.json(), null, 2));
} else
  try {
    console.log(JSON.stringify(await buyReport(url), null, 2));
  } catch (error) {
    console.error(
      error instanceof Error
        ? error.message.replace(/(?:0x)?[0-9a-f]{64,}/gi, "[redacted]")
        : "Purchase failed",
    );
    process.exitCode = 1;
  }
