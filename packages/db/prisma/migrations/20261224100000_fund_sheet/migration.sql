-- Sổ gốc thu chi là Google Sheet: bản chụp mới nhất do Apps Script gửi về
CREATE TABLE "fund_sheets" (
    "teamId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "data" JSONB,
    "error" TEXT,
    "syncedAt" TIMESTAMPTZ,
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fund_sheets_pkey" PRIMARY KEY ("teamId")
);

-- CreateIndex
CREATE UNIQUE INDEX "fund_sheets_tokenHash_key" ON "fund_sheets"("tokenHash");

-- AddForeignKey
ALTER TABLE "fund_sheets" ADD CONSTRAINT "fund_sheets_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;
