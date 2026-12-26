-- CreateTable
CREATE TABLE "BizFlowConnection" (
    "partnerRef" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "businessName" TEXT NOT NULL,
    "contactEmail" TEXT NOT NULL,
    "contactPhone" TEXT NOT NULL,
    "billingAddress" TEXT NOT NULL,
    "gstin" TEXT,
    "locations" JSONB NOT NULL,
    "customerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BizFlowConnection_pkey" PRIMARY KEY ("partnerRef")
);

-- CreateTable
CREATE TABLE "BizFlowRequest" (
    "id" TEXT NOT NULL,
    "partnerRef" TEXT NOT NULL,
    "externalRef" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BizFlowRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BizFlowConnection_customerId_key" ON "BizFlowConnection"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "BizFlowRequest_requestId_key" ON "BizFlowRequest"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "BizFlowRequest_partnerRef_externalRef_key" ON "BizFlowRequest"("partnerRef", "externalRef");

-- AddForeignKey
ALTER TABLE "BizFlowConnection" ADD CONSTRAINT "BizFlowConnection_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BizFlowRequest" ADD CONSTRAINT "BizFlowRequest_partnerRef_fkey" FOREIGN KEY ("partnerRef") REFERENCES "BizFlowConnection"("partnerRef") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BizFlowRequest" ADD CONSTRAINT "BizFlowRequest_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "ManagedBookingRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
