-- CreateTable
CREATE TABLE "AuthNonce" (
    "id" TEXT NOT NULL,
    "nonce" TEXT NOT NULL,
    "walletAddress" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthNonce_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserProfile" (
    "id" TEXT NOT NULL,
    "walletAddress" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PrivateListingContact" (
    "id" TEXT NOT NULL,
    "assetPda" TEXT NOT NULL,
    "sellerWallet" TEXT NOT NULL,
    "contactChannel" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PrivateListingContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FulfillmentShipping" (
    "id" TEXT NOT NULL,
    "assetPda" TEXT NOT NULL,
    "winnerWallet" TEXT NOT NULL,
    "shippingName" TEXT NOT NULL,
    "shippingAddress" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FulfillmentShipping_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AuthNonce_nonce_key" ON "AuthNonce"("nonce");

-- CreateIndex
CREATE INDEX "AuthNonce_walletAddress_idx" ON "AuthNonce"("walletAddress");

-- CreateIndex
CREATE UNIQUE INDEX "UserProfile_walletAddress_key" ON "UserProfile"("walletAddress");

-- CreateIndex
CREATE UNIQUE INDEX "PrivateListingContact_assetPda_key" ON "PrivateListingContact"("assetPda");

-- CreateIndex
CREATE INDEX "PrivateListingContact_sellerWallet_idx" ON "PrivateListingContact"("sellerWallet");

-- CreateIndex
CREATE UNIQUE INDEX "FulfillmentShipping_assetPda_key" ON "FulfillmentShipping"("assetPda");

-- CreateIndex
CREATE INDEX "FulfillmentShipping_winnerWallet_idx" ON "FulfillmentShipping"("winnerWallet");
