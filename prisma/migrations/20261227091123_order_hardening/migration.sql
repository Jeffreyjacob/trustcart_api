-- This is an empty migration.
ALTER TABLE "OrderItem" DROP CONSTRAINT IF EXISTS "OrderItem_quantity_positive";
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_quantity_positive" CHECK ("quantity" > 0);

ALTER TABLE "StockHold" DROP CONSTRAINT IF EXISTS "StockHold_quantity_positive";
ALTER TABLE "StockHold" ADD CONSTRAINT "StockHold_quantity_positive" CHECK ("quantity" > 0);

ALTER TABLE "OrderItem" DROP CONSTRAINT IF EXISTS "OrderItem_price_positive";
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_price_positive" CHECK ("unitPriceKobo" > 0);

ALTER TABLE "Order" DROP CONSTRAINT IF EXISTS "Order_total_non_negative";
ALTER TABLE "Order" ADD CONSTRAINT "Order_total_non_negative" CHECK ("totalKobo" >= 0 AND "platformFeeKobo" >= 0);