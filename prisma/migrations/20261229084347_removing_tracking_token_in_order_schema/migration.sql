/*
  Warnings:

  - You are about to drop the column `trackingTokenHash` on the `Order` table. All the data in the column will be lost.

*/
-- DropIndex
DROP INDEX "Order_trackingTokenHash_key";

-- AlterTable
ALTER TABLE "Order" DROP COLUMN "trackingTokenHash";
