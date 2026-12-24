-- Crypto instruments (Coinbase, quoted in euro).
ALTER TABLE rt_instruments DROP CONSTRAINT IF EXISTS rt_instruments_kind_check;
ALTER TABLE rt_instruments ADD CONSTRAINT rt_instruments_kind_check CHECK (kind IN ('stock', 'etf', 'index', 'adr', 'reit', 'fund', 'crypto'));
