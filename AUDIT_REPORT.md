# Capstone Cross-Check & Verification Report

**Checked against:**
- `../capstone_program_specification.md` (67 requirements, `IX-01`..`IX-10`, `INV-01`..`INV-06`)
- `../prototype_specs/` (`01`–`06` and `project_prompts.md`)

## 1. Verified & Passing Components

- **Anchor Program (`programs/auction-platform/`):**
  - All 6 account topologies (`Group`, `Membership`, `Auction`, `Asset`, `Bid`, `Vault`) and all 10 instructions (`IX-01`..`IX-10`) compile cleanly (`anchor build`).
  - **LiteSVM Requirement Suite (`cargo test`):** 36 unit/integration tests covering all 67 requirement IDs (`GRP-01..04`, `MEM-01..08`, `AUC-01..07`, `AST-01..13`, `BID-01..13`, `STL-01..07`, `REF-01..05`, `CLN-01..04`) passed (`0` failed).
  - **Stateful Solvency Fuzzing (`cargo test` `proptest`):** 16 randomized multi-asset, multi-bidder action sequences (including top-up delta rebids, clock warps, and raw-lamport vault spoofing) passed all `INV-01`..`INV-06` and `STL-07` checks (`0` failed).
- **Codama SDK & Surfpool E2E (`packages/sdk/`):**
  - `pnpm --filter @auction/sdk typecheck` passed (`0` errors).
  - `pnpm test:e2e` (`scripts/e2e-surfpool.ts` on embedded Surfpool `1.10.0`) passed the full 10-instruction lifecycle including `surfnet` clock time travel, top-up delta bidding, refund/deposit withdrawals, 1-step settlement, and settled storage cleanup.
- **Prisma Schema, Web Tests & Next.js Build (`apps/web/`):**
  - `prisma validate` and `prisma generate` passed for `AuthNonce`, `UserProfile`, `PrivateListingContact`, and `FulfillmentShipping`.
  - `pnpm test:web` (`tests/lib.test.ts`) verified Ed25519 signature verification, untrusted URI rejection, SHA-256 tamper detection, `solStringToLamports`, `computeBidDelta`, and `decodeAuctionError`.
  - `pnpm --filter @auction/web typecheck` and `pnpm --filter @auction/web build` compiled all 11 routes (5 pages + 5 API routes) with `0` errors.

## 2. Codebase Audit Fixes Applied

1. **Null-safe live `accountNotifications` mapper (`apps/web/app/assets/[address]/page.tsx`):** Guarded against empty account data when a settled `Asset` PDA is closed (`IX-10`).
2. **Exact `BigInt` bid input formatting (`apps/web/app/assets/[address]/page.tsx`):** Replaced `Number(minNextLamports) / 1e9` with exact `BigInt` string formatting to prevent IEEE-754 precision drift.
3. **Devnet faucet rate-limit handling (`apps/web/components/Navbar.tsx`):** Added explicit error toast pointing testers to `faucet.solana.com` when Devnet RPC airdrop rate-limits.
4. **Update Private Contact & Collector Profile UI (`apps/web/app/studio/page.tsx`, `apps/web/app/bids/page.tsx`):** Added standalone private contact editing on Seller Studio and Collector Profile display-name editing on `/bids` (wiring `/api/profile`).
5. **Local Postgres Compose (`docker-compose.yml`):** Added a ready-to-run PostgreSQL 16 service matching `.env.example`.

## 3. Remaining External / Unverified Items (Not Working Without Live Services)

1. **PostgreSQL runtime (`DATABASE_URL`):** Local Docker container (`auction-platform-postgres` on port `5433`) is running and `prisma migrate dev` (`20261211210514_init`) has been applied cleanly. Live HTTP testing of `/api/auth/nonce`, `/api/fulfillment/*`, and `/api/profile` awaits starting the Next.js server.
2. **Pinata IPFS live upload (`PINATA_JWT`):** `/api/ipfs/upload` compiled and typechecked, while live pinning to `api.pinata.cloud` requires setting `PINATA_JWT` in `apps/web/.env.local`.
3. **Solana Devnet live deployment:** Program and SDK target Devnet via `Anchor.toml` and `.env.example`, while `anchor deploy --provider.cluster devnet` was not run in this session.
4. **Interactive browser wallet & UI smoke test:** UI routes compiled cleanly via `next build`, while manual browser clicks with Phantom/Solflare remain to be tested live once Postgres and Pinata env vars are configured.
