import {
  AUCTION_PLATFORM_ERROR__ALREADY_HIGHEST_BIDDER,
  AUCTION_PLATFORM_ERROR__ALREADY_SETTLED,
  AUCTION_PLATFORM_ERROR__ASSET_HAS_BIDS,
  AUCTION_PLATFORM_ERROR__ASSET_NOT_SETTLED,
  AUCTION_PLATFORM_ERROR__AUCTION_MISMATCH,
  AUCTION_PLATFORM_ERROR__BELOW_MIN_INCREMENT,
  AUCTION_PLATFORM_ERROR__BELOW_STARTING_PRICE,
  AUCTION_PLATFORM_ERROR__BIDDING_ENDED,
  AUCTION_PLATFORM_ERROR__BID_NOT_STARTED,
  AUCTION_PLATFORM_ERROR__GROUP_NOT_OWNED_BY_SELLER,
  AUCTION_PLATFORM_ERROR__GROUP_REQUIRED,
  AUCTION_PLATFORM_ERROR__INSUFFICIENT_FUNDS,
  AUCTION_PLATFORM_ERROR__INVALID_PREVIOUS_BID,
  AUCTION_PLATFORM_ERROR__INVALID_TIME_RANGE,
  AUCTION_PLATFORM_ERROR__INVALID_WINNER_ACCOUNTS,
  AUCTION_PLATFORM_ERROR__MATH_OVERFLOW,
  AUCTION_PLATFORM_ERROR__NOTHING_REFUNDABLE,
  AUCTION_PLATFORM_ERROR__NOT_AUCTION_SELLER,
  AUCTION_PLATFORM_ERROR__NOT_BID_OWNER,
  AUCTION_PLATFORM_ERROR__NOT_GROUP_MEMBER,
  AUCTION_PLATFORM_ERROR__NOT_MEMBER_OWNER,
  AUCTION_PLATFORM_ERROR__NOT_YET_ENDED,
  AUCTION_PLATFORM_ERROR__SELLER_CANNOT_BID,
  AUCTION_PLATFORM_ERROR__SELLER_CANNOT_JOIN_OWN_GROUP,
  AUCTION_PLATFORM_ERROR__START_IN_PAST,
  AUCTION_PLATFORM_ERROR__UNCLAIMED_REFUNDS_REMAIN,
  AUCTION_PLATFORM_ERROR__URI_TOO_LONG,
  AUCTION_PLATFORM_ERROR__VAULT_MISMATCH,
  AUCTION_PLATFORM_ERROR__WRONG_SELLER,
  AUCTION_PLATFORM_ERROR__ZERO_ENTRY_DEPOSIT,
  AUCTION_PLATFORM_ERROR__ZERO_INCREMENT,
  AUCTION_PLATFORM_ERROR__ZERO_STARTING_PRICE,
  type AuctionPlatformError,
} from './generated/errors';

export const AUCTION_ERROR_MESSAGES: Record<AuctionPlatformError, string> = {
  [AUCTION_PLATFORM_ERROR__ZERO_ENTRY_DEPOSIT]:
    'Club entry deposit must be greater than zero.',
  [AUCTION_PLATFORM_ERROR__SELLER_CANNOT_JOIN_OWN_GROUP]:
    'Group owners cannot join their own collector club.',
  [AUCTION_PLATFORM_ERROR__INSUFFICIENT_FUNDS]:
    'Your wallet does not have enough SOL for this transaction.',
  [AUCTION_PLATFORM_ERROR__NOT_MEMBER_OWNER]:
    'Only the membership owner can withdraw this club deposit.',
  [AUCTION_PLATFORM_ERROR__GROUP_REQUIRED]:
    'A club-gated auction must select a collector group.',
  [AUCTION_PLATFORM_ERROR__GROUP_NOT_OWNED_BY_SELLER]:
    'You can only link an auction to a collector group you own.',
  [AUCTION_PLATFORM_ERROR__NOT_AUCTION_SELLER]:
    'Only the auction seller can perform this action.',
  [AUCTION_PLATFORM_ERROR__ZERO_STARTING_PRICE]:
    'Starting price must be greater than zero.',
  [AUCTION_PLATFORM_ERROR__ZERO_INCREMENT]:
    'Minimum bid increment must be greater than zero.',
  [AUCTION_PLATFORM_ERROR__INVALID_TIME_RANGE]:
    'End time must be strictly after start time.',
  [AUCTION_PLATFORM_ERROR__START_IN_PAST]:
    'Start time cannot be in the past.',
  [AUCTION_PLATFORM_ERROR__URI_TOO_LONG]:
    'Description URI must be 200 bytes or shorter.',
  [AUCTION_PLATFORM_ERROR__ASSET_HAS_BIDS]:
    'Cannot remove an asset after a bid has been placed.',
  [AUCTION_PLATFORM_ERROR__BID_NOT_STARTED]:
    'Bidding has not started yet for this asset.',
  [AUCTION_PLATFORM_ERROR__BIDDING_ENDED]:
    'Bidding has already ended for this asset.',
  [AUCTION_PLATFORM_ERROR__BELOW_STARTING_PRICE]:
    'Your bid must be at least the starting price.',
  [AUCTION_PLATFORM_ERROR__BELOW_MIN_INCREMENT]:
    'Your bid must beat the current bid by at least the minimum increment.',
  [AUCTION_PLATFORM_ERROR__SELLER_CANNOT_BID]:
    'Sellers cannot bid on their own asset.',
  [AUCTION_PLATFORM_ERROR__NOT_GROUP_MEMBER]:
    'Join this collector club with its refundable entry deposit before bidding.',
  [AUCTION_PLATFORM_ERROR__ALREADY_HIGHEST_BIDDER]:
    'You already hold the highest bid on this asset.',
  [AUCTION_PLATFORM_ERROR__NOT_YET_ENDED]:
    'This asset cannot be settled until its end time passes.',
  [AUCTION_PLATFORM_ERROR__ALREADY_SETTLED]:
    'This asset has already been settled.',
  [AUCTION_PLATFORM_ERROR__WRONG_SELLER]:
    'Seller payout account does not match the auction owner.',
  [AUCTION_PLATFORM_ERROR__INVALID_PREVIOUS_BID]:
    'Previous highest bid account is missing or outdated — refresh and retry.',
  [AUCTION_PLATFORM_ERROR__INVALID_WINNER_ACCOUNTS]:
    'Winner account or bid account does not match the highest bidder.',
  [AUCTION_PLATFORM_ERROR__NOT_BID_OWNER]:
    'Only the bidder who owns this refund can withdraw it.',
  [AUCTION_PLATFORM_ERROR__NOTHING_REFUNDABLE]:
    'You have no refundable SOL to withdraw on this asset.',
  [AUCTION_PLATFORM_ERROR__ASSET_NOT_SETTLED]:
    'Settle this asset before reclaiming storage deposits.',
  [AUCTION_PLATFORM_ERROR__UNCLAIMED_REFUNDS_REMAIN]:
    'Outbid bidders still have unclaimed refunds in this asset vault.',
  [AUCTION_PLATFORM_ERROR__MATH_OVERFLOW]:
    'Bid amount calculation overflowed or underflowed.',
  [AUCTION_PLATFORM_ERROR__AUCTION_MISMATCH]:
    'Auction account does not match this asset.',
  [AUCTION_PLATFORM_ERROR__VAULT_MISMATCH]:
    'Vault account does not match this asset.',
};

