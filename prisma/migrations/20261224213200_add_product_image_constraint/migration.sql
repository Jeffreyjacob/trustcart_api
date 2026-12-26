-- This is an empty migration.
ALTER TABLE "ProductImage" ADD CONSTRAINT "ProductImage_position_range" CHECK ("position" >= 0 AND "position" < 5);