CREATE TABLE IF NOT EXISTS paper_agents (
  owner text NOT NULL, strategy text NOT NULL CHECK (strategy IN ('trend','reversion')),
  started_at timestamptz NOT NULL DEFAULT now(), scheduled boolean NOT NULL DEFAULT false,
  cash numeric(45,0) NOT NULL DEFAULT 10000000000 CHECK (cash>=0),
  units numeric(45,0) NOT NULL DEFAULT 0 CHECK (units>=0),
  fees numeric(45,0) NOT NULL DEFAULT 0, PRIMARY KEY(owner,strategy)
);
CREATE TABLE IF NOT EXISTS paper_ticks (
  owner text NOT NULL, strategy text NOT NULL, slot bigint NOT NULL,
  observed_at timestamptz NOT NULL, block bigint NOT NULL, version text NOT NULL,
  action text NOT NULL, reason text NOT NULL, amount_in numeric(45,0) NOT NULL,
  amount_out numeric(45,0) NOT NULL, gas numeric(45,0) NOT NULL,
  equity numeric(45,0) NOT NULL, market jsonb NOT NULL,
  PRIMARY KEY(owner,strategy,slot), FOREIGN KEY(owner,strategy) REFERENCES paper_agents(owner,strategy)
);
CREATE INDEX IF NOT EXISTS paper_tick_time ON paper_ticks(owner,strategy,observed_at DESC);
CREATE TABLE IF NOT EXISTS paper_samples (
  slot bigint PRIMARY KEY, snapshot jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO paper_agents(owner,strategy,scheduled)
VALUES ('reference','trend',true),('reference','reversion',true) ON CONFLICT DO NOTHING;