/** Computes additional lamports needed when reusing an unwithdrawn refund. */
export function computeBidDelta(
  targetBidLamports: bigint,
  existingRefundLamports: bigint,
): bigint {
  if (targetBidLamports <= existingRefundLamports) {
    return 0n;
  }
  return targetBidLamports - existingRefundLamports;
}

/** Computes a 32-byte SHA-256 digest using Web Crypto (Node 20+ & browsers). */
export async function computeSha256Bytes(bytes: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy);
  return new Uint8Array(digest);
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (clean.length % 2 !== 0) {
    throw new Error('Invalid hex string length');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/** Extracts a custom Anchor error code (6000+) or wallet/RPC failure from Kit errors. */
export function decodeAuctionError(err: unknown): {
  code?: number;
  message: string;
} {
  const numericCode = extractCustomErrorCode(err);
  if (numericCode !== undefined && numericCode in AUCTION_ERROR_MESSAGES) {
    return {
      code: numericCode,
      message: AUCTION_ERROR_MESSAGES[numericCode as AuctionPlatformError],
    };
  }
  const combined = collectErrorMessages(err);
  if (combined.toLowerCase().includes('blockhash is invalid or cannot be validated')) {
    return {
      message:
        'Wallet rejected the transaction blockhash (Blockhash is invalid or cannot be validated). Point your browser wallet network to Localhost (http://127.0.0.1:8899) or connect "Surfpool Local Wallet" for local Surfpool testing.',
    };
  }
  if (err instanceof Error && err.message) {
    return { message: err.message };
  }
  return { message: 'Transaction failed. Please check inputs and try again.' };
}

function collectErrorMessages(err: unknown, depth = 0): string {
  if (depth > 5 || err == null) return '';
  if (typeof err === 'string') return err;
  if (typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    const own = typeof rec.message === 'string' ? rec.message : '';
    const ctx = rec.context as Record<string, unknown> | undefined;
    const ctxMsg =
      ctx && typeof ctx.causeMessage === 'string' ? ctx.causeMessage : '';
    const nested = rec.cause ? collectErrorMessages(rec.cause, depth + 1) : '';
    return [own, ctxMsg, nested].filter(Boolean).join(' ');
  }
  return String(err);
}

function extractCustomErrorCode(err: unknown): number | undefined {
  if (typeof err === 'object' && err !== null) {
    const rec = err as Record<string, unknown>;
    const ctx = rec.context as Record<string, unknown> | undefined;
    if (ctx && typeof ctx.code === 'number') {
      return ctx.code;
    }
    if (rec.cause) {
      const nested = extractCustomErrorCode(rec.cause);
      if (nested !== undefined) return nested;
    }
  }
  const text = err instanceof Error ? err.message : String(err);
  const hexMatch = text.match(/custom program error:\s*0x([0-9a-fA-F]+)/i);
  if (hexMatch) {
    return Number.parseInt(hexMatch[1], 16);
  }
  const decMatch = text.match(/Custom\((\d+)\)/);
  if (decMatch) {
    return Number.parseInt(decMatch[1], 10);
  }
  return undefined;
}
