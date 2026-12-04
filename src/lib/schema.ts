export const schema = `
CREATE TABLE IF NOT EXISTS generations (
 id text PRIMARY KEY, parent_id text REFERENCES generations, name text UNIQUE NOT NULL,
 strategy text NOT NULL CHECK(strategy IN ('trend','reversion')),
 status text NOT NULL CHECK(status IN ('active','retired','paper')),
 vault text UNIQUE, executor text, service_account text,
 ceiling numeric(32,0) NOT NULL CHECK(ceiling > 0),
 start_a numeric(78,0), start_b numeric(78,0), opening_mark jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS single_active ON generations(status) WHERE status='active';
CREATE UNIQUE INDEX IF NOT EXISTS one_child ON generations(parent_id) WHERE parent_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS decisions (
 id text PRIMARY KEY, gen text NOT NULL REFERENCES generations, slot bigint NOT NULL,
 status text NOT NULL CHECK(status IN ('started','pending','hold','paper','confirmed','reverted','blocked')),
 kind text NOT NULL DEFAULT 'trade', snapshot jsonb, choice jsonb,
 tx_hash text UNIQUE, raw_tx text, nonce numeric(78,0), hcs_seq text, audit_error text,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(gen,slot,kind)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_inflight ON decisions(gen) WHERE status IN ('started','pending');
CREATE TABLE IF NOT EXISTS ledger_entries (
 id text PRIMARY KEY, gen text NOT NULL REFERENCES generations, book text NOT NULL CHECK(book IN ('trading','service')),
 entry_type text NOT NULL CHECK(entry_type IN ('funding','swap','sale','input','fee','shared_cost','withdrawal')),
 asset text NOT NULL, amount numeric(78,0) NOT NULL, tx_ref text NOT NULL,
 fee_payer text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS reports (
 id text PRIMARY KEY, gen text NOT NULL REFERENCES generations, decision_id text UNIQUE NOT NULL REFERENCES decisions,
 preview text NOT NULL, content jsonb NOT NULL, price numeric(32,0) NOT NULL CHECK(price > 0),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS x402_payments (
 tx_id text PRIMARY KEY, proof_hash text UNIQUE NOT NULL, gen text NOT NULL REFERENCES generations,
 delivery jsonb, consumed_by text REFERENCES decisions, attempted_at timestamptz NOT NULL DEFAULT now(), entitlement_hash text, report_id text REFERENCES reports, decision_id text REFERENCES decisions,
 direction text NOT NULL CHECK(direction IN ('sale','input')), payer text NOT NULL, payee text NOT NULL,
 amount numeric(32,0) NOT NULL CHECK(amount>0), status text NOT NULL CHECK(status IN ('pending','settled','failed')),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK((direction='sale' AND report_id IS NOT NULL) OR (direction='input' AND decision_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS one_undelivered_input ON x402_payments(gen)
 WHERE direction='input' AND status<>'failed' AND consumed_by IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS one_input ON x402_payments(decision_id) WHERE direction='input' AND status <> 'failed';
`;
