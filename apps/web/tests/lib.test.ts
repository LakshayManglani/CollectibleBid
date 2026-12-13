import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import {
  address,
  compileTransaction,
  createTransactionMessage,
  getAddressDecoder,
  getTransactionCodec,
  isFullySignedTransaction,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type Blockhash,
} from '@solana/kit';
import {
  AUCTION_PLATFORM_ERROR__ALREADY_HIGHEST_BIDDER,
  computeBidDelta,
  computeSha256Bytes,
  decodeAuctionError,
} from '@auction/sdk';
import {
  buildFulfillmentMessage,
  verifyEd25519Signature,
} from '../lib/auth';
import { filterSearchOptions, type SearchSelectOption } from '../components/SearchSelect';
import { createLocalWalletStandardAdapter } from '../lib/localWallet';
import { fetchAndVerifyMetadata, resolveSafeUri } from '../lib/metadata';
import { solStringToLamports } from '../lib/solana';

test('verifyEd25519Signature accepts valid wallet signature and rejects tampering', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const spki = publicKey.export({ format: 'der', type: 'spki' });
  const rawPubkey = spki.subarray(spki.length - 32);
  const walletAddress = getAddressDecoder().decode(rawPubkey);

  const message = buildFulfillmentMessage({
    action: 'unlock-fulfillment',
    walletAddress,
    assetPda: walletAddress,
    nonce: 'deadbeef1234567890abcdef',
  });

  const sig = crypto.sign(null, Buffer.from(message, 'utf8'), privateKey);
  assert.equal(
    verifyEd25519Signature({
      walletAddress,
      message,
      signatureBase64: sig.toString('base64'),
    }),
    true,
  );

  // Tampered message must fail
  assert.equal(
    verifyEd25519Signature({
      walletAddress,
      message: `${message} tampered`,
      signatureBase64: sig.toString('base64'),
    }),
    false,
  );
});

test('resolveSafeUri enforces ipfs:// CID and gateway allowlist', () => {
  assert.equal(
    resolveSafeUri('ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi'),
    'https://gateway.pinata.cloud/ipfs/bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi',
  );
  assert.equal(resolveSafeUri('javascript:alert(1)'), null);
  assert.equal(resolveSafeUri('http://127.0.0.1:8080/secret'), null);
  assert.equal(resolveSafeUri('ipfs://validCid/../etc/passwd'), null);
  assert.equal(resolveSafeUri('https://evil.example.com/meta.json'), null);

  const prevGateway = process.env.NEXT_PUBLIC_PINATA_GATEWAY;
  try {
    process.env.NEXT_PUBLIC_PINATA_GATEWAY = 'custom.mypinata.cloud/';
    assert.equal(
      resolveSafeUri('ipfs://QmTest123'),
      'https://custom.mypinata.cloud/ipfs/QmTest123',
    );
  } finally {
    if (prevGateway === undefined) {
      delete process.env.NEXT_PUBLIC_PINATA_GATEWAY;
    } else {
      process.env.NEXT_PUBLIC_PINATA_GATEWAY = prevGateway;
    }
  }
});

test('fetchAndVerifyMetadata detects SHA-256 hash matches and tampering', async () => {
  const payload = JSON.stringify({
    title: 'PSA 10 Pikachu',
    description: 'Gem mint Japanese promo card.',
    photos: ['ipfs://bafyphoto123'],
    condition: 'Mint',
    category: 'Trading Cards',
    shippingRegion: 'Worldwide',
  });
  const bytes = new TextEncoder().encode(payload);
  const expectedHash = await computeSha256Bytes(bytes);

  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(bytes, { status: 200 })) as typeof fetch;
    const okRes = await fetchAndVerifyMetadata('ipfs://bafymeta123', expectedHash);
    assert.equal(okRes.verified, true);
    assert.equal(okRes.metadata?.title, 'PSA 10 Pikachu');

    const tamperedBytes = new TextEncoder().encode(
      payload.replace('PSA 10 Pikachu', 'Damaged Fake'),
    );
    globalThis.fetch = (async () =>
      new Response(tamperedBytes, { status: 200 })) as typeof fetch;
    const badRes = await fetchAndVerifyMetadata('ipfs://bafymeta123', expectedHash);
    assert.equal(badRes.verified, false);
    assert.match(badRes.error ?? '', /hash mismatch/i);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('SDK helpers compute exact lamports, top-up delta, and error messages', () => {
  assert.equal(solStringToLamports('1.5'), 1_500_000_000n);
  assert.equal(solStringToLamports('0.000000001'), 1n);
  assert.throws(() => solStringToLamports('-1'));
  assert.equal(computeBidDelta(2_000_000_000n, 1_000_000_000n), 1_000_000_000n);
  assert.equal(computeBidDelta(1_000_000_000n, 1_500_000_000n), 0n);

  const decoded = decodeAuctionError(
    new Error('Instruction failed: custom program error: 0x1783'),
  );
  assert.equal(decoded.code, AUCTION_PLATFORM_ERROR__ALREADY_HIGHEST_BIDDER);
  assert.match(decoded.message, /already hold the highest bid/i);

  const blockhashErr = decodeAuctionError({
    message: 'Failed to send transaction',
    cause: new Error('Blockhash is invalid or cannot be validated'),
  });
  assert.match(blockhashErr.message, /Localhost \(http:\/\/127\.0\.0\.1:8899\)/);
});

test('createLocalWalletStandardAdapter signs v0 transactions and messages', async () => {
  const seed = new Uint8Array(32).fill(7);
  const wallet = await createLocalWalletStandardAdapter(seed);
  assert.equal(wallet.accounts.length, 1);
  const account = wallet.accounts[0];

  const txMsg = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(address(account.address), m),
    (m) =>
      setTransactionMessageLifetimeUsingBlockhash(
        {
          blockhash: '11111111111111111111111111111111' as Blockhash,
          lastValidBlockHeight: 100n,
        },
        m,
      ),
  );
  const codec = getTransactionCodec();
  const wire = new Uint8Array(codec.encode(compileTransaction(txMsg)));

  const [signedOut] = await wallet.features['solana:signTransaction'].signTransaction({
    transaction: wire,
  });
  const decodedTx = codec.decode(signedOut.signedTransaction);
  assert.equal(isFullySignedTransaction(decodedTx), true);

  const challenge = 'CollectibleBid test auth';
  const [msgOut] = await wallet.features['solana:signMessage'].signMessage({
    message: new TextEncoder().encode(challenge),
  });
  assert.equal(
    verifyEd25519Signature({
      walletAddress: account.address,
      message: challenge,
      signatureBase64: Buffer.from(msgOut.signature).toString('base64'),
    }),
    true,
  );
});

test('filterSearchOptions matches asset title, category, address, and status', () => {
  const options: SearchSelectOption[] = [
    {
      value: '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin',
      title: '1999 PSA 9 Charizard Holo',
      subtitle: 'Asset #1 · Trading Cards · 0.5 SOL',
      badge: 'Open',
      keywords: 'charizard mint pokemon',
    },
    {
      value: '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs',
      title: 'Vintage Rolex Submariner',
      subtitle: 'Asset #2 · Watches · 12 SOL',
      badge: 'Settled',
      keywords: 'watch stainless',
    },
  ];

  assert.equal(filterSearchOptions(options, '').length, 2);
  assert.equal(filterSearchOptions(options, 'charizard').length, 1);
  assert.equal(filterSearchOptions(options, 'watches')[0]?.title, 'Vintage Rolex Submariner');
  assert.equal(filterSearchOptions(options, '7vfCX')[0]?.title, 'Vintage Rolex Submariner');
  assert.equal(filterSearchOptions(options, 'nonexistent').length, 0);
});
